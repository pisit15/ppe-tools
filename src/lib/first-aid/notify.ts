// LINE message to chosen people each time medicine is taken from a point. Server only. Never throws to the caller:
// a failed message must not fail the dispense, so every entry point catches and logs.
//
// Recipients are EA SHE Tools accounts linked to the LINE OA (line_links). The settings keep the account
// ('company_users:<id>'), not the LINE user id, and the link and the account are checked again at every send:
// someone who unlinks or is deactivated stops receiving without anyone editing the list.
import { pushMessages } from '@/lib/line/push';
import type { LineMessage, Json } from '@/lib/line/flex';
import type { getSupabaseServer } from '@/lib/supabase';
import { itemStatus, personLabel, type ItemStatusKey } from './model';
import { faDate } from './thai-date';
import type { FaItem, FaLot, FaThreshold, PersonSnapshot } from './types';

type DB = ReturnType<typeof getSupabaseServer>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
type SendResult = { status: number; error?: string };

export const NOTIFY_MAX_PEOPLE = 20;
type Source = 'company_users' | 'tools_users' | 'admin_accounts';
const SITE = 'https://tools.eashe.org/first-aid';
const MAX_STOCK_ROWS = 15;
const MAX_TAKEN_ROWS = 8;

export type NotifyCandidate = { key: string; name: string; companyId: string; admin: boolean };
export type NotifySettings = { enabled: boolean; people: string[]; candidates: NotifyCandidate[]; recent: { at: string; kind: string; target: string; ok: boolean; error: string }[] };

export function parsePersonKey(key: string): { source: Source; id: string } | null {
  const m = /^(company_users|tools_users|admin_accounts):([A-Za-z0-9-]{1,64})$/.exec(key);
  return m ? { source: m[1] as Source, id: m[2] } : null;
}

const hasFirstAid = (row: Row) => !Array.isArray(row.allowed_modules) || row.allowed_modules.length === 0 || row.allowed_modules.includes('first-aid');

/**
 * Linked LINE accounts that may receive this company's messages: active accounts of the company with the First Aid
 * module, and group admins. Keyed by account. `lineUserIds` are only used inside this module, never sent to a page.
 *
 * One person often has an account in several companies (the admin "หลายบริษัท" flow: same table, same username, same
 * password hash — the rule of accountCompanies.ts) but linked LINE through only one of them. Such a person counts as
 * linked for every company where they have an account, under that company's own account key.
 */
