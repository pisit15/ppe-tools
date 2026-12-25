import { createHash, randomBytes } from 'node:crypto';
import { NextRequest, NextResponse, after } from 'next/server';
import QRCode from 'qrcode';
import { getSupabaseServer } from '@/lib/supabase';
import { AccessError, assertCompany, assertSameOrigin, requireModuleActor, type ToolsActor } from '@/lib/toolsSession';
import { FirstAidInputError, allowedKeys, bangkokDate, bool, calendarDate, integer, manualPerson, parseTransaction, readJsonBody, record, text, uuid } from './validation';
import { FA_ANON_DEPARTMENT, FA_ANON_NAME, FA_ICONS, type FaCountInput, type FaDefaultImage, type FaIcon, type FaItem, type FaEvent, type FaOverview, type FaOverviewCompany, type FirstAidEmployee, type PersonSnapshot, type TransactionInput, type TransactionLine } from './types';
import { normalizeName, parseKeywords, pickDefault, suggestKeyword } from './default-images';
import { itemStatus, openedContainers } from './model';
import { HEALTH_GROUPS } from './health';
import { foldName } from './names';
import { findEmployee, foldCode, namesForQr, registerOf, type NameHit } from './register';
import { countVisits, upToDay, visitsOf, type Visit } from './visits';
import { NOTIFY_MAX_PEOPLE, loadNotifySettings, notifyDispense, notifyTest, parsePersonKey, saveNotifySettings } from './notify';

type DB = ReturnType<typeof getSupabaseServer>;
// Database JSON is normalized at the API boundary; no database record is returned wholesale.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
// public_token is read only to tell whether the QR can be shown again; mapLocation never copies it out.
const LOCATION_COLUMNS = 'id,company_id,name,type,area,issue_mode,last_checked,inspection_issue,active,public_token_hash,public_token,require_requester';
const ITEM_COLUMNS = 'id,company_id,name,generic,category,unit,min,track_expiry,active,description,icon,image_path,image_source,dispense_mode,open_life_days,container_ml,use_ml,usage_note,warning_note';
const THRESHOLD_COLUMNS = 'id,item_id,location_id,min,opened_at,opened_lot_code,opened_expiry';
export const FA_IMAGE_BUCKET = 'first-aid-images';
const IMAGE_URL_SECONDS = 60 * 60;
/** Pseudo-location holding imported company-wide history; hidden from pickers. */
export const FA_REGISTER_TYPE = 'ทะเบียนประวัติ';
const DOCUMENT_COLUMNS = 'id,company_id,kind,location_id,destination_id,date,actor_key,actor_name,recording_mode,requester,recipient_person,on_behalf,note,created_at,voided_at,voided_by_name,void_reason';
const ISSUE_REPORT_COLUMNS = 'id,location_id,kind,detail,reporter_name,reporter_department,source,status,created_at,closed_at,closed_by_name,closed_note';
const MOVEMENT_COLUMNS = 'id,company_id,document_id,item_id,location_id,destination_id,quantity,allocations,usage,created_at';

export const firstAidJson = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store, max-age=0', 'Pragma': 'no-cache', 'X-Content-Type-Options': 'nosniff' } });

export function firstAidFailure(error: unknown) {
  if (error instanceof AccessError || error instanceof FirstAidInputError) return firstAidJson({ error: error.message }, error.status);
  const e = error as { code?: string; message?: string };
  if (e?.code === 'P0001') return firstAidJson({ error: String(e.message || 'ตรวจสอบข้อมูลรายการอีกครั้ง').slice(0, 200) }, 400);
  if (e?.code === '23505' || e?.code === '40001' || e?.code === '40P01') return firstAidJson({ error: 'ข้อมูลเปลี่ยนแปลงหรือมีรายการซ้ำ กรุณาโหลดใหม่แล้วลองอีกครั้ง' }, 409);
  if (['23503', '23514', '22P02', '22007', '22008'].includes(e?.code || '')) return firstAidJson({ error: 'ข้อมูลไม่ถูกต้อง หรือรายการไม่อยู่ในบริษัทนี้' }, 400);
  console.error('First aid API failed', { code: e?.code || 'unknown' });
  return firstAidJson({ error: 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่' }, 500);
}

export async function firstAidActor(request: NextRequest, write = false) {
  const actor = await requireModuleActor(request, 'first-aid', 'First Aid & Medicine Control');
  const companyId = request.nextUrl.searchParams.get('company_id') || (!actor.isAdmin ? actor.companyId : '');
  assertCompany(actor, companyId, true);
  if (write) assertSameOrigin(request);
  return { actor, companyId };
}

function check<T>(result: { data: T; error: unknown }): T {
  if (result.error) throw result.error;
  return result.data;
}

function checkOne<T>(result: { data: T; error: unknown }): NonNullable<T> {
  const data = check(result);
  if (data == null) throw new FirstAidInputError('ไม่พบรายการที่ต้องการ', 404);
  return data as NonNullable<T>;
}

async function allRows(db: DB, table: string, columns: string, companyId: string, filters: Record<string, string | boolean> = {}): Promise<Row[]> {
  const rows: Row[] = [];
  for (let offset = 0; ; offset += 1000) {
    let query = db.from(table).select(columns).eq('company_id', companyId).order('id').range(offset, offset + 999);
    for (const [key, value] of Object.entries(filters)) query = query.eq(key, value);
    const page = check(await query) || [];
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

const REGISTER_COLUMNS = 'id,emp_code,first_name,last_name,department,is_active';
const PPE_COLUMNS = 'id,employee_code,name,department,is_active';
/** Cells pasted from Excel carry tabs and double spaces. */
const oneLine = (value: unknown) => String(value || '').replace(/\s+/g, ' ').trim();
const fromRegister = (row: Row): FirstAidEmployee => ({ id: `company:${row.id}`, code: oneLine(row.emp_code), name: oneLine(`${row.first_name || ''} ${row.last_name || ''}`), department: oneLine(row.department) });
const fromPpe = (row: Row): FirstAidEmployee => ({ id: `ppe:${row.id}`, code: oneLine(row.employee_code), name: oneLine(row.name), department: oneLine(row.department) });

/** The company's register first, then whoever only the PPE list has. Two rows with one code and one name are one person. */
function mergeEmployees(register: Row[], ppe: Row[]): FirstAidEmployee[] {
  const seen = new Set<string>(); const people: FirstAidEmployee[] = [];
  for (const [rows, main] of [[register.map(fromRegister), true], [ppe.map(fromPpe), false]] as const) for (const e of rows) {
    const code = foldCode(e.code); const name = foldName(e.name); if (!name) continue;
    if (seen.has(`${code}|${name}`) || (!main && seen.has(code || name))) continue;
    seen.add(`${code}|${name}`).add(code || name); people.push(e);
  }
  return people.sort((a, b) => a.name.localeCompare(b.name, 'th'));
}
/** Who works there now, and who has left: the reports still count a former employee's old tickets as one person. */
function staffOf(register: Row[], ppe: Row[]) {
  const those = (active: boolean) => mergeEmployees(register.filter(row => !!row.is_active === active), ppe.filter(row => !!row.is_active === active));
  return { employees: those(true), formerEmployees: those(false) };
}
async function companyStaff(db: DB, companyId: string) {
  return staffOf(...await Promise.all([allRows(db, 'company_employees', REGISTER_COLUMNS, companyId), allRows(db, 'ppe_employees', PPE_COLUMNS, companyId)]));
}

/** Department names, and how many people the registers hold, without reading who they are — for the chips on the QR page. */
export async function companyDepartments(db: DB, companyId: string): Promise<{ departments: string[]; people: number }> {
  const [a, b] = await Promise.all([
    db.from('company_employees').select('department').eq('company_id', companyId).eq('is_active', true).limit(2000),
    db.from('ppe_employees').select('department').eq('company_id', companyId).eq('is_active', true).limit(2000),
  ]);
  const names = new Map<string, number>(); const rows = [...(check(a) || []), ...(check(b) || [])] as Row[];
  for (const row of rows) { const d = oneLine(row.department); if (d) names.set(d, (names.get(d) || 0) + 1); }
  return { departments: [...names.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0], 'th')).map(([d]) => d).slice(0, 40), people: rows.length };
}

export function mapLocation(row: Row) {
  const type = String(row.type || 'ตู้ปฐมพยาบาล');
  return { id: row.id, name: row.name, type, area: row.area || '', issueMode: row.issue_mode, lastChecked: row.last_checked, inspectionIssue: row.inspection_issue, hasPublicLink: !!row.public_token_hash, qrViewable: !!row.public_token_hash && !!row.public_token, requireRequester: !!row.require_requester, icon: type.includes('กระเป๋า') ? 'briefcase-medical' : type.includes('คลัง') ? 'package' : 'building', isRegister: type === FA_REGISTER_TYPE };
}
/** Fallback pictogram when no picture was set: from unit/category/name. */
export function guessIcon(row: { name?: string; category?: string; unit?: string }): FaIcon {
  const name = String(row.name || '').toLowerCase(); const unit = String(row.unit || ''); const category = String(row.category || '');
  if (/mask|หน้ากาก/.test(name)) return 'mask';
  if (/ถุงมือ|glove/.test(name)) return 'glove';
  if (/plast|พลาสเตอร์|transpore|micropore|tape|เทป/.test(name)) return 'plaster';
  if (/gauze|ก๊อซ|bandage|ผ้า|สำลี|cotton/.test(name)) return 'gauze';
  if (/cream|ครีม|gel|เจล|ointment|ขี้ผึ้ง/.test(name) || unit === 'หลอด') return 'cream';
  if (unit === 'ซอง') return 'sachet';
  if (unit === 'ขวด' || /syrup|solution|น้ำ|drop|หยอด|spray|สเปรย์/.test(name)) return 'bottle';
  if (unit === 'เม็ด' || unit === 'แคปซูล' || category === 'ยา') return 'pill';
  if (category === 'อุปกรณ์' || unit === 'เครื่อง' || unit === 'อัน') return 'device';
  return 'other';
}
function mapItem(row: Row, imageUrl: string | null = null, imageDefault = false, notes: { usage: string; warning: string } | null = null): FaItem {
  const ownUsage = String(row.usage_note || ''); const ownWarning = String(row.warning_note || '');
  return { id: row.id, name: row.name, generic: row.generic || '', description: row.description || '', category: row.category, unit: row.unit, min: row.min, trackExpiry: row.track_expiry, icon: (row.icon as FaIcon) || guessIcon(row), imageUrl, hasImage: !!row.image_path, imageDefault, imageSource: row.image_source || '', dispenseMode: row.dispense_mode === 'shared' || row.dispense_mode === 'fixed' ? row.dispense_mode : 'unit', openLifeDays: row.open_life_days ?? null, containerMl: row.container_ml ?? null, useMl: row.use_ml ?? null, usageNote: ownUsage || notes?.usage || '', warningNote: ownWarning || notes?.warning || '', usageNoteShared: !ownUsage && !!notes?.usage, warningNoteShared: !ownWarning && !!notes?.warning };
}
/** Shared default pictures live under this prefix of the private bucket; no company id can equal it (ids have no dot). */
const DEFAULT_IMAGE_PREFIX = 'shared.defaults/';
type DefaultRow = { id: string; title: string; keywords: string[]; image_path: string | null; image_source: string; usage_note: string; warning_note: string };
/** The library is decoration: if it cannot be read, items simply fall back to their pictograms. */
async function loadDefaultImages(db: DB): Promise<DefaultRow[]> {
  try {
    const { data, error } = await db.from('fa_default_images').select('id,title,keywords,image_path,image_source,usage_note,warning_note').order('created_at', { ascending: true }).limit(500);
    if (error) throw error;
    return ((data as Row[] | null) || []).filter(row => Array.isArray(row.keywords)) as DefaultRow[];
  } catch (error) { console.error('first-aid: default pictures unavailable', error); return []; }
}
/** Signed read URLs for the given picture files (private bucket), in one storage call. */
async function signImagePaths(db: DB, paths: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter(Boolean))];
  const map = new Map<string, string>();
  if (!unique.length) return map;
  const { data } = await db.storage.from(FA_IMAGE_BUCKET).createSignedUrls(unique, IMAGE_URL_SECONDS);
  for (const entry of data || []) if (entry.signedUrl && entry.path) map.set(entry.path, entry.signedUrl);
  return map;
}
/** An item shows its company's own picture; without one, the shared default whose keyword matches its name. */
async function mapItems(db: DB, rows: Row[], defaults: DefaultRow[] = []): Promise<FaItem[]> {
  // Pictures and notes are matched separately: the best keyword among entries that have a picture, and among entries that have a note.
  const withPicture = defaults.filter(d => d.image_path); const withNotes = defaults.filter(d => d.usage_note || d.warning_note);
  const chosen = rows.map(row => (row.image_path ? { path: row.image_path as string, shared: false } : (() => { const d = withPicture.length ? pickDefault(String(row.name || ''), withPicture) : null; return d?.image_path ? { path: d.image_path, shared: true } : null; })()));
  const urls = await signImagePaths(db, chosen.map(c => c?.path || ''));
  return rows.map((row, index) => {
    const c = chosen[index]; const url = c ? urls.get(c.path) || null : null;
    const n = withNotes.length ? pickDefault(String(row.name || ''), withNotes) : null;
    return mapItem(row, url, !!c?.shared && !!url, n ? { usage: n.usage_note || '', warning: n.warning_note || '' } : null);
  });
}
async function mapDefaultImages(db: DB, defaults: DefaultRow[]): Promise<FaDefaultImage[]> {
  const urls = await signImagePaths(db, defaults.map(d => d.image_path || ''));
  return defaults.map(d => ({ id: d.id, title: d.title, keywords: d.keywords, imageUrl: d.image_path ? urls.get(d.image_path) || null : null, source: d.image_source || '', usageNote: d.usage_note || '', warningNote: d.warning_note || '' }));
}
function mapLot(row: Row) { return { id: row.id, itemId: row.item_id, locationId: row.location_id, code: row.code, expiry: row.expiry, quantity: row.quantity }; }
function mapThreshold(row: Row) { return { itemId: row.item_id, locationId: row.location_id, min: row.min, openedAt: row.opened_at ?? null, openedLotCode: row.opened_lot_code || '', openedExpiry: row.opened_expiry ?? null }; }
/**
 * Uses recorded on each opened shared bottle since it was opened: the "use" lines after the latest "open" line of that
 * item at that point, cancelled tickets left out. Read-only, for the "≈ left in the bottle" estimate.
 */
