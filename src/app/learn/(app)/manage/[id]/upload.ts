import { UPLOAD_RULES, type UploadKind } from '@/lib/learn/constants';
import { postJson } from '../../../_components/ui';

/**
 * Uploads one file straight to storage through a one-time URL issued for this course, and returns its object
 * path with a URL to show it. progress runs from 0 to 1.
 */
export async function uploadCourseFile(courseId: string, kind: UploadKind, file: File, progress?: (share: number) => void): Promise<{ path: string; url: string }> {
  const rule = UPLOAD_RULES[kind];
  if (!rule.types[file.type] || file.size > rule.maxBytes) throw new Error(`รองรับ${rule.label}`);
  const endpoint = `/api/learn/manage/courses/${courseId}`;
  const signed = (await postJson<{ data: { path: string; signedUrl: string } }>(endpoint, { action: 'upload-sign', kind, mime: file.type, size: file.size })).data;
  await new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', signed.signedUrl);
    request.setRequestHeader('content-type', file.type);
    request.setRequestHeader('x-upsert', 'false');
    request.upload.onprogress = event => { if (event.lengthComputable) progress?.(event.loaded / event.total); };
    request.onload = () => (request.status >= 200 && request.status < 300 ? resolve() : reject(new Error(request.status === 413 ? 'ไฟล์ใหญ่เกินกว่าที่ที่เก็บไฟล์รับได้' : 'อัปโหลดไม่สำเร็จ กรุณาลองอีกครั้ง')));
    request.onerror = () => reject(new Error('อัปโหลดไม่สำเร็จ ตรวจการเชื่อมต่อแล้วลองอีกครั้ง'));
    request.send(file);
  });
  const url = (await postJson<{ data: { url: string } }>(endpoint, { action: 'file-url', path: signed.path })).data.url;
  return { path: signed.path, url };
}
