import { NextRequest, NextResponse } from 'next/server';
import { apiError, assertCompany, AccessError } from '@/lib/toolsSession';
import { cleanPlanInput, db, requireOhseStaff } from '@/lib/ohse/server';
import type { OhseMonitorPlanRow, OhseSectionRow } from '@/lib/ohse/types';

export const dynamic = 'force-dynamic';

/** PUT { company_id, year, items: [{ item_key, section_id, title, frequency, months }] } — frequency null = not in the plan */
export async function PUT(request: NextRequest) {
  try {
    const actor = await requireOhseStaff(request);
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const company = String(body?.company_id || '');
    assertCompany(actor, company, true);
    const year = Number(body?.year);
    if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new AccessError('ปีของแผนไม่ถูกต้อง', 400);
    const items = (Array.isArray(body?.items) ? body.items : []).map(cleanPlanInput);
    if (!items.length || items.length > 100) throw new AccessError('ไม่มีรายการตรวจ', 400);
    if (new Set(items.map(i => i.item_key)).size !== items.length) throw new AccessError('รายการตรวจซ้ำกัน', 400);

    const client = db();
    const [sections, plan] = await Promise.all([
      client.from('ohse_sections').select('id').eq('company_id', company).eq('kind', 'monitoring'),
      client.from('ohse_monitor_plan').select('*').eq('company_id', company).order('plan_year', { ascending: false }),
    ]);
    if (sections.error) throw sections.error;
    if (plan.error) throw plan.error;
    const allowed = new Set(((sections.data || []) as Pick<OhseSectionRow, 'id'>[]).map(s => s.id));
    if (items.some(i => !allowed.has(i.section_id))) throw new AccessError('หมวดนี้ไม่ใช่หมวดผลตรวจวัด', 400);
    const rows = (plan.data || []) as OhseMonitorPlanRow[], now = new Date().toISOString();

    const keep = items.filter(i => i.frequency).map((i, k) => {
      // a new year keeps the item's file-name words; the signed plan file belongs to its own year
      const own = rows.find(r => r.item_key === i.item_key && r.plan_year === year), before = own || rows.find(r => r.item_key === i.item_key);
      return {
        company_id: company, plan_year: year, item_key: i.item_key, section_id: i.section_id, title: i.title, frequency: i.frequency, months: i.months,
        match_words: before?.match_words || [], source_document_id: own?.source_document_id ?? null, note: own?.note ?? null, sort_order: (k + 1) * 10,
        created_by: own?.created_by ?? actor.displayName, updated_at: now,
      };
    });
    if (keep.length) {
      const { error } = await client.from('ohse_monitor_plan').upsert(keep, { onConflict: 'company_id,plan_year,item_key' });
      if (error) throw error;
    }
    const drop = rows.filter(r => r.plan_year === year && items.some(i => !i.frequency && i.item_key === r.item_key)).map(r => r.id);
    if (drop.length) {
      const { error } = await client.from('ohse_monitor_plan').delete().eq('company_id', company).in('id', drop);
      if (error) throw error;
    }
    return NextResponse.json({ ok: true });
  } catch (error) { return apiError(error); }
}
