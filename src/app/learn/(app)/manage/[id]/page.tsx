'use client';
export const dynamic = 'force-dynamic';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Image as ImageIcon, Trash2 } from 'lucide-react';
import { AUDIENCE_LABEL, CENTRAL, COURSE_STATUS_LABEL, REVEAL_LABEL, UPLOAD_RULES } from '@/lib/learn/constants';
import type { CourseStatus, LearnAudience, ManageCourseDetail, RevealMode } from '@/lib/learn/types';
import { Badge, ErrorNote, Loading, ToastView, VIZ, buttonClass, cardClass, errorText, getJson, ghostButtonClass, inputClass, labelClass, postJson, thaiDateTime, useToast, type Toast } from '../../../_components/ui';
import LessonsTab from './LessonsTab';
import PreviewTab from './PreviewTab';
import QuestionsTab from './QuestionsTab';
import { uploadCourseFile } from './upload';

export type EditorProps = {
  detail: ManageCourseDetail;
  /** Signed URLs of uploaded objects by path, including files uploaded since the course was loaded. */
  files: Record<string, string>;
  addFile: (path: string, url: string) => void;
  /** Lessons and questions change only while the course is a draft. */
  editable: boolean;
  busy: boolean;
  /** Sends one change; the course on screen is replaced by what the server returns. true = saved. */
  act: (body: Record<string, unknown>, done?: string) => Promise<boolean>;
  notify: (toast: Toast) => void;
};

type Tab = 'settings' | 'lessons' | 'questions' | 'preview';
const STATUS_COLOR: Record<CourseStatus, string> = { draft: VIZ.secondary, published: VIZ.positive, archived: VIZ.neutral };
const AUDIENCES: LearnAudience[] = ['account', 'employee', 'external'];