async function linkedAccounts(db: DB, companyId: string): Promise<(NotifyCandidate & { lineUserIds: string[] })[]> {
  // One account can be linked from more than one LINE user (a person with two phones or two LINE accounts): each gets the message.
  const out: (NotifyCandidate & { lineUserIds: string[] })[] = [];
  const push = (c: NotifyCandidate, lineUserId: string) => {
    const found = out.find(o => o.key === c.key);
    if (!found) out.push({ ...c, lineUserIds: [lineUserId] }); else if (!found.lineUserIds.includes(lineUserId)) found.lineUserIds.push(lineUserId);
  };
  // Group admins: linked directly.
  const { data: adminLinks, error: adminErr } = await db.from('line_links').select('line_user_id,account_id').eq('account_source', 'admin_accounts');
  if (adminErr) throw adminErr;
  if (adminLinks?.length) {
    const { data: admins, error } = await db.from('admin_accounts').select('id,username,display_name,is_active').in('id', (adminLinks as Row[]).map(l => l.account_id));
    if (error) throw error;
    for (const link of adminLinks as Row[]) {
      const acc = ((admins || []) as Row[]).find(a => String(a.id) === String(link.account_id));
      if (acc && acc.is_active !== false) push({ key: `admin_accounts:${acc.id}`, name: acc.display_name && acc.display_name !== acc.username ? `${acc.display_name} (${acc.username})` : String(acc.username), companyId: 'admin', admin: true }, String(link.line_user_id));
    }
  }
  for (const source of ['company_users', 'tools_users'] as const) {
    // tools_users has no allowed_modules column: those accounts have every module (toolsSession reads a missing list as all).
    const { data: rows, error } = await db.from(source).select(source === 'company_users' ? 'id,username,display_name,is_active,company_id,allowed_modules,password' : 'id,username,display_name,is_active,company_id,password').eq('company_id', companyId).eq('is_active', true);
    if (error) throw error;
    const mine = ((rows || []) as Row[]).filter(hasFirstAid);
    if (!mine.length) continue;
    const { data: links, error: linkErr } = await db.from('line_links').select('line_user_id,account_id,company_id').eq('account_source', source);
    if (linkErr) throw linkErr;
    const elsewhere = ((links || []) as Row[]).filter(l => String(l.company_id) !== companyId);
    const { data: others, error: otherErr } = elsewhere.length ? await db.from(source).select('id,username,password,is_active').in('id', elsewhere.map(l => l.account_id)) : { data: [], error: null };
    if (otherErr) throw otherErr;
    for (const acc of mine) {
      const name = String(acc.display_name || acc.username);
      const sameUser = (o: Row) => o.is_active !== false && !!acc.password && o.password === acc.password && String(o.username).toLowerCase() === String(acc.username).toLowerCase();
      const via = [...((links || []) as Row[]).filter(l => String(l.company_id) === companyId && String(l.account_id) === String(acc.id)),
        ...elsewhere.filter(l => ((others || []) as Row[]).some(o => String(o.id) === String(l.account_id) && sameUser(o)))];
      for (const l of via) push({ key: `${source}:${acc.id}`, name, companyId, admin: false }, String(l.line_user_id));
    }
  }
  return out.sort((a, b) => Number(a.admin) - Number(b.admin) || a.name.localeCompare(b.name, 'th'));
}

/** What the settings card shows. */
export async function loadNotifySettings(db: DB, companyId: string): Promise<NotifySettings> {
  const [{ data: s, error }, candidates, { data: log }] = await Promise.all([
    db.from('fa_company_settings').select('notify_enabled,notify_line_people').eq('company_id', companyId).maybeSingle(),
    linkedAccounts(db, companyId),
    db.from('fa_notify_log').select('kind,target,http_status,error,sent_at').eq('company_id', companyId).eq('channel', 'line').order('sent_at', { ascending: false }).limit(5),
  ]);
  if (error) throw error;
  const names = new Map(candidates.map(c => [c.key, c.name]));
  return {
    enabled: !!s?.notify_enabled,
    people: ((s?.notify_line_people as string[] | null) || []).filter(k => !!parsePersonKey(k)),
    candidates: candidates.map(({ lineUserIds: _drop, ...c }) => { void _drop; return c; }),
    recent: ((log || []) as Row[]).map(r => ({ at: String(r.sent_at), kind: String(r.kind), target: names.get(String(r.target)) || 'ผู้รับที่ไม่ได้อยู่ในรายชื่อแล้ว', ok: Number(r.http_status) >= 200 && Number(r.http_status) < 300, error: String(r.error || '').slice(0, 120) })),
  };
}

/** Settings save. Only accounts that are currently eligible can be chosen. */
export async function saveNotifySettings(db: DB, companyId: string, enabled: boolean, people: string[]) {
  if (people.length > NOTIFY_MAX_PEOPLE) throw new Error(`เลือกผู้รับได้ไม่เกิน ${NOTIFY_MAX_PEOPLE} คน`);
  const allowed = new Set((await linkedAccounts(db, companyId)).map(c => c.key));
  const chosen = [...new Set(people)].filter(k => allowed.has(k));
  const { error } = await db.from('fa_company_settings').update({ notify_enabled: enabled, notify_line_people: chosen }).eq('company_id', companyId);
  if (error) throw error;
  return chosen;
}

