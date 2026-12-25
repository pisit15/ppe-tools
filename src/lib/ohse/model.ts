// Turns the raw rows of one company into what the /ohse page shows. Pure: same rules in the page and in the tests.
import { OHSE_LICENCE_WARN_DAYS } from './constants';
import { daysBetween, thaiDate } from './dates';
import { readFileName, readMonthName } from './file-name';
import { frequencyText, roundUnit, rounds } from './monitoring';
import { indexFields, norm, hasWord, readQuery, score, type Query, type SearchIndex } from './search';
import type { OhseDocumentRow, OhseMonitorFrequency, OhseMonitorPlanRow, OhseMonitorSkipRow, OhseSectionRow, OhseWorkspace } from './types';

/** Rows of the first Superhuman import that never got a file; each has a complete twin (source_ref "sh|…"). */
export const isImportLeftover = (d: Pick<OhseDocumentRow, 'source' | 'source_ref' | 'file_path'>) =>
  d.source === 'superhuman' && !d.file_path && !String(d.source_ref || '').startsWith('sh|');

/** "ชื่อไทย (English)" → two lines */
export function splitTitle(title: string): [string, string] {
  const m = /^(.*[\u0e00-\u0e7f].*?)\s*\(([^()]*[A-Za-z][^()]*)\)\s*$/.exec(title);
  return m ? [m[1].trim(), m[2].trim()] : [title.trim(), ''];
}

export interface SectionNode extends OhseSectionRow {
  name: string;
  english: string;
  /** Section ids from the top one down to this one. */
  path: string[];
  children: SectionNode[];
}

export interface DocView {
  id: string;
  order: number;
  row: OhseDocumentRow;
  section: SectionNode;
  number: string;
  name: string;
  english: string;
  revision: string;
  revisionFromFile: boolean;
  date: string;
  /** Where the date comes from when the register field is empty. */
  dateFrom: 'register' | 'note' | 'file' | '';
  result: 'pass' | 'not_pass' | '';
  remark: string;
  expires: string;
  noExpiry: boolean;
  hasFile: boolean;
  ext: string;
}

const NO_EXPIRY = /ไม่มีวัน(สิ้นอายุ|หมดอายุ)/;
const NOT_A_LICENCE = /ไม่ใช่ใบอนุญาต/;
export const NO_EXPIRY_NOTE = 'ไม่มีวันหมดอายุ';
const saraAm = (text: string) => text.replace(/\u0e4d([\u0e48-\u0e4b])?\u0e32/g, (_, tone: string | undefined) => `${tone || ''}\u0e33`);

function toDoc(row: OhseDocumentRow, section: SectionNode, order: number): DocView {
  const monitoring = section.kind === 'monitoring', fromFile = readFileName(row.file_name || row.title);
  const imported = row.source === 'superhuman', noteParts = (row.note || '').split(' · ').map(x => x.trim()).filter(Boolean);

  // the note of an imported result holds the date typed in the old register; two rows were read into the wrong year
  const noted = imported && monitoring ? /Date: (\d{2})\/(\d{2})\/(20[12]\d)/.exec(row.note || '') : null;
  let date = noted ? `${noted[3]}-${noted[2]}-${noted[1]}` : '', dateFrom: DocView['dateFrom'] = date ? 'note' : '';
  if (row.doc_date && (!date || date === row.doc_date)) { date = row.doc_date; dateFrom = 'register'; }
  if (!date && monitoring) { date = readMonthName(row.title) || fromFile.date; dateFrom = date ? 'file' : ''; }

  const revision = row.revision || (monitoring ? '' : fromFile.revision);
  let title = saraAm(row.title);
  if (title.includes(' — ')) title = title.split(' — ')[0];
  const department = imported ? /Department\/Section: ([^·]+)/.exec(row.note || '')?.[1].trim() : '';
  if (row.doc_no) {
    const rest = title.replace(/^\[[^\]]+\]\s*/, '');
    if (rest.startsWith(row.doc_no) && (department || rest === title)) {
      const clean = rest.slice(row.doc_no.length).replace(/[_ ]*\brev\.?\s*([A-Z]|\d{1,2})\b(\s+\d{1,2} [A-Za-z]{3} \d{2,4})?\s*$/i, '')
        .replace(department ? /[_ ]*(\d-\d{4})?[_ ]*(sign(ed)?)?\s*$/i : /$^/, '').replace(/^[\s_-]+|[\s_-]+$/g, '');
      if (clean) title = clean;
    }
  }
  let [name, english] = splitTitle(title);
  if (department) {
    // risk registers of 30 departments share two titles, so the department names the row
    const part = /_(Module|Cell|ESS)\b/.exec(row.file_name || '')?.[1], unit = /^\[HSE-([A-Za-z]+(?:-WB)?)\]/.exec(row.file_name || '')?.[1];
    english = title;
    name = [department, part, unit].filter(Boolean).join(' ');
  }
  const remark = noteParts.filter(x => !(imported && (/^Department\/Section:/.test(x) || (monitoring && /^(Date|No\.\/Year|Year|Stack):/.test(x))))).join(' · ');
  return {
    id: row.id, order, row, section, number: row.doc_no || '', name, english, revision, revisionFromFile: !row.revision && !!revision,
    date, dateFrom, result: row.result || '', remark, expires: row.expires_on || '',
    noExpiry: section.kind === 'licenses' && (NO_EXPIRY.test(row.note || '') || NOT_A_LICENCE.test(row.note || '')),
    hasFile: !!row.file_path && Number(row.file_size) > 0, ext: fromFile.ext,
  };
}