export default function CourseEditorPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [detail, setDetail] = useState<ManageCourseDetail | null>(null);
  const [extraFiles, setExtraFiles] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('lessons');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<'unpublish' | 'delete' | 'archive' | null>(null);
  const { toast, setToast } = useToast();
  const endpoint = `/api/learn/manage/courses/${id}`;

  const load = useCallback(() => {
    getJson<{ data: ManageCourseDetail }>(endpoint).then(r => { setDetail(r.data); setError(''); })
      .catch((e: unknown) => setError(errorText(e, 'โหลดหลักสูตรไม่สำเร็จ')));
  }, [endpoint]);
  useEffect(() => { const t = setTimeout(load, 0); return () => clearTimeout(t); }, [load]);

  const act = useCallback(async (body: Record<string, unknown>, done?: string) => {
    setBusy(true);
    try {
      const reply = await postJson<{ data: ManageCourseDetail }>(endpoint, body);
      setDetail(reply.data);
      if (done) setToast({ type: 'success', msg: done });
      return true;
    } catch (e) { setToast({ type: 'error', msg: errorText(e, 'บันทึกไม่สำเร็จ') }); return false; }
    finally { setBusy(false); }
  }, [endpoint, setToast]);
  const addFile = useCallback((path: string, url: string) => setExtraFiles(current => ({ ...current, [path]: url })), []);

  if (error && !detail) return <div className="space-y-4"><Link href="/learn/manage" className="inline-flex items-center gap-1 text-sm text-gray-500"><ArrowLeft size={14} />จัดการหลักสูตร</Link><ErrorNote message={error} /></div>;
  if (!detail) return <Loading />;
  const { course } = detail;
  const editable = course.status === 'draft';
  const props: EditorProps = { detail, files: { ...detail.files, ...extraFiles }, addFile, editable, busy, act, notify: setToast };

  async function remove() {
    setBusy(true);
    try { await postJson(endpoint, { action: 'delete' }); router.push('/learn/manage'); }
    catch (e) { setToast({ type: 'error', msg: errorText(e, 'ลบหลักสูตรไม่สำเร็จ') }); setBusy(false); setConfirm(null); }
  }
  const tabs: { key: Tab; label: string }[] = [
    { key: 'lessons', label: `บทเรียน (${detail.lessons.length})` },
    { key: 'questions', label: `คลังข้อสอบ (${detail.questions.length})` },
    { key: 'settings', label: 'ตั้งค่าหลักสูตร' },
    { key: 'preview', label: 'ดูตัวอย่าง' },
  ];

  return (
    <div className="space-y-5">
      <Link href="/learn/manage" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"><ArrowLeft size={14} />จัดการหลักสูตร</Link>
      <section className={cardClass}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold leading-snug break-words">{course.title}</h1>
              <Badge color={STATUS_COLOR[course.status]}>{COURSE_STATUS_LABEL[course.status]}</Badge>
            </div>
            <p className="mt-1 text-sm text-gray-500">
              {course.company_id === CENTRAL ? 'หลักสูตรกลาง' : `หลักสูตรของ ${course.company_id.toUpperCase()}`}
              {course.version ? ` · รุ่น ${course.version}${course.published_at ? ` เผยแพร่ ${thaiDateTime(course.published_at)}` : ''}` : ' · ยังไม่เคยเผยแพร่'}
              {` · มีผู้เรียน ${detail.enrollments} คน`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {course.status === 'draft' && <button type="button" disabled={busy} onClick={() => void act({ action: 'publish' }, 'เผยแพร่แล้ว ผู้เรียนเห็นหลักสูตรนี้ได้')} className={`${buttonClass} text-white`} style={{ background: VIZ.positive }}>เผยแพร่</button>}
            {course.status === 'published' && <button type="button" disabled={busy} onClick={() => setConfirm('unpublish')} className={ghostButtonClass}>ถอนเผยแพร่เพื่อแก้ไข</button>}
            {course.status === 'archived' && <button type="button" disabled={busy} onClick={() => void act({ action: 'restore' }, 'นำกลับมาเป็นร่างแล้ว')} className={ghostButtonClass}>นำกลับมาเป็นร่าง</button>}
            {course.status !== 'archived' && <button type="button" disabled={busy} onClick={() => setConfirm('archive')} className={ghostButtonClass}>เก็บเข้าคลัง</button>}
            {course.status === 'draft' && detail.enrollments === 0 && <button type="button" disabled={busy} onClick={() => setConfirm('delete')} className={ghostButtonClass} style={{ color: VIZ.accent }}><Trash2 size={16} />ลบ</button>}
          </div>
        </div>
        {confirm && (
          <div className="mt-4 rounded-lg border px-4 py-3" style={{ borderColor: `${VIZ.secondary}88`, background: `${VIZ.secondary}12` }}>
            <p className="text-sm font-medium">
              {confirm === 'unpublish' && 'ถอนเผยแพร่แล้วผู้เรียนจะเรียนต่อไม่ได้จนกว่าจะเผยแพร่ใหม่ ผลของคนที่ผ่านแล้วไม่เปลี่ยน'}
              {confirm === 'archive' && 'เก็บเข้าคลังแล้วหลักสูตรจะหายจากรายการของผู้เรียน ผลการเรียนเดิมยังดูได้ และนำกลับมาได้ภายหลัง'}
              {confirm === 'delete' && 'ลบหลักสูตรนี้พร้อมบทเรียน ข้อสอบ และไฟล์ทั้งหมด กู้คืนไม่ได้'}
            </p>
            <div className="mt-3 flex gap-2">
              <button type="button" disabled={busy} className={`${buttonClass} text-white`} style={{ background: confirm === 'delete' ? VIZ.accent : VIZ.primary }}
                onClick={() => { if (confirm === 'delete') void remove(); else void act({ action: confirm }, confirm === 'unpublish' ? 'ถอนเผยแพร่แล้ว แก้ไขบทเรียนและข้อสอบได้' : 'เก็บเข้าคลังแล้ว').then(() => setConfirm(null)); }}>
                {confirm === 'unpublish' ? 'ถอนเผยแพร่' : confirm === 'archive' ? 'เก็บเข้าคลัง' : 'ลบหลักสูตร'}
              </button>
              <button type="button" disabled={busy} className={ghostButtonClass} onClick={() => setConfirm(null)}>ยกเลิก</button>
            </div>
          </div>
        )}
        {course.status === 'published' && <p className="mt-4 rounded-lg px-4 py-2.5 text-sm" style={{ background: `${VIZ.primary}0F`, color: VIZ.primary }}>หลักสูตรเผยแพร่อยู่ บทเรียนและข้อสอบจึงล็อกไว้ให้ตรงกับที่ผู้เรียนกำลังเรียน การตั้งค่าหลักสูตรยังแก้ได้</p>}
      </section>

      <div className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-gray-200" role="tablist">
        {tabs.map(item => <button key={item.key} type="button" role="tab" aria-selected={tab === item.key} onClick={() => setTab(item.key)} className="whitespace-nowrap px-4 py-2.5 text-sm font-medium border-b-2" style={tab === item.key ? { borderColor: VIZ.primary, color: VIZ.primary } : { borderColor: 'transparent', color: VIZ.lightText }}>{item.label}</button>)}
      </div>
      {tab === 'lessons' && <LessonsTab {...props} />}
      {tab === 'questions' && <QuestionsTab {...props} />}
      {tab === 'settings' && <SettingsTab key={course.updated_at} {...props} courseId={id} />}
      {tab === 'preview' && <PreviewTab {...props} />}
      <ToastView toast={toast} />
    </div>
  );
}

