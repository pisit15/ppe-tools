import type { OhseMonitorFrequency, OhseSectionKind, OhseSkipReason } from './types';

export const OHSE_MODULE_ID = 'ohse';
export const OHSE_BUCKET = 'ohse-docs';
export const OHSE_MAX_FILE_BYTES = 50 * 1024 * 1024;

export const OHSE_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppt: 'application/vnd.ms-powerpoint',
};

export const OHSE_KIND_LABEL: Record<OhseSectionKind, string> = {
  folder: 'หมวดย่อย',
  documents: 'ทะเบียนเอกสาร',
  monitoring: 'ผลตรวจวัด',
  licenses: 'ใบอนุญาต',
  link: 'ลิงก์ไประบบอื่น',
};

export const OHSE_FREQUENCY_LABEL: Record<OhseMonitorFrequency, string> = {
  weekly: 'ทุกสัปดาห์',
  monthly: 'ทุกเดือน',
  months: 'เลือกเดือน',
};

export const OHSE_SKIP_LABEL: Record<OhseSkipReason, string> = {
  no_production: 'ไม่มีการผลิต',
  postponed: 'เลื่อนรอบ',
  other: 'เหตุผลอื่น',
};

/** AMT categories that have a picture, in the order of the picture row (/api/ohse/covers). */
export const AMT_COVER_CODES = Array.from({ length: 17 }, (_, i) => String(i + 1));

/** A licence is shown as due when it has this many days left, or has expired. */
export const OHSE_LICENCE_WARN_DAYS = 90;

/** Origin allowed to call the one-off Superhuman import endpoints (browser-side copy of attachments). */
export const OHSE_IMPORT_ORIGIN = 'https://docs.superhuman.com';