/** One line of the monitoring table: a plan item, or a section that has no plan yet. */
export interface MonitorItem {
  key: string;
  section: SectionNode;
  title: string;
  frequency: OhseMonitorFrequency | null;
  months: number[];
  words: string[];
  plan: OhseMonitorPlanRow | null;
}
export interface MonitorRow {
  item: MonitorItem;
  /** Newest first. */
  docs: DocView[];
  last: string;
  lastDocs: DocView[];
  failed: DocView[];
  due: string[];
  planned: string[];
  skips: OhseMonitorSkipRow[];
}

export interface OhseModel {
  today: string;
  sections: SectionNode[];
  tops: SectionNode[];
  byId: Map<string, SectionNode>;
  byCode: Map<string, SectionNode>;
  docs: DocView[];
  old: DocView[];
  index: SearchIndex[];
  plan: OhseMonitorPlanRow[];
  skips: OhseMonitorSkipRow[];
  /** Newest plan year up to today; rounds missing on the overview are counted in it. */
  planYear: number | null;
  years: number[];
  rows: MonitorRow[];
  /** Monitoring item of each result, by document id. */
  itemOfDoc: Map<string, MonitorItem>;
  licences: { all: DocView[]; expired: DocView[]; soon: DocView[]; unknown: DocView[] };
  noFile: DocView[];
  sdsCount: number | null;
  hasAccessCode: boolean;
}

export const isInside = (section: SectionNode, ancestorId: string) => section.path.includes(ancestorId);
const byDateDesc = (a: DocView, b: DocView) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.order - b.order);

export function sectionTree(rows: OhseSectionRow[]): SectionNode[] {
  const nodes = new Map<string, SectionNode>();
  for (const s of rows) { const [name, english] = splitTitle(s.title); nodes.set(s.id, { ...s, name, english, path: [], children: [] }); }
  const inOrder = (a: SectionNode, b: SectionNode) => a.sort_order - b.sort_order || a.code.localeCompare(b.code, 'en', { numeric: true });
  const tops: SectionNode[] = [];
  for (const n of nodes.values()) { const parent = n.parent_id ? nodes.get(n.parent_id) : undefined; (parent ? parent.children : tops).push(n); }
  const out: SectionNode[] = [];
  const walk = (list: SectionNode[], path: string[]) => {
    for (const n of list.sort(inOrder)) { if (path.includes(n.id)) continue; n.path = [...path, n.id]; out.push(n); walk(n.children, n.path); }
  };
  walk(tops, []);
  return out;
}

const fileText = (d: DocView) => `${d.row.title} ${d.row.file_name || ''}`.toLowerCase();
const belongs = (item: MonitorItem, d: DocView) => item.words.some(w => fileText(d).includes(w.toLowerCase()));

