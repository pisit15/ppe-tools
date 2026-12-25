'use client';

import { postJson } from '@/app/inspect/_components/ui';
import { OHSE_MAX_FILE_BYTES, OHSE_MIME } from '@/lib/ohse/constants';

export const ACCEPT = Object.keys(OHSE_MIME).map(ext => `.${ext}`).join(',');

/** Why a file cannot be taken, or ''. */
export function fileProblem(file: File) {
  const ext = (/\.([A-Za-z0-9]{2,5})$/.exec(file.name)?.[1] || '').toLowerCase();
  if (!OHSE_MIME[ext]) return 'รองรับเฉพาะ PDF รูปภาพ Word Excel และ PowerPoint';
  if (!file.size) return 'ไฟล์ว่าง';
  return file.size > OHSE_MAX_FILE_BYTES ? 'ไฟล์ใหญ่เกิน 50 MB' : '';
}

export interface UploadedFile { file_path: string; file_name: string; file_size: number; mime_type: string }
/** Sends a file straight to storage; the register row is written afterwards. */
export async function uploadFile(company: string, file: File): Promise<UploadedFile> {
  const { data } = await postJson<{ data: { path: string; signedUrl: string; mime: string } }>('/api/ohse/files/sign', { company_id: company, file_name: file.name });
  const put = await fetch(data.signedUrl, { method: 'PUT', headers: { 'content-type': data.mime, 'x-upsert': 'false' }, body: file });
  if (!put.ok) throw new Error(`อัปโหลด ${file.name} ไม่สำเร็จ กรุณาลองใหม่`);
  return { file_path: data.path, file_name: file.name, file_size: file.size, mime_type: data.mime };
}
