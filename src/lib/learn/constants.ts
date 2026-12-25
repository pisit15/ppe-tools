import type { CourseStatus, EnrollmentStatus, IdentityMethod, LearnAudience, LearnerCourseState, LearnerKind, LessonType, RevealMode } from './types';

export const LEARN_MODULE = 'learn';
export const LEARN_BUCKET = 'learn-files';
/** company_id of a central course (made by a Tools admin, offered to every company). */
export const CENTRAL = 'all';

export const LEARN_LIMITS = {
  lessons: 60,
  questions: 300,
  options: 8,
  /** A video counts as watched once the accepted position reaches this share of its length. */
  videoPassRatio: 0.9,
  /** Signed read URLs live long enough for one sitting of a long video. */
  signedUrlSeconds: 4 * 60 * 60,
  resultRows: 2000,
};

export type UploadKind = 'video' | 'file' | 'image';
export const UPLOAD_RULES: Record<UploadKind, { maxBytes: number; types: Record<string, string>; label: string }> = {
  video: { maxBytes: 200 * 1024 * 1024, types: { 'video/mp4': 'mp4', 'video/webm': 'webm' }, label: 'วิดีโอ MP4 หรือ WebM ไม่เกิน 200 MB' },
  file: { maxBytes: 20 * 1024 * 1024, types: { 'application/pdf': 'pdf' }, label: 'ไฟล์ PDF ไม่เกิน 20 MB' },
  image: { maxBytes: 3 * 1024 * 1024, types: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }, label: 'รูป JPG PNG หรือ WebP ไม่เกิน 3 MB' },
};

export const COURSE_STATUS_LABEL: Record<CourseStatus, string> = { draft: 'ร่าง', published: 'เผยแพร่แล้ว', archived: 'เก็บเข้าคลัง' };
export const LESSON_TYPE_LABEL: Record<LessonType, string> = { video: 'วิดีโอ', reading: 'เนื้อหาอ่าน', file: 'ไฟล์', quiz: 'แบบทดสอบ' };
export const AUDIENCE_LABEL: Record<LearnAudience, string> = { account: 'ผู้มีบัญชี (ทีม SHE)', employee: 'พนักงานหน้างาน', external: 'ผู้รับเหมาและผู้มาติดต่อ' };
export const REVEAL_LABEL: Record<RevealMode, string> = {
  none: 'แสดงเฉพาะคะแนน',
  wrong: 'บอกว่าข้อใดผิด ไม่บอกคำตอบที่ถูก',
  full: 'แสดงเฉลยและคำอธิบายทุกข้อ',
};
export const ENROLLMENT_STATUS_LABEL: Record<EnrollmentStatus, string> = { in_progress: 'กำลังเรียน', passed: 'ผ่าน', failed: 'ไม่ผ่าน' };
export const LEARNER_STATE_LABEL: Record<LearnerCourseState, string> = { new: 'ยังไม่เริ่ม', in_progress: 'กำลังเรียน', passed: 'ผ่านแล้ว', failed: 'ไม่ผ่าน', expired: 'ผลหมดอายุ' };
export const LEARNER_KIND_LABEL: Record<LearnerKind, string> = { account: 'ผู้มีบัญชี', employee: 'พนักงานหน้างาน', external: 'ผู้รับเหมา/ผู้มาติดต่อ' };
export const IDENTITY_LABEL: Record<IdentityMethod, string> = { account: 'บัญชีผู้ใช้', emp_pin: 'รหัสพนักงาน + PIN', self_declared: 'กรอกข้อมูลเอง' };
