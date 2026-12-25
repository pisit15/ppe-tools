import { MONTHS_SHORT, dayNumber, dayText, monthText } from './dates';
import type { OhseMonitorFrequency } from './types';

export interface Rounds { due: string[]; planned: string[] }

/**
 * Rounds of one plan year that have no result.
 * due = the round has passed, planned = still to come.
 *  - weekly: every 7 days counted on from the previous result. One empty week between two results
 *    (New Year, Songkran) is let through; two or more empty weeks count.
 *  - other: a round is due once its month is over; a result taken in another month goes to the nearest planned month.
 */
export function rounds(frequency: OhseMonitorFrequency | null, months: number[], dates: string[], year: number, today: string): Rounds {
  const due: string[] = [], planned: string[] = [];
  if (!frequency) return { due, planned };

  if (frequency === 'weekly') {
    const start = dayNumber(`${year}-01-01`), end = dayNumber(`${year}-12-31`), now = dayNumber(today);
    const days = [...new Set(dates.filter(d => d.length === 10).map(dayNumber))].sort((a, b) => a - b);
    const before = days.filter(d => d < start).pop();
    let from = before !== undefined && start - before <= 21 ? before : start - 1;
    for (const day of days) {
      if (day < start || day > end) continue;
      const empty = Math.round((day - from) / 7) - 1;
      if (empty >= 2) for (let k = 1; k <= empty; k++) if (from + 7 * k >= start) due.push(dayText(from + 7 * k));
      from = day;
    }
    for (let day = from + 7; day <= end; day += 7) if (day >= start) (day <= now ? due : planned).push(dayText(day));
    return { due, planned };
  }

  const list = frequency === 'monthly' ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [...months].sort((a, b) => a - b);
  if (!list.length) return { due, planned };
  const nearest = (m: number) => list.reduce((best, x) => (Math.abs(x - m) < Math.abs(best - m) ? x : best), list[0]);
  const done = new Set(dates.filter(d => d.startsWith(`${year}-`)).map(d => nearest(Number(d.slice(5, 7)))));
  for (const m of list) {
    const month = monthText(year, m);
    if (!done.has(m)) (month < today.slice(0, 7) ? due : planned).push(month);
  }
  return { due, planned };
}

export function frequencyText(frequency: OhseMonitorFrequency | null, months: number[]) {
  if (!frequency) return 'ยังไม่มีแผนในระบบ';
  if (frequency === 'weekly') return 'ทุกสัปดาห์';
  if (frequency === 'monthly') return 'ทุกเดือน';
  const list = [...months].sort((a, b) => a - b);
  return `${list.length === 1 ? 'ปีละครั้ง' : `ปีละ ${list.length} ครั้ง`} ${list.map(m => MONTHS_SHORT[m - 1]).join(', ')}`;
}

/** Counting word for missing rounds: ขาด 17 สัปดาห์ */
export const roundUnit = (frequency: OhseMonitorFrequency | null) => (frequency === 'weekly' ? 'สัปดาห์' : frequency === 'monthly' ? 'เดือน' : 'รอบ');
