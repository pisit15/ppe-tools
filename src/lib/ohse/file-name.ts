import { MONTHS_EN } from './dates';
import { norm } from './search';

export interface FileNameFields { number: string; revision: string; date: string; title: string; ext: string }

const pad = (n: number) => String(n).padStart(2, '0');
function realDate(y: number, m: number, d: number) {
  const text = `${y < 100 ? y + 2000 : y}-${pad(m)}-${pad(d)}`, t = new Date(`${text}T00:00:00Z`);
  const ok = !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === text && text >= '2015' && text < '2036';
  return ok ? text : '';
}

/** Reads document number, revision and date from a file name. A field the name does not hold stays ''. */
export function readFileName(name: string): FileNameFields {
  const base = name.normalize('NFC').replace(/\.[A-Za-z0-9]{2,5}$/, '');
  const ext = (/\.([A-Za-z0-9]{2,5})$/.exec(name)?.[1] || '').toLowerCase();
  const text = ` ${base.replace(/_/g, ' ')} `;
  const number = /(?:^|[\s\]])((?:ALP|AWI|ASP|AEM|AHS|AWH|ATT)-(?:[A-Za-z]+(?:\d{4}N?)?-)?\d{3})(?=\D|$)/.exec(text)?.[1] || '';
  const revision = (/\brev\.?\s*([A-Z]|\d{1,2})(?![a-z])/i.exec(text) || /\s(R\d{2})(?=[\s_)])/.exec(text))?.[1].toUpperCase() || '';

  let date = '';
  let m = /(\d{1,2})[ -](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[ -](\d{4}|\d{2})(?!\d)/i.exec(text);
  if (m) date = realDate(+m[3], MONTHS_EN.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  if (!date && (m = /(?:^|\D)(20\d{2})(\d{2})(\d{2})(?!\d)/.exec(text))) date = realDate(+m[1], +m[2], +m[3]);
  if (!date && (m = /(?:^|\D)(\d{2})(\d{2})(20\d{2})(?!\d)/.exec(text))) date = realDate(+m[3], +m[2], +m[1]);
  if (!date && (m = /(?:^|\D)(\d{1,2})-(\d{1,2})-(20\d{2}|\d{2})(?!\d)/.exec(text))) date = realDate(+m[3], +m[2], +m[1]);
  // 260827 = 27 Aug 2026, the way the lab files are named; 180523 only reads as day-month-year when the first reading is not a date
  if (!date && (m = /(?:^|[^\dA-Za-z-])(\d{2})(\d{2})(\d{2})(?!\d)/.exec(text))) date = realDate(+m[1], +m[2], +m[3]) || realDate(+m[3], +m[2], +m[1]);

  const title = (number ? base.replace(number, '') : base)
    .replace(/[_ ]*\brev\.?\s*([A-Z]|\d{1,2})\b.*$/i, '').replace(/^\s*R\d{2}\s*/, '')
    .replace(/^[\s_-]+|[\s_-]+$/g, '').replace(/\s{2,}/g, ' ');
  return { number, revision, date, title: title || base, ext };
}

/** "8. Aug 2026" → 2026-08 (monthly files that carry no day) */
export function readMonthName(title: string) {
  const m = /^\d{1,2}\.\s*([A-Za-z]{3})[a-z]*\s+(20\d{2})$/.exec(title.trim());
  const month = m ? MONTHS_EN.indexOf(m[1].toLowerCase()) + 1 : 0;
  return m && month ? `${m[2]}-${pad(month)}` : '';
}

const wordsOf = (text: string) => new Set(norm(text).replace(/\d+/g, ' ').split(' ')
  .filter(w => w.length > 1 && !MONTHS_EN.includes(w) && !['rev', 'pdf', 'final', 'sign', 'signed'].includes(w)));

export interface FiledName { sectionId: string; number: string; fileName: string }
/**
 * Section for a new file: where the same number already is, else where that family of numbers is,
 * else where the most similar file names are. '' = no guess. Always shown to a person before saving.
 */
export function guessSection(name: string, filed: FiledName[]): string {
  const { number } = readFileName(name);
  if (number) {
    const prefix = number.replace(/\d{3}$/, ''), same = new Map<string, number>(), family = new Map<string, number>();
    for (const d of filed) {
      if (d.number === number) same.set(d.sectionId, (same.get(d.sectionId) || 0) + 1);
      if (d.number.startsWith(prefix)) family.set(d.sectionId, (family.get(d.sectionId) || 0) + 1);
    }
    const most = (count: Map<string, number>) => [...count].sort((a, b) => b[1] - a[1] || (family.get(b[0]) || 0) - (family.get(a[0]) || 0))[0]?.[0] || '';
    if (same.size) return most(same);
    // procedures and instructions keep one family per section; form numbers (AHS-0xx) and announcements run across many
    if (/^A(LP|WI|SP)-/.test(prefix) && family.size) return most(family);
  }
  const words = wordsOf(name);
  if (!words.size) return '';
  let best = '', bestScore = 0;
  for (const d of filed) {
    const other = wordsOf(d.fileName);
    if (!other.size) continue;
    let shared = 0;
    for (const w of words) if (other.has(w)) shared++;
    const s = shared / (words.size + other.size - shared);
    if (s > bestScore) { bestScore = s; best = d.sectionId; }
  }
  return bestScore >= 0.34 ? best : '';
}

/** 0–1: how alike two file names are, dates and numbers left out. */
export function likeness(a: string, b: string) {
  const x = wordsOf(a), y = wordsOf(b);
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / (x.size + y.size - shared);
}

export interface Replaceable { id: string; number: string; fileName: string }
/**
 * Documents of the section a new file may replace, the likeliest first, and the one to pick by default.
 *  documents: same number · licences: any of the section · results: the same file sent again
 */
export function replaceChoices(name: string, kind: string, docs: Replaceable[]): { choices: string[]; best: string } {
  const { number, ext } = readFileName(name), sameFile = (d: Replaceable) => d.fileName.toLowerCase() === name.toLowerCase();
  const pool = docs.filter(d => (kind === 'licenses' ? true : kind === 'monitoring' ? sameFile(d) : number ? d.number === number : sameFile(d)));
  const office = (e: string) => (/^(xls|xlsx|doc|docx|ppt|pptx)$/.test(e) ? 'office' : e === 'pdf' ? 'pdf' : 'image');
  const ranked = pool.map(d => ({ d, like: sameFile(d) ? 1 : likeness(name, d.fileName), type: office(readFileName(d.fileName).ext) === office(ext) }))
    .sort((a, b) => Number(b.type) - Number(a.type) || b.like - a.like);
  const [first, second] = ranked, clear = first && first.type && (!second || !second.type || first.like > second.like);
  const enough = kind === 'licenses' ? 0.5 : kind === 'documents' && number && ranked.filter(r => r.type).length === 1 ? 0 : 0.6;
  return { choices: ranked.slice(0, 12).map(r => r.d.id), best: clear && first.like >= enough ? first.d.id : '' };
}
