'use client';

import { useState, type FormEvent } from 'react';
import { ChevronDown, ChevronUp, CircleCheck, Image as ImageIcon, Pencil, Plus, Trash2, X } from 'lucide-react';
import { LEARN_LIMITS, UPLOAD_RULES } from '@/lib/learn/constants';
import { isUsableQuestion } from '@/lib/learn/grading';
import type { QuestionType, QuestionWithOptions } from '@/lib/learn/types';
import { Badge, VIZ, buttonClass, cardClass, ghostButtonClass, inputClass, labelClass } from '../../../_components/ui';
import type { EditorProps } from './page';
import { uploadCourseFile } from './upload';

export default function QuestionsTab(props: EditorProps) {
  const { detail, editable, busy, act } = props;
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const usable = detail.questions.filter(isUsableQuestion).length;
  const draw = detail.course.draw_count;
  const move = (index: number, by: number) => {
    const ids = detail.questions.map(question => question.id);
    const [item] = ids.splice(index, 1); ids.splice(index + by, 0, item);
    void act({ action: 'question-order', ids });
  };
  return (
    <div className="space-y-4">
      <section className={`${cardClass} flex flex-wrap items-center justify-between gap-3`}>
        <p className="text-sm text-gray-600">
          ข้อที่ใช้สอบได้ {usable} จาก {detail.questions.length} ข้อ · {draw ? `สอบครั้งละ ${Math.min(draw, usable)} ข้อ สุ่มจากคลัง` : 'สอบทุกข้อตามลำดับนี้'}
          {!detail.lessons.some(lesson => lesson.type === 'quiz') && detail.questions.length > 0 && <span className="block" style={{ color: VIZ.secondary }}>ยังไม่มีบทแบบทดสอบ เพิ่มได้ที่แท็บ &quot;บทเรียน&quot;</span>}
        </p>
        {editable && editing == null && <button type="button" onClick={() => setEditing('new')} disabled={detail.questions.length >= LEARN_LIMITS.questions} className={`${buttonClass} text-white`} style={{ background: VIZ.primary }}><Plus size={16} />เพิ่มข้อสอบ</button>}
      </section>

      {editing === 'new' && <QuestionForm key="new" {...props} question={null} onClose={() => setEditing(null)} />}

      {detail.questions.length === 0 && editing == null && <p className={`${cardClass} text-center text-sm text-gray-500`}>ยังไม่มีข้อสอบ หลักสูตรที่ไม่มีแบบทดสอบจะผ่านเมื่อเรียนบทบังคับครบ</p>}
      <ol className="space-y-3">
        {detail.questions.map((question, index) => editing === question.id
          ? <li key={question.id}><QuestionForm {...props} question={question} onClose={() => setEditing(null)} /></li>
          : (
            <li key={question.id} className={cardClass}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="mb-1 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                    ข้อ {index + 1} · {question.type === 'multi' ? 'เลือกหลายคำตอบ' : 'เลือกคำตอบเดียว'} · {question.points} คะแนน
                    {!question.is_active && <Badge color={VIZ.neutral}>ปิดใช้</Badge>}
                    {question.is_active && !isUsableQuestion(question) && <Badge color={VIZ.accent}>ยังใช้สอบไม่ได้</Badge>}
                  </p>
                  <p className="whitespace-pre-line font-medium">{question.prompt}</p>
                  {question.image_path && props.files[question.image_path] && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={props.files[question.image_path]} alt="รูปประกอบคำถาม" className="mt-2 max-h-40 rounded-lg border border-gray-200" />
                  )}
                  <ul className="mt-2 space-y-1 text-sm">
                    {question.options.map(option => (
                      <li key={option.id} className="flex items-start gap-2" style={option.is_correct ? { color: VIZ.positive, fontWeight: 500 } : { color: VIZ.lightText }}>
                        {option.is_correct ? <CircleCheck size={16} className="mt-0.5 shrink-0" /> : <span className="mt-0.5 inline-block h-4 w-4 shrink-0 rounded-full border border-gray-300" />}
                        <span className="break-words">{option.label}</span>
                      </li>
                    ))}
                  </ul>
                  {question.explanation && <p className="mt-2 text-sm text-gray-500">คำอธิบาย: {question.explanation}</p>}
                </div>
                {removing === question.id ? (
                  <span className="flex items-center gap-2 text-sm">ลบข้อนี้?
                    <button type="button" disabled={busy} className={`${buttonClass} !py-1.5 text-white`} style={{ background: VIZ.accent }} onClick={() => void act({ action: 'question-delete', questionId: question.id }, 'ลบข้อสอบแล้ว').then(() => setRemoving(null))}>ลบ</button>
                    <button type="button" className={`${ghostButtonClass} !py-1.5`} onClick={() => setRemoving(null)}>ยกเลิก</button>
                  </span>
                ) : editable && (
                  <span className="flex items-center gap-1">
                    <button type="button" disabled={busy || index === 0} onClick={() => move(index, -1)} aria-label={`เลื่อนข้อ ${index + 1} ขึ้น`} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-30"><ChevronUp size={18} /></button>
                    <button type="button" disabled={busy || index === detail.questions.length - 1} onClick={() => move(index, 1)} aria-label={`เลื่อนข้อ ${index + 1} ลง`} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-30"><ChevronDown size={18} /></button>
                    <button type="button" disabled={busy || editing != null} onClick={() => setEditing(question.id)} aria-label={`แก้ไขข้อ ${index + 1}`} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-30"><Pencil size={18} /></button>
                    <button type="button" disabled={busy} onClick={() => setRemoving(question.id)} aria-label={`ลบข้อ ${index + 1}`} className="rounded-lg p-2 hover:bg-gray-100 disabled:opacity-30" style={{ color: VIZ.accent }}><Trash2 size={18} /></button>
                  </span>
                )}
              </div>
            </li>
          ))}
      </ol>
    </div>
  );
}

