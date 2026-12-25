import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseServer } from '@/lib/supabase';
import { requireModuleActor, assertCompany, apiError, AccessError } from '@/lib/toolsSession';
import { SUBSTANCE_SELECT } from '@/lib/chemical/sanitize';
import { assertStorageArea, prepareSubstance } from '@/lib/chemical/access';
import { REGISTER_SELECT, toRegisterRow, type RegisterSource } from '@/lib/chemical/register';
import { LABEL_SELECT, type LabelSource } from '@/lib/chemical/label';
import type { LabelSnapshot } from '@/lib/chemical/label-versions';
import type { ChemBulkAreaItem, ChemRegisterRow } from '@/lib/types';
export const dynamic = 'force-dynamic';
const PAGE = 1000; // PostgREST returns at most this many rows per request
const BULK_MAX = 500;
const LABELS_MAX = 200;
const noStore = { 'Cache-Control': 'private, no-store' };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const chunks = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

export async function GET(request: NextRequest) {
  try {
    const actor = await requireModuleActor(request, 'chemical', 'Chemical Management');
    const sp = request.nextUrl.searchParams;
    const companyId = sp.get('company_id');
    assertCompany(actor, companyId);
    const demo = sp.get('demo') === '1';
    if (sp.get('view') === 'register') {
      // The register list: light rows, every page of them, and how many demo records there are to look at.
      const db = getSupabaseServer();
      const scoped = (columns: string, isDemo: boolean) => {
        const q = db.from('chem_substances').select(columns).eq('is_active', true).eq('is_demo', isDemo);
        return companyId === 'all' ? q : q.eq('company_id', companyId);
      };
      const page = (from: number) => scoped(REGISTER_SELECT, demo).order('name').order('id').range(from, from + PAGE - 1);
      const [demoIds, first] = await Promise.all([scoped('id', true).limit(PAGE), page(0)]);
      if (demoIds.error) throw demoIds.error;
      const rows: ChemRegisterRow[] = [];
      for (let result = first, from = 0; ; from += PAGE, result = await page(from)) {
        if (result.error) throw result.error;
        const batch = (result.data || []) as unknown as RegisterSource[];
        rows.push(...batch.map(toRegisterRow));
        if (batch.length < PAGE) break;
      }
      return NextResponse.json({ data: rows, demo_count: demoIds.data?.length || 0 }, { headers: noStore });
    }
    if (sp.get('view') === 'labels') {
      // Everything needed to print labels for several substances: the records and the last label saved for each.
      const ids = [...new Set((sp.get('ids') || '').split(',').filter(Boolean))];
      if (companyId === 'all' || !ids.length || ids.length > LABELS_MAX || !ids.every(id => uuid.test(id))) throw new AccessError(`พิมพ์ฉลากได้ครั้งละ 1–${LABELS_MAX} รายการ`, 400);
      const db = getSupabaseServer();
      const records: LabelSource[] = [];
      const latest = new Map<string, LabelSnapshot>();
      await Promise.all(chunks(ids, 100).map(async part => {
        const [found, saved] = await Promise.all([
          db.from('chem_substances').select(LABEL_SELECT).eq('company_id', companyId).eq('is_active', true).in('id', part),
          db.from('chem_label_versions').select('substance_id,version,snapshot').eq('company_id', companyId).in('substance_id', part).order('version', { ascending: false }).limit(PAGE),
        ]);
        if (found.error) throw found.error;
        if (saved.error) throw saved.error;
        records.push(...(found.data || []) as unknown as LabelSource[]);
        for (const v of (saved.data || []) as { substance_id: string; snapshot: LabelSnapshot }[]) if (!latest.has(v.substance_id)) latest.set(v.substance_id, v.snapshot);
      }));
      return NextResponse.json({ data: records.map(substance => ({ substance, saved: latest.get(substance.id) || null })) }, { headers: noStore });
    }
    let q = getSupabaseServer().from('chem_substances').select(SUBSTANCE_SELECT).order('name');
    if (companyId !== 'all') q = q.eq('company_id', companyId);
    if (sp.get('include_inactive') !== '1') q = q.eq('is_active', true);
    q = q.eq('is_demo', demo);
    const { data, error } = await q;
    if (error) throw error;
    return NextResponse.json({ data });
  } catch (e) { return apiError(e); }
}
export async function POST(request: NextRequest) {
  try {
    const actor = await requireModuleActor(request, 'chemical', 'Chemical Management');
    const row = await prepareSubstance(await request.json(), actor);
    const { data, error } = await getSupabaseServer().from('chem_substances').insert(row).select(SUBSTANCE_SELECT).single();
    if (error) throw error;
    return NextResponse.json({ data }, { status: 201 });
  } catch (e) { return apiError(e); }
}

