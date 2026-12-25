import { NextRequest, NextResponse } from 'next/server';
import { apiError, assertCompany, AccessError } from '@/lib/toolsSession';
import { getDocument, requireOhseStaff, signedFileUrl, uuid } from '@/lib/ohse/server';

export const dynamic = 'force-dynamic';

const page = (message: string) => `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>เปิดไฟล์ไม่ได้</title>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font:15px/1.6 Arial,sans-serif;color:#333;background:#fff"><p style="padding:24px;text-align:center">${message}</p></body></html>`;

/** GET ?company=&id=&download=1 → goes straight to the file, so it works as a plain link and inside the preview */
export async function GET(request: NextRequest) {
  try {
    const actor = await requireOhseStaff(request), sp = request.nextUrl.searchParams;
    const company = sp.get('company') || '';
    assertCompany(actor, company, true);
    const doc = await getDocument(company, uuid(sp.get('id'), 'เอกสาร'));
    if (!doc.file_path) throw new AccessError('เอกสารนี้ยังไม่มีไฟล์', 404);
    const response = NextResponse.redirect(await signedFileUrl(doc.file_path, sp.get('download') === '1' ? doc.file_name || 'file' : null), 302);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  } catch (error) {
    const failed = apiError(error);
    // only our own fixed messages reach the page
    const message = error instanceof AccessError ? error.message : 'เปิดไฟล์ไม่สำเร็จ กรุณาลองใหม่';
    return new NextResponse(page(message), { status: failed.status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' } });
  }
}
