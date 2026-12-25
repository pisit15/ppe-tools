/**
 * What is one visit, who is one person, and what did they come for.
 * The one place that decides it, for every First Aid screen that counts: the report, the health watch, the paper
 * report, the Excel files and the all-companies overview. Pure functions over the stock events of a period.
 *
 * - One visit = one dispense ticket that was not cancelled, however many medicines are on it.
 * - A ticket that only opens a new bottle and names no symptom is stock work, not somebody coming for medicine.
 * - One person = one name. Spacing, a title in front (นาย / คุณ / Mr.) or another department do not make a second person,
 *   and neither does one wrong letter in the name of somebody in the employee register (register.ts).
 */
import { classifyDispense, type HealthGroupId, type HealthSource } from './health';
import { foldName, foldThai, oneLetterApart } from './names';
import { registeredPerson, type Register } from './register';
import { FA_ANON_DEPARTMENT, FA_ANON_NAME, type FaEvent, type FaItem, type MovementUsage, type PersonSnapshot } from './types';

/** The same key for the same person; '' when nobody is named. A name typed at the cabinet and the register's name give one key. */
export function personKey(p: Pick<PersonSnapshot, 'name' | 'code'> | null | undefined): string {
  if (!p) return '';
  const name = foldName(p.name || '');
  if (name && name !== FA_ANON_NAME) return name;
  const code = (p.code || '').trim().toLocaleLowerCase();
  return code ? `#${code}` : '';
}
const NO_DEPARTMENT = new Set(['', FA_ANON_DEPARTMENT, 'ไม่ได้ระบุแผนก']);
const departmentOf = (p: PersonSnapshot | null) => { const d = (p?.department || '').replace(/\s+/g, ' ').trim(); return NO_DEPARTMENT.has(d) ? '' : d; };

/** ill = came because of a symptom · wound = cuts and burns · supply = masks, gloves, refilling a team box. */
export type VisitPile = 'ill' | 'wound' | 'supply';
export const PILE_LABEL: Record<VisitPile, string> = { ill: 'เจ็บป่วย', wound: 'บาดแผล', supply: 'ของใช้ / เติมกล่อง' };
export const pileOf = (group: HealthGroupId): VisitPile => (group === 'none' ? 'supply' : group === 'wound' || group === 'burn' ? 'wound' : 'ill');

export type VisitLine = {
  itemId: string; /** Same name and unit = the same thing, also when it was deleted and entered again. */ key: string;
  name: string; category: string; unit: string; quantity: number; usage: MovementUsage; /** A new bottle was opened for it. */ opened: boolean;
  group: HealthGroupId; source: HealthSource; reason: string;
};
export type Visit = {
  /** The ticket (document) id. */ id: string;
  date: string; /** false = imported with only a month. */ dayKnown: boolean;
  /** Bangkok "HH:MM", only when the ticket was written on the day it is dated; a ticket keyed in later says nothing about the hour. */ time: string;
  locationId: string; channel: 'staff' | 'self_service' | 'legacy';
  /** personKey; '' = nobody named. */ person: string; /** As the register spells it, else as recorded. */ name: string; /** What the ticket says, when that is not the name it is counted under (one letter off, or a code). */ typed: string; department: string;
  /** What the visit counts as, and how that is known ('medicine' = inferred from what was taken). */ group: HealthGroupId; source: HealthSource; pile: VisitPile;
  lines: VisitLine[]; /** The ticket as recorded. */ events: FaEvent[];
};

/** Medicines on one ticket can point at different complaints: the more specific one wins, so the order of the lines never matters. */
const SPECIFIC_FIRST: HealthGroupId[] = ['burn', 'eye', 'mouth', 'wound', 'diarrhea', 'nausea', 'stomach', 'cold', 'allergy', 'muscle', 'fever', 'other', 'none'];
const mostSpecific = <T extends { group: HealthGroupId }>(list: T[]) => list.reduce((a, b) => (SPECIFIC_FIRST.indexOf(b.group) < SPECIFIC_FIRST.indexOf(a.group) ? b : a));

function clockTime(e: FaEvent) {
  const at = Date.parse(e.recordedAt || '');
  if (e.recordingMode === 'legacy' || e.datePrecision !== 'day' || Number.isNaN(at)) return '';
  const local = new Date(at + 7 * 3600000).toISOString(); // Bangkok has no daylight saving
  return local.slice(0, 10) === e.date ? local.slice(11, 16) : '';
}