async function withOpenedUses(db: DB, companyId: string, thresholds: Row[], items: Row[]): Promise<ReturnType<typeof mapThreshold>[]> {
  const shared = new Set(items.filter(row => row.dispense_mode === 'shared').map(row => String(row.id)));
  const open = thresholds.filter(row => row.opened_at && shared.has(String(row.item_id)));
  const mapped = thresholds.map(mapThreshold);
  if (!open.length) return mapped;
  const since = open.map(row => String(row.opened_at)).sort()[0];
  const rows: Row[] = check(await db.from('fa_movements').select('item_id,location_id,usage,quantity,created_at,document_id').eq('company_id', companyId).in('usage', ['open', 'use'])
    .in('item_id', [...new Set(open.map(row => row.item_id))]).gte('created_at', `${since}T00:00:00+07:00`).order('created_at', { ascending: true }).limit(5000)) || [];
  const docIds = [...new Set(rows.map(row => row.document_id))]; const voided = new Set<string>();
  for (let offset = 0; offset < docIds.length; offset += 100) for (const d of check(await db.from('fa_documents').select('id').eq('company_id', companyId).in('id', docIds.slice(offset, offset + 100)).not('voided_at', 'is', null)) || []) voided.add(String(d.id));
  const live = rows.filter(row => !voided.has(String(row.document_id)));
  return mapped.map(t => {
    if (!t.openedAt || !shared.has(String(t.itemId))) return t;
    const here = live.filter(row => String(row.item_id) === String(t.itemId) && String(row.location_id) === String(t.locationId));
    const lastOpen = here.filter(row => row.usage === 'open').pop();
    const uses = here.filter(row => row.usage === 'use' && (!lastOpen || String(row.created_at) > String(lastOpen.created_at))).reduce((sum, row) => sum + Number(row.quantity || 0), 0);
    return { ...t, openedUses: uses };
  });
}
function mapInspection(row: Row) { return { id: row.id, locationId: row.location_id, date: row.date, notes: row.notes || '', hasIssue: row.has_issue, ready: row.ready ?? !row.has_issue, lowItems: row.low_items || [], expiredLots: row.expired_lots || [] }; }
function mapVisit(row: Row) { return { id: row.id, date: row.date, person: row.person, service: row.service, note: row.note || '', timeIn: row.time_in || '', timeOut: row.time_out || '' }; }

export function mapEvent(movement: Row, document: Row) {
  const imported = String(document.actor_key || '').startsWith('excel-import:');
  return {
    id: movement.id, documentId: document.id, date: document.date, datePrecision: String(document.actor_key || '').startsWith('excel-import:month:') ? 'month' : 'day', kind: document.kind, itemId: movement.item_id,
    locationId: movement.location_id, destinationId: movement.destination_id || undefined, quantity: movement.quantity, usage: movement.usage === 'use' || movement.usage === 'open' ? movement.usage : 'stock',
    allocations: movement.allocations || [], requester: document.kind === 'issue' ? document.requester || null : null, recipientPerson: document.kind === 'issue' ? document.recipient_person || null : null,
    recipient: document.recipient_person?.name || '', onBehalf: !!document.on_behalf, note: document.note || '',
    recordedBy: { id: document.actor_key, name: document.actor_name, identityMethod: imported ? 'legacy_import' : document.recording_mode === 'self_service' ? 'self_declared' : 'authenticated_session' },
    recordingMode: imported ? 'legacy' : document.recording_mode, recordedAt: document.created_at,
    voided: document.voided_at ? { at: document.voided_at, by: document.voided_by_name || '', reason: document.void_reason || '' } : null,
  };
}
export function mapIssueReport(row: Row) {
  return { id: row.id, locationId: row.location_id, kind: row.kind, detail: row.detail || '', reporterName: row.reporter_name || '', reporterDepartment: row.reporter_department || '', source: row.source, status: row.status, createdAt: row.created_at, closedAt: row.closed_at || null, closedBy: row.closed_by_name || '', closedNote: row.closed_note || '' };
}

async function companyInfo(db: DB, companyId: string) {
  const [company, settings] = await Promise.all([
    db.from('company_settings').select('company_id,company_name,full_name').eq('company_id', companyId).maybeSingle(),
    db.from('fa_company_settings').select('infirmary_enabled').eq('company_id', companyId).maybeSingle(),
  ]);
  const row = check(company); const config = check(settings);
  return { id: companyId, name: row?.full_name || row?.company_name || companyId.toUpperCase(), short: row?.company_name || companyId.toUpperCase(), infirmary: !!config?.infirmary_enabled };
}

export async function loadFirstAidState(companyId: string, actor: ToolsActor) {
  const db = getSupabaseServer();
  const [company, locations, items, thresholds, lots, movementResult, inspectionResult, visits, staff, usageResult] = await Promise.all([
    companyInfo(db, companyId), allRows(db, 'fa_locations', LOCATION_COLUMNS, companyId),
    allRows(db, 'fa_items', ITEM_COLUMNS, companyId), allRows(db, 'fa_location_items', THRESHOLD_COLUMNS, companyId),
    allRows(db, 'fa_lots', 'id,item_id,location_id,code,expiry,quantity', companyId),
    db.from('fa_movements').select(MOVEMENT_COLUMNS).eq('company_id', companyId).order('created_at', { ascending: false }).limit(501),
    db.from('fa_inspections').select('*').eq('company_id', companyId).order('created_at', { ascending: false }).limit(200),
    actor.isAdmin ? db.from('fa_visits').select('id,date,person,service,note,time_in,time_out').eq('company_id', companyId).order('created_at', { ascending: false }).limit(200).then(check) : Promise.resolve([]),
    companyStaff(db, companyId), db.rpc('fa_usage_summary', { p_company_id: companyId }),
  ]);
  const recentlyClosed = new Date(Date.now() - 30 * 86400000).toISOString();
  const [openReports, closedReports] = await Promise.all([
    db.from('fa_issue_reports').select(ISSUE_REPORT_COLUMNS).eq('company_id', companyId).eq('status', 'open').order('created_at', { ascending: false }).limit(100),
    db.from('fa_issue_reports').select(ISSUE_REPORT_COLUMNS).eq('company_id', companyId).eq('status', 'closed').gte('closed_at', recentlyClosed).order('closed_at', { ascending: false }).limit(50),
  ]);
  const [{ departments }, defaults] = await Promise.all([companyDepartments(db, companyId), loadDefaultImages(db)]);
  const movements: Row[] = (check(movementResult) || []).slice(0, 500);
  const documentIds = [...new Set(movements.map(row => row.document_id))]; const documents: Row[] = [];
  for (let offset = 0; offset < documentIds.length; offset += 100) documents.push(...check(await db.from('fa_documents').select(DOCUMENT_COLUMNS).eq('company_id', companyId).in('id', documentIds.slice(offset, offset + 100))) || []);
  const byId = new Map(documents.map(row => [row.id, row]));
  const [activeItems, archivedItems, defaultImages] = await Promise.all([mapItems(db, items.filter(row => row.active), defaults), mapItems(db, items.filter(row => !row.active), defaults), actor.isAdmin ? mapDefaultImages(db, defaults) : Promise.resolve([])]);
  return {
    schemaVersion: 4, asOf: bangkokDate(), company, locations: locations.filter(row => row.active).map(mapLocation), archivedLocations: locations.filter(row => !row.active).map(mapLocation), items: activeItems, archivedItems, thresholds: await withOpenedUses(db, companyId, thresholds, items), lots: lots.map(mapLot),
    events: movements.filter(row => byId.has(row.document_id) && !byId.get(row.document_id)!.voided_at).map(row => mapEvent(row, byId.get(row.document_id)!)),
    inspections: (check(inspectionResult) || []).map(mapInspection), visits: (visits || []).map(mapVisit), ...staff, departments, defaultImages,
    issueReports: [...(check(openReports) || []), ...(check(closedReports) || [])].map(mapIssueReport),
    session: { id: `${actor.accountTable}:${actor.id}`, name: actor.displayName, identityMethod: 'authenticated_session' },
    permissions: { canManage: true, canClinical: actor.isAdmin, public: false }, usageSummary: check(usageResult), historyLimit: 500, historyHasMore: (movementResult.data?.length || 0) > 500,
  };
}

