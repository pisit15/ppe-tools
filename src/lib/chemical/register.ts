/**
 * Rules of the chemical register: what a row holds, how it is searched and filtered, what is still missing and which
 * storage classes may not share an area. Pure functions, used by the page, the API and tests/chemical-register.test.cjs.
 */
import type { ChemicalComponent, ChemRegisterRow, ChemSubstance, StorageClassCode } from '@/lib/types';
import { hazardsMissing, labelDraft, labelProblems, signalProblem, type LabelSource } from './label';
import { hText, suggestStorageClass } from './ghs';
import { STORAGE_CLASS_ORDER, compat } from './storage-classes';

const SOURCE_COLUMNS = ['id', 'company_id', 'document_code', 'name', 'chemical_name', 'cas_no', 'un_no', 'supplier', 'usage_purpose', 'physical_state',
  'ghs_pictograms', 'signal_word', 'h_codes', 'p_codes', 'flash_point_c', 'storage_class', 'storage_class_suggested', 'storage_area_id', 'storage_location',
  'quantity', 'unit', 'sds_url', 'sds_file_path', 'sds_revision_date', 'is_demo', 'components', 'created_at', 'updated_at'] as const;
export const REGISTER_SELECT = `${SOURCE_COLUMNS.join(',')},chem_storage_areas!chem_substances_area_company_fk(id, name)`;
export type RegisterSource = LabelSource & Pick<ChemSubstance, typeof SOURCE_COLUMNS[number] | 'chem_storage_areas'>;

/** The register keeps the number and its basis apart; they are joined only where the SDS stated a basis. */
export function concentrationText(c: Pick<ChemicalComponent, 'concentration_text' | 'concentration_basis'>): string {
  const value = (c.concentration_text || '').trim();
  if (!value || !c.concentration_basis || c.concentration_basis === 'unspecified' || !/\d/.test(value)) return value;
  return `${value}${value.includes('%') ? '' : ' %'} ${c.concentration_basis}`;
}

export function toRegisterRow(s: RegisterSource): ChemRegisterRow {
  const suggested = s.storage_class ? null : s.storage_class_suggested || suggestStorageClass(s)?.code || null;
  return {
    id: s.id, company_id: s.company_id, document_code: s.document_code?.trim() || null, name: s.name, chemical_name: s.chemical_name, cas_no: s.cas_no, un_no: s.un_no,
    supplier: s.supplier, usage_purpose: s.usage_purpose, physical_state: s.physical_state,
    ghs_pictograms: [...new Set(s.ghs_pictograms || [])], signal_word: s.signal_word, h_codes: s.h_codes || [],
    storage_class: s.storage_class, storage_area_id: s.storage_area_id, storage_location: s.storage_location, quantity: s.quantity == null ? null : Number(s.quantity), unit: s.unit,
    sds_revision_date: s.sds_revision_date, is_demo: s.is_demo, created_at: s.created_at, updated_at: s.updated_at,
    area_name: s.chem_storage_areas?.name || null,
    has_sds: !!(s.sds_file_path || s.sds_url),
    parts: (s.components || []).map(c => [c.name, c.cas_no || '', concentrationText(c)]),
    suggested_class: suggested,
    label_ready: labelProblems(labelDraft(s)).length === 0,
  };
}

// ───────────────────────────── dates ─────────────────────────────

