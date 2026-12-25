'use client';
export const dynamic = 'force-dynamic';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, ChevronDown, ChevronUp, CircleCheck, Download, RefreshCw, X } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { ENROLLMENT_STATUS_LABEL, IDENTITY_LABEL, LEARNER_KIND_LABEL, LESSON_TYPE_LABEL } from '@/lib/learn/constants';
import type { EnrollmentStatus, ResultDetail, ResultRow, ResultsPayload } from '@/lib/learn/types';
import { Badge, ErrorNote, Loading, ToastView, VIZ, buttonClass, cardClass, errorText, getJson, ghostButtonClass, inputClass, postJson, spentLabel, thaiDate, thaiDateTime, useToast } from '../../../_components/ui';

type StatusFilter = 'all' | EnrollmentStatus | 'expired';
type SortKey = 'learner_name' | 'company_id' | 'course_title' | 'status' | 'best_percent' | 'lessons' | 'attempts' | 'started_at' | 'completed_at';
const PAGE = 30;
const STATUS_COLOR: Record<EnrollmentStatus | 'expired', string> = { in_progress: VIZ.primary, passed: VIZ.positive, failed: VIZ.accent, expired: VIZ.secondary };
const shownStatus = (row: ResultRow): EnrollmentStatus | 'expired' => (row.expired ? 'expired' : row.status);
const statusLabel = (row: ResultRow) => (row.expired ? 'ผลหมดอายุ' : ENROLLMENT_STATUS_LABEL[row.status]);