async function resolvePerson(db: DB, companyId: string, id: string | undefined, supplied: unknown): Promise<PersonSnapshot> {
  if (!id || id === 'manual') return manualPerson(supplied);
  const match = /^(company|ppe):(.+)$/.exec(id);
  if (!match) throw new FirstAidInputError('รหัสพนักงานไม่ถูกต้อง');
  const employeeId = uuid(match[2], 'รหัสพนักงาน'); const inRegister = match[1] === 'company';
  const row = check(await db.from(inRegister ? 'company_employees' : 'ppe_employees').select(inRegister ? REGISTER_COLUMNS : PPE_COLUMNS).eq('company_id', companyId).eq('id', employeeId).eq('is_active', true).maybeSingle()) as Row | null;
  if (!row) throw new FirstAidInputError('ไม่พบพนักงานในบริษัทนี้');
  const employee = inRegister ? fromRegister(row) : fromPpe(row);
  // The register does not have everybody's department: then the one chosen on screen is kept.
  const chosen = supplied && typeof supplied === 'object' ? text((supplied as Record<string, unknown>).department, 'หน่วยงาน / บริษัท', 120, false) : '';
  return { ...employee, department: employee.department || chosen || 'ไม่ได้ระบุแผนก', identityMethod: 'self_declared' };
}

/**
 * The person collecting is optional since the 6 Nov 2026 redesign: a blank name is stored as a placeholder.
 * The department is kept whenever it was chosen, with or without a name — the illness report groups by it.
 */
function optionalPerson(supplied: unknown): PersonSnapshot {
  const person = supplied && typeof supplied === 'object' && !Array.isArray(supplied) ? (supplied as Record<string, unknown>) : {};
  const name = text(person.name, 'ชื่อผู้เบิก / ผู้รับ', 120, false);
  const department = text(person.department, 'หน่วยงาน / บริษัท', 120, false) || FA_ANON_DEPARTMENT;
  if (!name) return { id: null, name: FA_ANON_NAME, department, identityMethod: 'self_declared' };
  return { id: null, name, department, code: text(person.code, 'รหัสพนักงาน', 40, false), identityMethod: 'self_declared' };
}
/**
 * A typed employee code or full name that is in the register is replaced by the register's name, code and department, so
 * one person is not recorded under several spellings (what counts as the same name: register.ts). A name one letter off
 * is only offered on screen, never changed here. The recorded person never goes back to the QR page (see
 * postPublicFirstAidTransaction).
 */
async function matchEmployee(db: DB, companyId: string, person: PersonSnapshot): Promise<PersonSnapshot> {
  if (!person.name || person.name === FA_ANON_NAME) return person;
  const hit = findEmployee(registerOf((await companyStaff(db, companyId)).employees), person.name);
  return hit ? { ...person, name: hit.name, code: hit.code, department: hit.department || person.department } : person;
}
async function transactionPayload(db: DB, companyId: string, input: TransactionInput, publicRequest = false) {
  let requester: PersonSnapshot | undefined; let recipientPerson: PersonSnapshot | undefined;
  if (input.kind === 'issue') {
    const supplied = input.requesterPerson || input.requester;
    if (publicRequest) {
      if (input.requesterId && input.requesterId !== 'manual') throw new FirstAidInputError('หน้านี้ให้ระบุชื่อผู้เบิกด้วยตนเอง');
      if (input.onBehalf && input.recipientId && input.recipientId !== 'manual') throw new FirstAidInputError('กรุณาระบุชื่อผู้รับจริงด้วยตนเอง');
      requester = await matchEmployee(db, companyId, optionalPerson(supplied));
      recipientPerson = input.onBehalf ? manualPerson(input.recipientPerson) : requester;
    } else if (!input.requesterId && !supplied) {
      requester = optionalPerson(undefined); recipientPerson = requester;
    } else {
      requester = input.requesterId && input.requesterId !== 'manual' ? await resolvePerson(db, companyId, input.requesterId, supplied) : await matchEmployee(db, companyId, optionalPerson(supplied));
      recipientPerson = input.onBehalf ? await resolvePerson(db, companyId, input.recipientId, input.recipientPerson) : requester;
    }
  }
  // A warning written for an item must have been acknowledged on screen. The text kept is the one in the register now,
  // not what the page sent, so the record shows what the person was told.
  let acknowledged: { itemId: string; warning: string }[] = [];
  if (input.kind === 'issue') {
    const { data: rows, error } = await db.from('fa_items').select('id,name,warning_note').eq('company_id', companyId).in('id', [...new Set(input.lines.map(line => line.itemId))]);
    if (error) throw error;
    const withNotes = (await loadDefaultImages(db)).filter(d => d.warning_note);
    const warned = ((rows || []) as Row[]).map(row => ({ id: String(row.id), name: String(row.name), warning: String(row.warning_note || '').trim() || (withNotes.length ? pickDefault(String(row.name || ''), withNotes)?.warning_note || '' : '') })).filter(row => row.warning);
    const missing = warned.filter(row => !(input.acknowledged || []).includes(row.id));
    if (missing.length) throw new FirstAidInputError(`กรุณาอ่านและกดรับทราบคำเตือนของ ${missing.map(row => row.name).join(', ')} ก่อนบันทึก`);
    acknowledged = warned.map(row => ({ itemId: row.id, warning: row.warning }));
  }
  return { ...(acknowledged.length ? { acknowledged } : {}), kind: input.kind, locationId: input.locationId, destinationId: input.destinationId || null, date: input.date, lines: input.lines, expiry: input.expiry || null, lotCode: input.lotCode || '', requester: requester || null, recipientPerson: recipientPerson || null, onBehalf: !!input.onBehalf, note: input.note || '', mode: publicRequest ? 'self_service' : 'staff' };
}

async function assertRequesterRule(db: DB, companyId: string, locationId: string, requester: PersonSnapshot | null) {
  const row = check(await db.from('fa_locations').select('require_requester').eq('company_id', companyId).eq('id', locationId).maybeSingle()) as Row | null;
  if (row?.require_requester && (!requester || requester.name === FA_ANON_NAME)) throw new FirstAidInputError('จุดนี้ต้องระบุชื่อผู้เบิกยา');
}

function transactionReceipt(result: Row) {
  if (!result?.document || !Array.isArray(result.movements)) throw new Error('Invalid transaction response');
  return { documentId: result.document.id, events: result.movements.map((movement: Row) => mapEvent(movement, result.document)) };
}

export async function postFirstAidTransaction(request: NextRequest) {
  const { actor, companyId } = await firstAidActor(request, true);
  const input = parseTransaction(await readJsonBody(request)); const db = getSupabaseServer();
  const payload = await transactionPayload(db, companyId, input);
  if (input.kind === 'issue') await assertRequesterRule(db, companyId, input.locationId, payload.requester);
  const data = check(await db.rpc('fa_post_transaction', { p_company_id: companyId, p_actor_key: `${actor.accountTable}:${actor.id}`, p_actor_name: actor.displayName, p_idempotency_key: input.idempotencyKey, p_payload: payload, p_public_token_hash: null }));
  const receipt = transactionReceipt(data);
  if (input.kind === 'issue') queueDispenseNotice(db, companyId, receipt.documentId);
  return receipt;
}

/**
 * The LINE message about a dispense is sent after the answer has gone back, so the person at the cabinet never waits
 * for LINE. A retried request with the same idempotency key returns the stored document; the message is not repeated
 * for it, because the log already holds a line for that document.
 */
function queueDispenseNotice(db: DB, companyId: string, documentId: string) {
  const run = async () => {
    const { data } = await db.from('fa_notify_log').select('id').eq('company_id', companyId).eq('document_id', documentId).limit(1);
    if (data?.length) return;
    await notifyDispense(db, companyId, documentId);
  };
  try { after(run); } catch { void run(); } // outside a request (tests) there is no `after`
}

/**
 * Self-service picks never choose a lot on the phone. The database insists on an explicit lot when a point
 * holds several lots of one item, so allocate FEFO here and send one line per lot (max 8 lines per document).
 */
async function splitLinesByLot(db: DB, companyId: string, locationId: string, lines: TransactionLine[]): Promise<TransactionLine[]> {
  const today = bangkokDate(); const out: TransactionLine[] = [];
  const itemIds = [...new Set(lines.map(line => line.itemId))];
  const items: Row[] = check(await db.from('fa_items').select('id,track_expiry').eq('company_id', companyId).in('id', itemIds)) || [];
  const lots: Row[] = check(await db.from('fa_lots').select('id,item_id,expiry,quantity,created_at').eq('company_id', companyId).eq('location_id', locationId).in('item_id', itemIds).gt('quantity', 0)) || [];
  for (const line of lines) {
    if (line.lotId || line.usage) { out.push(line); continue; }
    const tracked = items.find(row => row.id === line.itemId)?.track_expiry !== false;
    const usable = lots.filter(lot => lot.item_id === line.itemId && (lot.expiry ? lot.expiry >= today : !tracked))
      .sort((a, b) => String(a.expiry || '9999-12-31').localeCompare(String(b.expiry || '9999-12-31')) || String(a.created_at).localeCompare(String(b.created_at)));
    if (usable.length <= 1) { out.push(line); continue; }
    let remaining = line.quantity;
    for (const lot of usable) {
      if (remaining <= 0) break;
      const take = Math.min(remaining, Number(lot.quantity));
      out.push({ itemId: line.itemId, quantity: take, lotId: lot.id }); remaining -= take;
    }
    if (remaining > 0) throw new FirstAidInputError('ยอดพร้อมใช้ไม่เพียงพอ');
  }
  if (out.length > 8) throw new FirstAidInputError('หยิบได้ไม่เกิน 8 รายการต่อครั้ง');
  return out;
}

function tokenHash(token: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new FirstAidInputError('ไม่พบลิงก์จุดปฐมพยาบาลนี้', 404);
  return createHash('sha256').update(token).digest('hex');
}

async function publicLocation(db: DB, token: string): Promise<Row> {
  const row = check(await db.from('fa_locations').select(LOCATION_COLUMNS).eq('public_token_hash', tokenHash(token)).eq('active', true).maybeSingle());
  if (!row) throw new FirstAidInputError('ลิงก์นี้หมดอายุหรือถูกยกเลิกแล้ว', 404);
  if (row.issue_mode !== 'self_service') throw new FirstAidInputError('จุดนี้ให้เจ้าหน้าที่เป็นผู้บันทึก กรุณาติดต่อเจ้าหน้าที่ประจำจุด', 403);
  // QR codes made before links were kept: the first scan of a live poster lets the server remember its link, so staff
  // can show and reprint that same QR later. Best effort — a scan must never fail because of this.
  if (!row.public_token) { try { await db.from('fa_locations').update({ public_token: token }).eq('id', row.id).eq('public_token_hash', tokenHash(token)); } catch { /* settings keeps offering "scan once or paste the link" */ } }
  return row;
}