async function send(db: DB, companyId: string, documentId: string | null, kind: 'issue' | 'test', key: string, lineUserIds: string[], message: LineMessage): Promise<SendResult> {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN || '';
  let result: SendResult = { status: 0, error: 'LINE_CHANNEL_ACCESS_TOKEN missing' };
  // One log line per account: the first failure is kept, otherwise the last success.
  if (token) {
    const results: SendResult[] = [];
    for (const id of lineUserIds) results.push(await pushMessages(id, [message], token));
    result = results.find(r => r.status < 200 || r.status >= 300) || results[results.length - 1] || { status: 0, error: 'no LINE user' };
  }
  // The log names the account, not the LINE user id.
  await db.from('fa_notify_log').insert([{ company_id: companyId, document_id: documentId, kind, channel: 'line', target: key, http_status: result.status, error: result.error || null }]);
  return result;
}

// ---------- the message ----------

export type TakenLine = { name: string; quantity: number; unit: string; uses: boolean };
export type StockLine = { name: string; balance: number; min: number; unit: string; key: ItemStatusKey; expiredQty: number };

const STATUS: Record<ItemStatusKey, { label: string; color: string; order: number }> = {
  out: { label: 'หมด', color: '#E15759', order: 0 },
  expired: { label: 'หมดอายุ', color: '#E15759', order: 1 },
  open_expired: { label: 'ขวดเปิดเกินกำหนด', color: '#E15759', order: 2 },
  low: { label: 'ต้องเติม', color: '#F28E2B', order: 3 },
  pending: { label: 'รอวันหมดอายุ', color: '#666666', order: 4 },
  ok: { label: 'พอ', color: '#59A14F', order: 5 },
};
const txt = (text: string, extra: Record<string, Json> = {}): Json => ({ type: 'text', text: text || ' ', wrap: true, size: 'sm', color: '#333333', ...extra });
const row = (left: string, right: string, color = '#333333'): Json => ({ type: 'box', layout: 'horizontal', spacing: 'sm', contents: [txt(left, { flex: 5 }), txt(right, { flex: 3, align: 'end', color })] });

/** Pure: the Flex message for one dispense. Exported for tests. */
export function dispenseMessage(p: { company: string; point: string; date: string; time: string; who: string; taken: TakenLine[]; stock: StockLine[]; test?: boolean }): LineMessage {
  const sorted = [...p.stock].sort((a, b) => STATUS[a.key].order - STATUS[b.key].order || a.name.localeCompare(b.name, 'th'));
  const attention = sorted.filter(s => s.key !== 'ok');
  const shown = sorted.slice(0, MAX_STOCK_ROWS);
  const taken = p.taken.slice(0, MAX_TAKEN_ROWS);
  const takenText = p.taken.map(t => `${t.name} ${t.uses ? `ใช้ ${t.quantity} ครั้ง` : `${t.quantity} ${t.unit}`}`).join(', ');
  const body: Json[] = [
    txt(`${p.point} · ${faDate(p.date)} ${p.time}`, { color: '#666666', size: 'xs' }),
    txt(p.who ? `ผู้เบิก: ${p.who}` : 'ผู้เบิก: ไม่ระบุ', { margin: 'sm' }),
    { type: 'separator', margin: 'md' },
    txt('ยาที่เบิก', { weight: 'bold', margin: 'md' }),
    ...taken.map(t => row(t.name, t.uses ? `ใช้ ${t.quantity} ครั้ง` : `${t.quantity} ${t.unit}`)),
    ...(p.taken.length > taken.length ? [txt(`และอีก ${p.taken.length - taken.length} รายการ`, { color: '#666666', size: 'xs' })] : []),
    { type: 'separator', margin: 'md' },
    txt(attention.length ? `ยาคงเหลือที่จุดนี้ · ต้องดูแล ${attention.length} รายการ` : 'ยาคงเหลือที่จุดนี้ · พอทุกรายการ', { weight: 'bold', margin: 'md' }),
    ...shown.map(s => row(s.name, `${s.balance}${s.min ? `/${s.min}` : ''} ${s.unit}${s.key === 'ok' ? '' : ` · ${STATUS[s.key].label}`}`, STATUS[s.key].color)),
    ...(sorted.length > shown.length ? [txt(`และอีก ${sorted.length - shown.length} รายการ (พอ) · ดูทั้งหมดในระบบ`, { color: '#666666', size: 'xs' })] : []),
  ];
  return {
    type: 'flex',
    altText: `${p.test ? '[ทดสอบ] ' : ''}เบิกยา ${p.company} · ${p.point}: ${takenText}`.slice(0, 400),
    contents: {
      type: 'bubble', size: 'mega',
      header: { type: 'box', layout: 'vertical', backgroundColor: '#2F6B4F', paddingAll: '14px', contents: [txt(`${p.test ? '[ทดสอบ] ' : ''}มีการเบิกยา · ${p.company}`, { color: '#FFFFFF', weight: 'bold', size: 'md' })] },
      body: { type: 'box', layout: 'vertical', spacing: 'xs', contents: body },
      footer: { type: 'box', layout: 'vertical', contents: [{ type: 'button', style: 'link', height: 'sm', action: { type: 'uri', label: 'เปิด First Aid', uri: SITE } }] },
    },
  };
}

