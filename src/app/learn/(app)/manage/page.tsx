'use client';
export const dynamic = 'force-dynamic';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ChevronDown, ChevronUp, Plus, Settings2, X } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { CENTRAL, COURSE_STATUS_LABEL } from '@/lib/learn/constants';
import type { CourseRow, CourseStatus, ManageCourseListItem } from '@/lib/learn/types';
import { Badge, ErrorNote, Loading, ToastView, VIZ, buttonClass, cardClass, errorText, getJson, ghostButtonClass, inputClass, labelClass, postJson, thaiDate, useToast } from '../../_components/ui';

type Company = { company_id: string; company_name: string };
type SortKey = 'title' | 'status' | 'lesson_count' | 'question_count' | 'learners' | 'pass_rate' | 'updated_at';
const STATUS_COLOR: Record<CourseStatus, string> = { draft: VIZ.secondary, published: VIZ.positive, archived: VIZ.neutral };
const PAGE = 30;
const passRate = (course: ManageCourseListItem) => (course.learners ? Math.round((course.passed * 100) / course.learners) : -1);

export default function ManageCoursesPage() {
  const { user } = useAuth();
  const router = useRouter();
  const isAdmin = user?.role === 'admin';
  const [courses, setCourses] = useState<ManageCourseListItem[] | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [error, setError] = useState('');
  const [owner, setOwner] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: 'updated_at', asc: false });
  const [page, setPage] = useState(0);
  const [creating, setCreating] = useState(false);
  const { toast, setToast } = useToast();

  const load = useCallback(() => {
    getJson<{ data: ManageCourseListItem[] }>(`/api/learn/manage/courses${owner ? `?company=${owner}` : ''}`).then(r => { setCourses(r.data); setError(''); })
      .catch((e: unknown) => setError(errorText(e, 'โหลดรายการหลักสูตรไม่สำเร็จ')));
  }, [owner]);
  useEffect(() => { const t = setTimeout(load, 0); return () => clearTimeout(t); }, [load]);
  useEffect(() => { if (isAdmin) getJson<Company[]>('/api/companies').then(d => setCompanies(Array.isArray(d) ? d : [])).catch(() => setCompanies([])); }, [isAdmin]);

  const ownerName = useCallback((companyId: string) => (companyId === CENTRAL ? 'หลักสูตรกลาง' : companies.find(c => c.company_id === companyId)?.company_name || companyId.toUpperCase()), [companies]);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (courses || []).filter(course => !q || course.title.toLowerCase().includes(q));
    const value = (course: ManageCourseListItem): string | number => (sort.key === 'pass_rate' ? passRate(course) : course[sort.key]);
    return [...list].sort((a, b) => { const x = value(a); const y = value(b); const order = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'th'); return sort.asc ? order : -order; });
  }, [courses, search, sort]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice(Math.min(page, pages - 1) * PAGE, Math.min(page, pages - 1) * PAGE + PAGE);
  const header = (key: SortKey, label: string, align = 'text-left') => (
    <th scope="col" className={`px-3 py-2 font-medium ${align}`} aria-sort={sort.key === key ? (sort.asc ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => { setSort(current => ({ key, asc: current.key === key ? !current.asc : key === 'title' })); setPage(0); }} className="inline-flex items-center gap-1 hover:text-gray-900">
        {label}{sort.key === key && (sort.asc ? <ChevronUp size={14} /> : <ChevronDown size={14} />)}
      </button>
    </th>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2"><Settings2 size={24} style={{ color: VIZ.primary }} />จัดการหลักสูตร</h1>
          <p className="text-sm text-gray-500">{isAdmin ? 'ผู้ดูแลระบบสร้างหลักสูตรกลางให้ทุกบริษัท และดูแลหลักสูตรของทุกบริษัทได้' : `หลักสูตรของ ${user?.companyName || ''} · หลักสูตรกลางสร้างโดยส่วนกลาง`}</p>
        </div>
        <button type="button" onClick={() => setCreating(true)} className={`${buttonClass} text-white`} style={{ background: VIZ.primary }}><Plus size={16} />สร้างหลักสูตร</button>
      </div>
      {error && <ErrorNote message={error} />}
      <div className={`${cardClass} !p-0 overflow-hidden`}>
        <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 p-4">
          <input className={`${inputClass} !w-64`} placeholder="ค้นหาชื่อหลักสูตร" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} aria-label="ค้นหาชื่อหลักสูตร" />
          {isAdmin && (
            <select className={`${inputClass} !w-56`} value={owner} onChange={e => { setOwner(e.target.value); setPage(0); }} aria-label="เจ้าของหลักสูตร">
              <option value="">ทุกเจ้าของ</option><option value={CENTRAL}>หลักสูตรกลาง</option>
              {companies.map(c => <option key={c.company_id} value={c.company_id}>{c.company_name}</option>)}
            </select>
          )}
          <span className="ml-auto text-sm text-gray-500">{rows.length} หลักสูตร</span>
        </div>
        {!courses ? <Loading /> : rows.length === 0 ? (
          <p className="py-14 text-center text-sm text-gray-500">{courses.length ? 'ไม่พบหลักสูตรที่ค้นหา' : 'ยังไม่มีหลักสูตร กด "สร้างหลักสูตร" เพื่อเริ่ม'}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  {header('title', 'หลักสูตร')}{header('status', 'สถานะ')}{header('lesson_count', 'บท', 'text-right')}{header('question_count', 'ข้อสอบ', 'text-right')}
                  {header('learners', 'ผู้เรียน', 'text-right')}{header('pass_rate', 'ผ่าน', 'text-right')}{header('updated_at', 'แก้ไขล่าสุด')}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {shown.map(course => (
                  <tr key={course.id} className="hover:bg-gray-50">
                    <td className="px-3 py-3"><Link href={`/learn/manage/${course.id}`} className="font-medium hover:underline" style={{ color: VIZ.primary }}>{course.title}</Link><span className="block text-xs text-gray-500">{ownerName(course.company_id)}{course.version ? ` · รุ่น ${course.version}` : ''}</span></td>
                    <td className="px-3 py-3"><Badge color={STATUS_COLOR[course.status]}>{COURSE_STATUS_LABEL[course.status]}</Badge></td>
                    <td className="px-3 py-3 text-right tabular-nums">{course.lesson_count}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{course.question_count}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{course.learners}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{course.learners ? `${course.passed} (${passRate(course)}%)` : '–'}</td>
                    <td className="px-3 py-3 whitespace-nowrap text-gray-600">{thaiDate(course.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-end gap-2 border-t border-gray-100 p-3 text-sm">
            <button type="button" className={ghostButtonClass} disabled={page === 0} onClick={() => setPage(p => Math.max(0, p - 1))}>ก่อนหน้า</button>
            <span className="text-gray-600">หน้า {Math.min(page, pages - 1) + 1} จาก {pages}</span>
            <button type="button" className={ghostButtonClass} disabled={page >= pages - 1} onClick={() => setPage(p => Math.min(pages - 1, p + 1))}>ถัดไป</button>
          </div>
        )}
      </div>
      {creating && <CreateDialog isAdmin={isAdmin} companies={companies} onClose={() => setCreating(false)} onError={msg => setToast({ type: 'error', msg })} onCreated={course => router.push(`/learn/manage/${course.id}`)} />}
      <ToastView toast={toast} />
    </div>
  );
}

function CreateDialog({ isAdmin, companies, onClose, onCreated, onError }: { isAdmin: boolean; companies: Company[]; onClose: () => void; onCreated: (course: CourseRow) => void; onError: (message: string) => void }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [companyId, setCompanyId] = useState(CENTRAL);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !title.trim()) return;
    setBusy(true);
    try { onCreated((await postJson<{ data: CourseRow }>('/api/learn/manage/courses', { title, description, ...(isAdmin ? { company_id: companyId } : {}) })).data); }
    catch (error) { onError(errorText(error, 'สร้างหลักสูตรไม่สำเร็จ')); setBusy(false); }
  }
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="create-course-title">
      <form onSubmit={submit} className={`${cardClass} w-full max-w-lg space-y-4`}>
        <div className="flex items-center justify-between"><h2 id="create-course-title" className="text-lg font-semibold">สร้างหลักสูตร</h2><button type="button" onClick={onClose} aria-label="ปิด" className="text-gray-400 hover:text-gray-600"><X size={20} /></button></div>
        <div><label className={labelClass} htmlFor="nc-title">ชื่อหลักสูตร</label><input id="nc-title" className={inputClass} value={title} onChange={e => setTitle(e.target.value)} maxLength={160} required autoFocus /></div>
        <div><label className={labelClass} htmlFor="nc-desc">คำอธิบาย</label><textarea id="nc-desc" className={inputClass} rows={3} value={description} onChange={e => setDescription(e.target.value)} maxLength={4000} placeholder="หลักสูตรนี้สำหรับใคร เรียนแล้วทำอะไรได้" /></div>
        {isAdmin && (
          <div><label className={labelClass} htmlFor="nc-owner">เจ้าของหลักสูตร</label>
            <select id="nc-owner" className={inputClass} value={companyId} onChange={e => setCompanyId(e.target.value)}>
              <option value={CENTRAL}>หลักสูตรกลาง (ทุกบริษัทเรียนได้)</option>
              {companies.map(c => <option key={c.company_id} value={c.company_id}>เฉพาะ {c.company_name}</option>)}
            </select>
          </div>
        )}
        <p className="text-xs text-gray-500">หลักสูตรใหม่เป็นร่าง ผู้เรียนยังไม่เห็นจนกว่าจะกดเผยแพร่</p>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className={ghostButtonClass}>ยกเลิก</button><button type="submit" disabled={busy || !title.trim()} className={`${buttonClass} text-white`} style={{ background: VIZ.primary }}>{busy ? 'กำลังสร้าง…' : 'สร้างและไปเพิ่มบทเรียน'}</button></div>
      </form>
    </div>
  );
}
