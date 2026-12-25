import { MONTHS_EN, MONTHS_LONG, MONTHS_SHORT, monthText } from './dates';

/** Text → comparable text: Thai digits, decomposed sara am, punctuation and case. */
export function norm(text: string | null | undefined) {
  return String(text || '').normalize('NFC').toLowerCase()
    .replace(/[๐-๙]/g, c => String(c.charCodeAt(0) - 0x0e50))
    .replace(/\u0e4d\u0e32/g, '\u0e33').replace(/\u0e4d([\u0e48-\u0e4b])\u0e32/g, '$1\u0e33')
    .replace(/[^0-9a-z\u0e00-\u0e7f]+/g, ' ').trim();
}
export const tight = (text: string) => norm(text).replace(/ /g, '');

/** Words people type ↔ words the files use. */
const SYNONYMS = [
  ['น้ำเสีย', 'น้ำทิ้ง', 'waste water', 'wastewater', 'effluent'],
  ['งานร้อน', 'ความร้อนหรือประกายไฟ', 'hot work', 'งานเชื่อม'],
  ['อับอากาศ', 'confined'],
  ['ที่สูง', 'high work', 'working at height'],
  ['ใบอนุญาตทำงาน', 'ขออนุญาตทำงาน', 'work permit', 'permit to work', 'ptw', 'ใบอนุญาตเข้าทำงาน'],
  ['แผนฉุกเฉิน', 'emergency plan', 'emegency plan'],
  ['ฉุกเฉิน', 'emergency', 'emegency'],
  ['loto', 'lockout', 'lock out', 'tag out', 'ตัดแยกพลังงาน', 'ล็อกและระบบป้าย', 'isolation of energy', 'energy isolation'],
  ['อุบัติเหตุ', 'อุบัติการณ์', 'incident', 'accident'],
  ['สอบสวน', 'investigation'],
  ['คู่มือ', 'manual', 'handbook'],
  ['เสียง', 'noise', 'sound'],
  ['ปล่อง', 'stack', 'boiler'],
  ['ขยะ', 'ของเสีย', 'waste', 'scrap'],
  ['บัญชี', 'accounting'],
  ['บุคคล', 'human resources', 'hr'],
  ['คลังสินค้า', 'warehouse'],
  ['จัดซื้อ', 'procurement', 'purchasing'],
  ['ซ่อมบำรุง', 'maintenance'],
  ['ทบทวนฝ่ายบริหาร', 'ทบทวนโดยฝ่ายบริหาร', 'management review'],
  ['ตรวจติดตามภายใน', 'internal audit', 'internal auditor'],
  ['จอดรถ', 'นำรถเข้าจอด', 'parking'],
  ['ppe', 'อุปกรณ์ป้องกัน', 'อุปกรณ์คุ้มครอง', 'personal protective', 'personnel protective', 'อุปกรณ์ความปลอดภัย'],
  ['ตรวจสุขภาพ', 'medical checkup', 'medical check up'],
  ['รังสี', 'radiation', 'x ray', 'กัมมันตรังสี'],
  ['สารเคมี', 'chemical', 'วัตถุอันตราย'],
  ['ดิน', 'soil'], ['น้ำใต้ดิน', 'ground water', 'groundwater'], ['น้ำผิวดิน', 'surface water'],
  ['บ่อหน่วงน้ำ', 'retention pond'],
  ['อากาศ', 'air quality'], ['ความร้อน', 'heat'], ['แสงสว่าง', 'light'],
  ['นโยบาย', 'policy'], ['พลังงาน', 'energy', 'enms'], ['กฎหมาย', 'law', 'regulation'],
  ['ความเสี่ยง', 'risk'], ['ร้องเรียน', 'complaint'], ['ถังดับเพลิง', 'fire extinguisher'],
  ['สื่อสาร', 'communication'], ['เปลี่ยนแปลง', 'management of change', 'moc'], ['ไฟฟ้า', 'electrical'],
  ['แต่งตั้ง', 'appointment'], ['ผู้รับเหมา', 'contractor'], ['รง 4', 'รง4', 'ประกอบกิจการโรงงาน'],
].map(group => group.map(norm));

/** One typed word → every word to look for, the typed one first. */
function expand(word: string) {
  const out = [word];
  if (word.length < 2) return out;
  for (const group of SYNONYMS) {
    if (!group.some(w => w === word || (word.length >= 3 && w.startsWith(word)))) continue;
    for (const w of group) if (!out.includes(w)) out.push(w);
  }
  return out;
}
const known = (word: string) => SYNONYMS.some(group => group.includes(word));

/** สอบสวนอุบัติเหตุ → สอบสวน + อุบัติเหตุ, when both halves are words we know. */
function halves(word: string): [string, string] | null {
  for (let i = 3; i <= word.length - 3; i++) {
    if (known(word.slice(0, i)) && known(word.slice(i))) return [word.slice(0, i), word.slice(i)];
  }
  return null;
}