// ---------- reading what happened and what is left ----------

function asItem(r: Row): FaItem {
  return { id: r.id, name: r.name, generic: '', description: '', category: r.category, unit: r.unit, min: r.min, trackExpiry: r.track_expiry, icon: '' as FaItem['icon'], imageUrl: null, hasImage: false, imageDefault: false, imageSource: '', dispenseMode: r.dispense_mode || 'unit', openLifeDays: r.open_life_days ?? null, containerMl: null, useMl: null, usageNote: '', warningNote: '' } as FaItem;
}

async function pointStock(db: DB, companyId: string, locationId: string, asOf: string): Promise<StockLine[]> {
  const [lotsRes, thrRes] = await Promise.all([
    db.from('fa_lots').select('id,item_id,location_id,code,expiry,quantity').eq('company_id', companyId).eq('location_id', locationId).gt('quantity', 0),
    db.from('fa_location_items').select('item_id,location_id,min,opened_at,opened_lot_code,opened_expiry').eq('company_id', companyId).eq('location_id', locationId),
  ]);
  if (lotsRes.error) throw lotsRes.error; if (thrRes.error) throw thrRes.error;
  const lots: FaLot[] = ((lotsRes.data || []) as Row[]).map(r => ({ id: r.id, itemId: r.item_id, locationId: r.location_id, code: r.code, expiry: r.expiry, quantity: r.quantity }));
  const thresholds: FaThreshold[] = ((thrRes.data || []) as Row[]).map(r => ({ itemId: r.item_id, locationId: r.location_id, min: r.min, openedAt: r.opened_at ?? null, openedLotCode: r.opened_lot_code || '', openedExpiry: r.opened_expiry ?? null }));
  const ids = [...new Set([...lots.map(l => l.itemId), ...thresholds.map(t => t.itemId)])];
  if (!ids.length) return [];
  const { data: itemRows, error } = await db.from('fa_items').select('id,name,category,unit,min,track_expiry,dispense_mode,open_life_days,active').eq('company_id', companyId).in('id', ids);
  if (error) throw error;
  // Fixed equipment is not dispensed and is checked on inspections, so it is left out of the medicine summary.
  const items = ((itemRows || []) as Row[]).filter(r => r.active && r.dispense_mode !== 'fixed').map(asItem);
  const state = { lots, items, thresholds, asOf };
  return items.map(item => { const st = itemStatus(state, item, locationId); return { name: item.name, balance: st.balance, min: st.min, unit: item.unit, key: st.key, expiredQty: st.expiredQty }; })
    .filter(s => s.balance > 0 || s.min > 0 || s.key !== 'ok');
}

const bangkok = (iso: string) => new Date(Date.parse(iso) + 7 * 3600 * 1000).toISOString();

