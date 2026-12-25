'use client';

/**
 * Visits laid out over time: columns are days, months or weekdays; rows are complaints, medicines, departments or
 * hours. Used by the screen and by the paper report, so both draw the same numbers. Plain CSS grid — no chart library.
 */
import { healthShort } from '@/lib/first-aid/health';
import { peopleIn, upToDay, type Visit, type VisitPile } from '@/lib/first-aid/visits';
import { VIZ, fmtInt, shiftPeriod, thaiDate, thaiPeriod } from '../../_components/fa';
import { TONE } from './look';

export const daysIn = (period: string) => { const [y, m] = period.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
export const lastDayOf = (period: string) => `${period}-${daysIn(period)}`;
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
export const monthName = (period: string) => thaiPeriod(period).split(' ')[0];
/** "3 ธ.ค." */
export const dayMonth = (date: string) => thaiDate(date).split(' ').slice(0, 2).join(' ');

/** "ล็อต A123 หมดอายุ 8 ธ.ค. 2027". Codes the system made up itself (receipts without one, the Excel import) are on no box, so they are left out. */
export const lotLabel = (lot: { code: string; expiry: string | null }) => [/^(EXCEL|IN)-\d{8}-/.test(lot.code) || !lot.code ? '' : `ล็อต ${lot.code}`, lot.expiry ? `หมดอายุ ${thaiDate(lot.expiry)}` : ''].filter(Boolean).join(' ');

/**
 * The visits of one month and what to hold them against. A month that is still running is compared with the same days
 * of the month before; when that month came from Excel without days, with the whole of it. `before` is null when the
 * company had no records yet — then there is nothing to compare, and no 0 is shown.
 */
export function monthOf(visits: Visit[], period: string, today: string, first: string): { visits: Visit[]; before: { label: string; visits: Visit[] } | null } {
  const mine = visits.filter(v => v.date.startsWith(period) && v.date <= today); const previous = shiftPeriod(period, -1);
  if (!first || previous < first.slice(0, 7)) return { visits: mine, before: null };
  const all = visits.filter(v => v.date.startsWith(previous)); const running = period === today.slice(0, 7); const day = Math.min(Number(today.slice(8, 10)), daysIn(previous));
  if (running && all.every(v => v.dayKnown)) return { visits: mine, before: { label: `1–${day} ${monthName(previous)}`, visits: upToDay(all, day) } };
  return { visits: mine, before: { label: running ? `${monthName(previous)} ทั้งเดือน` : monthName(previous), visits: all } };
}

/** key = what a visit is matched on · major = keeps its label where there is no room for all · before = before the company's first record */
export type Column = { key: string; label: string; title: string; major: boolean; weekend?: boolean; future?: boolean; today?: boolean; before?: boolean };
export function dayColumns(period: string, today: string, first: string): Column[] {
  return Array.from({ length: daysIn(period) }, (_, i) => {
    const key = `${period}-${String(i + 1).padStart(2, '0')}`; const w = weekday(key);
    return { key, label: String(i + 1), title: thaiDate(key), major: i === 0 || (i + 1) % 5 === 0, weekend: w === 0 || w === 6, future: key > today, today: key === today, before: !!first && key < first };
  });
}
export const monthColumns = (months: string[], first: string): Column[] => months.map(key => ({ key, label: monthName(key), title: thaiPeriod(key), major: true, before: !!first && key < first.slice(0, 7) }));
const WEEKDAY = [['อา.', 'อาทิตย์'], ['จ.', 'จันทร์'], ['อ.', 'อังคาร'], ['พ.', 'พุธ'], ['พฤ.', 'พฤหัสบดี'], ['ศ.', 'ศุกร์'], ['ส.', 'เสาร์']];
export const weekdayColumns = (): Column[] => [1, 2, 3, 4, 5, 6, 0].map(w => ({ key: String(w), label: WEEKDAY[w][0], title: `วัน${WEEKDAY[w][1]}`, major: true, weekend: w === 0 || w === 6 }));
/** Which column a visit is in; '' = none (a visit dated to a month has no day). */
export const columnOf = { day: (v: Visit) => (v.dayKnown ? v.date : ''), month: (v: Visit) => v.date.slice(0, 7), weekday: (v: Visit) => (v.dayKnown ? String(weekday(v.date)) : '') };

export type By = 'symptom' | 'item' | 'department' | 'time';
const BANDS = [['m', '06:00–09:00', 6], ['n', '09:00–12:00', 9], ['a', '12:00–15:00', 12], ['e', '15:00–18:00', 15], ['x', '18:00–06:00', 18]] as const;
const bandOf = (v: Visit) => { if (!v.time) return ''; const hour = Number(v.time.slice(0, 2)); return hour < 6 ? 'x' : BANDS.reduce<string>((found, [id, , from]) => (hour >= from ? id : found), 'x'); };
/** The rows a visit belongs to: one, except for medicines. */
export const rowsOf = (v: Visit, by: By): string[] => (by === 'symptom' ? [v.group] : by === 'item' ? [...new Set(v.lines.map(l => l.key))] : by === 'department' ? [v.department] : [bandOf(v)]);

export type Row = { key: string; label: string; /** the medicine's own unit; '' = visits */ unit: string; visits: Visit[]; /** visits, or the quantity of a medicine */ total: number; cells: Map<string, number> };
/** Biggest first; what is not recorded comes last. Medicines are added up in their own unit and never with one another. */
export function matrixRows(visits: Visit[], by: By, column: (v: Visit) => string): Row[] {
  const rows = new Map<string, Row>();
  const add = (key: string, label: string, unit: string, v: Visit, n: number) => {
    const row = rows.get(key) || { key, label, unit, visits: [], total: 0, cells: new Map<string, number>() };
    if (row.visits[row.visits.length - 1] !== v) row.visits.push(v);
    row.total += n; const at = column(v); if (at) row.cells.set(at, (row.cells.get(at) || 0) + n); rows.set(key, row);
  };
  for (const v of visits) {
    if (by === 'symptom') add(v.group, healthShort(v.group), '', v, 1);
    else if (by === 'item') for (const l of v.lines) add(l.key, l.name, l.unit, v, l.quantity);
    else if (by === 'department') add(v.department, v.department || 'ไม่ระบุแผนก', '', v, 1);
    else { const band = bandOf(v); add(band, BANDS.find(b => b[0] === band)?.[1] || 'ไม่มีเวลา', '', v, 1); }
  }
  const order = (r: Row) => { const i = BANDS.findIndex(b => b[0] === r.key); return i < 0 ? BANDS.length : i; };
  return [...rows.values()].sort((a, b) => (by === 'time' ? order(a) - order(b) : Number(a.key === '') - Number(b.key === '') || b.visits.length - a.visits.length || b.total - a.total || a.label.localeCompare(b.label, 'th')));
}

/** n equal columns, for an element with the class `grid` (kept out of the style, so that `max-sm:hidden` can win on a phone). */
export const gridOf = (n: number) => ({ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` });
export const tint = (share: number) => `rgba(78,121,167,${(0.2 + 0.5 * share).toFixed(2)})`;
export const PILE_MARK: Record<VisitPile, { fill: string; line: string }> = { ill: { fill: VIZ.primary, line: VIZ.primary }, wound: { fill: TONE.navy, line: TONE.navy }, supply: { fill: '#FFFFFF', line: VIZ.primary } };
export const shadeOf = (c: Column, picked = false) => (picked ? TONE.pickedStrong : c.before ? TONE.before : c.weekend ? TONE.weekend : undefined);

/** Weekends and the time before the first record, as stripes behind the rows. */
export const Stripes = ({ cols, picked = '', className = '', left = 0 }: { cols: Column[]; picked?: string; className?: string; left?: string | number }) => (
  <div aria-hidden="true" className={`absolute inset-y-0 right-0 grid ${className}`} style={{ left, ...gridOf(cols.length) }}>{cols.map((c, i) => { const fill = shadeOf(c, picked === c.key); return fill ? <span key={c.key} style={{ gridRow: 1, gridColumn: i + 1, background: fill }} /> : null; })}</div>);

const STACK: Record<VisitPile, number> = { supply: 0, ill: 1, wound: 2 };
/** One square is one visit while the columns stay low; taller columns become bars with a number on top. */
export function TimeChart({ cols, visits, column, height = 84, matches = () => true, picked = '', onPick, labelClass = '' }: {
  cols: Column[]; visits: Visit[]; column: (v: Visit) => string; height?: number; /** visits outside the current choice are drawn faint */ matches?: (v: Visit) => boolean; picked?: string; onPick?: (key: string) => void; /** for column labels that give way where there is no room */ labelClass?: string;
}) {
  const byColumn = new Map<string, Visit[]>(); for (const v of visits) { const k = column(v); if (!k) continue; const mine = byColumn.get(k); if (mine) mine.push(v); else byColumn.set(k, [v]); }
  const top = Math.max(1, ...[...byColumn.values()].map(l => l.length)); const squares = top <= 6; const full = height - 22;
  return (<>
    <div className="relative grid border-b border-[#C9CFD7]" style={{ height, ...gridOf(cols.length) }}>
      {cols.map(c => {
        const mine = byColumn.get(c.key) || []; const hit = mine.filter(matches).length; const people = peopleIn(mine); const title = `${c.title} ${fmtInt(mine.length)} ครั้ง${people ? ` ${fmtInt(people)} คน` : ''}`;
        const bar = (n: number, fill: string) => n > 0 && <span className="w-[68%] rounded-t-[3px]" style={{ height: Math.max(3, Math.round((n / top) * full)), background: fill }} />;
        const marks = squares
          ? [...mine].sort((a, b) => STACK[a.pile] - STACK[b.pile]).map(v => <span key={v.id} className="h-[11px] w-[min(12px,88%)] shrink-0 rounded-[3px] border-[1.5px]" style={{ background: PILE_MARK[v.pile].fill, borderColor: PILE_MARK[v.pile].line, opacity: matches(v) ? 1 : 0.22 }} />)
          : <>{mine.length > 0 && <span className="text-xs font-semibold leading-4">{fmtInt(mine.length)}</span>}{bar(mine.length - hit, 'rgba(78,121,167,.25)')}{bar(hit, VIZ.primary)}</>;
        const box = 'flex h-full min-w-0 flex-col items-center justify-end gap-0.5 pb-[3px]'; const fill = c.key === picked ? TONE.pickedStrong : c.weekend && !c.before ? TONE.weekend : undefined;
        return onPick
          ? <button key={c.key} type="button" title={title} aria-label={title} aria-pressed={picked === c.key} disabled={!mine.length} onClick={() => onPick(c.key)} className={`${box} enabled:hover:brightness-95`} style={{ background: fill }}>{marks}</button>
          : <div key={c.key} className={box} style={{ background: fill }}>{marks}</div>;
      })}
    </div>
    <div aria-hidden="true" className="grid h-[22px] text-center text-[11.5px] leading-[22px]" style={gridOf(cols.length)}>
      {cols.map(c => <span key={c.key} className={`whitespace-nowrap ${c.major || c.today ? '' : labelClass}`} style={{ color: c.today ? VIZ.primary : c.future || c.before ? TONE.faint : TONE.ink, fontWeight: c.today || c.key === picked ? 700 : 400 }}>{c.label}</span>)}
    </div>
  </>);
}