const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
/** "" when usable; `missing`; or `year` when the year cannot be right (a Buddhist year stored as a Christian one, most often). */
export function sdsDateProblem(iso: string | null | undefined, today = new Date()): '' | 'missing' | 'year' {
  if (!iso) return 'missing';
  const date = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== iso.slice(0, 10)) return 'missing';
  const year = date.getUTCFullYear();
  return year < 1950 || year > today.getUTCFullYear() + 1 ? 'year' : '';
}
/** The date meant by a Buddhist year typed into a Christian-year field (2559-11-21 → 2016-11-21), or '' when the year is not one. */
export function fromBuddhistYear(iso: string | null | undefined): string {
  const year = Number((iso || '').slice(0, 4));
  const fixed = year >= 2400 && year < 2700 ? `${year - 543}${iso!.slice(4, 10)}` : '';
  return fixed && !sdsDateProblem(fixed) ? fixed : '';
}
/** ISO date → "ส.ค. 2566", or "20 ส.ค. 2566" with the day. The rest of the module shows Buddhist years too. */
export function thaiDate(iso: string, withDay = false): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${withDay ? `${d} ` : ''}${MONTHS[m - 1]} ${y + 543}`;
}
/** Day of a timestamp in Thailand, as an ISO date; '' when there is no usable timestamp. */
export function bangkokDay(timestamp: string | null | undefined): string {
  const time = Date.parse(timestamp || '');
  return Number.isFinite(time) ? new Date(time + 7 * 3600_000).toISOString().slice(0, 10) : '';
}
export function sdsDateLabel(iso: string | null | undefined, withDay = false): { text: string; problem: '' | 'missing' | 'year' } {
  const problem = sdsDateProblem(iso);
  return { problem, text: problem === 'missing' ? 'ไม่มีวันที่' : problem === 'year' ? `ปี ${iso!.slice(0, 4)} ผิด` : thaiDate(iso!, withDay) };
}

// ───────────────────────────── search, filter, sort ─────────────────────────────

/** Same text, same letters: SDS files write น้ำ in two ways, and some use full-width Latin. */
const fold = (v: string) => v.normalize('NFKC').replace(/\u0E4D([\u0E48-\u0E4B])/g, '$1\u0E4D').toLowerCase();
const tidy = (v: string) => v.replace(/\s+/g, ' ').trim();
/** Two spellings of one name: spaces and capitals do not make a new storage area or document code. */
export const sameName = (a: string, b: string) => tidy(a).toLowerCase() === tidy(b).toLowerCase();
const ownText = (row: ChemRegisterRow) => fold([row.document_code, row.name, row.chemical_name, row.cas_no, row.un_no && `un ${row.un_no}`, row.supplier, row.usage_purpose, row.area_name].filter(Boolean).join('\n'));
/** Everything a person may type to find a substance, ingredients included. */
export const searchText = (row: ChemRegisterRow): string => `${ownText(row)}\n${fold(row.parts.map(p => `${p[0]} ${p[1]}`).join('\n'))}`;
/** Every word has to be found, in any order and any field: "thinner toluene". */
export const searchWords = (query: string): string[] => fold(query).split(/\s+/).filter(Boolean);
/** The ingredient that made a row match, when the row itself does not show why: "มี Toluene 10 - 20 % w/w". */
export function matchReason(row: ChemRegisterRow, query: string): string {
  const own = ownText(row), words = searchWords(query).filter(w => !own.includes(w));
  if (!words.length) return '';
  const part = row.parts.map(p => ({ p, hits: words.filter(w => fold(`${p[0]} ${p[1]}`).includes(w)).length })).sort((a, b) => b.hits - a.hits)[0];
  return part?.hits ? `มี ${part.p[0]}${part.p[2].includes('%') ? ` ${part.p[2]}` : ''}` : '';
}

/** Order of the pictogram strip. The digit is what the address bar carries: ?ghs=25 = flammable and corrosive; 0 = none. */
export const GHS_FILTER = [
  { key: '1', name: 'ระเบิดได้' }, { key: '2', name: 'ไวไฟ' }, { key: '3', name: 'ออกซิไดส์' }, { key: '4', name: 'ก๊าซอัดความดัน' }, { key: '5', name: 'กัดกร่อน' },
  { key: '6', name: 'เป็นพิษ' }, { key: '8', name: 'สุขภาพร้ายแรง' }, { key: '7', name: 'ระคายเคือง' }, { key: '9', name: 'สิ่งแวดล้อม' },
] as const;
export const ghsName = (code: string) => GHS_FILTER.find(g => `GHS0${g.key}` === code)?.name || code;
export function matchesGhs(row: Pick<ChemRegisterRow, 'ghs_pictograms'>, ghs: string): boolean {
  if (ghs === '0') return row.ghs_pictograms.length === 0;
  return [...ghs].every(n => (row.ghs_pictograms as string[]).includes(`GHS0${n}`));
}
/** Pressing a pictogram adds or removes it; "no pictogram" cannot be combined with the others. */
export function toggleGhs(current: string, key: string): string {
  if (key === '0') return current === '0' ? '' : '0';
  const rest = current === '0' ? '' : current;
  return rest.includes(key) ? rest.replace(key, '') : [...rest + key].sort().join('');
}

export type SortKey = 'code' | 'name' | 'class' | 'date';
const collator = new Intl.Collator('th', { numeric: true, sensitivity: 'base' });
/** Rows without a value stay last in either direction; ties are settled by name and id so the order never jumps. */
export function sortRows(rows: ChemRegisterRow[], key: SortKey, desc: boolean): ChemRegisterRow[] {
  const dir = desc ? -1 : 1;
  const last = (a: boolean, b: boolean) => Number(a) - Number(b);
  const by: Record<SortKey, (a: ChemRegisterRow, b: ChemRegisterRow) => number> = {
    code: (a, b) => last(!a.document_code, !b.document_code) || dir * collator.compare(a.document_code || '', b.document_code || ''),
    name: (a, b) => dir * collator.compare(a.name, b.name),
    class: (a, b) => last(!a.storage_class, !b.storage_class) || dir * (STORAGE_CLASS_ORDER.indexOf(a.storage_class!) - STORAGE_CLASS_ORDER.indexOf(b.storage_class!)),
    date: (a, b) => last(!!sdsDateProblem(a.sds_revision_date), !!sdsDateProblem(b.sds_revision_date)) || dir * (a.sds_revision_date || '').localeCompare(b.sds_revision_date || ''),
  };
  return [...rows].sort((a, b) => by[key](a, b) || collator.compare(a.name, b.name) || a.id.localeCompare(b.id));
}

// ───────────────────────────── what is still missing ─────────────────────────────

export type GapKey = 'sds' | 'area' | 'qty' | 'sig' | 'h' | 'date' | 'code' | 'sup' | 'cls';
export const GAPS: { key: GapKey; label: string; why: string; how: string }[] = [
  { key: 'sds', label: 'ไฟล์ SDS', why: 'ยังไม่มี SDS ให้เปิดดูเมื่อเกิดเหตุ', how: 'แนบไฟล์หรือลิงก์ในฟอร์มของแต่ละสาร' },
  { key: 'area', label: 'พื้นที่เก็บ', why: 'ไม่รู้ว่าเก็บที่ไหน ระบบจึงเตือนคู่ที่ห้ามเก็บรวมกันไม่ได้', how: 'พิมพ์ทีละแถว หรือติ๊กหลายรายการแล้วใส่พร้อมกัน' },
  { key: 'qty', label: 'ปริมาณ', why: 'ใช้ดูว่าครอบครองถึง 100 กก. ต้องแจ้ง วอ./อก.7 หรือยัง', how: 'พิมพ์จำนวน แล้วกด Tab ไปแถวถัดไป' },
  { key: 'sig', label: 'คำสัญญาณ', why: 'ยังพิมพ์ฉลากไม่ได้จนกว่าจะใส่', how: 'เปิด SDS ข้อ 2 แล้วเลือกให้ตรง' },
  { key: 'h', label: 'รหัส H', why: 'SDS บอกว่าอันตราย แต่ไม่มีรหัส H จึงพิมพ์ฉลากไม่ได้', how: 'เปิด SDS ข้อ 2 แล้วพิมพ์รหัสตามนั้น' },
  { key: 'date', label: 'วันที่ SDS', why: 'ไม่รู้ว่า SDS เก่าแค่ไหน', how: 'เปิด SDS หน้าแรกหรือข้อ 16 แล้วพิมพ์วันที่' },
  { key: 'code', label: 'รหัสเอกสาร', why: 'ไม่มีรหัส หรือใช้รหัสซ้ำกับสารอื่น', how: 'พิมพ์รหัสใหม่ในช่อง' },
  { key: 'sup', label: 'ผู้ผลิต', why: 'ฉลาก GHS ต้องมีชื่อผู้ผลิต จึงยังพิมพ์ไม่ได้', how: 'ดูจาก SDS ข้อ 1' },
  { key: 'cls', label: 'ประเภทจัดเก็บ', why: 'ตรวจการเก็บร่วมไม่ได้จนกว่าจะระบุ', how: 'ระบบแนะนำจาก GHS และจุดวาบไฟ ตรวจแล้วกดใช้ได้' },
];

const codeKey = (row: Pick<ChemRegisterRow, 'company_id' | 'document_code'>) => row.document_code ? `${row.company_id}|${row.document_code.toLowerCase()}` : '';
/** How many substances of the same company carry each document code. */
export function countCodes(rows: ChemRegisterRow[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) { const key = codeKey(row); if (key) counts.set(key, (counts.get(key) || 0) + 1); }
  return counts;
}
export const codeTwins = (row: ChemRegisterRow, counts: Map<string, number>) => counts.get(codeKey(row)) || 0;

export function lacks(gap: GapKey, row: ChemRegisterRow, counts: Map<string, number>): boolean {
  switch (gap) {
    case 'sds': return !row.has_sds;
    case 'area': return !row.storage_area_id;
    case 'qty': return row.quantity == null;
    case 'sig': return !!signalProblem(row.signal_word, row.h_codes.join(' '));
    case 'h': return hazardsMissing(row.signal_word, row.ghs_pictograms, row.h_codes.join(' '));
    case 'date': return row.has_sds && !!sdsDateProblem(row.sds_revision_date);
    case 'code': return !row.document_code || codeTwins(row, counts) > 1;
    case 'sup': return !row.supplier?.trim();
    case 'cls': return !row.storage_class;
  }
}

/** "h225, H319" → ['H225', 'H319']; null when nothing in the text is an H code. EUH statements are kept as typed. */
export function parseHazardCodes(text: string): string[] | null {
  const codes = [...new Set(text.toUpperCase().match(/\b(?:EUH|H)\d{3}[A-Z]{0,2}\b/g) || [])];
  return codes.length ? codes : null;
}

/** The next free number after the most used pattern of the company: DOC-009 → DOC-010. */
export function nextDocumentCode(rows: ChemRegisterRow[], companyId: string): string {
  const series = new Map<string, { count: number; max: number; width: number }>();
  for (const row of rows) {
    const m = row.company_id === companyId ? /^(.*\D)(\d+)$/.exec(row.document_code || '') : null;
    if (!m) continue;
    const s = series.get(m[1]) || { count: 0, max: 0, width: 0 };
    series.set(m[1], { count: s.count + 1, max: Math.max(s.max, Number(m[2])), width: Math.max(s.width, m[2].length) });
  }
  const best = [...series].sort((a, b) => b[1].count - a[1].count)[0];
  return best && best[1].count > 1 ? `${best[0]}${String(best[1].max + 1).padStart(best[1].width, '0')}` : '';
}

/** "200 ลิตร", or '' when no quantity is recorded. */
export const quantityText = (row: Pick<ChemRegisterRow, 'quantity' | 'unit'>) => row.quantity == null ? '' : `${row.quantity.toLocaleString('th-TH', { maximumFractionDigits: 6 })} ${row.unit || ''}`.trim();
/** Default unit by physical state, so most rows need only the number. */
export const defaultUnit = (row: Pick<ChemRegisterRow, 'physical_state' | 'unit'>) => row.unit
  || (row.physical_state === 'solid' ? 'กิโลกรัม' : row.physical_state === 'gas' ? 'ท่อ' : row.physical_state === 'aerosol' ? 'กระป๋อง' : 'ลิตร');

// ───────────────────────────── address bar ─────────────────────────────

/** Everything that decides which rows are on screen lives in the address, so a link, Back and a return from the form all restore it. */
export type RegisterView = { q: string; ghs: string; cls: StorageClassCode | 'none' | ''; area: string; gap: GapKey | ''; sort: SortKey; desc: boolean; open: string; demo: boolean };
const VIEW_KEYS: Record<keyof RegisterView, string> = { q: 'q', ghs: 'ghs', cls: 'class', area: 'area', gap: 'gap', sort: 'sort', desc: 'desc', open: 'open', demo: 'demo' };
export function readView(params: Pick<URLSearchParams, 'get'>): RegisterView {
  const get = (key: keyof RegisterView) => params.get(VIEW_KEYS[key]) || '';
  const cls = get('cls'), gap = get('gap'), sort = get('sort'), ghs = [...new Set(get('ghs').replace(/[^0-9]/g, ''))].sort().join('');
  return {
    q: get('q').slice(0, 200), ghs: ghs.startsWith('0') ? '0' : ghs,
    cls: cls === 'none' || (STORAGE_CLASS_ORDER as string[]).includes(cls) ? cls as RegisterView['cls'] : '',
    area: get('area'), gap: GAPS.some(g => g.key === gap) ? gap as GapKey : '',
    sort: ['name', 'class', 'date'].includes(sort) ? sort as SortKey : 'code', desc: get('desc') === '1', open: get('open'), demo: get('demo') === '1',
  };
}
/** Applies a change to the current query string and leaves out whatever is at its default. */
export function writeView(search: string, change: Partial<RegisterView>): string {
  const params = new URLSearchParams(search);
  for (const [key, value] of Object.entries(change) as [keyof RegisterView, RegisterView[keyof RegisterView]][]) {
    const text = value === true ? '1' : key === 'sort' && value === 'code' ? '' : String(value || '');
    if (text) params.set(VIEW_KEYS[key], text); else params.delete(VIEW_KEYS[key]);
  }
  return params.toString();
}
export const EMPTY_FILTERS: Partial<RegisterView> = { q: '', ghs: '', cls: '', area: '', gap: '' };

// ───────────────────────────── storage: what may not share an area ─────────────────────────────

export type ClassCount = { code: StorageClassCode; rows: ChemRegisterRow[] };
export type Clash = ClassCount & { against: ClassCount[] };
const byClass = (rows: ChemRegisterRow[]): ClassCount[] => STORAGE_CLASS_ORDER
  .map(code => ({ code, rows: rows.filter(r => r.storage_class === code) })).filter(c => c.rows.length);

/**
 * Classes in one area that must be kept apart, told with as few sentences as possible: the class that clashes with the
 * most others comes first ("5.2 may not be with 3A, 6.1A"), so taking that one out solves the most.
 */
export function findClashes(rows: ChemRegisterRow[]): Clash[] {
  const kinds = byClass(rows);
  let pairs = kinds.flatMap((a, i) => kinds.slice(i + 1).filter(b => compat(a.code, b.code) === '-').map(b => [a, b] as const));
  const out: Clash[] = [];
  while (pairs.length) {
    const degree = (k: ClassCount) => pairs.filter(p => p.includes(k)).length;
    const base = [...kinds].sort((a, b) => degree(b) - degree(a) || a.rows.length - b.rows.length)[0];
    out.push({ ...base, against: pairs.filter(p => p.includes(base)).map(p => p[0] === base ? p[1] : p[0]) });
    pairs = pairs.filter(p => !p.includes(base));
  }
  return out;
}
/** Conditions (1–18 of the manual) that apply between the classes of a group. Condition 17 only repeats "follow the class's own rules". */
export function sharedConditions(rows: ChemRegisterRow[]): { pairs: number; conditions: number[] } {
  const kinds = byClass(rows);
  const cells = kinds.flatMap((a, i) => kinds.slice(i + 1).map(b => compat(a.code, b.code))).filter((c): c is number => typeof c === 'number');
  return { pairs: cells.length, conditions: [...new Set(cells)].sort((a, b) => a - b) };
}
/** Classes with several substances in the group for which the manual adds "follow the rules of the class itself" (its diagonal). */
export const ownRules = (rows: ChemRegisterRow[]): StorageClassCode[] => byClass(rows).filter(c => c.rows.length > 1 && typeof compat(c.code, c.code) === 'number').map(c => c.code);
/** The other substances of the same company, split by whether they may share an area with this class. */
export function storagePartners(code: StorageClassCode | null, others: ChemRegisterRow[]): { no: ClassCount[]; conditional: (ClassCount & { condition: number })[] } {
  if (!code) return { no: [], conditional: [] };
  const kinds = byClass(others).filter(k => k.code !== code).map(k => ({ ...k, cell: compat(code, k.code) }));
  return {
    no: kinds.filter(k => k.cell === '-').map(({ code: c, rows }) => ({ code: c, rows })),
    conditional: kinds.flatMap(k => typeof k.cell === 'number' ? [{ code: k.code, rows: k.rows, condition: k.cell }] : []),
  };
}
/** Substances recorded in the same area that must not be there together with this one. */
export function areaConflicts(row: ChemRegisterRow, all: ChemRegisterRow[]): ChemRegisterRow[] {
  if (!row.storage_area_id || !row.storage_class) return [];
  return all.filter(o => o.id !== row.id && o.storage_area_id === row.storage_area_id && o.storage_class && compat(row.storage_class!, o.storage_class) === '-');
}

// ───────────────────────────── hazards and label ─────────────────────────────

const joinThai = (list: string[]) => list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} และ${list[list.length - 1]}`;
/** Why the label of this substance cannot be printed yet, in one line; '' when it can. */
export function labelBlock(row: Pick<ChemRegisterRow, 'signal_word' | 'h_codes' | 'ghs_pictograms' | 'supplier' | 'label_ready'>): string {
  const signal = signalProblem(row.signal_word, row.h_codes.join(' '));
  const missing = [signal?.kind === 'missing' ? 'คำสัญญาณ' : '', hazardsMissing(row.signal_word, row.ghs_pictograms, row.h_codes.join(' ')) ? 'รหัส H' : '', row.supplier?.trim() ? '' : 'ชื่อผู้ผลิต'].filter(Boolean);
  if (missing.length) return `ยังพิมพ์ฉลากไม่ได้ ขาด${joinThai(missing)}`;
  if (signal) return `ยังพิมพ์ฉลากไม่ได้ ${signal.codes.slice(0, 3).join(', ')} ต้องใช้คู่กับคำสัญญาณ ${signal.kind === 'danger' ? 'อันตราย' : 'ระวัง หรือ อันตราย'}`;
  return row.label_ready ? '' : 'ยังพิมพ์ฉลากไม่ได้ ต้องเติมข้อความบางข้อตาม SDS ในหน้าฉลาก';
}
/** Most serious first: what can kill, burn or blind is read before "may irritate". */
const SEVERE = new Set(['H220', 'H222', 'H224', 'H225', 'H242', 'H271', 'H300', 'H301', 'H304', 'H310', 'H311', 'H314', 'H318', 'H330', 'H331', 'H334', 'H340', 'H350', 'H360', 'H370', 'H372']);
export function hazardLines(row: Pick<ChemRegisterRow, 'h_codes'>, classes: string[] = []): { code: string; text: string }[] {
  const rank = (code: string) => Number(!code.split('+').some(c => SEVERE.has(c.trim().slice(0, 4))));
  const codes = [...new Set(row.h_codes.map(c => c.trim().toUpperCase()).filter(Boolean))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  if (!codes.length) return classes.filter(c => c.trim()).map(text => ({ code: '', text }));
  return codes.map(code => ({ code, text: hText(code) || code.split('+').map(c => hText(c)).filter(Boolean).join(' และ ') || 'ไม่มีรหัสนี้ในบัญชี GHS ตรวจกับ SDS' }));
}

// ───────────────────────────── first aid ─────────────────────────────

/** Text read from an SDS file often loses its tone marks and splits สระอำ, so words are compared without them: ห้ามทำให้ = หามทําให. */
const toneless = (v: string) => v.replace(/[\u0E48-\u0E4B]/g, '').replace(/\u0E4D\u0E32/g, '\u0E33');
const VOMITING = /(?:ทำให|กระตุน)(?:(?!คลืนไส)[^\n.]){0,20}อาเจียน|induce vomiting|make .{0,12}vomit/gi;
/**
 * What stands right before those words when they are not an instruction: "do not", "ask a doctor whether to", "may cause".
 * A prohibition of something else ("nothing by mouth if unconscious") does not count.
 */
const NOT_TOLD = /(?:หาม|อยา|ไมควร|ไมตอง|หลีกเลียง|ปรึกษาแพทย์?)\s*(?:[^\s.]{0,14}|[^\n.]{0,30}(?:หรือ|และ)\s*)$|อาจ\s*$|\b(?:not|don't|never|avoid)\b[^\n.]{0,25}$/i;
/**
 * Some supplier SDS tell the reader to make the person vomit. For flammable and corrosive substances and those that are
 * fatal in the airways (H304) that can injure the throat or lungs a second time: GHS gives H304 and H314 the statement
 * P331 "Do NOT induce vomiting". The page then warns before the SDS text.
 */
export function vomitWarning(ingestion: string | null | undefined, row: Pick<ChemRegisterRow, 'storage_class' | 'ghs_pictograms' | 'h_codes'>): boolean {
  const text = toneless(ingestion || '');
  if (![...text.matchAll(VOMITING)].some(m => !NOT_TOLD.test(text.slice(0, m.index)))) return false;
  return /^(3|4|8)/.test(row.storage_class || '') || row.ghs_pictograms.some(p => p === 'GHS02' || p === 'GHS05') || row.h_codes.some(c => /H304|H314/i.test(c));
}

// ───────────────────────────── supplier ─────────────────────────────

/** Company name without the address and the legal form, for the narrow line under a name. The full text stays in the panel. */
export function shortSupplier(supplier: string | null | undefined): string {
  const full = (supplier || '').replace(/\s+/g, ' ').trim();
  if (!full) return '';
  const thai = /^(.*?จำกัด(?:\s*\(มหาชน\))?)/.exec(full)?.[1];
  const latin = /^(.*?(?:Company\s+Limited|Co\.?,?\s*Ltd\.?|Limited|Inc\.?|GmbH|Corporation|Company(?!\s+of)|Ltd\.?|LLC|B\.V\.?)(?=[\s,.]|$)\.?)/i.exec(full)?.[1];
  let name = thai && thai.length < 70 ? thai : latin || full.split(/,|\s\d{1,4}[/ ]|\(?โทร/)[0];
  name = name.replace(/^บริษัท\s*/, '').replace(/\s*จำกัด(?:\s*\(มหาชน\))?$/, '')
    .replace(/,?\s*(?:Co\.?,?\s*Ltd\.?|Company Limited|Limited|Ltd\.?|Co\.?)$/i, '').replace(/[\s,]+$/, '');
  return name.length >= 2 ? name : full.slice(0, 60);
}