type OptionDraft = { key: number; label: string; is_correct: boolean };

function QuestionForm({ detail, files, addFile, busy, act, notify, question, onClose }: EditorProps & { question: QuestionWithOptions | null; onClose: () => void }) {
  const [type, setType] = useState<QuestionType>(question?.type || 'single');
  const [prompt, setPrompt] = useState(question?.prompt || '');
  const [options, setOptions] = useState<OptionDraft[]>(() => question
    ? question.options.map((option, key) => ({ key, label: option.label, is_correct: option.is_correct }))
    : [0, 1, 2, 3].map(key => ({ key, label: '', is_correct: false })));
  const [nextKey, setNextKey] = useState(() => (question ? question.options.length : 4));
  const [explanation, setExplanation] = useState(question?.explanation || '');
  const [points, setPoints] = useState(String(question?.points ?? 1));
  const [active, setActive] = useState(question?.is_active ?? true);
  const [image, setImage] = useState(question?.image_path || null);
  const [uploading, setUploading] = useState(false);

  const setCorrect = (key: number) => setOptions(current => current.map(option => (type === 'single' ? { ...option, is_correct: option.key === key } : option.key === key ? { ...option, is_correct: !option.is_correct } : option)));
  function changeType(next: QuestionType) {
    setType(next);
    // A single-choice question keeps one correct answer: the first one that was marked.
    if (next === 'single') setOptions(current => { const first = current.find(option => option.is_correct)?.key; return current.map(option => ({ ...option, is_correct: option.key === first })); });
  }
  async function pickImage(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try { const uploaded = await uploadCourseFile(detail.course.id, 'image', file); addFile(uploaded.path, uploaded.url); setImage(uploaded.path); }
    catch (e) { notify({ type: 'error', msg: e instanceof Error ? e.message : 'อัปโหลดรูปไม่สำเร็จ' }); }
    finally { setUploading(false); }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    const filled = options.filter(option => option.label.trim());
    if (filled.length < 2) { notify({ type: 'error', msg: 'ใส่ตัวเลือกอย่างน้อย 2 ตัวเลือก' }); return; }
    if (!filled.some(option => option.is_correct)) { notify({ type: 'error', msg: 'เลือกคำตอบที่ถูกก่อนบันทึก' }); return; }
    const saved = await act({ action: 'question-save', question: {
      id: question?.id, type, prompt, image_path: image, explanation, points: points || 1, is_active: active,
      options: filled.map(option => ({ label: option.label, is_correct: option.is_correct })),
    } }, question ? 'บันทึกข้อสอบแล้ว' : 'เพิ่มข้อสอบแล้ว');
    if (saved) onClose();
  }

  return (
    <form onSubmit={submit} className={`${cardClass} space-y-4`} style={{ borderLeft: `4px solid ${VIZ.primary}` }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">{question ? 'แก้ไขข้อสอบ' : 'เพิ่มข้อสอบ'}</h2>
        <div className="flex rounded-lg overflow-hidden border border-gray-300" role="group" aria-label="ชนิดข้อสอบ">
          {(['single', 'multi'] as QuestionType[]).map(item => <button key={item} type="button" onClick={() => changeType(item)} aria-pressed={type === item} className="px-3 py-1.5 text-sm" style={type === item ? { background: VIZ.primary, color: '#fff' } : { background: '#fff', color: VIZ.text }}>{item === 'single' ? 'เลือกคำตอบเดียว' : 'เลือกหลายคำตอบ'}</button>)}
        </div>
      </div>
      <div><label className={labelClass} htmlFor="qf-prompt">คำถาม</label><textarea id="qf-prompt" className={inputClass} rows={3} value={prompt} onChange={e => setPrompt(e.target.value)} maxLength={2000} required autoFocus={!question} /></div>
      <div className="flex flex-wrap items-center gap-3">
        {image && files[image] && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={files[image]} alt="รูปประกอบคำถาม" className="max-h-28 rounded-lg border border-gray-200" />
        )}
        <label className={`${ghostButtonClass} cursor-pointer ${uploading ? 'pointer-events-none opacity-50' : ''}`}><ImageIcon size={16} />{uploading ? 'กำลังอัปโหลด…' : image ? 'เปลี่ยนรูปประกอบ' : 'เพิ่มรูปประกอบ'}<input type="file" accept={Object.keys(UPLOAD_RULES.image.types).join(',')} className="sr-only" onChange={e => { void pickImage(e.target.files?.[0]); e.target.value = ''; }} /></label>
        {image && <button type="button" className="text-xs text-gray-500 underline" onClick={() => setImage(null)}>ไม่ใช้รูป</button>}
      </div>
      <fieldset>
        <legend className={labelClass}>ตัวเลือก — {type === 'single' ? 'ติ๊กคำตอบที่ถูกหนึ่งข้อ' : 'ติ๊กทุกคำตอบที่ถูก'}</legend>
        <div className="space-y-2">
          {options.map((option, index) => (
            <div key={option.key} className="flex items-center gap-2">
              <input type={type === 'single' ? 'radio' : 'checkbox'} name="qf-correct" checked={option.is_correct} onChange={() => setCorrect(option.key)} className="h-5 w-5 shrink-0 accent-[#59A14F]" aria-label={`ตัวเลือก ${index + 1} เป็นคำตอบที่ถูก`} />
              <input className={inputClass} value={option.label} onChange={e => setOptions(current => current.map(item => (item.key === option.key ? { ...item, label: e.target.value } : item)))} maxLength={500} placeholder={`ตัวเลือก ${index + 1}`} aria-label={`ข้อความตัวเลือก ${index + 1}`} />
              <button type="button" disabled={options.length <= 2} onClick={() => setOptions(current => current.filter(item => item.key !== option.key))} aria-label={`ลบตัวเลือก ${index + 1}`} className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 disabled:opacity-30"><X size={18} /></button>
            </div>
          ))}
        </div>
        {options.length < LEARN_LIMITS.options && <button type="button" className="mt-2 text-sm underline" style={{ color: VIZ.primary }} onClick={() => { setOptions(current => [...current, { key: nextKey, label: '', is_correct: false }]); setNextKey(value => value + 1); }}>+ เพิ่มตัวเลือก</button>}
      </fieldset>
      <div><label className={labelClass} htmlFor="qf-exp">คำอธิบายเฉลย</label><textarea id="qf-exp" className={inputClass} rows={2} value={explanation} onChange={e => setExplanation(e.target.value)} maxLength={2000} placeholder="ผู้เรียนเห็นเมื่อหลักสูตรตั้งให้แสดงเฉลย" /></div>
      <div className="flex flex-wrap items-end gap-6">
        <div className="w-28"><label className={labelClass} htmlFor="qf-points">คะแนน</label><input id="qf-points" type="number" min={1} max={100} className={inputClass} value={points} onChange={e => setPoints(e.target.value)} /></div>
        <label className="flex items-center gap-2 pb-2.5 text-sm"><input type="checkbox" className="h-4 w-4 accent-[#4E79A7]" checked={active} onChange={e => setActive(e.target.checked)} />เปิดใช้ข้อนี้</label>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={ghostButtonClass}>ยกเลิก</button>
        <button type="submit" disabled={busy || uploading} className={`${buttonClass} text-white`} style={{ background: VIZ.primary }}>{busy ? 'กำลังบันทึก…' : 'บันทึกข้อสอบ'}</button>
      </div>
    </form>
  );
}