async function dispenseFor(db: DB, companyId: string, documentId: string) {
  const { data: doc, error } = await db.from('fa_documents').select('id,kind,location_id,date,requester,created_at,voided_at').eq('company_id', companyId).eq('id', documentId).maybeSingle();
  if (error) throw error;
  if (!doc || doc.kind !== 'issue' || doc.voided_at) return null;
  const [movRes, locRes, coRes] = await Promise.all([
    db.from('fa_movements').select('item_id,quantity,usage').eq('company_id', companyId).eq('document_id', documentId),
    db.from('fa_locations').select('name').eq('company_id', companyId).eq('id', doc.location_id).maybeSingle(),
    db.from('company_settings').select('company_name').eq('company_id', companyId).maybeSingle(),
  ]);
  if (movRes.error) throw movRes.error;
  const moves = (movRes.data || []) as Row[];
  const { data: itemRows } = await db.from('fa_items').select('id,name,unit').eq('company_id', companyId).in('id', [...new Set(moves.map(m => m.item_id))]);
  const byId = new Map(((itemRows || []) as Row[]).map(r => [String(r.id), r]));
  // A self-service pick split over several lots arrives as one line per lot: show one line per item.
  const taken = new Map<string, TakenLine>();
  for (const m of moves) {
    const it = byId.get(String(m.item_id)); const k = `${m.item_id}:${m.usage === 'use' ? 'use' : 'qty'}`;
    const prev = taken.get(k);
    taken.set(k, { name: String(it?.name || '?'), unit: String(it?.unit || ''), uses: m.usage === 'use', quantity: (prev?.quantity || 0) + Number(m.quantity) });
  }
  const at = bangkok(String(doc.created_at));
  return {
    company: String(coRes.data?.company_name || companyId.toUpperCase()), point: String(locRes.data?.name || ''), locationId: String(doc.location_id),
    date: String(doc.date), time: at.slice(11, 16), who: personLabel(doc.requester as PersonSnapshot | null), taken: [...taken.values()], asOf: at.slice(0, 10),
  };
}

/** After a dispense is saved. Sends nothing unless the company switched it on and chose people. */
export async function notifyDispense(db: DB, companyId: string, documentId: string) {
  try {
    const { data: s } = await db.from('fa_company_settings').select('notify_enabled,notify_line_people').eq('company_id', companyId).maybeSingle();
    const people = ((s?.notify_line_people as string[] | null) || []);
    if (!s?.notify_enabled || !people.length) return;
    const d = await dispenseFor(db, companyId, documentId);
    if (!d) return;
    const recipients = (await linkedAccounts(db, companyId)).filter(c => people.includes(c.key));
    if (!recipients.length) return;
    const message = dispenseMessage({ ...d, stock: await pointStock(db, companyId, d.locationId, d.asOf) });
    for (const r of recipients) await send(db, companyId, documentId, 'issue', r.key, r.lineUserIds, message);
  } catch (e) { console.error('first aid notify failed', e instanceof Error ? e.message : e); }
}

/** Settings "send test": a sample built from the company's first point, to one chosen person. */
export async function notifyTest(db: DB, companyId: string, key: string): Promise<SendResult> {
  const r = (await linkedAccounts(db, companyId)).find(c => c.key === key);
  if (!r) return { status: 0, error: 'ผู้รับนี้ยังไม่ได้ผูก LINE หรือไม่มีสิทธิ์ First Aid ของบริษัทนี้' };
  const { data: loc } = await db.from('fa_locations').select('id,name').eq('company_id', companyId).eq('active', true).neq('type', 'ทะเบียนประวัติ').order('created_at').limit(1).maybeSingle();
  const { data: co } = await db.from('company_settings').select('company_name').eq('company_id', companyId).maybeSingle();
  const now = bangkok(new Date().toISOString());
  const stock = loc ? await pointStock(db, companyId, String(loc.id), now.slice(0, 10)) : [];
  const message = dispenseMessage({ company: String(co?.company_name || companyId.toUpperCase()), point: String(loc?.name || 'จุดปฐมพยาบาล'), date: now.slice(0, 10), time: now.slice(11, 16), who: 'ตัวอย่าง (ข้อความทดสอบ)', taken: [{ name: 'ตัวอย่างรายการยา', quantity: 1, unit: 'เม็ด', uses: false }], stock, test: true });
  return send(db, companyId, null, 'test', r.key, r.lineUserIds, message);
}
