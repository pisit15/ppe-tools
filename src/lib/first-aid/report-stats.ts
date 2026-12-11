/**
 * Counting rules shared by the First Aid report tabs. Pure functions over the events of a period.
 * A "ticket" is one dispense document (one person, one visit); a "line" is one medicine on it.
 * Nothing here returns a name: people are only ever counted.
 */
import type { FaEvent } from './types';

/** Who received the medicine, as a key for counting distinct people; '' when the ticket names nobody. */
export function eventPersonKey(e: FaEvent): string {
  const p = e.recipientPerson || e.requester; if (!p) return '';
  const k = String(p.id || p.code || p.name || '').trim().toLocaleLowerCase();
  return k && k !== 'ไม่ระบุ' ? `${k}|${(p.department || '').trim()}` : '';
}

const issuesOf = (events: FaEvent[]) => events.filter(e => e.kind === 'issue' && !e.voided);
/** Ticket id → who it was for. */
function ticketsOf(events: FaEvent[]) {
  const docs = new Map<string, string>();
  for (const e of issuesOf(events)) if (!docs.get(e.documentId)) docs.set(e.documentId, eventPersonKey(e));
  return docs;
}

export type Headline = { tickets: number; people: number; /** tickets that name nobody */ unknown: number; lines: number; selfTickets: number; /** people with REPEAT_TICKETS or more tickets in the period */ repeat: number };
/** The health watch lists a person at 4 visits in 30 days; the monthly count uses the same number. */
export const REPEAT_TICKETS = 4;
export function headline(events: FaEvent[]): Headline {
  const issues = issuesOf(events); const docs = ticketsOf(events);
  const perPerson = new Map<string, number>(); for (const key of docs.values()) if (key) perPerson.set(key, (perPerson.get(key) || 0) + 1);
  return {
    tickets: docs.size, people: perPerson.size, unknown: [...docs.values()].filter(k => !k).length, lines: issues.filter(e => e.usage !== 'open').length,
    selfTickets: new Set(issues.filter(e => e.recordingMode === 'self_service').map(e => e.documentId)).size, repeat: [...perPerson.values()].filter(n => n >= REPEAT_TICKETS).length,
  };
}

/** The first `day` days of the events' month — for comparing an unfinished month with the same days of the month before. Records dated to a whole month are left out. */
export const upToDay = (events: FaEvent[], day: number) => events.filter(e => e.datePrecision === 'day' && Number(e.date.slice(8, 10)) <= day);
/** True when every dispense of the period has a real day, so `upToDay` means something. */
export const dayPrecise = (events: FaEvent[]) => !issuesOf(events).some(e => e.datePrecision !== 'day');

export type MonthPoint = { month: string; tickets: number; identified: number; imported: number; people: number; lines: number };
/** One point per month for the 12-month chart. */
export function monthSeries(events: FaEvent[], months: string[]): MonthPoint[] {
  return months.map(month => {
    const mine = events.filter(e => e.date.startsWith(month)); const issues = issuesOf(mine); const docs = ticketsOf(mine);
    const legacy = new Set(issues.filter(e => e.recordingMode === 'legacy').map(e => e.documentId));
    return { month, tickets: docs.size, identified: [...docs.values()].filter(Boolean).length, imported: legacy.size, people: new Set([...docs.values()].filter(Boolean)).size, lines: issues.filter(e => e.usage !== 'open').length };
  });
}

/** Tickets per day of a month (index 0 = the 1st). */
export function dailyTickets(events: FaEvent[], period: string, days: number): number[] {
  const out: number[] = Array(days).fill(0); const seen = new Set<string>();
  for (const e of issuesOf(events)) { if (!e.date.startsWith(period) || e.datePrecision !== 'day' || seen.has(e.documentId)) continue; seen.add(e.documentId); out[Number(e.date.slice(8, 10)) - 1] += 1; }
  return out;
}

export const TIME_BANDS = [{ label: '00–06', from: 0 }, { label: '06–09', from: 6 }, { label: '09–12', from: 9 }, { label: '12–15', from: 12 }, { label: '15–18', from: 15 }, { label: '18–24', from: 18 }] as const;
export const WEEKDAYS = ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.'] as const;
/**
 * When people come: weekday × time of day, in tickets. Only tickets written on the day they are dated are counted —
 * a ticket a nurse keys in later, or an Excel import, says nothing about the hour the medicine was taken.
 */
export function timePattern(events: FaEvent[]): { grid: number[][]; counted: number; total: number } {
  const grid = WEEKDAYS.map(() => TIME_BANDS.map(() => 0)); const seen = new Set<string>(); let counted = 0;
  for (const e of issuesOf(events)) {
    if (seen.has(e.documentId)) continue; seen.add(e.documentId);
    if (e.recordingMode === 'legacy' || e.datePrecision !== 'day' || !e.recordedAt) continue;
    const at = new Date(e.recordedAt); if (Number.isNaN(at.getTime())) continue;
    const local = new Date(at.getTime() + 7 * 3600000); // Bangkok has no daylight saving
    if (local.toISOString().slice(0, 10) !== e.date) continue;
    const hour = local.getUTCHours(); const band = TIME_BANDS.reduce((found, b, i) => (hour >= b.from ? i : found), 0);
    grid[(local.getUTCDay() + 6) % 7][band] += 1; counted += 1;
  }
  return { grid, counted, total: seen.size };
}