export async function loadPublicFirstAidState(token: string) {
  const db = getSupabaseServer(); const location = await publicLocation(db, token); const companyId: string = location.company_id;
  const [company, lots, thresholds, registered] = await Promise.all([
    companyInfo(db, companyId), allRows(db, 'fa_lots', 'id,item_id,location_id,code,expiry,quantity', companyId, { location_id: location.id }),
    allRows(db, 'fa_location_items', THRESHOLD_COLUMNS, companyId, { location_id: location.id }), companyDepartments(db, companyId),
  ]);
  const ids = [...new Set([...lots.map(row => row.item_id), ...thresholds.map(row => row.item_id)])];
  const items: Row[] = [];
  for (let offset = 0; offset < ids.length; offset += 100) items.push(...check(await db.from('fa_items').select(ITEM_COLUMNS).eq('company_id', companyId).eq('active', true).in('id', ids.slice(offset, offset + 100))) || []);
  return { schemaVersion: 4, asOf: bangkokDate(), company: { name: company.name, short: company.short, infirmary: false }, locations: [mapLocation({ ...location, public_token_hash: null })], items: await mapItems(db, items, await loadDefaultImages(db)), lots: lots.map(mapLot), thresholds: await withOpenedUses(db, companyId, thresholds, items), departments: registered.departments, register: registered.people > 0, events: [], inspections: [], visits: [], employees: [], permissions: { canManage: false, canClinical: false, public: true } };
}

const ISSUE_KIND_IDS = ['out', 'expired', 'damaged', 'other'];
/** At most this many reports from one cabinet's open page in a day: it has no login, so it must not be a way to flood the list. */
const PUBLIC_REPORTS_PER_DAY = 20;
async function recordPublicIssueReport(db: DB, location: Row, body: Record<string, unknown>) {
  allowedKeys(body, ['type', 'createId', 'kind', 'detail', 'reporterName', 'reporterDepartment']);
  const createId = uuid(body.createId, 'รหัสการแจ้ง');
  const kind = text(body.kind, 'ประเภทปัญหา', 20);
  if (!ISSUE_KIND_IDS.includes(kind)) throw new FirstAidInputError('กรุณาเลือกประเภทปัญหา');
  const detail = text(body.detail, 'รายละเอียด', 500, false);
  if (kind === 'other' && !detail) throw new FirstAidInputError('กรุณาพิมพ์รายละเอียดของปัญหา');
  const companyId: string = location.company_id;
  const existing = check(await db.from('fa_issue_reports').select('id').eq('company_id', companyId).eq('create_id', createId).maybeSingle());
  if (existing) return { ok: true };
  const since = new Date(`${bangkokDate()}T00:00:00+07:00`).toISOString(); // start of today in Bangkok, as a UTC instant
  const today = check(await db.from('fa_issue_reports').select('id').eq('company_id', companyId).eq('location_id', location.id).eq('source', 'qr').gte('created_at', since).limit(PUBLIC_REPORTS_PER_DAY)) || [];
  if (today.length >= PUBLIC_REPORTS_PER_DAY) throw new FirstAidInputError('วันนี้มีการแจ้งจากจุดนี้จำนวนมากแล้ว กรุณาแจ้ง จป. โดยตรง', 429);
  check(await db.from('fa_issue_reports').insert({ company_id: companyId, location_id: location.id, create_id: createId, kind, detail, reporter_name: text(body.reporterName, 'ชื่อผู้แจ้ง', 120, false), reporter_department: text(body.reporterDepartment, 'แผนก', 120, false), source: 'qr' }));
  return { ok: true };
}

/** Names are offered this many times to one phone (or one site's network) at one cabinet. Kept in memory, so it slows a script down rather than stops it; the page itself works on without it. */
const NAME_QUESTIONS = { most: 60, minutes: 10 };
const asked = new Map<string, number[]>();
async function namesWhileTyping(request: NextRequest, db: DB, location: Row, body: Record<string, unknown>): Promise<{ names: NameHit[] }> {
  allowedKeys(body, ['type', 'name']);
  const typed = text(body.name, 'ชื่อ', 120, false);
  const now = Date.now(); const recent = (times: number[] = []) => times.filter(t => t > now - NAME_QUESTIONS.minutes * 60000);
  if (asked.size > 500) for (const [key, times] of asked) if (!recent(times).length) asked.delete(key);
  const key = `${location.id}|${(request.headers.get('x-forwarded-for') || '').split(',')[0].trim()}`; const times = recent(asked.get(key));
  if (times.length >= NAME_QUESTIONS.most) throw new FirstAidInputError('ค้นหาชื่อบ่อยเกินไป พิมพ์ชื่อเองได้เลย', 429);
  asked.set(key, [...times, now]);
  return { names: namesForQr(registerOf((await companyStaff(db, location.company_id)).employees), typed) };
}

export async function postPublicFirstAidTransaction(request: NextRequest, token: string) {
  assertSameOrigin(request);
  const db = getSupabaseServer(); const location = await publicLocation(db, token);
  const raw = await readJsonBody(request);
  const asks = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  if (asks.type === 'issue-report') return recordPublicIssueReport(db, location, asks);
  if (asks.type === 'who') return namesWhileTyping(request, db, location, asks);
  const input = parseTransaction(raw);
  if (input.kind !== 'issue' || input.locationId !== location.id) throw new FirstAidInputError('ลิงก์นี้ใช้บันทึกการหยิบใช้ได้เฉพาะจุดที่ระบุ', 403);
  input.lines = await splitLinesByLot(db, location.company_id, location.id, input.lines);
  const payload = await transactionPayload(db, location.company_id, input, true);
  if (location.require_requester && (!payload.requester || payload.requester.name === FA_ANON_NAME)) throw new FirstAidInputError('จุดนี้ต้องระบุชื่อผู้เบิกยา');
  const data = check(await db.rpc('fa_post_transaction', { p_company_id: location.company_id, p_actor_key: 'self_declared', p_actor_name: payload.requester?.name || '', p_idempotency_key: input.idempotencyKey, p_payload: payload, p_public_token_hash: tokenHash(token) }));
  // The page needs only the confirmation. The recorded person is left out: a typed employee code is matched to the
  // register on the server, and this open page must not tell whose code it is.
  const receipt = transactionReceipt(data);
  queueDispenseNotice(db, location.company_id, receipt.documentId);
  return { documentId: receipt.documentId, lines: receipt.events.length };
}

async function scopedRow(db: DB, table: string, companyId: string, id: unknown) {
  const validId = uuid(id);
  const row = check(await db.from(table).select('id').eq('company_id', companyId).eq('id', validId).maybeSingle());
  if (!row) throw new FirstAidInputError('ไม่พบรายการในบริษัทนี้', 404);
  return validId;
}

async function createMasterRow(db: DB, table: 'fa_items' | 'fa_locations' | 'fa_visits', companyId: string, createId: unknown, values: Record<string, unknown>) {
  const id = createId == null ? undefined : uuid(createId, 'รหัสสร้างรายการ');
  if (id) {
    const existing = check(await db.from(table).select('id,' + Object.keys(values).join(',')).eq('company_id', companyId).eq('id', id).maybeSingle()) as Row | null;
    if (existing) {
      if (Object.keys(values).some(key => ['time_in', 'time_out'].includes(key) && existing[key] && values[key] ? String(existing[key]).slice(0, 5) !== String(values[key]).slice(0, 5) : existing[key] !== values[key])) throw new FirstAidInputError('รหัสนี้ถูกใช้สร้างรายการด้วยข้อมูลอื่นแล้ว กรุณาโหลดใหม่', 409);
      return { id };
    }
  }
  return checkOne(await db.from(table).insert({ ...(id ? { id } : {}), company_id: companyId, ...values }).select('id').single());
}