/** Monitoring items of a year: its plan, else the nearest plan; every monitoring section keeps one line for the rest. */
export function monitorItems(m: Pick<OhseModel, 'sections' | 'docs' | 'plan'>, year: number): MonitorItem[] {
  const years = [...new Set(m.plan.map(p => p.plan_year))].sort((a, b) => a - b);
  const use = years.includes(year) ? year : years.filter(y => y < year).pop() ?? years[0];
  const out: MonitorItem[] = [];
  for (const section of m.sections) {
    if (section.kind !== 'monitoring') continue;
    const planned = m.plan.filter(p => p.plan_year === use && p.section_id === section.id).sort((a, b) => a.sort_order - b.sort_order)
      .map((p): MonitorItem => ({ key: p.item_key, section, title: p.title, frequency: p.frequency, months: p.months || [], words: p.match_words || [], plan: p }));
    const rest: MonitorItem = { key: section.code, section, title: section.name, frequency: null, months: [], words: [], plan: null };
    const hasRest = planned.some(i => !i.words.length);
    if (!planned.length || (!hasRest && m.docs.some(d => d.section === section && !planned.some(i => belongs(i, d))))) planned.push(rest);
    out.push(...planned);
  }
  return out;
}

/** The line a result belongs to: an item whose word is in the name, else the section's general line. */
export function itemOf(items: MonitorItem[], d: DocView): MonitorItem | null {
  const own = items.filter(i => i.section.id === d.section.id);
  return own.find(i => i.words.length && belongs(i, d)) || own.find(i => !i.words.length) || null;
}

export function monitorRows(m: Pick<OhseModel, 'sections' | 'docs' | 'plan' | 'skips' | 'today'>, year: number): MonitorRow[] {
  const items = monitorItems(m, year), docs = new Map<string, DocView[]>(items.map(i => [i.key, []]));
  for (const d of m.docs) if (d.section.kind === 'monitoring') { const i = itemOf(items, d); if (i) docs.get(i.key)!.push(d); }
  return items.map(item => {
    const list = docs.get(item.key)!.sort(byDateDesc), last = list[0]?.date || '', lastDocs = last ? list.filter(d => d.date === last) : [];
    const own = item.plan?.plan_year === year, r = own ? rounds(item.frequency, item.months, list.map(d => d.date), year, m.today) : { due: [], planned: [] };
    const skips = own ? m.skips.filter(s => s.plan_id === item.plan!.id) : [], off = new Set(skips.map(s => s.period)), open = (d: string) => !off.has(d.slice(0, 7));
    return { item, docs: list, last, lastDocs, failed: lastDocs.filter(d => d.result === 'not_pass'), due: r.due.filter(open), planned: r.planned.filter(open), skips };
  });
}

const RESULT_WORD = { pass: 'ผ่าน', not_pass: 'ไม่ผ่าน', '': '' } as const;
export const resultText = (d: DocView) => RESULT_WORD[d.result];

export function buildModel(ws: OhseWorkspace, today: string): OhseModel {
  const sections = sectionTree(ws.sections), byId = new Map(sections.map(s => [s.id, s]));
  const place = new Map(sections.map((s, i) => [s.id, i]));
  const all = ws.documents.filter(d => !isImportLeftover(d) && byId.has(d.section_id));
  const views = all.map((d, i) => toDoc(d, byId.get(d.section_id)!, i));
  const docs = views.filter(d => d.row.status === 'current')
    .sort((a, b) => place.get(a.section.id)! - place.get(b.section.id)! || (a.number && b.number && a.number !== b.number ? a.number.localeCompare(b.number, 'en', { numeric: true }) : a.order - b.order));
  docs.forEach((d, i) => { d.order = i; });
  const old = views.filter(d => d.row.status === 'superseded').sort((a, b) => (a.row.updated_at < b.row.updated_at ? 1 : -1));
  const thisYear = Number(today.slice(0, 4)), base = { sections, docs, plan: ws.plan, skips: ws.skips, today };
  const planYear = ws.plan.reduce<number | null>((best, p) => (p.plan_year <= thisYear && (best === null || p.plan_year > best) ? p.plan_year : best), null);
  const years = new Set<number>([...ws.plan.map(p => p.plan_year).filter(y => y <= thisYear), thisYear]);
  for (const d of docs) if (d.section.kind === 'monitoring' && d.date) years.add(Number(d.date.slice(0, 4)));
  const rows = monitorRows(base, planYear ?? thisYear);
  const licence = docs.filter(d => d.section.kind === 'licenses'), left = (d: DocView) => daysBetween(today, d.expires);
  return {
    ...base, tops: sections.filter(s => s.path.length === 1), byId, byCode: new Map(sections.map(s => [s.code, s])), old,
    index: docs.map(d => indexFields({
      number: d.number, names: [d.name, d.english], others: [d.row.title, d.remark, d.row.agency || '', d.row.signed_by || '', d.row.file_name || ''],
      section: d.section.path.map(id => { const s = byId.get(id)!; return `${s.name} ${s.english}`; }).join(' '), date: d.date, result: resultText(d),
    })),
    planYear, years: [...years].sort((a, b) => a - b), rows,
    itemOfDoc: new Map(rows.flatMap(r => r.docs.map((d): [string, MonitorItem] => [d.id, r.item]))),
    licences: {
      all: licence, expired: licence.filter(d => d.expires && left(d) < 0), soon: licence.filter(d => d.expires && left(d) >= 0 && left(d) <= OHSE_LICENCE_WARN_DAYS),
      unknown: licence.filter(d => !d.expires && !d.noExpiry),
    },
    noFile: docs.filter(d => !d.hasFile && !d.row.link_url), sdsCount: ws.sds_count, hasAccessCode: ws.has_access_code,
  };
}