/** Dispense events → visits (oldest first) and the bottle openings that are not visits. Cancelled tickets are left out of both. */
export function visitsOf(events: FaEvent[], items: FaItem[], register: Register | null = null): { visits: Visit[]; openings: FaEvent[] } {
  const itemById = new Map(items.map(i => [i.id, i]));
  const looked = new Map<string, ReturnType<typeof registeredPerson>>();
  const inRegister = (key: string) => { if (register && !looked.has(key)) looked.set(key, registeredPerson(register, key)); return looked.get(key) || null; };
  const tickets = new Map<string, FaEvent[]>();
  for (const e of events) {
    if (e.kind !== 'issue' || e.voided) continue;
    const ticket = tickets.get(e.documentId); if (ticket) ticket.push(e); else tickets.set(e.documentId, [e]);
  }
  const visits: Visit[] = []; const openings: FaEvent[] = [];
  for (const [id, ticket] of tickets) {
    const all = ticket.map(e => {
      const item = itemById.get(e.itemId); const name = item?.name.trim() || '(รายการที่ถูกลบ)'; const unit = e.usage === 'use' ? 'ครั้ง' : item?.unit || '';
      return { itemId: e.itemId, key: `${foldThai(name).replace(/\s+/g, ' ').toLocaleLowerCase()}|${unit}`, name, category: item?.category || '', unit, quantity: e.quantity, usage: e.usage, opened: e.usage === 'open', ...classifyDispense(e.note, item, e.recordingMode === 'legacy') };
    });
    const stated = all.filter(l => l.source !== 'medicine');
    if (all.every(l => l.opened) && !stated.some(l => l.group !== 'none')) { openings.push(...ticket); continue; }
    // "Open a new bottle, then use it" is one medicine taken once, and the same medicine out of two lots is one line.
    const lines: VisitLine[] = [];
    for (const l of all) {
      if (l.opened && all.some(o => o.itemId === l.itemId && !o.opened)) continue;
      const same = lines.find(x => x.key === l.key && x.usage === l.usage);
      if (same) same.quantity += l.quantity; else lines.push({ ...l, opened: l.opened || all.some(o => o.itemId === l.itemId && o.opened) });
    }
    const main = mostSpecific(stated.length ? stated : all); const first = ticket[0]; const who = first.recipientPerson || first.requester;
    const recorded = personKey(who); const hit = inRegister(recorded); const person = hit?.key || recorded;
    const written = !recorded ? '' : recorded.startsWith('#') ? (who?.code || '').trim() : (who?.name || '').replace(/\s+/g, ' ').trim();
    visits.push({
      id, date: first.date, dayKnown: first.datePrecision === 'day', time: clockTime(first), locationId: first.locationId,
      channel: first.recordingMode === 'legacy' ? 'legacy' : first.recordingMode === 'self_service' ? 'self_service' : 'staff',
      person, name: hit?.name || written, typed: person === recorded ? '' : written, department: departmentOf(who),
      group: main.group, source: main.source, pile: pileOf(main.group), lines, events: ticket,
    });
  }
  const order = (v: Visit) => `${v.date} ${v.time.padStart(5)} ${v.events[0].recordedAt || ''} ${v.id}`; // without a time: first of its day
  return { visits: visits.map(v => [order(v), v] as const).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([, v]) => v), openings };
}

export type VisitCount = { visits: number; /** distinct people named */ people: number; /** visits that name nobody */ unnamed: number; ill: number; wound: number; supply: number; selfService: number; imported: number; /** visits dated to a month, not a day */ monthOnly: number };
export const peopleIn = (visits: Visit[]) => new Set(visits.map(v => v.person).filter(Boolean)).size;
export function countVisits(visits: Visit[]): VisitCount {
  const n = (test: (v: Visit) => boolean) => visits.filter(test).length;
  return {
    visits: visits.length, people: peopleIn(visits), unnamed: n(v => !v.person), ill: n(v => v.pile === 'ill'), wound: n(v => v.pile === 'wound'), supply: n(v => v.pile === 'supply'),
    selfService: n(v => v.channel === 'self_service'), imported: n(v => v.channel === 'legacy'), monthOnly: n(v => !v.dayKnown),
  };
}
/** The first `day` days of a month, for comparing an unfinished month with the same days of the one before. Visits dated to a whole month are left out. */
export const upToDay = (visits: Visit[], day: number) => visits.filter(v => v.dayKnown && Number(v.date.slice(8, 10)) <= day);

/** Pairs of people who may be one person. They are only pointed out: whoever knows them has to say, the counts keep them apart. Two people who are both in the register are two people. */
export function similarPeople(visits: Visit[], register: Register | null = null): [string, string][] {
  const keys = [...new Set(visits.map(v => v.person).filter(k => k && !k.startsWith('#')))];
  return keys.flatMap((a, i) => keys.slice(i + 1).filter(b => oneLetterApart(a, b) && !(register?.byKey.has(a) && register.byKey.has(b))).map(b => [a, b] as [string, string]));
}
/** Names typed one letter off (or as a code), with the person in the register they are counted as. */
export const countedAs = (visits: Visit[]) => [...new Map(visits.filter(v => v.typed).map(v => [v.typed, { typed: v.typed, name: v.name }])).values()];

export type VisitRow = {
  documentId: string; date: string; month: string; datePrecision: 'day' | 'month'; location: string; department: string;
  group: HealthGroupId; pile: VisitPile; source: HealthSource; reason: string; itemId: string; item: string; category: string; quantity: number; unit: string; channel: Visit['channel'];
  /** One row per visit carries the count, so adding this column up gives the number of visits. */ counts: boolean;
};
/** One row per medicine of a visit, for the Excel file. No names: department is the finest personal detail kept. */
export function visitRows(visits: Visit[], locations: { id: string; name: string }[]): VisitRow[] {
  const point = new Map(locations.map(l => [l.id, l.name]));
  return visits.flatMap(v => {
    const main = Math.max(0, v.lines.findIndex(l => l.group === v.group && l.source === v.source));
    return v.lines.map((l, i) => ({
      documentId: v.id, date: v.date, month: v.date.slice(0, 7), datePrecision: v.dayKnown ? 'day' as const : 'month' as const, location: point.get(v.locationId) || '', department: v.department,
      group: l.group, pile: pileOf(l.group), source: l.source, reason: l.reason, itemId: l.itemId, item: l.name, category: l.category, quantity: l.quantity, unit: l.unit, channel: v.channel, counts: i === main,
    }));
  });
}