export async function manageFirstAid(request: NextRequest) {
  const { actor, companyId } = await firstAidActor(request, true); const db = getSupabaseServer();
  const body = record(await readJsonBody(request)); const action = text(body.action, 'การดำเนินการ', 40);
  if (!['location', 'item', 'thresholds', 'settings', 'inspection', 'visit', 'rotate-token', 'image-sign', 'image-from-url', 'image-clear', 'lot-expiry', 'count', 'archive-item', 'archive-location', 'close-opened', 'default-image-add', 'default-image-add-all', 'default-image-update', 'default-image-delete', 'default-note-add', 'qr-show', 'qr-adopt', 'void-issue', 'void-receive', 'issue-close', 'notify-load', 'notify-save', 'notify-test'].includes(action)) throw new FirstAidInputError('ไม่รองรับการดำเนินการนี้');
  if (action === 'visit' && !actor.isAdmin) throw new AccessError('เฉพาะผู้ดูแลที่มีสิทธิ์ข้อมูลบริการห้องพยาบาล');
  // Authenticated writes initialize only their selected company's configuration.
  check(await db.from('fa_company_settings').upsert({ company_id: companyId }, { onConflict: 'company_id', ignoreDuplicates: true }));
  if (action === 'location') {
    allowedKeys(body, ['action', 'id', 'createId', 'name', 'type', 'area', 'issueMode', 'requireRequester']);
    if (body.id && body.createId) throw new FirstAidInputError('เลือกแก้ไขหรือสร้างรายการอย่างใดอย่างหนึ่ง');
    if (!['controlled', 'self_service'].includes(String(body.issueMode))) throw new FirstAidInputError('วิธีบันทึกการเบิกไม่ถูกต้อง');
    const values = { name: text(body.name, 'ชื่อจุดปฐมพยาบาล'), type: text(body.type, 'ประเภทจุด', 80), area: text(body.area, 'พื้นที่', 200, false), issue_mode: body.issueMode, require_requester: bool(body.requireRequester, false) };
    const id = body.id ? await scopedRow(db, 'fa_locations', companyId, body.id) : null;
    const row = id ? checkOne(await db.from('fa_locations').update(values).eq('company_id', companyId).eq('id', id).select('id').single()) : await createMasterRow(db, 'fa_locations', companyId, body.createId, values);
    return { ok: true, id: row.id };
  }
  if (action === 'item') {
    allowedKeys(body, ['action', 'id', 'createId', 'name', 'generic', 'category', 'unit', 'min', 'trackExpiry', 'description', 'icon', 'dispenseMode', 'openLifeDays', 'containerMl', 'useMl', 'usageNote', 'warningNote', 'points']);
    // An older page that does not send the mode must not reset it: on update the mode is only written when given.
    const dispenseMode = body.dispenseMode == null ? null : text(body.dispenseMode, 'วิธีจ่าย', 10);
    if (dispenseMode !== null && !['unit', 'shared', 'fixed'].includes(dispenseMode)) throw new FirstAidInputError('วิธีจ่ายไม่ถูกต้อง');
    const openLifeDays = dispenseMode === 'shared' && body.openLifeDays != null && body.openLifeDays !== 0 ? integer(body.openLifeDays, 'อายุหลังเปิด (วัน)', 1, 3650) : null;
    // Bottle size and amount per use (ml): only meaningful for shared bottles, display only. Empty or 0 clears them.
    const ml = (value: unknown, label: string, max: number) => (dispenseMode === 'shared' && value != null && value !== '' && value !== 0 ? integer(value, label, 1, max) : null);
    const containerMl = ml(body.containerMl, 'ปริมาณต่อขวด (ml)', 100000); const useMl = ml(body.useMl, 'ใช้ครั้งละประมาณ (ml)', 10000);
    if (containerMl && useMl && useMl > containerMl) throw new FirstAidInputError('ปริมาณที่ใช้ต่อครั้งมากกว่าขนาดขวด');
    if (body.id && body.createId) throw new FirstAidInputError('เลือกแก้ไขหรือสร้างรายการอย่างใดอย่างหนึ่ง');
    const icon = text(body.icon, 'ไอคอน', 20, false);
    if (icon && !FA_ICONS.some(entry => entry.id === icon)) throw new FirstAidInputError('ไอคอนไม่ถูกต้อง');
    const values = { name: text(body.name, 'ชื่อรายการ'), generic: text(body.generic, 'รายละเอียด', 200, false), category: text(body.category, 'หมวดหมู่', 80), unit: text(body.unit, 'หน่วยนับ', 40), min: integer(body.min ?? 0, 'จำนวนขั้นต่ำ'), track_expiry: bool(body.trackExpiry, true), description: text(body.description, 'คำอธิบายสั้น', 160, false), icon,
      // An older page that does not send the notes must not erase them.
      ...(body.usageNote !== undefined ? { usage_note: text(body.usageNote, 'วิธีใช้', 300, false) } : {}), ...(body.warningNote !== undefined ? { warning_note: text(body.warningNote, 'คำเตือน', 300, false) } : {}), ...(dispenseMode !== null || !body.id ? { dispense_mode: dispenseMode || 'unit', open_life_days: openLifeDays, container_ml: containerMl, use_ml: useMl } : {}) };
    // Minimums the form shows per point (only for points that already hold the item). Sent when the person set one directly.
    if (body.points != null && (!Array.isArray(body.points) || body.points.length > 50)) throw new FirstAidInputError('ขั้นต่ำรายจุดไม่ถูกต้อง');
    const points = ((body.points as unknown[] | undefined) || []).map(value => { const point = record(value); allowedKeys(point, ['locationId', 'min']); return { locationId: uuid(point.locationId, 'รหัสจุด'), min: integer(point.min, 'จำนวนขั้นต่ำ') }; });
    if (new Set(points.map(point => point.locationId)).size !== points.length) throw new FirstAidInputError('ขั้นต่ำรายจุดซ้ำกัน');
    if (points.length && !body.id) throw new FirstAidInputError('ตั้งขั้นต่ำรายจุดได้หลังสร้างรายการแล้ว');
    const id = body.id ? await scopedRow(db, 'fa_items', companyId, body.id) : null;
    if (id) {
      const existing = checkOne(await db.from('fa_items').select('track_expiry,unit,dispense_mode,min').eq('company_id', companyId).eq('id', id).single());
      if (existing.unit !== values.unit) {
        const [lots, movements] = await Promise.all([
          db.from('fa_lots').select('id').eq('company_id', companyId).eq('item_id', id).limit(1),
          db.from('fa_movements').select('id').eq('company_id', companyId).eq('item_id', id).limit(1),
        ]);
        if (check(lots)?.length || check(movements)?.length) throw new FirstAidInputError('รายการนี้มีล็อตหรือประวัติการเคลื่อนไหวแล้ว หากเปลี่ยนหน่วยนับให้สร้างรายการใหม่', 409);
      }
      // Fixed equipment is never dispensed, so a missing date blocks nothing: it shows as "waiting for a due date" until entered.
      if (!existing.track_expiry && values.track_expiry && (dispenseMode ?? existing.dispense_mode) !== 'fixed') {
        const missing = check(await db.from('fa_lots').select('id').eq('company_id', companyId).eq('item_id', id).is('expiry', null).gt('quantity', 0).limit(1));
        if (missing?.length) throw new FirstAidInputError('มีล็อตที่ยังไม่ระบุวันหมดอายุ กรุณาจัดการก่อนเปิดติดตามวันหมดอายุ');
      }
      // The item's minimum is the standard for every point that holds it, and the per-point value is the one every screen
      // and the inspection read. The first receipt at a point copies the standard of that moment, so a minimum entered
      // afterwards used to stay on the item only and never show. A point still on the old standard now follows the new
      // one; a point that was given its own minimum (settings → ขั้นต่ำ) keeps it. Done before the item itself is saved:
      // if the save below fails and is retried, nothing is left behind on the old value.
      const previousMin = Number(existing.min) || 0;
      if (previousMin !== values.min) check(await db.from('fa_location_items').update({ min: values.min }).eq('company_id', companyId).eq('item_id', id).eq('min', previousMin));
    }
    const row = id ? checkOne(await db.from('fa_items').update(values).eq('company_id', companyId).eq('id', id).select('id').single()) : await createMasterRow(db, 'fa_items', companyId, body.createId, values);
    // A minimum set for one point wins over the standard. Only a point that already holds the item is touched:
    // the filters are this company and this item, so another company's point or a point without the item matches nothing.
    for (const point of points) check(await db.from('fa_location_items').update({ min: point.min }).eq('company_id', companyId).eq('item_id', id as string).eq('location_id', point.locationId));
    return { ok: true, id: row.id };
  }
  if (action === 'close-opened') {
    // The opened shared container was finished or discarded: clear it so the next "open" starts a fresh shelf life.
    allowedKeys(body, ['action', 'locationId', 'itemId']);
    const locationId = await scopedRow(db, 'fa_locations', companyId, body.locationId); const itemId = await scopedRow(db, 'fa_items', companyId, body.itemId);
    check(await db.from('fa_location_items').update({ opened_at: null, opened_lot_code: '', opened_expiry: null }).eq('company_id', companyId).eq('location_id', locationId).eq('item_id', itemId));
    return { ok: true };
  }
  if (action === 'thresholds') {
    allowedKeys(body, ['action', 'locationId', 'thresholds']); const locationId = await scopedRow(db, 'fa_locations', companyId, body.locationId);
    if (!Array.isArray(body.thresholds) || !body.thresholds.length || body.thresholds.length > 200) throw new FirstAidInputError('กำหนดเกณฑ์ได้สูงสุด 200 รายการต่อครั้ง');
    const rows = body.thresholds.map(value => { const row = record(value); allowedKeys(row, ['itemId', 'min']); return { company_id: companyId, location_id: locationId, item_id: uuid(row.itemId), min: integer(row.min, 'จำนวนขั้นต่ำ') }; });
    if (new Set(rows.map(row => row.item_id)).size !== rows.length) throw new FirstAidInputError('รายการเกณฑ์ซ้ำกัน');
    check(await db.rpc('fa_save_thresholds', { p_company_id: companyId, p_location_id: locationId, p_items: rows.map(row => ({ itemId: row.item_id, min: row.min })) }));
    return { ok: true };
  }
  if (action === 'settings') {
    allowedKeys(body, ['action', 'infirmary']); if (!actor.isAdmin) throw new AccessError('เฉพาะผู้ดูแลระบบสามารถเปิดส่วนบริการห้องพยาบาล');
    check(await db.from('fa_company_settings').update({ infirmary_enabled: bool(body.infirmary) }).eq('company_id', companyId)); return { ok: true };
  }
  if (action === 'inspection') {
    allowedKeys(body, ['action', 'createId', 'locationId', 'notes', 'hasIssue']);
    const createId = uuid(body.createId, 'รหัสบันทึกผลตรวจ');
    const locationId = await scopedRow(db, 'fa_locations', companyId, body.locationId);
    const result = check(await db.rpc('fa_record_inspection', { p_company_id: companyId, p_location_id: locationId, p_actor_key: `${actor.accountTable}:${actor.id}`, p_notes: text(body.notes, 'หมายเหตุ', 500, false), p_has_issue: bool(body.hasIssue, false), p_create_id: createId }));
    return { ok: true, inspection: result };
  }
  if (action === 'visit') {
    allowedKeys(body, ['action', 'createId', 'date', 'person', 'service', 'note', 'timeIn', 'timeOut']);
    const settings = checkOne(await db.from('fa_company_settings').select('infirmary_enabled').eq('company_id', companyId).single());
    if (!settings.infirmary_enabled) throw new FirstAidInputError('บริษัทยังไม่ได้เปิดบริการห้องพยาบาล');
    const date = calendarDate(body.date); if (date > bangkokDate()) throw new FirstAidInputError('ไม่อนุญาตให้บันทึกบริการล่วงหน้า');
    const time = (value: unknown) => { if (value == null || value === '') return null; if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new FirstAidInputError('เวลาไม่ถูกต้อง'); return value; };
    const row = await createMasterRow(db, 'fa_visits', companyId, body.createId, { date, person: text(body.person, 'ชื่อผู้ใช้บริการ'), service: text(body.service, 'ประเภทบริการ', 80), note: text(body.note, 'บันทึกการดูแล', 2000, false), time_in: time(body.timeIn), time_out: time(body.timeOut), actor_key: `${actor.accountTable}:${actor.id}` });
    return { ok: true, id: row.id };
  }
  if (action === 'archive-item' || action === 'archive-location') {
    allowedKeys(body, ['action', 'id', 'active']);
    const table = action === 'archive-item' ? 'fa_items' : 'fa_locations';
    const id = await scopedRow(db, table, companyId, body.id);
    check(await db.from(table).update({ active: bool(body.active, false) }).eq('company_id', companyId).eq('id', id));
    return { ok: true };
  }
  if (action.startsWith('default-image-') || action === 'default-note-add') return manageDefaultImages(db, companyId, actor, action, body);
  if (action === 'image-sign') {
    allowedKeys(body, ['action', 'itemId', 'ext']);
    const itemId = await scopedRow(db, 'fa_items', companyId, body.itemId);
    const ext = ['jpg', 'webp', 'png'].includes(String(body.ext)) ? String(body.ext) : 'webp';
    const path = `${companyId}/${itemId}/${randomBytes(8).toString('hex')}.${ext}`;
    const signed = checkOne(await db.storage.from(FA_IMAGE_BUCKET).createSignedUploadUrl(path));
    return { ok: true, path, signedUrl: signed.signedUrl, token: signed.token };
  }
  if (action === 'image-from-url' || action === 'image-clear') {
    allowedKeys(body, ['action', 'itemId', 'url', 'path', 'source']);
    const itemId = await scopedRow(db, 'fa_items', companyId, body.itemId);
    const current = checkOne(await db.from('fa_items').select('image_path').eq('company_id', companyId).eq('id', itemId).single());
    let imagePath: string | null = null; let source = '';
    if (action === 'image-from-url') {
      if (body.path) {
        // Picture already uploaded through image-sign: just register it.
        imagePath = text(body.path, 'ที่อยู่รูป', 300); source = text(body.source, 'ที่มาของรูป', 500, false) || 'upload';
        if (!imagePath.startsWith(`${companyId}/${itemId}/`)) throw new FirstAidInputError('ที่อยู่รูปไม่ถูกต้อง');
      } else {
        imagePath = await importImageFromUrl(db, companyId, itemId, text(body.url, 'ลิงก์รูป', 2000));
        source = String(body.url).slice(0, 500);
      }
    }
    check(await db.from('fa_items').update({ image_path: imagePath, image_source: source, image_updated_at: new Date().toISOString() }).eq('company_id', companyId).eq('id', itemId));
    // A catalog copied to another company shares the picture file: delete it only when it is this company's own and no other row still uses it.
    if (current.image_path && current.image_path !== imagePath && String(current.image_path).startsWith(`${companyId}/`)) {
      const others = check(await db.from('fa_items').select('id').eq('image_path', current.image_path).limit(1));
      if (!others?.length) await db.storage.from(FA_IMAGE_BUCKET).remove([current.image_path]).catch(() => undefined);
    }
    const url = imagePath ? (await db.storage.from(FA_IMAGE_BUCKET).createSignedUrl(imagePath, IMAGE_URL_SECONDS)).data?.signedUrl || null : null;
    return { ok: true, imageUrl: url, hasImage: !!imagePath, imageSource: source };
  }
  if (action === 'lot-expiry') {
    // Confirm (or correct) the expiry of a lot; lots with the same code+expiry at the point are merged.
    allowedKeys(body, ['action', 'lotId', 'expiry']);
    const lotId = await scopedRow(db, 'fa_lots', companyId, body.lotId);
    const expiry = body.expiry == null || body.expiry === '' ? null : calendarDate(body.expiry, 'วันหมดอายุ');
    const lot = checkOne(await db.from('fa_lots').select('id,item_id,location_id,code,quantity,expiry').eq('company_id', companyId).eq('id', lotId).single());
    if (expiry === null) {
      const item = checkOne(await db.from('fa_items').select('track_expiry').eq('company_id', companyId).eq('id', lot.item_id).single());
      if (item.track_expiry) throw new FirstAidInputError('รายการนี้ติดตามวันหมดอายุ กรุณาระบุวันที่ หรือปิดการติดตามที่ทะเบียนยา');
    }
    let twinQuery = db.from('fa_lots').select('id,quantity').eq('company_id', companyId).eq('location_id', lot.location_id).eq('item_id', lot.item_id).eq('code', lot.code).neq('id', lotId);
    twinQuery = expiry === null ? twinQuery.is('expiry', null) : twinQuery.eq('expiry', expiry);
    const twin = check(await twinQuery.maybeSingle()) as Row | null;
    if (twin) {
      check(await db.from('fa_lots').update({ quantity: Number(twin.quantity) + Number(lot.quantity) }).eq('company_id', companyId).eq('id', twin.id));
      check(await db.from('fa_lots').update({ quantity: 0 }).eq('company_id', companyId).eq('id', lotId));
    } else check(await db.from('fa_lots').update({ expiry }).eq('company_id', companyId).eq('id', lotId));
    return { ok: true };
  }
  if (action === 'void-issue') {
    // Cancel a dispense ticket recorded by mistake: the database returns its stock to the original lots and marks it.
    allowedKeys(body, ['action', 'documentId', 'reason']);
    const documentId = await scopedRow(db, 'fa_documents', companyId, body.documentId);
    const result = check(await db.rpc('fa_void_issue', { p_company_id: companyId, p_document_id: documentId, p_actor_key: `${actor.accountTable}:${actor.id}`, p_actor_name: actor.displayName, p_reason: text(body.reason, 'เหตุผลที่ยกเลิก', 300) }));
    return { ok: true, already: !!result?.already };
  }
  if (action === 'void-receive') {
    // Cancel a stock receipt recorded by mistake: the database takes its quantity back out of the lot it went into and
    // marks the receipt. It refuses when part of that stock has since been dispensed, transferred or written off.
    allowedKeys(body, ['action', 'documentId', 'reason']);
    const documentId = await scopedRow(db, 'fa_documents', companyId, body.documentId);
    const result = check(await db.rpc('fa_void_receive', { p_company_id: companyId, p_document_id: documentId, p_actor_key: `${actor.accountTable}:${actor.id}`, p_actor_name: actor.displayName, p_reason: text(body.reason, 'เหตุผลที่ยกเลิก', 300) }));
    return { ok: true, already: !!result?.already };
  }
  if (action === 'notify-load') { allowedKeys(body, ['action']); return loadNotifySettings(db, companyId); }
  if (action === 'notify-save') {
    allowedKeys(body, ['action', 'enabled', 'people']);
    if (!Array.isArray(body.people) || body.people.length > NOTIFY_MAX_PEOPLE) throw new FirstAidInputError(`เลือกผู้รับได้ไม่เกิน ${NOTIFY_MAX_PEOPLE} คน`);
    const people = body.people.map(value => { const key = text(value, 'ผู้รับ', 80); if (!parsePersonKey(key)) throw new FirstAidInputError('ผู้รับไม่ถูกต้อง'); return key; });
    const enabled = bool(body.enabled, false);
    if (enabled && !people.length) throw new FirstAidInputError('เลือกผู้รับอย่างน้อย 1 คนก่อนเปิดแจ้งเตือน');
    const chosen = await saveNotifySettings(db, companyId, enabled, people);
    return { ok: true, people: chosen };
  }
  if (action === 'notify-test') {
    allowedKeys(body, ['action', 'person']);
    const key = text(body.person, 'ผู้รับ', 80); if (!parsePersonKey(key)) throw new FirstAidInputError('ผู้รับไม่ถูกต้อง');
    const r = await notifyTest(db, companyId, key);
    const ok = r.status >= 200 && r.status < 300;
    return { ok, error: ok ? '' : r.status === 429 ? 'โควตาข้อความ LINE ของเดือนนี้เต็มแล้ว' : r.error ? String(r.error).slice(0, 160) : `LINE ตอบกลับ ${r.status}` };
  }
  if (action === 'issue-close') {
    allowedKeys(body, ['action', 'id', 'note']);
    const id = await scopedRow(db, 'fa_issue_reports', companyId, body.id);
    check(await db.from('fa_issue_reports').update({ status: 'closed', closed_at: new Date().toISOString(), closed_by_key: `${actor.accountTable}:${actor.id}`, closed_by_name: actor.displayName, closed_note: text(body.note, 'หมายเหตุ', 500, false) }).eq('company_id', companyId).eq('id', id).eq('status', 'open'));
    return { ok: true };
  }
  if (action === 'count') return recordStockCount(db, companyId, actor, body);
  const qrFor = async (token: string) => {
    const url = new URL(`/first-aid/take/${token}`, request.nextUrl.origin).href;
    return { ok: true, known: true, url, qrSvg: await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 3, width: 400 }) };
  };
  if (action === 'qr-show' || action === 'qr-adopt') {
    // Show the point's current QR again. Links created before the token was kept are unknown to the server:
    // staff can paste the link from a phone that scanned the poster, and it is accepted only if it is this point's live link.
    allowedKeys(body, action === 'qr-adopt' ? ['action', 'locationId', 'link'] : ['action', 'locationId']);
    const locationId = await scopedRow(db, 'fa_locations', companyId, body.locationId);
    const point = checkOne(await db.from('fa_locations').select('public_token_hash,public_token').eq('company_id', companyId).eq('id', locationId).single());
    if (!point.public_token_hash) throw new FirstAidInputError('จุดนี้ยังไม่มี QR — กด “สร้าง QR” ก่อน');
    if (action === 'qr-adopt') {
      const found = /[a-f0-9]{64}/.exec(text(body.link, 'ลิงก์ QR', 600).toLowerCase());
      if (!found || tokenHash(found[0]) !== point.public_token_hash) throw new FirstAidInputError('ลิงก์นี้ไม่ใช่ QR ที่ใช้งานอยู่ของจุดนี้ — ตรวจว่าคัดลอกมาครบ หรือเป็นลิงก์ของจุดอื่น / QR เก่าที่ถูกเปลี่ยนไปแล้ว');
      check(await db.from('fa_locations').update({ public_token: found[0] }).eq('company_id', companyId).eq('id', locationId));
      return qrFor(found[0]);
    }
    if (point.public_token && tokenHash(point.public_token) === point.public_token_hash) return qrFor(point.public_token);
    return { ok: true, known: false };
  }
  allowedKeys(body, ['action', 'locationId']); const locationId = await scopedRow(db, 'fa_locations', companyId, body.locationId);
  const point = checkOne(await db.from('fa_locations').select('issue_mode').eq('company_id', companyId).eq('id', locationId).single());
  if (point.issue_mode !== 'self_service') throw new FirstAidInputError('เปิดรูปแบบผู้เบิกบันทึกเองก่อนสร้างลิงก์');
  const token = randomBytes(32).toString('hex');
  check(await db.from('fa_locations').update({ public_token_hash: tokenHash(token), public_token: token }).eq('company_id', companyId).eq('id', locationId));
  return qrFor(token);
}