/** What a row is called in a list: a result by what was measured, anything else by its own name. */
export const docName = (m: OhseModel, d: DocView) => m.itemOfDoc.get(d.id)?.title || d.name;
export const docDetail = (m: OhseModel, d: DocView) => (m.itemOfDoc.has(d.id) ? d.row.title : d.english);

/** Procedures and manuals are asked for more often than the forms that mention the same word. */
const wanted = (d: DocView) => (/^7\.[12]$/.test(d.section.code) ? 7 : d.section.code === '7.3' || d.section.code === '1' ? 3 : 0);

export interface SearchResult { query: Query; words: string[]; docs: DocView[]; tops: SectionNode[] }
/** Best first; categories ordered by their best hit. */
export function searchDocs(m: OhseModel, text: string): SearchResult {
  const query = readQuery(text), words = query.terms.flat(), best = new Map<string, number>();
  const hits = m.docs.map((d, i) => ({ d, s: score(m.index[i], query) })).filter(h => h.s > 0).map(h => ({ d: h.d, s: h.s + wanted(h.d) }))
    .sort((a, b) => b.s - a.s || byDateDesc(a.d, b.d));
  for (const h of hits) {
    const id = h.d.section.path[0];
    if (best.has(id)) continue;
    const top = m.byId.get(id)!, name = norm(`${top.name} ${top.english}`);
    best.set(id, h.s + (words.some(w => w.length > 2 && hasWord(name, name.replace(/ /g, ''), w)) ? 20 : 0));
  }
  return { query, words, docs: hits.map(h => h.d), tops: m.tops.filter(s => best.has(s.id)).sort((a, b) => best.get(b.id)! - best.get(a.id)!) };
}

// ── what the overview says ────────────────────────────────────────────────
export type Tone = 'red' | 'amber';
export interface Todo { id: 'licence' | 'missing' | 'failed' | 'expiry' | 'file' | 'code'; count: number; unit: string; tone: Tone; title: string; detail: string }

const shortList = (names: string[], max = 2) => names.slice(0, max).join(', ') + (names.length > max ? ` และอีก ${names.length - max}` : '');