function SettingsTab({ detail, files, addFile, busy, act, notify, courseId }: EditorProps & { courseId: string }) {
  const { course } = detail;
  const locked = course.status === 'archived';
  const [title, setTitle] = useState(course.title);
  const [description, setDescription] = useState(course.description);
  const [audience, setAudience] = useState<LearnAudience[]>(course.audience);
  const [passPercent, setPassPercent] = useState(String(course.pass_percent));
  const [maxAttempts, setMaxAttempts] = useState(course.max_attempts == null ? '' : String(course.max_attempts));
  const [drawCount, setDrawCount] = useState(course.draw_count == null ? '' : String(course.draw_count));
  const [validMonths, setValidMonths] = useState(course.valid_months == null ? '' : String(course.valid_months));
  const [shuffle, setShuffle] = useState(course.shuffle_options);
  const [reveal, setReveal] = useState<RevealMode>(course.reveal);
  const [sequential, setSequential] = useState(course.sequential);
  const [cover, setCover] = useState(course.cover_path);
  const [uploading, setUploading] = useState(false);
  const usable = detail.questions.filter(question => question.is_active).length;

  async function pickCover(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try { const uploaded = await uploadCourseFile(courseId, 'image', file); addFile(uploaded.path, uploaded.url); setCover(uploaded.path); }
    catch (e) { notify({ type: 'error', msg: e instanceof Error ? e.message : 'อัปโหลดรูปไม่สำเร็จ' }); }
    finally { setUploading(false); }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    void act({ action: 'update', course: {
      title, description, audience, pass_percent: passPercent, max_attempts: maxAttempts || null, draw_count: drawCount || null,
      valid_months: validMonths || null, shuffle_options: shuffle, reveal, sequential, cover_path: cover,
    } }, 'บันทึกการตั้งค่าแล้ว');
  }
  const number = (id: string, label: string, value: string, set: (next: string) => void, hint: string, min: number, max: number, placeholder = '') => (
    <div><label className={labelClass} htmlFor={id}>{label}</label><input id={id} type="number" inputMode="numeric" min={min} max={max} className={inputClass} value={value} onChange={e => set(e.target.value)} placeholder={placeholder} disabled={locked} /><p className="mt-1 text-xs text-gray-500">{hint}</p></div>
  );

  return (
    <form onSubmit={submit} className="grid gap-5 lg:grid-cols-2">
      <section className={`${cardClass} space-y-4`}>
        <h2 className="font-semibold">ข้อมูลหลักสูตร</h2>
        <div><label className={labelClass} htmlFor="cs-title">ชื่อหลักสูตร</label><input id="cs-title" className={inputClass} value={title} onChange={e => setTitle(e.target.value)} maxLength={160} required disabled={locked} /></div>
        <div><label className={labelClass} htmlFor="cs-desc">คำอธิบาย</label><textarea id="cs-desc" className={inputClass} rows={5} value={description} onChange={e => setDescription(e.target.value)} maxLength={4000} disabled={locked} /></div>
        <div>
          <span className={labelClass}>รูปปก</span>
          <div className="flex items-center gap-3">
            <div className="h-20 w-36 overflow-hidden rounded-lg border border-gray-200 flex items-center justify-center" style={{ background: VIZ.bg }}>
              {cover && files[cover]
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={files[cover]} alt="รูปปกหลักสูตร" className="h-full w-full object-cover" />
                : <ImageIcon size={24} className="text-gray-400" />}
            </div>
            <div className="space-y-1">
              <label className={`${ghostButtonClass} cursor-pointer ${locked || uploading ? 'pointer-events-none opacity-50' : ''}`}>{uploading ? 'กำลังอัปโหลด…' : cover ? 'เปลี่ยนรูป' : 'เลือกรูป'}<input type="file" accept={Object.keys(UPLOAD_RULES.image.types).join(',')} className="sr-only" onChange={e => { void pickCover(e.target.files?.[0]); e.target.value = ''; }} /></label>
              {cover && !locked && <button type="button" className="block text-xs text-gray-500 underline" onClick={() => setCover(null)}>ไม่ใช้รูปปก</button>}
              <p className="text-xs text-gray-500">{UPLOAD_RULES.image.label} · สัดส่วนแนวนอน</p>
            </div>
          </div>
        </div>
        <fieldset>
          <legend className={labelClass}>กลุ่มผู้เรียน</legend>
          <div className="space-y-1.5">
            {AUDIENCES.map(item => (
              <label key={item} className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[#4E79A7]" checked={audience.includes(item)} disabled={locked}
                onChange={() => setAudience(current => (current.includes(item) ? current.filter(value => value !== item) : [...current, item]))} />{AUDIENCE_LABEL[item]}</label>
            ))}
          </div>
          <p className="mt-1 text-xs text-gray-500">ตอนนี้เข้าเรียนได้เฉพาะผู้มีบัญชี ทางเข้าด้วย QR สำหรับพนักงานหน้างานและผู้รับเหมาจะเปิดในขั้นถัดไป</p>
        </fieldset>
      </section>

      <section className={`${cardClass} space-y-4`}>
        <h2 className="font-semibold">การเรียนและการสอบ</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {number('cs-pass', 'เกณฑ์ผ่าน (%)', passPercent, setPassPercent, 'คะแนนขั้นต่ำของแบบทดสอบ', 1, 100)}
          {number('cs-attempts', 'จำนวนครั้งที่สอบได้', maxAttempts, setMaxAttempts, 'เว้นว่าง = ไม่จำกัด', 1, 20, 'ไม่จำกัด')}
          {number('cs-draw', 'จำนวนข้อที่สุ่มต่อครั้ง', drawCount, setDrawCount, `เว้นว่าง = ใช้ทุกข้อ (คลังมี ${usable} ข้อที่เปิดใช้)`, 1, 200, 'ทุกข้อ')}
          {number('cs-valid', 'อายุของผลการเรียน (เดือน)', validMonths, setValidMonths, 'เว้นว่าง = ไม่หมดอายุ', 1, 120, 'ไม่หมดอายุ')}
        </div>
        <div><label className={labelClass} htmlFor="cs-reveal">หลังส่งคำตอบ ผู้เรียนเห็นอะไร</label>
          <select id="cs-reveal" className={inputClass} value={reveal} onChange={e => setReveal(e.target.value as RevealMode)} disabled={locked}>
            {(Object.keys(REVEAL_LABEL) as RevealMode[]).map(mode => <option key={mode} value={mode}>{REVEAL_LABEL[mode]}</option>)}
          </select>
        </div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#4E79A7]" checked={shuffle} onChange={e => setShuffle(e.target.checked)} disabled={locked} /><span>สลับลำดับตัวเลือกทุกครั้งที่สอบ</span></label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#4E79A7]" checked={sequential} onChange={e => setSequential(e.target.checked)} disabled={locked} /><span>เรียนตามลำดับ<span className="block text-xs text-gray-500">บทถัดไปเปิดเมื่อเรียนบทบังคับก่อนหน้าจบ</span></span></label>
      </section>

      <div className="lg:col-span-2 flex justify-end">
        <button type="submit" disabled={busy || locked || uploading || !audience.length} className={`${buttonClass} text-white`} style={{ background: VIZ.primary }}>{busy ? 'กำลังบันทึก…' : 'บันทึกการตั้งค่า'}</button>
      </div>
    </form>
  );
}