/** Download a picture the user pointed at, shrink it to ≤ 600 px WebP on the server, and store it in the private bucket. */
async function importImageFromUrl(db: DB, companyId: string, itemId: string, url: string): Promise<string> {
  let target: URL;
  try { target = new URL(url); } catch { throw new FirstAidInputError('ลิงก์รูปไม่ถูกต้อง'); }
  if (target.protocol !== 'https:' && target.protocol !== 'http:') throw new FirstAidInputError('รองรับเฉพาะลิงก์ http/https');
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|\[?::1)/.test(target.hostname)) throw new FirstAidInputError('ลิงก์รูปไม่ถูกต้อง');
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 12_000);
  let response: Response;
  try { response = await fetch(target.href, { signal: controller.signal, redirect: 'follow', headers: { accept: 'image/*,*/*;q=0.5', 'user-agent': 'Mozilla/5.0 (compatible; EA-SHE-Tools/1.0)' } }); }
  catch { throw new FirstAidInputError('ดาวน์โหลดรูปจากลิงก์ไม่สำเร็จ'); }
  finally { clearTimeout(timer); }
  if (!response.ok) throw new FirstAidInputError(`ดาวน์โหลดรูปไม่สำเร็จ (HTTP ${response.status})`);
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && length > 8 * 1024 * 1024) throw new FirstAidInputError('ไฟล์รูปใหญ่เกิน 8 MB');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.byteLength > 8 * 1024 * 1024) throw new FirstAidInputError('ไฟล์รูปใหญ่เกิน 8 MB');
  const sharp = (await import('sharp')).default;
  let output: Buffer;
  try { output = await sharp(bytes, { failOn: 'none', limitInputPixels: 40_000_000 }).rotate().resize({ width: 600, height: 600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer(); }
  catch { throw new FirstAidInputError('ลิงก์นี้ไม่ใช่ไฟล์รูป (ต้องเป็นลิงก์ตรงไปยังไฟล์ .jpg/.png/.webp)'); }
  const path = `${companyId}/${itemId}/${randomBytes(8).toString('hex')}.webp`;
  const { error } = await db.storage.from(FA_IMAGE_BUCKET).upload(path, output, { contentType: 'image/webp', cacheControl: '3600', upsert: false });
  if (error) throw error;
  return path;
}

const HISTORY_LIMIT = 4000;
/** Transactions of a date range (for the daily log, the report and per-item history). */
export async function loadFirstAidHistory(request: NextRequest) {
  const { companyId } = await firstAidActor(request); const db = getSupabaseServer();
  const params = request.nextUrl.searchParams;
  const from = calendarDate(params.get('from') || bangkokDate(), 'วันที่เริ่ม'); const to = calendarDate(params.get('to') || bangkokDate(), 'วันที่สิ้นสุด');
  if (from > to) throw new FirstAidInputError('ช่วงวันที่ไม่ถูกต้อง');
  if ((Date.parse(to) - Date.parse(from)) / 86400000 > 400) throw new FirstAidInputError('เลือกช่วงไม่เกิน 13 เดือน');
  const itemId = params.get('item_id') ? uuid(params.get('item_id')) : null;
  const locationId = params.get('location_id') ? uuid(params.get('location_id'), 'รหัสจุด') : null;
  // The database hands out at most 1,000 rows an answer, so a busy year comes in pages (up to HISTORY_LIMIT tickets).
  const page = (offset: number) => {
    let query = db.from('fa_documents').select(DOCUMENT_COLUMNS).eq('company_id', companyId).gte('date', from).lte('date', to).order('date', { ascending: false }).order('created_at', { ascending: false }).order('id').range(offset, offset + 999);
    if (locationId) query = query.eq('location_id', locationId);
    // Cancelled tickets and receipts are left out of every list and report; only the lists that offer the cancel button ask for them.
    if (params.get('voided') !== '1') query = query.is('voided_at', null);
    return query;
  };
  // `first` = the day the company's records start, so a report can tell "before we used the system" from "nobody came".
  const [firstPage, firstResult] = await Promise.all([page(0), db.from('fa_documents').select('date').eq('company_id', companyId).is('voided_at', null).order('date').limit(1).maybeSingle()]);
  const documents: Row[] = [...(check(firstPage) || [])]; const first = (check(firstResult) as Row | null)?.date || null;
  if (documents.length === 1000) for (const result of await Promise.all(Array.from({ length: HISTORY_LIMIT / 1000 - 1 }, (_, i) => page((i + 1) * 1000)))) documents.push(...(check(result) || []));
  const movements: Row[] = [];
  const ids = documents.map(row => row.id);
  const linesOf = (batch: string[]) => { const query = db.from('fa_movements').select(MOVEMENT_COLUMNS).eq('company_id', companyId).in('document_id', batch); return itemId ? query.eq('item_id', itemId) : query; };
  // Eight batches at a time: the database is far from the server, so asking for one batch after another is mostly waiting.
  for (let offset = 0; offset < ids.length; offset += 800) {
    const batches = Array.from({ length: Math.ceil(Math.min(800, ids.length - offset) / 100) }, (_, i) => ids.slice(offset + i * 100, Math.min(offset + i * 100 + 100, ids.length)));
    for (const result of await Promise.all(batches.map(linesOf))) movements.push(...(check(result) || []));
  }
  const byId = new Map(documents.map(row => [row.id, row]));
  const events = movements.filter(row => byId.has(row.document_id)).map(row => mapEvent(row, byId.get(row.document_id)!))
    .sort((a, b) => b.date.localeCompare(a.date) || String(b.recordedAt).localeCompare(String(a.recordedAt)));
  return { from, to, first, events, truncated: documents.length >= HISTORY_LIMIT };
}

/**
 * Stock take: the counted quantity per item becomes the truth. Differences are posted as receive/dispose
 * documents through the same RPC as every other movement, expired lots are disposed, then the inspection is recorded.
 */
async function recordStockCount(db: DB, companyId: string, actor: ToolsActor, body: Record<string, unknown>) {
  allowedKeys(body, ['action', 'createId', 'locationId', 'date', 'lines', 'disposeLotIds', 'notes', 'hasIssue']);
  const input: FaCountInput = {
    createId: uuid(body.createId, 'รหัสบันทึกผลตรวจ'), locationId: await scopedRow(db, 'fa_locations', companyId, body.locationId), date: calendarDate(body.date),
    lines: [], disposeLotIds: [], notes: text(body.notes, 'หมายเหตุ', 500, false), hasIssue: bool(body.hasIssue, false),
  };
  if (input.date > bangkokDate()) throw new FirstAidInputError('ไม่อนุญาตให้บันทึกล่วงหน้า');
  if (!Array.isArray(body.lines) || body.lines.length > 400) throw new FirstAidInputError('รายการตรวจนับไม่ถูกต้อง');
  input.lines = body.lines.map(value => { const line = record(value); allowedKeys(line, ['itemId', 'counted', 'expiry']); return { itemId: uuid(line.itemId), counted: line.counted == null ? null : integer(line.counted, 'ยอดนับได้'), expiry: line.expiry ? calendarDate(line.expiry, 'วันหมดอายุ') : null }; });
  if (Array.isArray(body.disposeLotIds)) input.disposeLotIds = body.disposeLotIds.map(value => uuid(value, 'รหัสล็อต'));
  const today = bangkokDate(); const actorKey = `${actor.accountTable}:${actor.id}`;
  const items: Row[] = await allRows(db, 'fa_items', ITEM_COLUMNS, companyId, { active: true });
  const lots: Row[] = await allRows(db, 'fa_lots', 'id,item_id,location_id,code,expiry,quantity', companyId, { location_id: input.locationId });
  const post = (payload: Record<string, unknown>) => db.rpc('fa_post_transaction', { p_company_id: companyId, p_actor_key: actorKey, p_actor_name: actor.displayName, p_idempotency_key: randomUUIDv4(), p_payload: { mode: 'staff', onBehalf: false, requester: null, recipientPerson: null, destinationId: null, expiry: null, lotCode: '', note: '', ...payload }, p_public_token_hash: null });
  const results: { itemId: string; delta: number }[] = []; let disposedExpired = 0;
  // 1) expired lots the user ticked → dispose
  for (const lotId of input.disposeLotIds) {
    const lot = lots.find(row => row.id === lotId && Number(row.quantity) > 0);
    if (!lot) continue;
    check(await post({ kind: 'dispose', locationId: input.locationId, date: input.date, lines: [{ itemId: lot.item_id, quantity: Number(lot.quantity), lotId }], note: `ตรวจนับ ${input.date}: หมดอายุ ${lot.expiry || ''}`.trim() }));
    lot.quantity = 0; disposedExpired += 1;
  }
  // 2) counted quantities → receive (+) or dispose (−)
  for (const line of input.lines) {
    if (line.counted == null) continue;
    const item = items.find(row => row.id === line.itemId); if (!item) throw new FirstAidInputError('ไม่พบรายการยาในบริษัทนี้');
    const usable = lots.filter(row => row.item_id === line.itemId && Number(row.quantity) > 0 && (row.expiry ? row.expiry >= today : !item.track_expiry));
    const system = usable.reduce((sum, row) => sum + Number(row.quantity), 0);
    const delta = line.counted - system;
    if (delta === 0) continue;
    if (delta > 0) {
      let expiry = line.expiry || null;
      if (item.track_expiry && !expiry) expiry = usable.map(row => String(row.expiry)).sort().pop() || null;
      if (item.track_expiry && !expiry) throw new FirstAidInputError(`${item.name}: กรุณาระบุวันหมดอายุของจำนวนที่นับได้เกินระบบ`);
      check(await post({ kind: 'receive', locationId: input.locationId, date: input.date, lines: [{ itemId: line.itemId, quantity: delta }], expiry, lotCode: `COUNT-${input.date.replace(/-/g, '')}`, note: `ตรวจนับ ${input.date}: นับได้ ${line.counted} ระบบ ${system}` }));
    } else {
      check(await post({ kind: 'dispose', locationId: input.locationId, date: input.date, lines: [{ itemId: line.itemId, quantity: -delta }], note: `ตรวจนับ ${input.date}: นับได้ ${line.counted} ระบบ ${system} ${item.dispense_mode === 'fixed' ? '(ไม่พบที่จุด — สูญหาย)' : '(ใช้ไปโดยไม่ได้บันทึก)'}` }));
    }
    results.push({ itemId: line.itemId, delta });
  }
  // 3) record the inspection itself
  const inspection = check(await db.rpc('fa_record_inspection', { p_company_id: companyId, p_location_id: input.locationId, p_actor_key: actorKey, p_notes: input.notes, p_has_issue: input.hasIssue, p_create_id: input.createId }));
  return { ok: true, inspection, adjustments: results, disposedExpired };
}
function randomUUIDv4() { return (globalThis.crypto as Crypto).randomUUID(); }

/**
 * Shared default pictures (admin only). A default is always a copy of a picture an item already has, so the usual
 * upload / paste-a-link flow is the only way pictures enter the system; the copy means the company can later change or
 * delete its own picture — or the whole company can be removed — without touching the default.
 */
async function manageDefaultImages(db: DB, companyId: string, actor: ToolsActor, action: string, body: Record<string, unknown>) {
  if (!actor.isAdmin) throw new AccessError('เฉพาะผู้ดูแลระบบจึงตั้งรูปเริ่มต้นของทุกบริษัทได้');
  const cleanKeywords = (value: unknown) => {
    const list = parseKeywords(Array.isArray(value) ? value.filter(v => typeof v === 'string').join(',') : typeof value === 'string' ? value : '').filter(k => normalizeName(k).length >= 2 && k.length <= 60);
    if (!list.length || list.length > 12) throw new FirstAidInputError('ระบุคำค้น 1–12 คำ (คำละ 2–60 ตัวอักษร)');
    return list;
  };
  const addFromItem = async (item: Row, existing: DefaultRow[]) => {
    if (!item.image_path) throw new FirstAidInputError('รายการนี้ยังไม่มีรูปของตัวเอง ใส่รูปก่อนแล้วจึงตั้งเป็นค่าเริ่มต้น');
    const ext = (String(item.image_path).split('.').pop() || 'webp').toLowerCase();
    const path = `${DEFAULT_IMAGE_PREFIX}${randomBytes(12).toString('hex')}.${['jpg', 'png', 'webp'].includes(ext) ? ext : 'webp'}`;
    const copied = await db.storage.from(FA_IMAGE_BUCKET).copy(item.image_path, path);
    if (copied.error) throw new FirstAidInputError('คัดลอกรูปไม่สำเร็จ ลองใหม่อีกครั้ง');
    const title = String(item.name).slice(0, 160); const same = existing.find(d => normalizeName(d.title) === normalizeName(title));
    const values = { image_path: path, image_source: String(item.image_source || '').slice(0, 500), updated_at: new Date().toISOString() };
    if (same) {
      // Same medicine set again: replace the picture, keep the keywords the admin has tuned.
      check(await db.from('fa_default_images').update(values).eq('id', same.id));
      if (same.image_path) await db.storage.from(FA_IMAGE_BUCKET).remove([same.image_path]).catch(() => undefined);
      return { id: same.id, keywords: same.keywords, replaced: true };
    }
    const keywords = [suggestKeyword(title)];
    const row = checkOne(await db.from('fa_default_images').insert({ title, keywords, created_by: `${actor.accountTable}:${actor.id}`, ...values }).select('id').single());
    return { id: row.id as string, keywords, replaced: false };
  };
  if (action === 'default-image-add') {
    allowedKeys(body, ['action', 'itemId']);
    const itemId = await scopedRow(db, 'fa_items', companyId, body.itemId);
    const item = checkOne(await db.from('fa_items').select('id,name,image_path,image_source').eq('company_id', companyId).eq('id', itemId).single());
    return { ok: true, ...(await addFromItem(item, await loadDefaultImages(db))) };
  }
  if (action === 'default-image-add-all') {
    allowedKeys(body, ['action']);
    const items: Row[] = (await allRows(db, 'fa_items', 'id,name,image_path,image_source', companyId, { active: true })).filter(row => row.image_path && !String(row.image_path).startsWith(DEFAULT_IMAGE_PREFIX));
    const existing = await loadDefaultImages(db); let added = 0; let skipped = 0;
    for (const item of items) {
      // Never overwrite a default that already exists for this name: bulk is for seeding, not for replacing.
      if (existing.some(d => normalizeName(d.title) === normalizeName(String(item.name)))) { skipped += 1; continue; }
      await addFromItem(item, existing); added += 1;
    }
    return { ok: true, added, skipped };
  }
  const notes = (value: unknown, label: string) => text(value, label, 300, false);
  if (action === 'default-note-add') {
    // Notes for every company without a picture: a medicine many sites stock under different names.
    allowedKeys(body, ['action', 'title', 'keywords', 'usageNote', 'warningNote']);
    const usage_note = notes(body.usageNote, 'วิธีใช้'); const warning_note = notes(body.warningNote, 'คำเตือน');
    if (!usage_note && !warning_note) throw new FirstAidInputError('ใส่วิธีใช้หรือคำเตือนอย่างน้อย 1 ช่อง');
    const row = checkOne(await db.from('fa_default_images').insert({ title: text(body.title, 'ชื่อ', 160), keywords: cleanKeywords(body.keywords), usage_note, warning_note, image_path: null, created_by: `${actor.accountTable}:${actor.id}` }).select('id').single());
    return { ok: true, id: row.id };
  }
  const id = uuid(body.id, 'รหัสรูปเริ่มต้น');
  const current = check(await db.from('fa_default_images').select('id,image_path').eq('id', id).maybeSingle()) as Row | null;
  if (!current) throw new FirstAidInputError('ไม่พบรูปเริ่มต้นนี้', 404);
  if (action === 'default-image-update') {
    allowedKeys(body, ['action', 'id', 'title', 'keywords', 'usageNote', 'warningNote']);
    check(await db.from('fa_default_images').update({ ...(body.title != null ? { title: text(body.title, 'ชื่อ', 160) } : {}), ...(body.keywords != null ? { keywords: cleanKeywords(body.keywords) } : {}),
      ...(body.usageNote !== undefined ? { usage_note: notes(body.usageNote, 'วิธีใช้') } : {}), ...(body.warningNote !== undefined ? { warning_note: notes(body.warningNote, 'คำเตือน') } : {}), updated_at: new Date().toISOString() }).eq('id', id));
    return { ok: true };
  }
  allowedKeys(body, ['action', 'id']);
  check(await db.from('fa_default_images').delete().eq('id', id));
  if (current.image_path && String(current.image_path).startsWith(DEFAULT_IMAGE_PREFIX)) await db.storage.from(FA_IMAGE_BUCKET).remove([current.image_path]).catch(() => undefined);
  return { ok: true };
}

// ── Admin overview: every company that uses First Aid on one page ─────────────────────────────────────────────
const shiftMonth = (period: string, delta: number) => { const [y, m] = period.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + delta, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };

type OverviewFilter = { eq(key: string, value: unknown): OverviewFilter; is(key: string, value: null): OverviewFilter; gte(key: string, value: string): OverviewFilter; lte(key: string, value: string): OverviewFilter };
type OverviewPage = { order(column: string): { range(from: number, to: number): PromiseLike<{ data: Row[] | null; error: unknown }> } };
/** Every row of a table for a set of companies, in pages: the overview reads each table once, not once per company. */
async function rowsOfCompanies(db: DB, table: string, columns: string, companyIds: string[], shape: (query: OverviewFilter) => OverviewFilter = query => query): Promise<Row[]> {
  const rows: Row[] = [];
  for (let offset = 0; offset < 60000; offset += 1000) {
    const query = shape(db.from(table).select(columns).in('company_id', companyIds) as unknown as OverviewFilter) as unknown as OverviewPage;
    const page = check(await query.order('id').range(offset, offset + 999)) || [];
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows;
}
const byCompany = (rows: Row[]) => { const map = new Map<string, Row[]>(); for (const row of rows) { const key = String(row.company_id); const list = map.get(key); if (list) list.push(row); else map.set(key, [row]); } return map; };

type OverviewRows = { locations: Row[]; items: Row[]; thresholds: Row[]; lots: Row[]; inspections: Row[]; documents: Row[]; movements: Row[]; register: Row[]; ppe: Row[]; openReports: number };
function overviewCompany(id: string, name: string, short: string, data: OverviewRows, months: string[], today: string): FaOverviewCompany {
  const thisMonth = months[months.length - 1];
  const byId = new Map(data.documents.map(row => [row.id, row]));
  const allItems = data.items.map(row => mapItem(row)); const active = allItems.filter((_, index) => data.items[index].active);
  const lots = data.lots.map(mapLot);
  const stock = { items: active, lots, thresholds: data.thresholds.map(mapThreshold), asOf: today };
  const statuses = active.map(item => ({ item, st: itemStatus(stock, item) }));
  const ever = new Set(lots.map(l => l.itemId));
  const refill = statuses.filter(r => (r.st.key === 'low' || r.st.key === 'out') && (r.st.min > 0 || ever.has(r.item.id))).sort((a, b) => (a.st.balance - a.st.min) - (b.st.balance - b.st.min));
  const live = lots.filter(l => l.quantity > 0); const stockedIds = new Set(live.map(l => l.itemId));
  const days = (d: string) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  const pendingItems = new Set(active.filter(i => i.trackExpiry).map(i => i.id));
  // Counted by the same rules as the company's own report (visits.ts), so both pages show the same numbers.
  const events = data.movements.filter(row => byId.has(row.document_id)).map(row => mapEvent(row, byId.get(row.document_id)!));
  const staff = staffOf(data.register, data.ppe);
  const { visits } = visitsOf(events as unknown as FaEvent[], allItems, registerOf([...staff.employees, ...staff.formerEmployees]));
  const monthRows = months.map(month => {
    const mine = visits.filter(v => v.date.startsWith(month)); const n = countVisits(mine);
    // The same days of the month as today's, for comparing an unfinished month with the one before it.
    const toDay = countVisits(upToDay(mine, Number(today.slice(8, 10))));
    return { month, tickets: n.visits, identified: n.visits - n.unnamed, imported: n.imported, monthOnly: n.monthOnly, selfService: n.selfService, people: n.people, ticketsToDay: toDay.visits, peopleToDay: toDay.people };
  });
  const byMonth = (mine: Visit[]) => months.map(month => mine.filter(v => v.date.startsWith(month)).length);
  const health = HEALTH_GROUPS.filter(g => g.illness).map(g => { const mine = visits.filter(v => v.group === g.id); return { group: g.id, label: g.short, count: mine.length, byMonth: byMonth(mine) }; }).filter(x => x.count > 0);
  const taken = new Map<string, { name: string; visits: Visit[] }>();
  for (const v of visits) for (const [key, name] of new Map(v.lines.map(l => [normalizeName(l.name), l.name]))) { const m = taken.get(key) || { name, visits: [] }; m.visits.push(v); taken.set(key, m); }
  const meds = [...taken.values()].map(m => ({ name: m.name, count: m.visits.length, byMonth: byMonth(m.visits) })).sort((a, b) => b.count - a.count).slice(0, 40);
  const points = data.locations.filter(l => String(l.type || '') !== FA_REGISTER_TYPE);
  const inspections = [...data.inspections].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const counted = new Set(inspections.filter(i => String(i.date).startsWith(thisMonth)).map(i => String(i.location_id)));
  return {
    id, name, short, points: points.length, countedThisMonth: points.filter(l => counted.has(String(l.id))).length,
    lastCount: inspections[0]?.date || null, lastIssue: visits[visits.length - 1]?.date || null,
    items: active.length, ok: statuses.filter(r => r.st.key === 'ok').length, low: refill.filter(r => r.st.key === 'low').length, out: refill.filter(r => r.st.key === 'out').length,
    expiredLots: live.filter(l => l.expiry && days(l.expiry) < 0).length, nearLots: live.filter(l => l.expiry && days(l.expiry) >= 0 && days(l.expiry) <= 90).length,
    pendingLots: live.filter(l => !l.expiry && pendingItems.has(l.itemId)).length,
    refill: refill.slice(0, 12).map(r => ({ name: r.item.name, balance: r.st.balance, min: r.st.min, out: r.st.key === 'out' })),
    stocked: active.filter(i => stockedIds.has(i.id)).length, withMin: statuses.filter(r => r.st.min > 0).length,
    qrPoints: points.filter(l => !!l.public_token_hash).length, openedExpired: active.filter(i => openedContainers(stock, i.id).some(o => o.expired)).length, openReports: data.openReports,
    months: monthRows, health, meds,
  };
}

/** Every company with at least one active First Aid point, for EA SHE admins only. */
export async function loadFirstAidOverview(request: NextRequest): Promise<FaOverview> {
  const actor = await requireModuleActor(request, 'first-aid', 'First Aid & Medicine Control');
  if (!actor.isAdmin) throw new AccessError('เฉพาะผู้ดูแลระบบจึงดูภาพรวมทุกบริษัทได้');
  const db = getSupabaseServer(); const today = bangkokDate(); const thisMonth = today.slice(0, 7);
  const months = Array.from({ length: 12 }, (_, i) => shiftMonth(thisMonth, i - 11));
  const from = `${months[0]}-01`;
  const locationRows: Row[] = check(await db.from('fa_locations').select('id,company_id,name,type,public_token_hash').eq('active', true).limit(5000)) || [];
  const companyIds = [...new Set(locationRows.map(row => String(row.company_id)))].sort();
  if (companyIds.length === 0) return { asOf: today, months, companies: [] };
  // A dispense dated in the window was recorded in the window too (nothing is dated ahead), so its lines are found by when they were written.
  const writtenSince = `${shiftMonth(months[0], -1)}-28T00:00:00Z`;
  const [names, items, thresholds, lots, inspections, documents, movements, reports, register, ppe] = await Promise.all([
    db.from('company_settings').select('company_id,company_name,full_name').in('company_id', companyIds).then(check),
    rowsOfCompanies(db, 'fa_items', ITEM_COLUMNS, companyIds),
    rowsOfCompanies(db, 'fa_location_items', `company_id,${THRESHOLD_COLUMNS}`, companyIds),
    rowsOfCompanies(db, 'fa_lots', 'id,company_id,item_id,location_id,code,expiry,quantity', companyIds),
    rowsOfCompanies(db, 'fa_inspections', 'id,company_id,location_id,date', companyIds),
    rowsOfCompanies(db, 'fa_documents', DOCUMENT_COLUMNS, companyIds, q => q.eq('kind', 'issue').is('voided_at', null).gte('date', from).lte('date', today)),
    rowsOfCompanies(db, 'fa_movements', 'id,company_id,document_id,item_id,location_id,quantity,usage,created_at', companyIds, q => q.gte('created_at', writtenSince)),
    rowsOfCompanies(db, 'fa_issue_reports', 'id,company_id', companyIds, q => q.eq('status', 'open')),
    rowsOfCompanies(db, 'company_employees', `company_id,${REGISTER_COLUMNS}`, companyIds),
    rowsOfCompanies(db, 'ppe_employees', `company_id,${PPE_COLUMNS}`, companyIds),
  ]);
  const nameOf = new Map(((names || []) as Row[]).map(row => [String(row.company_id), row]));
  const group = { locations: byCompany(locationRows), items: byCompany(items), thresholds: byCompany(thresholds), lots: byCompany(lots), inspections: byCompany(inspections), documents: byCompany(documents), movements: byCompany(movements), reports: byCompany(reports), register: byCompany(register), ppe: byCompany(ppe) };
  const companies = companyIds.map(id => {
    const n = nameOf.get(id);
    return overviewCompany(id, n?.full_name || n?.company_name || id.toUpperCase(), n?.company_name || id.toUpperCase(), {
      locations: group.locations.get(id) || [], items: group.items.get(id) || [], thresholds: group.thresholds.get(id) || [], lots: group.lots.get(id) || [], inspections: group.inspections.get(id) || [],
      documents: group.documents.get(id) || [], movements: group.movements.get(id) || [], register: group.register.get(id) || [], ppe: group.ppe.get(id) || [], openReports: (group.reports.get(id) || []).length,
    }, months, today);
  });
  return { asOf: today, months, companies };
}
