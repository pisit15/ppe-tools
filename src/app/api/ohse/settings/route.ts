import { NextRequest, NextResponse } from 'next/server';
import { apiError, assertCompany, AccessError } from '@/lib/toolsSession';
import { db, requireOhseStaff, sha256 } from '@/lib/ohse/server';

export const dynamic = 'force-dynamic';

/** PUT { company_id, access_code } — empty code closes the employee view */
export async function PUT(request: NextRequest) {
  try {
    const actor = await requireOhseStaff(request);
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const company = String(body?.company_id || '');
    assertCompany(actor, company, true);
    const raw = typeof body?.access_code === 'string' ? body.access_code.trim() : '';
    if (raw && !/^[A-Za-z0-9]{6,20}$/.test(raw)) throw new AccessError('รหัสต้องเป็นตัวอักษรอังกฤษหรือตัวเลข 6–20 ตัว', 400);
    const { error } = await db().from('ohse_company_settings').upsert({ company_id: company, access_code_hash: raw ? sha256(raw.toUpperCase()) : null, updated_by: actor.displayName, updated_at: new Date().toISOString() });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (error) { return apiError(error); }
}
