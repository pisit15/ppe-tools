import { NextRequest, NextResponse } from 'next/server';
import { apiError, assertCompany, AccessError } from '@/lib/toolsSession';
import { db, removeObjects, requireOhseStaff, restoreReplacedBy, uuid } from '@/lib/ohse/server';
import type { OhseDocumentRow } from '@/lib/ohse/types';

export const dynamic = 'force-dynamic';

const WINDOW_MINUTES = 15;

/** POST { company_id, ids } — takes back rows this person just added; the versions they replaced become current again */
export async function POST(request: NextRequest) {
  try {
    const actor = await requireOhseStaff(request);
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const company = String(body?.company_id || '');
    assertCompany(actor, company, true);
    const ids = Array.isArray(body?.ids) ? body.ids.map(id => uuid(id, 'รายการ')) : [];
    if (!ids.length || ids.length > 50) throw new AccessError('ไม่มีรายการให้เลิกทำ', 400);

    const client = db();
    const { data, error } = await client.from('ohse_documents').select('*').eq('company_id', company).in('id', ids);
    if (error) throw error;
    const rows = (data || []) as OhseDocumentRow[], since = Date.now() - WINDOW_MINUTES * 60000;
    if (rows.length !== ids.length || rows.some(r => r.source !== 'manual' || r.created_by !== actor.displayName || new Date(r.created_at).getTime() < since)) {
      throw new AccessError('เลิกทำไม่ได้แล้ว ลบทีละรายการได้จากปุ่มแก้ไข', 409);
    }
    await restoreReplacedBy(company, ids);
    const { error: failed } = await client.from('ohse_documents').delete().eq('company_id', company).in('id', ids);
    if (failed) throw failed;
    await removeObjects(rows.map(r => r.file_path));
    return NextResponse.json({ ok: true });
  } catch (error) { return apiError(error); }
}