/** Things to deal with, in the order they can hurt. */
export function todos(m: OhseModel): Todo[] {
  const out: Todo[] = [], { expired, soon, unknown } = m.licences;
  const near = [...expired, ...soon].sort((a, b) => (a.expires < b.expires ? 1 : -1));
  if (near.length) out.push({ id: 'licence', count: near.length, unit: 'ใบ', tone: 'red', title: expired.length ? 'ใบอนุญาตหมดอายุ' : 'ใบอนุญาตใกล้หมดอายุ', detail: shortList(near.map(d => `${d.section.name} ${thaiDate(d.expires, true)}`)) });
  const missing = m.rows.filter(r => r.due.length);
  if (missing.length) {
    const weekly = missing.find(r => r.item.frequency === 'weekly');
    out.push({ id: 'missing', count: missing.length, unit: 'รายการ', tone: 'red', title: 'ยังไม่มีผลตรวจตามแผน', detail: weekly
      ? `${weekly.item.title} ขาด ${weekly.due.length} สัปดาห์${weekly.last ? ` ล่าสุด ${thaiDate(weekly.last, true)}` : ''}` : shortList(missing.map(r => r.item.title)) });
  }
  const failed = m.rows.filter(r => r.failed.length);
  if (failed.length) out.push({ id: 'failed', count: failed.length, unit: 'รายการ', tone: 'red', title: 'ผลครั้งล่าสุดไม่ผ่าน', detail: shortList(failed.map(r => r.item.title)) });
  if (unknown.length) out.push({ id: 'expiry', count: unknown.length, unit: 'ใบ', tone: 'amber', title: 'ใบอนุญาตยังไม่มีวันหมดอายุ', detail: 'ระบบจึงยังเตือนก่อนหมดอายุไม่ได้' });
  if (m.noFile.length) out.push({ id: 'file', count: m.noFile.length, unit: 'รายการ', tone: 'amber', title: 'ยังไม่ได้แนบไฟล์', detail: shortList(m.noFile.map(d => d.name.replace(/^\[[^\]]+\]\s*/, '').replace(/_/g, ' '))) });
  const shown = m.tops.filter(s => s.employee_visible).length;
  if (!m.hasAccessCode && shown) out.push({ id: 'code', count: shown, unit: 'หมวด', tone: 'amber', title: 'พนักงานยังเปิดดูไม่ได้', detail: 'ตั้งว่าให้เห็นแล้ว แต่ยังไม่ตั้งรหัสใน LINE' });
  return out;
}

/** The one thing worth flagging on a category. */
export function sectionAlert(m: OhseModel, top: SectionNode): { text: string; tone: Tone } | null {
  const inTop = (d: DocView) => isInside(d.section, top.id);
  const near = [...m.licences.expired, ...m.licences.soon].filter(inTop).length;
  if (near) return { text: m.licences.expired.some(inTop) ? `หมดอายุ ${near} ใบ` : `ใกล้หมดอายุ ${near} ใบ`, tone: 'red' };
  const missing = m.rows.filter(r => r.due.length && isInside(r.item.section, top.id)).length;
  if (missing) return { text: `ยังไม่มีผลตามแผน ${missing}`, tone: 'red' };
  const unknown = m.licences.unknown.filter(inTop).length;
  if (unknown) return { text: `ยังไม่มีวันหมดอายุ ${unknown}`, tone: 'amber' };
  const noFile = m.noFile.filter(inTop).length;
  return noFile ? { text: `ยังไม่ได้แนบไฟล์ ${noFile}`, tone: 'amber' } : null;
}

export const isMonitoringTop = (s: SectionNode): boolean => s.kind === 'monitoring' || s.children.some(isMonitoringTop);

export interface SectionLink { href: string; system: string }
const SYSTEMS: [RegExp, string][] = [
  [/^https:\/\/tools\.eashe\.org\/visitor/, 'ระบบเยี่ยมชม'], [/^https:\/\/tools\.eashe\.org\/inspect/, 'ระบบตรวจอุปกรณ์'],
  [/^https:\/\/tools\.eashe\.org\/chemical/, 'ระบบสารเคมี'], [/^https:\/\/(docs\.google\.com\/forms|forms\.gle)/, 'Google Form'],
];
/** Categories that live in another system open it instead of an empty list. */
export function sectionLink(m: OhseModel, s: SectionNode): SectionLink | null {
  // AMT category 11: the SDS files are in the chemical register, nothing was ever attached here
  if (s.company_id === 'amt' && s.code === '11' && !m.docs.some(d => isInside(d.section, s.id))) {
    return { href: '/chemical', system: `ระบบสารเคมี${m.sdsCount ? ` มี SDS ${m.sdsCount} รายการ` : ''}` };
  }
  if (s.kind !== 'link' || !s.link_url) return null;
  return { href: s.link_url, system: SYSTEMS.find(([re]) => re.test(s.link_url!))?.[1] || s.link_url.replace(/^https:\/\//, '').split('/')[0] };
}

export { frequencyText, roundUnit };
