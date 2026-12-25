'use client';

import { useState, type FormEvent } from 'react';
import { BookOpen, ChevronDown, ChevronUp, CirclePlay, FileText, Image as ImageIcon, ListChecks, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { LESSON_TYPE_LABEL, UPLOAD_RULES } from '@/lib/learn/constants';
import { formatDuration, parseDuration, youtubeId } from '@/lib/learn/media';
import type { LessonRow, LessonType, VideoProvider } from '@/lib/learn/types';
import RichText from '../../../_components/RichText';
import VideoPlayer from '../../../_components/VideoPlayer';
import { ProgressBar, VIZ, buttonClass, cardClass, ghostButtonClass, inputClass, labelClass } from '../../../_components/ui';
import type { EditorProps } from './page';
import { uploadCourseFile } from './upload';

const TYPE_ICON: Record<LessonType, typeof BookOpen> = { video: CirclePlay, reading: BookOpen, file: FileText, quiz: ListChecks };
const TYPES: LessonType[] = ['video', 'reading', 'file', 'quiz'];
type Draft = { id?: string; type: LessonType };

function lessonNote(lesson: LessonRow): string {
  if (lesson.type === 'video') return lesson.video_ref ? `${lesson.video_provider === 'youtube' ? 'YouTube' : 'ไฟล์อัปโหลด'}${lesson.duration_sec ? ` · ${formatDuration(lesson.duration_sec)}` : ' · ยังไม่ระบุความยาว'}` : 'ยังไม่มีวิดีโอ';
  if (lesson.type === 'reading') return lesson.body.trim() ? `${lesson.body.trim().length.toLocaleString('th-TH')} ตัวอักษร${lesson.min_seconds ? ` · อ่านขั้นต่ำ ${lesson.min_seconds} วินาที` : ''}` : 'ยังไม่มีเนื้อหา';
  if (lesson.type === 'file') return lesson.file_path ? lesson.file_name || 'PDF' : 'ยังไม่มีไฟล์';
  return 'ใช้ข้อสอบจากคลังข้อสอบ ตามการตั้งค่าหลักสูตร';
}

export default function LessonsTab(props: EditorProps) {
  const { detail, editable, busy, act } = props;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const hasQuiz = detail.lessons.some(lesson => lesson.type === 'quiz');
  const move = (index: number, by: number) => {
    const ids = detail.lessons.map(lesson => lesson.id);
    const [item] = ids.splice(index, 1); ids.splice(index + by, 0, item);
    void act({ action: 'lesson-order', ids });
  };
  return (
    <div className="space-y-4">
      <section className={`${cardClass} !p-0`}>
        {detail.lessons.length === 0 && <p className="px-6 py-10 text-center text-sm text-gray-500">ยังไม่มีบทเรียน เพิ่มบทแรกจากปุ่มด้านล่าง</p>}
        <ol className="divide-y divide-gray-100">
          {detail.lessons.map((lesson, index) => {
            const Icon = TYPE_ICON[lesson.type];
            return (
              <li key={lesson.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold" style={{ background: VIZ.bg, color: VIZ.lightText }}>{index + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium break-words">{lesson.title}{!lesson.required && <span className="ml-2 text-xs font-normal text-gray-500">ไม่บังคับ</span>}</span>
                  <span className="flex items-center gap-1.5 text-xs text-gray-500"><Icon size={13} />{LESSON_TYPE_LABEL[lesson.type]} · {lessonNote(lesson)}</span>
                </span>
                {removing === lesson.id ? (
                  <span className="flex items-center gap-2 text-sm">ลบบทนี้?
                    <button type="button" disabled={busy} className={`${buttonClass} !py-1.5 text-white`} style={{ background: VIZ.accent }} onClick={() => void act({ action: 'lesson-delete', lessonId: lesson.id }, 'ลบบทเรียนแล้ว').then(() => setRemoving(null))}>ลบ</button>
                    <button type="button" className={`${ghostButtonClass} !py-1.5`} onClick={() => setRemoving(null)}>ยกเลิก</button>
                  </span>
                ) : (
                  <span className="flex items-center gap-1">
                    <button type="button" disabled={!editable || busy || index === 0} onClick={() => move(index, -1)} aria-label={`เลื่อน ${lesson.title} ขึ้น`} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-30"><ChevronUp size={18} /></button>
                    <button type="button" disabled={!editable || busy || index === detail.lessons.length - 1} onClick={() => move(index, 1)} aria-label={`เลื่อน ${lesson.title} ลง`} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-30"><ChevronDown size={18} /></button>
                    <button type="button" onClick={() => setDraft({ id: lesson.id, type: lesson.type })} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label={`${editable ? 'แก้ไข' : 'เปิดดู'} ${lesson.title}`}><Pencil size={18} /></button>
                    <button type="button" disabled={!editable || busy} onClick={() => setRemoving(lesson.id)} className="rounded-lg p-2 hover:bg-gray-100 disabled:opacity-30" style={{ color: VIZ.accent }} aria-label={`ลบ ${lesson.title}`}><Trash2 size={18} /></button>
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      {editable && !draft && (
        <section className={cardClass}>
          <p className="mb-3 text-sm font-medium">เพิ่มบทเรียน</p>
          <div className="flex flex-wrap gap-2">
            {TYPES.map(type => {
              const Icon = TYPE_ICON[type]; const off = type === 'quiz' && hasQuiz;
              return <button key={type} type="button" disabled={off} title={off ? 'หลักสูตรหนึ่งมีแบบทดสอบได้หนึ่งบท' : undefined} onClick={() => setDraft({ type })} className={ghostButtonClass}><Plus size={16} /><Icon size={16} />{LESSON_TYPE_LABEL[type]}</button>;
            })}
          </div>
        </section>
      )}
      {draft && <LessonForm key={draft.id || `new-${draft.type}`} {...props} draft={draft} lesson={detail.lessons.find(lesson => lesson.id === draft.id) || null} onClose={() => setDraft(null)} />}
    </div>
  );
}

function LessonForm({ detail, files, addFile, editable, busy, act, notify, draft, lesson, onClose }: EditorProps & { draft: Draft; lesson: LessonRow | null; onClose: () => void }) {
  const courseId = detail.course.id;
  const type = draft.type;
  const [title, setTitle] = useState(lesson?.title || '');
  const [required, setRequired] = useState(lesson?.required ?? true);
  const [provider, setProvider] = useState<VideoProvider>(lesson?.video_provider || 'youtube');
  const [link, setLink] = useState(lesson?.video_provider === 'youtube' && lesson.video_ref ? `https://youtu.be/${lesson.video_ref}` : '');
  const [videoPath, setVideoPath] = useState(lesson?.video_provider === 'storage' ? lesson.video_ref : null);
  const [length, setLength] = useState(lesson?.duration_sec ? formatDuration(lesson.duration_sec) : '');
  const [body, setBody] = useState(lesson?.body || '');
  const [filePath, setFilePath] = useState(lesson?.file_path || null);
  const [fileName, setFileName] = useState(lesson?.file_name || '');
  const [minSeconds, setMinSeconds] = useState(String(lesson?.min_seconds ?? 0));
  const [progress, setProgress] = useState<number | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const videoId = youtubeId(link);
  const lengthSeconds = parseDuration(length);

  async function upload(kind: 'video' | 'file' | 'image', file: File | undefined) {
    if (!file) return;
    setProgress(0);
    try {
      const uploaded = await uploadCourseFile(courseId, kind, file, setProgress);
      addFile(uploaded.path, uploaded.url);
      if (kind === 'video') { setVideoPath(uploaded.path); setLength(''); }
      else if (kind === 'file') { setFilePath(uploaded.path); setFileName(file.name.slice(0, 200)); }
      else setBody(current => `${current}${current && !current.endsWith('\n') ? '\n' : ''}\n![${file.name.replace(/\.[^.]+$/, '').replace(/[\[\]]/g, '')}](img:${uploaded.path})\n`);
    } catch (e) { notify({ type: 'error', msg: e instanceof Error ? e.message : 'อัปโหลดไม่สำเร็จ' }); }
    finally { setProgress(null); }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (type === 'video' && length.trim() && lengthSeconds == null) { notify({ type: 'error', msg: 'ความยาววิดีโอใส่เป็น นาที:วินาที เช่น 12:30' }); return; }
    const saved = await act({ action: 'lesson-save', lesson: {
      id: lesson?.id, type, title, required,
      video_provider: provider, video_ref: provider === 'youtube' ? link : videoPath, duration_sec: lengthSeconds,
      body, file_path: filePath, file_name: fileName, min_seconds: minSeconds || 0,
    } }, lesson ? 'บันทึกบทเรียนแล้ว' : 'เพิ่มบทเรียนแล้ว');
    if (saved) onClose();
  }
  const picker = (kind: 'video' | 'file' | 'image', label: string) => (
    <label className={`${ghostButtonClass} cursor-pointer ${!editable || progress != null ? 'pointer-events-none opacity-50' : ''}`}>
      {kind === 'image' ? <ImageIcon size={16} /> : <Upload size={16} />}{label}
      <input type="file" accept={Object.keys(UPLOAD_RULES[kind].types).join(',')} className="sr-only" onChange={e => { void upload(kind, e.target.files?.[0]); e.target.value = ''; }} />
    </label>
  );

  return (
    <form onSubmit={submit} className={`${cardClass} space-y-4`} style={{ borderLeft: `4px solid ${VIZ.primary}` }}>
      <h2 className="font-semibold">{lesson ? (editable ? 'แก้ไขบท' : 'รายละเอียดบท') : 'เพิ่มบท'}: {LESSON_TYPE_LABEL[type]}</h2>
      <fieldset disabled={!editable} className="space-y-4">
        <div><label className={labelClass} htmlFor="lf-title">ชื่อบท</label><input id="lf-title" className={inputClass} value={title} onChange={e => setTitle(e.target.value)} maxLength={160} required autoFocus={!lesson} /></div>

        {type === 'video' && (
          <>
            <div className="flex rounded-lg overflow-hidden border border-gray-300 w-fit" role="group" aria-label="แหล่งวิดีโอ">
              {(['youtube', 'storage'] as VideoProvider[]).map(item => <button key={item} type="button" onClick={() => setProvider(item)} aria-pressed={provider === item} className="px-4 py-2 text-sm" style={provider === item ? { background: VIZ.primary, color: '#fff' } : { background: '#fff', color: VIZ.text }}>{item === 'youtube' ? 'ลิงก์ YouTube' : 'อัปโหลดไฟล์'}</button>)}
            </div>
            {provider === 'youtube' ? (
              <div><label className={labelClass} htmlFor="lf-link">ลิงก์ YouTube</label><input id="lf-link" className={inputClass} value={link} onChange={e => setLink(e.target.value)} placeholder="https://youtu.be/…" />
                <p className="mt-1 text-xs text-gray-500">{link && !videoId ? <span style={{ color: VIZ.accent }}>ลิงก์นี้ไม่ใช่ลิงก์วิดีโอ YouTube</span> : 'ตั้งวิดีโอเป็น Unlisted ได้ ใครมีลิงก์ก็ดูได้ จึงเหมาะกับเนื้อหาที่เปิดเผยได้'}</p></div>
            ) : (
              <div className="space-y-2">{picker('video', videoPath ? 'เปลี่ยนไฟล์วิดีโอ' : 'เลือกไฟล์วิดีโอ')}<p className="text-xs text-gray-500">{UPLOAD_RULES.video.label} · เหมาะกับคลิปสั้นที่เป็นข้อมูลภายใน</p></div>
            )}
            {((provider === 'youtube' && videoId) || (provider === 'storage' && videoPath && files[videoPath])) && (
              <div className="max-w-xl">
                <VideoPlayer provider={provider} src={provider === 'youtube' ? videoId! : files[videoPath!]} watchedTo={null} onDuration={seconds => setLength(formatDuration(seconds))} onBlocked={() => notify({ type: 'error', msg: 'เปิดตัวอย่างจาก YouTube ไม่ได้ เครือข่ายนี้อาจปิดกั้น YouTube' })} />
              </div>
            )}
            <div className="max-w-xs"><label className={labelClass} htmlFor="lf-length">ความยาววิดีโอ (นาที:วินาที)</label><input id="lf-length" className={inputClass} value={length} onChange={e => setLength(e.target.value)} placeholder="เช่น 12:30" inputMode="numeric" />
              <p className="mt-1 text-xs text-gray-500">ระบบอ่านความยาวจากวิดีโอให้เมื่อตัวอย่างโหลดเสร็จ (YouTube บางคลิปต้องกดเล่นก่อน) ผู้เรียนต้องดูถึง 90% ของความยาวนี้</p></div>
          </>
        )}

        {type === 'reading' && (
          <>
            <div>
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2"><label className="text-sm font-medium text-gray-700" htmlFor="lf-body">เนื้อหา</label>
                <span className="flex items-center gap-2">{picker('image', 'แทรกรูป')}<button type="button" className={ghostButtonClass} onClick={() => setShowPreview(value => !value)}>{showPreview ? 'กลับไปแก้ไข' : 'ดูตัวอย่าง'}</button></span></div>
              {showPreview
                ? <div className="rounded-lg border border-gray-200 bg-white px-5 py-3 min-h-40"><RichText body={body} images={files} /></div>
                : <textarea id="lf-body" className={`${inputClass} font-mono text-sm`} rows={14} value={body} onChange={e => setBody(e.target.value)} maxLength={60000} />}
              <p className="mt-1 text-xs text-gray-500"># หัวข้อ · ## หัวข้อย่อย · - รายการ · 1. ลำดับ · **ตัวหนา** · [ข้อความ](https://ลิงก์) · เว้นบรรทัดเพื่อขึ้นย่อหน้าใหม่</p>
            </div>
            <div className="max-w-xs"><label className={labelClass} htmlFor="lf-min">เวลาอ่านขั้นต่ำ (วินาที)</label><input id="lf-min" type="number" min={0} max={3600} className={inputClass} value={minSeconds} onChange={e => setMinSeconds(e.target.value)} />
              <p className="mt-1 text-xs text-gray-500">ปุ่ม &quot;อ่านจบแล้ว&quot; เปิดเมื่อครบเวลานี้ · 0 = ไม่กำหนด</p></div>
          </>
        )}

        {type === 'file' && (
          <>
            <div className="space-y-2">
              {picker('file', filePath ? 'เปลี่ยนไฟล์' : 'เลือกไฟล์ PDF')}
              {filePath && <p className="text-sm">{files[filePath] ? <a href={files[filePath]} target="_blank" rel="noreferrer" className="underline" style={{ color: VIZ.primary }}>{fileName || 'เปิดไฟล์'}</a> : fileName}</p>}
              <p className="text-xs text-gray-500">{UPLOAD_RULES.file.label}</p>
            </div>
            <div><label className={labelClass} htmlFor="lf-name">ชื่อไฟล์ที่ผู้เรียนเห็น</label><input id="lf-name" className={inputClass} value={fileName} onChange={e => setFileName(e.target.value)} maxLength={200} /></div>
            <div><label className={labelClass} htmlFor="lf-note">คำอธิบาย</label><textarea id="lf-note" className={inputClass} rows={3} value={body} onChange={e => setBody(e.target.value)} maxLength={4000} placeholder="ให้ผู้เรียนอ่านส่วนใด หรือสังเกตอะไร" /></div>
            <div className="max-w-xs"><label className={labelClass} htmlFor="lf-min2">เวลาขั้นต่ำก่อนกดยืนยัน (วินาที)</label><input id="lf-min2" type="number" min={0} max={3600} className={inputClass} value={minSeconds} onChange={e => setMinSeconds(e.target.value)} /></div>
          </>
        )}

        {type === 'quiz' && (
          <>
            <div><label className={labelClass} htmlFor="lf-intro">คำชี้แจงก่อนสอบ</label><textarea id="lf-intro" className={inputClass} rows={3} value={body} onChange={e => setBody(e.target.value)} maxLength={4000} placeholder="เช่น อ่านคำถามให้ครบก่อนตอบ ส่งคำตอบแล้วแก้ไขไม่ได้" /></div>
            <p className="rounded-lg px-4 py-2.5 text-sm" style={{ background: `${VIZ.primary}0F`, color: VIZ.primary }}>ข้อสอบมาจากแท็บ &quot;คลังข้อสอบ&quot; · เกณฑ์ผ่าน จำนวนครั้ง และจำนวนข้อที่สุ่ม ตั้งที่แท็บ &quot;ตั้งค่าหลักสูตร&quot;</p>
          </>
        )}

        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[#4E79A7]" checked={required} onChange={e => setRequired(e.target.checked)} />บทบังคับ (ต้องเรียนจบจึงผ่านหลักสูตร)</label>
      </fieldset>
      {progress != null && <div><ProgressBar percent={progress * 100} /><p className="mt-1 text-xs text-gray-500">กำลังอัปโหลด {Math.round(progress * 100)}%</p></div>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={ghostButtonClass}>{editable ? 'ยกเลิก' : 'ปิด'}</button>
        {editable && <button type="submit" disabled={busy || progress != null} className={`${buttonClass} text-white`} style={{ background: VIZ.primary }}>{busy ? 'กำลังบันทึก…' : 'บันทึกบท'}</button>}
      </div>
    </form>
  );
}
