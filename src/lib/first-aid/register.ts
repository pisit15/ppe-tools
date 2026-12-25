/**
 * The company's employee register (kept at eashe.org → ทะเบียนพนักงาน, plus the PPE list) against the names people type.
 * One set of rules for every place that compares the two: the staff screens, the QR page, the server when a ticket is
 * saved, the report and the all-companies overview. Pure functions.
 *
 * - The same name: titles, spaces and letter case do not matter, so "นาย สมชาย  ใจดี" is "สมชาย ใจดี". An employee code works too.
 * - One letter off: the register does not have the typed name, and exactly one name in it differs by a single letter.
 *   While typing, that person is offered; in the reports the two count as one. (On 25 Dec 2026 no two names in any
 *   company's register were one letter apart.)
 * - Two people with the same name: never chosen for anybody, the name stays as typed.
 */
import { bareName, foldName, offByOne, oneLetterApart } from './names';
import type { FirstAidEmployee } from './types';

type Entry = { key: string; /** the first name alone */ first: string; /** the surname alone */ last: string; code: string; employee: FirstAidEmployee };
export type Register = { entries: Entry[]; byKey: Map<string, FirstAidEmployee[]>; byCode: Map<string, FirstAidEmployee[]> };

/** An employee code for comparing: without the tabs and spaces that come with a paste from Excel. '' for what is no code: "-", or a name in the code column. */
export const foldCode = (code: string) => { const folded = code.replace(/\s+/g, '').toLocaleLowerCase(); return /\d/.test(folded) ? folded : ''; };
const push = <T>(map: Map<string, T[]>, key: string, value: T) => { const list = map.get(key); if (list) list.push(value); else map.set(key, [value]); };

export function registerOf(employees: FirstAidEmployee[]): Register {
  const register: Register = { entries: [], byKey: new Map(), byCode: new Map() };
  for (const employee of employees) {
    const key = foldName(employee.name); if (!key) continue;
    const code = foldCode(employee.code); const first = foldName(bareName(employee.name).split(' ')[0]);
    register.entries.push({ key, first, last: key.slice(first.length), code, employee });
    push(register.byKey, key, employee); if (code) push(register.byCode, code, employee);
  }
  return register;
}

/** The register proper decides when somebody is in the PPE list as well, under another code. */
function onlyOne(people: FirstAidEmployee[] | undefined) {
  if (!people || people.length === 1) return people?.[0] || null;
  const main = people.filter(e => e.id.startsWith('company:')); return main.length === 1 ? main[0] : null;
}
/** The one person a typed code or full name stands for; null when nobody matches, or when two people do. */
export const findEmployee = (register: Register, typed: string) => onlyOne(register.byCode.get(foldCode(typed))) || onlyOne(register.byKey.get(foldName(typed)));
/** The one name in the register a letter away from a folded name that the register does not have; '' when there is none, or more than one. */
function nearName(register: Register, key: string) {
  if (register.byKey.has(key)) return '';
  const near = [...register.byKey.keys()].filter(k => oneLetterApart(k, key)); return near.length === 1 ? near[0] : '';
}

/** For the reports: who a recorded name (its folded key, or "#code") counts as. null = not in the register, counted as typed. */
export function registeredPerson(register: Register, recorded: string): { key: string; name: string } | null {
  if (!recorded) return null;
  const code = [...new Set((register.byCode.get(foldCode(recorded.replace(/^#/, ''))) || []).map(e => foldName(e.name)))];
  const key = register.byKey.has(recorded) ? recorded : code.length === 1 ? code[0] : nearName(register, recorded);
  return key ? { key, name: bareName(register.byKey.get(key)![0].name) } : null;
}

export type Suggestion = { employee: FirstAidEmployee; /** one letter off, not what was typed */ near: boolean };
/** Staff screens: people whose name or code goes with the letters typed so far, best first. Nobody → the ones spelled almost like it. */
export function suggestEmployees(register: Register, typed: string, limit = 6): Suggestion[] {
  const key = foldName(typed); const code = foldCode(typed); if (key.length < 2) return [];
  const rank = (e: Entry) => ((code && e.code.startsWith(code)) || e.first === key ? 0 : e.key.startsWith(key) ? 1 : e.last.startsWith(key) ? 2 : e.key.includes(key) || (code && e.code.includes(code)) ? 3 : 9);
  const best = (list: Entry[], order: (e: Entry) => number, near: boolean) => list.map(e => ({ e, r: order(e) })).filter(x => x.r < 9).sort((a, b) => a.r - b.r || a.e.key.localeCompare(b.e.key, 'th')).slice(0, limit).map(x => ({ employee: x.e.employee, near }));
  const hits = best(register.entries, rank, false);
  if (hits.length || key.length < 4) return hits;
  // Compared with as much of each name as has been typed, give or take the letter that is wrong.
  const almost = (name: string) => name.length >= 4 && [-1, 0, 1].some(d => offByOne(name.slice(0, key.length + d), key));
  return best(register.entries, e => (almost(e.key) ? 0 : almost(e.last) ? 1 : 9), true);
}

export type NameHit = {
  /** '' for an employee code: the open page confirms a code, it does not say whose it is. */ name: string;
  /** The register knows the department, so nobody has to choose one. */ department: boolean;
  /** exact = what was typed is in the register · code = so is this code · near = one letter off · part = the first name is right, the rest is offered. */ match: 'exact' | 'code' | 'near' | 'part';
};
/**
 * The QR page has no login, so it must not be a way to read the register: a name is shown only to somebody who has typed
 * the whole first name already, or the whole name with one letter wrong (chosen by the owner, 25 Dec 2026). Names only.
 */
export function namesForQr(register: Register, typed: string, limit = 5): NameHit[] {
  const key = foldName(typed); if (key.length < 2) return [];
  const known = (people: FirstAidEmployee[] | undefined) => !!onlyOne(people)?.department;
  const code = register.byCode.get(foldCode(typed)); if (code) return [{ name: '', department: known(code), match: 'code' }];
  const hit = (k: string, match: NameHit['match']) => { const people = register.byKey.get(k)!; return { name: bareName(people[0].name), department: known(people), match }; };
  const keys = [...new Set(register.entries.filter(e => e.first.length >= 2 && key.startsWith(e.first) && e.key.startsWith(key)).map(e => e.key))].sort((a, b) => a.localeCompare(b, 'th'));
  if (keys.length) return keys.length === 1 && keys[0] === key ? [hit(key, 'exact')] : keys.slice(0, limit).map(k => hit(k, 'part'));
  const near = nearName(register, key); return near ? [hit(near, 'near')] : [];
}
