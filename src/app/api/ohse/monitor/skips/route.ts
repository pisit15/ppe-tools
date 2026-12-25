import { NextRequest, NextResponse } from 'next/server';
import { apiError, assertCompany, AccessError } from '@/lib/toolsSession';
import { cleanSkipInput, db, requireOhseStaff, uuid } from '@/lib/ohse/server';

export const dynamic = 'force-dynamic';

/** POST { company_id, plan_id, period: YYYY-MM, reason, note? } — this planned round was not measured */
export async function POST(request: NextRequest) {
  try {
    const actor = await requireOhseStaff(request);
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const company = String(body?.company_id || '');
    assertCompany(actor, company, true);
    const input = cleanSkipInput(body), client = db();
    const { data: plan, error } = await client.from('ohse_monitor_plan').select('plan_year').eq('company_id', company).eq('id', input.plan_id).maybeSingle();
    if (error) throw error;
    if (!plan) throw new AccessError('ไม่พบรายการตรวจในแผน', 404);
    if (Number(input.period.slice(0, 4)) !== Number(plan.plan_year)) throw new AccessError('รอบตรวจไม่อยู่ในปีของแผน', 400);
    const { data, error: failed } = await client.from('ohse_monitor_skips')
      .upsert({ ...input, company_id: company, created_by: actor.displayName, created_at: new Date().toISOString() }, { onConflict: 'plan_id,period' }).select('*').single();
    if (failed) throw failed;
    return NextResponse.json({ data }, { status: 201 });
  } catch (error) { return apiError(error); }
}

/** DELETE ?company=&plan_id=&period= — the round has to be measured again */
export async function DELETE(request: NextRequest) {
  try {
    const actor = await requireOhseStaff(request), sp = request.nextUrl.searchParams;
    const company = sp.get('company') || '';
    assertCompany(actor, company, true);
    const { error } = await db().from('ohse_monitor_skips').delete().eq('company_id', company).eq('plan_id', uuid(sp.get('plan_id'), 'รายการตรวจ')).eq('period', sp.get('period') || '');
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (error) { return apiError(error); }
}