export default function ResultsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [data, setData] = useState<ResultsPayload | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [course, setCourse] = useState('');
  const [company, setCompany] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: 'started_at', asc: false });
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const { toast, setToast } = useToast();

  const load = useCallback(() => {
    getJson<{ data: ResultsPayload }>(`/api/learn/manage/results${course ? `?course=${course}` : ''}`).then(r => { setData(r.data); setError(''); })
      .catch((e: unknown) => setError(errorText(e, 'โหลดผลการเรียนไม่สำเร็จ')))
      .finally(() => setLoading(false));
  }, [course]);
  useEffect(() => { const t = setTimeout(load, 0); return () => clearTimeout(t); }, [load]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (data?.rows || []).filter(row =>
      (!company || row.company_id === company) && (status === 'all' || shownStatus(row) === status)
      && (!q || `${row.learner_name} ${row.department} ${row.org_name} ${row.course_title}`.toLowerCase().includes(q)));
    const value = (row: ResultRow): string | number => {
      if (sort.key === 'lessons') return row.lessons_total ? row.lessons_done / row.lessons_total : 0;
      if (sort.key === 'best_percent') return row.best_percent ?? -1;
      if (sort.key === 'status') return statusLabel(row);
      return row[sort.key] ?? '';
    };
    return [...list].sort((a, b) => { const x = value(a); const y = value(b); const order = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'th'); return sort.asc ? order : -order; });
  }, [data, company, status, search, sort]);
  const totals = useMemo(() => {
    const count = (key: EnrollmentStatus | 'expired') => rows.filter(row => shownStatus(row) === key).length;
    const passed = rows.filter(row => row.status === 'passed').length;
    return { all: rows.length, passed, in_progress: count('in_progress'), failed: count('failed'), expired: count('expired'), rate: rows.length ? Math.round((passed * 100) / rows.length) : 0 };
  }, [rows]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const current = Math.min(page, pages - 1);
  const shown = rows.slice(current * PAGE, current * PAGE + PAGE);

  async function exportExcel() {
    try {
      const ExcelJS = (await import('exceljs')).default;
      const book = new ExcelJS.Workbook(); book.creator = 'EA SHE Tools · E-Learning';
      const sheet = book.addWorksheet('ผลการเรียน');
      sheet.columns = [
        { header: 'ผู้เรียน', width: 28 }, { header: 'ตำแหน่ง/แผนก', width: 22 }, { header: 'ต้นสังกัด', width: 22 }, { header: 'บริษัท', width: 10 }, { header: 'กลุ่ม', width: 20 },
        { header: 'ยืนยันตัวด้วย', width: 18 }, { header: 'หลักสูตร', width: 40 }, { header: 'รุ่น', width: 6 }, { header: 'สถานะ', width: 14 }, { header: 'คะแนนสูงสุด (%)', width: 16 },
        { header: 'บทที่เรียนจบ', width: 13 }, { header: 'บททั้งหมด', width: 11 }, { header: 'สอบ (ครั้ง)', width: 11 }, { header: 'เริ่มเรียน', width: 18 }, { header: 'ผ่านเมื่อ', width: 18 }, { header: 'ผลใช้ได้ถึง', width: 14 },
      ];
      for (const row of rows) sheet.addRow([
        row.learner_name, row.department, row.org_name, row.company_id.toUpperCase(), LEARNER_KIND_LABEL[row.learner_kind], IDENTITY_LABEL[row.identity_method],
        row.course_title, row.course_version, statusLabel(row), row.best_percent, row.lessons_done, row.lessons_total, row.attempts,
        thaiDateTime(row.started_at), row.status === 'passed' ? thaiDateTime(row.completed_at) : '', row.expires_at ? thaiDate(row.expires_at) : '',
      ]);
      sheet.getRow(1).font = { name: 'Tahoma', bold: true, color: { argb: 'FFFFFFFF' } };
      sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4E79A7' } };
      sheet.views = [{ state: 'frozen', ySplit: 1 }];
      const buffer = await book.xlsx.writeBuffer();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      link.download = `elearning-results-${new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10)}.xlsx`;
      link.click(); URL.revokeObjectURL(link.href);
    } catch { setToast({ type: 'error', msg: 'สร้างไฟล์ Excel ไม่สำเร็จ' }); }
  }

  const header = (key: SortKey, label: string, align = 'text-left') => (
    <th scope="col" className={`px-3 py-2 font-medium whitespace-nowrap ${align}`} aria-sort={sort.key === key ? (sort.asc ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => { setSort(now => ({ key, asc: now.key === key ? !now.asc : ['learner_name', 'course_title', 'company_id'].includes(key) })); setPage(0); }} className="inline-flex items-center gap-1 hover:text-gray-900">
        {label}{sort.key === key && (sort.asc ? <ChevronUp size={14} /> : <ChevronDown size={14} />)}
      </button>
    </th>
  );
  const kpi = (label: string, value: string, color: string, note = '') => (
    <div className={`${cardClass} !p-4`} style={{ borderLeft: `4px solid ${color}` }}>
      <p className="text-xs text-gray-500">{label}</p>
      <p className="text-2xl font-semibold tabular-nums" style={{ color }}>{value}</p>
      {note && <p className="text-xs text-gray-500">{note}</p>}
    </div>
  );

  if (error && !data) return <ErrorNote message={error} />;
  if (!data) return <Loading />;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2"><BarChart3 size={24} style={{ color: VIZ.primary }} />ผลการเรียน</h1>
          <p className="text-sm text-gray-500">{isAdmin ? 'ผลของทุกหลักสูตรและทุกบริษัท' : 'ผลของหลักสูตรที่บริษัทคุณเป็นเจ้าของ · ผลของหลักสูตรกลางดูได้เฉพาะส่วนกลาง'} · หนึ่งแถวคือผู้เรียนหนึ่งคนในหนึ่งหลักสูตร (รอบล่าสุด)</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => { setLoading(true); load(); }} className={ghostButtonClass}><RefreshCw size={16} className={loading ? 'animate-spin' : ''} />รีเฟรช</button>
          <button type="button" onClick={() => void exportExcel()} disabled={!rows.length} className={ghostButtonClass}><Download size={16} />Excel</button>
        </div>
      </div>
      {error && <ErrorNote message={error} />}
      {data.truncated && <ErrorNote message="ผลการเรียนมีมากกว่าที่แสดงได้ในครั้งเดียว ตัวเลขด้านล่างนับจาก 2,000 รายการล่าสุด เลือกหลักสูตรเพื่อดูให้ครบ" />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {kpi('ผู้เรียน', totals.all.toLocaleString('th-TH'), VIZ.primary, 'ตามตัวกรองที่เลือก')}
        {kpi('ผ่าน', totals.passed.toLocaleString('th-TH'), VIZ.positive, totals.all ? `${totals.rate}% ของผู้เรียน` : '')}
        {kpi('กำลังเรียน', totals.in_progress.toLocaleString('th-TH'), VIZ.primary)}
        {kpi('ไม่ผ่าน', totals.failed.toLocaleString('th-TH'), VIZ.accent, 'ใช้สิทธิ์สอบครบ')}
        {kpi('ผลหมดอายุ', totals.expired.toLocaleString('th-TH'), VIZ.secondary, 'ต้องเรียนใหม่')}
      </div>

      <div className={`${cardClass} !p-0 overflow-hidden`}>
        <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 p-4">
          <input className={`${inputClass} !w-56`} placeholder="ค้นหาชื่อ แผนก หรือหลักสูตร" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} aria-label="ค้นหา" />
          <CoursePicker courses={data.courses} value={course} onChange={next => { setCourse(next); setPage(0); setLoading(true); }} />
          {data.companies.length > 1 && (
            <select className={`${inputClass} !w-36`} value={company} onChange={e => { setCompany(e.target.value); setPage(0); }} aria-label="บริษัท">
              <option value="">ทุกบริษัท</option>{data.companies.map(id => <option key={id} value={id}>{id.toUpperCase()}</option>)}
            </select>
          )}
          <select className={`${inputClass} !w-40`} value={status} onChange={e => { setStatus(e.target.value as StatusFilter); setPage(0); }} aria-label="สถานะ">
            <option value="all">ทุกสถานะ</option><option value="in_progress">กำลังเรียน</option><option value="passed">ผ่าน</option><option value="failed">ไม่ผ่าน</option><option value="expired">ผลหมดอายุ</option>
          </select>
          <span className="ml-auto text-sm text-gray-500">{rows.length.toLocaleString('th-TH')} รายการ</span>
        </div>
        {rows.length === 0 ? <p className="py-14 text-center text-sm text-gray-500">{data.rows.length ? 'ไม่มีผลการเรียนตามตัวกรองนี้' : 'ยังไม่มีผู้เริ่มเรียน'}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  {header('learner_name', 'ผู้เรียน')}{header('company_id', 'บริษัท')}{header('course_title', 'หลักสูตร')}{header('status', 'สถานะ')}
                  {header('best_percent', 'คะแนนสูงสุด', 'text-right')}{header('lessons', 'บทที่จบ', 'text-right')}{header('attempts', 'สอบ', 'text-right')}{header('started_at', 'เริ่มเรียน')}{header('completed_at', 'ผ่านเมื่อ')}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {shown.map(row => (
                  <tr key={row.enrollment_id} className="cursor-pointer hover:bg-gray-50" onClick={() => setOpen(row.enrollment_id)}>
                    <td className="px-3 py-3"><button type="button" className="text-left font-medium hover:underline" style={{ color: VIZ.primary }} onClick={event => { event.stopPropagation(); setOpen(row.enrollment_id); }}>{row.learner_name}</button><span className="block text-xs text-gray-500">{[row.department, row.org_name].filter(Boolean).join(' · ') || LEARNER_KIND_LABEL[row.learner_kind]}</span></td>
                    <td className="px-3 py-3 whitespace-nowrap">{row.company_id.toUpperCase()}</td>
                    <td className="px-3 py-3">{row.course_title}{row.course_central && <span className="block text-xs text-gray-500">หลักสูตรกลาง</span>}</td>
                    <td className="px-3 py-3"><Badge color={STATUS_COLOR[shownStatus(row)]}>{statusLabel(row)}</Badge></td>
                    <td className="px-3 py-3 text-right tabular-nums">{row.best_percent == null ? '–' : `${row.best_percent}%`}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{row.lessons_done}/{row.lessons_total}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{row.attempts || '–'}</td>
                    <td className="px-3 py-3 whitespace-nowrap text-gray-600">{thaiDate(row.started_at)}</td>
                    <td className="px-3 py-3 whitespace-nowrap text-gray-600">{row.status === 'passed' ? thaiDate(row.completed_at) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-end gap-2 border-t border-gray-100 p-3 text-sm">
            <button type="button" className={ghostButtonClass} disabled={current === 0} onClick={() => setPage(current - 1)}>ก่อนหน้า</button>
            <span className="text-gray-600">หน้า {current + 1} จาก {pages}</span>
            <button type="button" className={ghostButtonClass} disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>ถัดไป</button>
          </div>
        )}
      </div>
      {open && <DetailDrawer key={open} enrollmentId={open} onClose={() => setOpen(null)} onChanged={load} notify={setToast} />}
      <ToastView toast={toast} />
    </div>
  );
}

/** Course filter with a search box: the list can be longer than a plain dropdown handles well. */
function CoursePicker({ courses, value, onChange }: { courses: ResultsPayload['courses']; value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => { if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);
  const filtered = useMemo(() => { const q = term.trim().toLowerCase(); return courses.filter(course => !q || course.title.toLowerCase().includes(q)); }, [courses, term]);
  const selected = courses.find(course => course.id === value);
  const pick = (id: string) => { onChange(id); setOpen(false); setTerm(''); };
  return (
    <div ref={ref} className="relative w-64">
      <button type="button" onClick={() => setOpen(now => !now)} aria-haspopup="listbox" aria-expanded={open} className={`${inputClass} flex items-center justify-between gap-2 text-left`}>
        <span className="truncate">{selected ? selected.title : 'ทุกหลักสูตร'}</span><ChevronDown size={16} className="shrink-0 text-gray-400" />
      </button>
      {open && (
        <div className="absolute z-30 mt-1 w-80 max-w-[90vw] rounded-xl border border-gray-200 bg-white p-2 shadow-lg">
          <input className={inputClass} placeholder="ค้นหาหลักสูตร" value={term} onChange={e => setTerm(e.target.value)} autoFocus aria-label="ค้นหาหลักสูตร" />
          <ul role="listbox" className="mt-2 max-h-72 overflow-auto text-sm">
            <li><button type="button" role="option" aria-selected={!value} onClick={() => pick('')} className="w-full rounded-lg px-3 py-2 text-left hover:bg-gray-50">ทุกหลักสูตร</button></li>
            {filtered.map(course => <li key={course.id}><button type="button" role="option" aria-selected={course.id === value} onClick={() => pick(course.id)} className="w-full rounded-lg px-3 py-2 text-left hover:bg-gray-50" style={course.id === value ? { color: VIZ.primary, fontWeight: 500 } : undefined}>{course.title}{course.central && <span className="ml-2 text-xs text-gray-400">หลักสูตรกลาง</span>}</button></li>)}
            {filtered.length === 0 && <li className="px-3 py-2 text-gray-400">ไม่พบหลักสูตร</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

function DetailDrawer({ enrollmentId, onClose, onChanged, notify }: { enrollmentId: string; onClose: () => void; onChanged: () => void; notify: (toast: { type: 'success' | 'error'; msg: string }) => void }) {
  const [detail, setDetail] = useState<ResultDetail | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    getJson<{ data: ResultDetail }>(`/api/learn/manage/results/${enrollmentId}`).then(r => { if (!cancelled) setDetail(r.data); })
      .catch((e: unknown) => { if (!cancelled) setError(errorText(e, 'โหลดรายละเอียดไม่สำเร็จ')); });
    return () => { cancelled = true; };
  }, [enrollmentId]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // A course has one quiz lesson; once a sitting was handed in and the lesson is still open, it was sat and not passed.
  const quizTried = (detail?.attempt_list || []).some(attempt => attempt.submitted_at);

  async function grant() {
    if (busy) return;
    setBusy(true);
    try {
      const reply = await postJson<{ data: ResultDetail }>(`/api/learn/manage/results/${enrollmentId}`, { action: 'grant-attempts', count: 1 });
      setDetail(reply.data); onChanged(); notify({ type: 'success', msg: 'เพิ่มสิทธิ์สอบ 1 ครั้งแล้ว' });
    } catch (e) { notify({ type: 'error', msg: errorText(e, 'เพิ่มสิทธิ์สอบไม่สำเร็จ') }); }
    finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/40" role="dialog" aria-modal="true" aria-label="รายละเอียดผลการเรียน" onClick={onClose}>
      <aside className="h-full w-full max-w-xl overflow-y-auto bg-white px-6 pb-6 shadow-xl" onClick={event => event.stopPropagation()}>
        <div className="sticky top-0 z-10 -mx-6 mb-4 flex items-start justify-between gap-3 border-b border-gray-100 bg-white px-6 pb-3 pt-6">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold break-words">{detail?.learner_name || 'รายละเอียดผลการเรียน'}</h2>
            {detail && <p className="text-sm text-gray-500 break-words">{detail.course_title} · รุ่น {detail.course_version}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="ปิด" className="rounded-lg p-1 text-gray-400 hover:bg-gray-100"><X size={22} /></button>
        </div>
        {error && <ErrorNote message={error} />}
        {!detail && !error && <Loading />}
        {detail && (
          <div className="space-y-6 text-sm">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
              <div><dt className="text-xs text-gray-500">สถานะ</dt><dd className="mt-0.5"><Badge color={STATUS_COLOR[shownStatus(detail)]}>{statusLabel(detail)}</Badge></dd></div>
              <div><dt className="text-xs text-gray-500">คะแนนสูงสุด</dt><dd className="font-medium">{detail.best_percent == null ? '–' : `${detail.best_percent}%`}</dd></div>
              <div><dt className="text-xs text-gray-500">บริษัท · กลุ่ม</dt><dd>{detail.company_id.toUpperCase()} · {LEARNER_KIND_LABEL[detail.learner_kind]}</dd></div>
              <div><dt className="text-xs text-gray-500">ยืนยันตัวด้วย</dt><dd>{IDENTITY_LABEL[detail.identity_method]}{detail.username ? ` (${detail.username})` : ''}</dd></div>
              <div><dt className="text-xs text-gray-500">เริ่มเรียน</dt><dd>{thaiDateTime(detail.started_at)}</dd></div>
              <div><dt className="text-xs text-gray-500">{detail.status === 'passed' ? 'ผ่านเมื่อ' : 'สิ้นสุด'}</dt><dd>{thaiDateTime(detail.completed_at)}{detail.expires_at ? ` · ใช้ได้ถึง ${thaiDate(detail.expires_at)}` : ''}</dd></div>
            </dl>

            <section>
              <h3 className="mb-2 font-semibold">บทเรียน ({detail.lessons_done}/{detail.lessons_total} บทบังคับ)</h3>
              <ul className="divide-y divide-gray-100 rounded-lg border border-gray-100">
                {detail.lessons.map((lesson, index) => (
                  <li key={lesson.id} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="min-w-0"><span className="block break-words">{index + 1}. {lesson.title}</span><span className="text-xs text-gray-500">{LESSON_TYPE_LABEL[lesson.type]}{lesson.required ? '' : ' · ไม่บังคับ'}{lesson.seconds_spent ? ` · ใช้เวลา ${spentLabel(lesson.seconds_spent)}` : ''}</span></span>
                    <span className="shrink-0 text-xs" style={{ color: lesson.status === 'completed' ? VIZ.positive : lesson.type === 'quiz' && quizTried ? VIZ.accent : lesson.status === 'in_progress' ? VIZ.primary : VIZ.neutral }}>
                      {lesson.status === 'completed' ? <span className="inline-flex items-center gap-1"><CircleCheck size={14} />{thaiDate(lesson.completed_at)}</span> : lesson.type === 'quiz' && quizTried ? 'สอบแล้ว ยังไม่ผ่าน' : lesson.status === 'in_progress' ? 'กำลังเรียน' : 'ยังไม่เริ่ม'}
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">การสอบ ({detail.attempt_list.length}{detail.attempts_allowed == null ? '' : ` จาก ${detail.attempts_allowed}`} ครั้ง)</h3>
                {detail.can_grant && <button type="button" onClick={() => void grant()} disabled={busy} className={`${buttonClass} !py-1.5 text-white`} style={{ background: VIZ.primary }}>{busy ? 'กำลังบันทึก…' : 'เพิ่มสิทธิ์สอบ 1 ครั้ง'}</button>}
              </div>
              {detail.attempt_list.length === 0 && <p className="text-gray-500">ยังไม่เคยสอบ</p>}
              <ul className="space-y-2">
                {detail.attempt_list.map(attempt => (
                  <li key={attempt.attempt_no} className="rounded-lg border border-gray-100">
                    <button type="button" className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left" onClick={() => setExpanded(now => (now === attempt.attempt_no ? null : attempt.attempt_no))} aria-expanded={expanded === attempt.attempt_no} disabled={!attempt.detail}>
                      <span>ครั้งที่ {attempt.attempt_no} · {attempt.submitted_at ? thaiDateTime(attempt.submitted_at) : 'ยังไม่ส่งคำตอบ'}</span>
                      {attempt.submitted_at && <span className="inline-flex items-center gap-2"><span className="font-medium tabular-nums">{attempt.percent}% ({attempt.score}/{attempt.max_score})</span><Badge color={attempt.passed ? VIZ.positive : VIZ.accent}>{attempt.passed ? 'ผ่าน' : 'ไม่ผ่าน'}</Badge>{expanded === attempt.attempt_no ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</span>}
                    </button>
                    {expanded === attempt.attempt_no && attempt.detail && (
                      <ol className="space-y-2 border-t border-gray-100 px-3 py-3">
                        {attempt.detail.map((item, index) => (
                          <li key={item.question_id}>
                            <p className="font-medium whitespace-pre-line" style={{ color: item.correct ? VIZ.text : VIZ.accent }}>{index + 1}. {item.prompt} <span className="font-normal text-xs">({item.earned}/{item.points})</span></p>
                            <ul className="mt-1 space-y-0.5 pl-4 text-xs">
                              {item.options.map(option => <li key={option.id} style={{ color: option.is_correct ? VIZ.positive : VIZ.lightText }}>{option.selected ? '● ' : '○ '}{option.label}{option.is_correct ? ' (คำตอบที่ถูก)' : ''}{option.selected && !option.is_correct ? ' ← ที่เลือก' : ''}</li>)}
                            </ul>
                          </li>
                        ))}
                      </ol>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}
      </aside>
    </div>
  );
}
