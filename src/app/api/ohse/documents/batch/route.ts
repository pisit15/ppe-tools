import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { apiError, assertCompany, AccessError } from '@/lib/toolsSession';
import { cleanDocumentInput, db, getSection, objectSize, requireOhseStaff, restoreReplacedBy, uuid } from '@/lib/ohse/server';
import type { OhseDocumentInput, OhseSectionRow } from '@/lib/ohse/types';

export const dynamic = 'force-dynamic';

const MAX = 50;

/**
 * POST { company_id, items: [{ ...document, replaces_id? }] } — several uploaded files at once.
 * replaces_id = the row becomes a new version; the old one is kept as superseded. All rows are saved or none.
 */
export async function POST(request: NextRequest) {
  try {
    const actor = await requireOhseStaff(request);
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const company = String(body?.company_id || '');
    assertCompany(actor, company, true);
    const items = Array.isArray(body?.items) ? body.items as Record<string, unknown>[] : [];
    if (!items.length || items.length > MAX) throw new AccessError(`เพิ่มได้ครั้งละ 1–${MAX} ไฟล์`, 400);

    const sections = new Map<string, OhseSectionRow>(), replaced: { oldId: string; newId: string }[] = [];
    const rows: (OhseDocumentInput & { id: string })[] = [];
    for (const item of items) {
      const input = cleanDocumentInput(item, false), sectionId = uuid(input.section_id, 'หมวด');
      if (!sections.has(sectionId)) sections.set(sectionId, await getSection(company, sectionId));
      const section = sections.get(sectionId)!;
      if (section.kind === 'folder' || section.kind === 'link') throw new AccessError(`หมวด ${section.code} ไม่มีทะเบียนเอกสาร เลือกหมวดย่อย`, 400);
      if (!input.file_path || !input.file_path.startsWith(`${company}/`)) throw new AccessError(`ไม่มีไฟล์ของ ${input.title}`, 400);
      const id = randomUUID();
      if (item.replaces_id) replaced.push({ oldId: uuid(item.replaces_id, 'ฉบับเดิม'), newId: id });
      rows.push({ ...input, id });
    }
    if (new Set(replaced.map(r => r.oldId)).size !== replaced.length) throw new AccessError('มี 2 ไฟล์ที่เลือกแทนฉบับเดิมฉบับเดียวกัน', 400);

    const client = db();
    if (replaced.length) {
      const { data, error } = await client.from('ohse_documents').select('id').eq('company_id', company).eq('status', 'current').in('id', replaced.map(r => r.oldId));
      if (error) throw error;
      if ((data || []).length !== replaced.length) throw new AccessError('ฉบับเดิมที่เลือกแทนถูกเปลี่ยนไปแล้ว กรุณาโหลดหน้าใหม่', 409);
    }
    const sizes = await Promise.all(rows.map(r => objectSize(r.file_path!)));
    rows.forEach((r, i) => {
      if (!sizes[i]) throw new AccessError(`อัปโหลด ${r.file_name || r.title} ไม่ครบ กรุณาลองใหม่`, 400);
      r.file_size = sizes[i];
    });

    const { data, error } = await client.from('ohse_documents')
      .insert(rows.map(r => ({ ...r, company_id: company, created_by: actor.displayName, source: 'manual' }))).select('*');
    if (error) throw error;
    try {
      for (const r of replaced) {
        const { error: failed } = await client.from('ohse_documents').update({ status: 'superseded', superseded_by: r.newId, updated_at: new Date().toISOString() })
          .eq('id', r.oldId).eq('company_id', company);
        if (failed) throw failed;
      }
    } catch (failed) {
      const ids = rows.map(r => r.id);
      await restoreReplacedBy(company, ids);
      await client.from('ohse_documents').delete().eq('company_id', company).in('id', ids);
      throw failed;
    }
    return NextResponse.json({ data }, { status: 201 });
  } catch (error) { return apiError(error); }
}
