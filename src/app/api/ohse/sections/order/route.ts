import { NextRequest, NextResponse } from 'next/server';
import { apiError, assertCompany, AccessError } from '@/lib/toolsSession';
import { db, requireOhseStaff, uuid } from '@/lib/ohse/server';
import type { OhseSectionRow } from '@/lib/ohse/types';

export const dynamic = 'force-dynamic';

/** PATCH { company_id, ids } — ids of all sections under one parent, in their new order */
export async function PATCH(request: NextRequest) {
  try {
    const actor = await requireOhseStaff(request);
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const company = String(body?.company_id || '');
    assertCompany(actor, company, true);
    const ids = Array.isArray(body?.ids) ? body.ids.map(id => uuid(id, 'หมวด')) : [];
    if (ids.length < 2 || ids.length > 200) throw new AccessError('ไม่มีหมวดให้เรียง', 400);
    const client = db();
    const { data, error } = await client.from('ohse_sections').select('id, parent_id, sort_order').eq('company_id', company).in('id', ids);
    if (error) throw error;
    const rows = (data || []) as Pick<OhseSectionRow, 'id' | 'parent_id' | 'sort_order'>[];
    if (rows.length !== new Set(ids).size || rows.length !== ids.length || new Set(rows.map(r => r.parent_id)).size !== 1) throw new AccessError('รายการหมวดเปลี่ยนไปแล้ว กรุณาโหลดหน้าใหม่', 409);
    const before = new Map(rows.map(r => [r.id, r.sort_order])), now = new Date().toISOString();
    const results = await Promise.all(ids.map((id, i) => ((i + 1) * 10 === before.get(id) ? null
      : client.from('ohse_sections').update({ sort_order: (i + 1) * 10, updated_at: now }).eq('id', id).eq('company_id', company))));
    for (const r of results) if (r?.error) throw r.error;
    return NextResponse.json({ ok: true });
  } catch (error) { return apiError(error); }
}