/**
 * Put many substances of one company in a storage area at once (or back where each one was: the same call undoes it).
 * A record that somebody changed since the caller loaded it is left alone and returned in `conflicts` with its latest values.
 */
export async function PUT(request: NextRequest) {
  try {
    const actor = await requireModuleActor(request, 'chemical', 'Chemical Management');
    const body = (await request.json()) as { company_id?: unknown; items?: unknown };
    const companyId = body.company_id;
    assertCompany(actor, companyId, true);
    const items = (Array.isArray(body.items) ? body.items : []) as Partial<ChemBulkAreaItem>[];
    if (!items.length || items.length > BULK_MAX) throw new AccessError(`เลือกได้ครั้งละ 1–${BULK_MAX} รายการ`, 400);
    const wanted = new Map<string, ChemBulkAreaItem>();
    for (const item of items) {
      const area = item?.storage_area_id;
      if (!item || typeof item.id !== 'string' || !uuid.test(item.id) || typeof item.expected_updated_at !== 'string'
        || (area !== null && (typeof area !== 'string' || !uuid.test(area)))) throw new AccessError('ข้อมูลรายการที่เลือกไม่ถูกต้อง', 400);
      wanted.set(item.id, { id: item.id, expected_updated_at: item.expected_updated_at, storage_area_id: area });
    }
    const db = getSupabaseServer();
    const areas = [...new Set([...wanted.values()].map(i => i.storage_area_id))];
    for (const area of areas) if (area) await assertStorageArea(area, companyId);

    const mine = () => db.from('chem_substances').select(REGISTER_SELECT).eq('company_id', companyId).eq('is_active', true);
    const current = new Map<string, RegisterSource>();
    for (const ids of chunks([...wanted.keys()], 100)) {
      const { data, error } = await mine().in('id', ids);
      if (error) throw error;
      for (const row of (data || []) as unknown as RegisterSource[]) current.set(row.id, row);
    }
    if (current.size < wanted.size) throw new AccessError('บางรายการไม่อยู่ในทะเบียนของบริษัทนี้แล้ว กรุณาโหลดหน้าใหม่', 404);
    const fresh = (row: RegisterSource) => row.updated_at === wanted.get(row.id)!.expected_updated_at;
    const saved: ChemRegisterRow[] = [];
    for (const area of areas) {
      const ids = [...wanted.values()].filter(i => i.storage_area_id === area && fresh(current.get(i.id)!)).map(i => i.id);
      for (const part of chunks(ids, 100)) {
        // Same consequence as a change in the form: an earlier sign-off no longer covers the record.
        const { data, error } = await db.from('chem_substances').update({ storage_area_id: area, review_status: 'unreviewed', reviewed_by: null, reviewed_at: null })
          .eq('company_id', companyId).eq('is_active', true).in('id', part).select(REGISTER_SELECT);
        if (error) throw error;
        saved.push(...((data || []) as unknown as RegisterSource[]).map(toRegisterRow));
      }
    }
    const conflicts = [...current.values()].filter(row => !fresh(row)).map(toRegisterRow);
    return NextResponse.json({ data: saved, conflicts });
  } catch (e) { return apiError(e); }
}
