import { AccessError } from '@/lib/toolsSession';
import { LEARN_LIMITS } from './constants';
import { bodyImagePaths, youtubeId } from './media';
import type { CourseInput, LearnAudience, LessonInput, LessonType, QuestionInput, QuestionType, RevealMode, VideoProvider } from './types';

/** A request that cannot be accepted as sent; the message is shown to the person as it is. */
export class LearnInputError extends AccessError {
  constructor(message: string, status = 400) { super(message, status); }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AUDIENCES: LearnAudience[] = ['account', 'employee', 'external'];
const LESSON_TYPES: LessonType[] = ['video', 'reading', 'file', 'quiz'];

export function uuid(value: unknown, label = 'รหัส'): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new LearnInputError(`${label}ไม่ถูกต้อง`);
  return value.toLowerCase();
}
export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new LearnInputError('ข้อมูลที่ส่งมาไม่ถูกต้อง');
  return value as Record<string, unknown>;
}
function text(value: unknown, label: string, max: number, required = true): string {
  if (value == null && !required) return '';
  if (typeof value !== 'string') throw new LearnInputError(`กรุณากรอก${label}`);
  const out = value.replace(/\r\n/g, '\n').trim();
  if (required && !out) throw new LearnInputError(`กรุณากรอก${label}`);
  if (out.length > max) throw new LearnInputError(`${label}ยาวเกิน ${max} ตัวอักษร`);
  return out;
}
function integer(value: unknown, label: string, min: number, max: number): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) throw new LearnInputError(`${label}ต้องเป็นจำนวนเต็ม ${min}–${max}`);
  return n;
}
const integerOrNull = (value: unknown, label: string, min: number, max: number) => (value == null || value === '' ? null : integer(value, label, min, max));
const bool = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);

/** An uploaded object must sit in this course's own folder, with one of the extensions the upload route issues. */
export function objectPath(value: unknown, courseId: string, label: string, extensions: string[]): string | null {
  if (value == null || value === '') return null;
  const pattern = new RegExp(`^courses/${courseId}/[a-f0-9]{24}\\.(${extensions.join('|')})$`);
  if (typeof value !== 'string' || !pattern.test(value)) throw new LearnInputError(`${label}ไม่ถูกต้อง กรุณาอัปโหลดใหม่`);
  return value;
}

/** courseId is null while the course is being created: a cover can only be attached afterwards. */
export function courseInput(input: unknown, courseId: string | null): CourseInput {
  const body = record(input);
  const audienceRaw = Array.isArray(body.audience) ? body.audience : ['account'];
  const audience = AUDIENCES.filter(item => audienceRaw.includes(item));
  if (!audience.length) throw new LearnInputError('กรุณาเลือกกลุ่มผู้เรียนอย่างน้อยหนึ่งกลุ่ม');
  const reveal = (['none', 'wrong', 'full'] as RevealMode[]).find(mode => mode === body.reveal) || 'wrong';
  return {
    title: text(body.title, 'ชื่อหลักสูตร', 160),
    description: text(body.description, 'คำอธิบายหลักสูตร', 4000, false),
    audience,
    pass_percent: body.pass_percent == null ? 80 : integer(body.pass_percent, 'เกณฑ์ผ่าน', 1, 100),
    max_attempts: integerOrNull(body.max_attempts, 'จำนวนครั้งที่สอบได้', 1, 20),
    draw_count: integerOrNull(body.draw_count, 'จำนวนข้อที่สุ่ม', 1, 200),
    shuffle_options: bool(body.shuffle_options, true),
    reveal,
    valid_months: integerOrNull(body.valid_months, 'อายุของผลการเรียน (เดือน)', 1, 120),
    sequential: bool(body.sequential, true),
    cover_path: courseId ? objectPath(body.cover_path, courseId, 'รูปปก', ['jpg', 'png', 'webp']) : null,
  };
}