/** ก.ค. 2568 · กรกฎาคม 68 · Jul 2025 · 2025-07 → 2025-07; a month without a year → -07 */
function pickMonth(query: string) {
  const year = (text: string | undefined) => {
    if (!text) return '';
    let n = Number(text);
    if (n < 100) n += n >= 60 ? 2500 : 2000;
    return String(n > 2400 ? n - 543 : n);
  };
  const iso = /\b(20\d{2}|25\d{2})-(0[1-9]|1[0-2])\b/.exec(query);
  if (iso) return { month: `${year(iso[1])}-${iso[2]}`, rest: query.replace(iso[0], ' ') };
  for (let i = 0; i < 12; i++) {
    const short = MONTHS_SHORT[i].replace(/\./g, '\\.?\\s?');
    const m = new RegExp(`(?:${MONTHS_LONG[i]}|(?:^|\\s)${short}(?=\\s|\\d|$)|\\b${MONTHS_EN[i]}[a-z]*\\b)\\s*(\\d{4}|\\d{2})?(?!\\d)`, 'i').exec(query);
    if (m) return { month: `${year(m[1])}-${monthText(0, i + 1).slice(-2)}`, rest: query.replace(m[0], ' ') };
  }
  return { month: '', rest: query };
}

export interface Query {
  /** YYYY-MM, -MM (any year) or '' */
  month: string;
  /** Each group must match; the words of one group are alternatives. */
  terms: string[][];
  number: string;
  /** Words added to what was typed. */
  added: string[];
}

export function readQuery(text: string): Query {
  const { month, rest } = pickMonth(text);
  const n = norm(rest);
  let terms: string[][] = [];
  if (n) {
    const parts = n.split(' ').filter(Boolean);
    if (known(n)) terms = [expand(n)];
    else for (const word of parts) for (const w of (!known(word) && halves(word)) || [word]) terms.push(expand(w));
    if (parts.length > 1 && !known(n) && expand(n).length > 1) terms = [expand(n)];
  }
  return { month, terms, number: tight(rest), added: terms.flatMap(group => group.slice(1)) };
}

const isLatin = (word: string) => /^[0-9a-z ]+$/.test(word);
/** Latin words must start a word; "waste" is not "waste water"; ดิน is not น้ำใต้ดิน or เขาดิน. */
export function hasWord(text: string, joined: string, word: string) {
  if (!word) return false;
  if (word === 'waste') return / waste(?! ?water)/.test(` ${text}`);
  if (isLatin(word)) return ` ${text}`.includes(` ${word}`);
  if (word === 'ดิน') return ` ${text}`.includes(' ดิน');
  return text.includes(word) || joined.includes(word.replace(/ /g, ''));
}

export interface SearchFields { number: string; names: string[]; others: string[]; section: string; date: string; result: string }
export interface SearchIndex { number: string; name: string; nameJoined: string; other: string; otherJoined: string; section: string; sectionJoined: string; years: string; result: string; date: string }

export function indexFields(f: SearchFields): SearchIndex {
  const name = norm([f.number, ...f.names].join(' ')), other = norm(f.others.join(' ')), section = norm(f.section), year = Number(f.date.slice(0, 4));
  return {
    number: tight(f.number), name, nameJoined: name.replace(/ /g, ''), other, otherJoined: other.replace(/ /g, ''),
    section, sectionJoined: section.replace(/ /g, ''), years: year ? `${year + 543} ${year}` : '', result: f.result, date: f.date,
  };
}

/** 0 = no match. A document number typed any way (ALP HSE 004, alp004, ahs-5) wins over words. */
export function score(ix: SearchIndex, q: Query) {
  if (q.month && !(q.month[0] === '-' ? ix.date.slice(4, 7) === q.month : ix.date.startsWith(q.month))) return 0;
  const typed = /^([a-z]{2,})(\d{1,3})$/.exec(q.number) || /^([a-z]{2,}\d{4}n?)(\d{3})$/.exec(q.number);
  const own = /^([a-z]{3,}?(?:\d{4}n?)?)(\d{3})$/.exec(ix.number);
  if (typed && own && (own[1].startsWith(typed[1]) || own[1].endsWith(typed[1]))) {
    if (Number(own[2]) === Number(typed[2])) return 100;
    if (typed[2].length < 3 && own[2].includes(typed[2])) return 60;
  }
  if (!q.terms.length) return q.month ? 30 : 0;
  let sum = 0;
  for (const group of q.terms) {
    let best = 0;
    group.forEach((word, i) => {
      const weight = i === 0 ? 1 : 0.9;
      if (word === 'ไม่ผ่าน' || word === 'ผ่าน') { if (ix.result === word) best = Math.max(best, 40); return; }
      const inSection = hasWord(ix.section, ix.sectionJoined, word);
      if (hasWord(ix.name, ix.nameJoined, word)) best = Math.max(best, 40 * weight + (inSection ? 6 : 0));
      else if (inSection) best = Math.max(best, 24 * weight);
      else if (hasWord(ix.other, ix.otherJoined, word)) best = Math.max(best, 16 * weight);
      else if (ix.years && ` ${ix.years}`.includes(` ${word}`)) best = Math.max(best, 20);
    });
    if (!best) return 0;
    sum += best;
  }
  return sum / q.terms.length;
}

export interface TextPart { text: string; hit: boolean }
/** Splits a text so the matched words can be tinted. */
export function markWords(text: string, words: string[]): TextPart[] {
  const low = text.toLowerCase(), hits: [number, number][] = [];
  if (low.length === text.length) for (const word of words) {
    if (word.length < 2) continue;
    for (let at = low.indexOf(word); at >= 0; at = low.indexOf(word, at + word.length)) hits.push([at, at + word.length]);
  }
  if (!hits.length) return [{ text, hit: false }];
  hits.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const out: TextPart[] = [];
  let at = 0;
  for (const [from, to] of hits) {
    if (from < at) continue;
    if (from > at) out.push({ text: text.slice(at, from), hit: false });
    out.push({ text: text.slice(from, to), hit: true });
    at = to;
  }
  if (at < text.length) out.push({ text: text.slice(at), hit: false });
  return out;
}