export function lessonInput(input: unknown, courseId: string): LessonInput {
  const body = record(input);
  const type = LESSON_TYPES.find(item => item === body.type);
  if (!type) throw new LearnInputError('ชนิดบทเรียนไม่ถูกต้อง');
  const base: LessonInput = {
    id: body.id == null || body.id === '' ? undefined : uuid(body.id, 'รหัสบทเรียน'),
    type,
    title: text(body.title, 'ชื่อบทเรียน', 160),
    required: bool(body.required, true),
    video_provider: null, video_ref: null, duration_sec: null, body: '', file_path: null, file_name: '', min_seconds: 0,
  };
  if (type === 'video') {
    const provider = (['youtube', 'storage'] as VideoProvider[]).find(item => item === body.video_provider) || 'youtube';
    let ref: string | null = null;
    if (provider === 'youtube') {
      const raw = typeof body.video_ref === 'string' ? body.video_ref.trim() : '';
      if (raw) { ref = youtubeId(raw); if (!ref) throw new LearnInputError('ลิงก์ YouTube ไม่ถูกต้อง'); }
    } else ref = objectPath(body.video_ref, courseId, 'ไฟล์วิดีโอ', ['mp4', 'webm']);
    return { ...base, video_provider: provider, video_ref: ref, duration_sec: integerOrNull(body.duration_sec, 'ความยาววิดีโอ (วินาที)', 1, 86400) };
  }
  if (type === 'reading') {
    const content = text(body.body, 'เนื้อหา', 60000, false);
    if (bodyImagePaths(content).some(path => !path.startsWith(`courses/${courseId}/`))) throw new LearnInputError('รูปในเนื้อหาไม่ได้อยู่ในหลักสูตรนี้');
    return { ...base, body: content, min_seconds: body.min_seconds == null ? 0 : integer(body.min_seconds, 'เวลาอ่านขั้นต่ำ (วินาที)', 0, 3600) };
  }
  if (type === 'file') {
    return {
      ...base,
      file_path: objectPath(body.file_path, courseId, 'ไฟล์', ['pdf']),
      file_name: text(body.file_name, 'ชื่อไฟล์', 200, false),
      body: text(body.body, 'คำอธิบาย', 4000, false),
      min_seconds: body.min_seconds == null ? 0 : integer(body.min_seconds, 'เวลาขั้นต่ำ (วินาที)', 0, 3600),
    };
  }
  return { ...base, body: text(body.body, 'คำชี้แจงก่อนสอบ', 4000, false) };
}

export function questionInput(input: unknown, courseId: string): QuestionInput {
  const body = record(input);
  const type = (['single', 'multi'] as QuestionType[]).find(item => item === body.type) || 'single';
  if (!Array.isArray(body.options)) throw new LearnInputError('กรุณาใส่ตัวเลือก');
  const options = body.options.map(item => { const row = record(item); return { label: text(row.label, 'ตัวเลือก', 500), is_correct: row.is_correct === true }; });
  if (options.length < 2 || options.length > LEARN_LIMITS.options) throw new LearnInputError(`แต่ละข้อต้องมีตัวเลือก 2–${LEARN_LIMITS.options} ตัวเลือก`);
  if (new Set(options.map(option => option.label)).size !== options.length) throw new LearnInputError('ตัวเลือกซ้ำกัน');
  const correct = options.filter(option => option.is_correct).length;
  if (correct === 0) throw new LearnInputError('กรุณาเลือกคำตอบที่ถูก');
  if (type === 'single' && correct !== 1) throw new LearnInputError('ข้อแบบเลือกคำตอบเดียวต้องมีคำตอบที่ถูกหนึ่งตัวเลือก');
  return {
    id: body.id == null || body.id === '' ? undefined : uuid(body.id, 'รหัสข้อสอบ'),
    type,
    prompt: text(body.prompt, 'คำถาม', 2000),
    image_path: objectPath(body.image_path, courseId, 'รูปประกอบคำถาม', ['jpg', 'png', 'webp']),
    explanation: text(body.explanation, 'คำอธิบายเฉลย', 2000, false),
    points: body.points == null ? 1 : integer(body.points, 'คะแนน', 1, 100),
    is_active: bool(body.is_active, true),
    options,
  };
}

/** { questionId: [optionId, …] } as sent by the quiz page; anything malformed is dropped rather than trusted. */
export function answersInput(value: unknown): Record<string, string[]> {
  const body = record(value);
  const out: Record<string, string[]> = {};
  for (const [key, chosen] of Object.entries(body).slice(0, LEARN_LIMITS.questions)) {
    if (!UUID.test(key) || !Array.isArray(chosen)) continue;
    out[key.toLowerCase()] = [...new Set(chosen.filter((id): id is string => typeof id === 'string' && UUID.test(id)).map(id => id.toLowerCase()))].slice(0, LEARN_LIMITS.options);
  }
  return out;
}

export function idList(value: unknown, label: string, max: number): string[] {
  if (!Array.isArray(value) || !value.length || value.length > max) throw new LearnInputError(`${label}ไม่ถูกต้อง`);
  const ids = value.map(item => uuid(item, label));
  if (new Set(ids).size !== ids.length) throw new LearnInputError(`${label}ซ้ำกัน`);
  return ids;
}
