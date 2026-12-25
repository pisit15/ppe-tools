// Work Permit times are always shown in Thai time, whatever the device is set to. Thailand has no daylight saving.
const BKK = 7 * 3600000;
const shift = (t: string | number) => new Date(new Date(t).getTime() + BKK);
export const MINUTE = 60000, HOUR = 3600000, DAY = 86400000;
/** YYYY-MM-DD in Thailand. */
export const bkkDay = (t: string | number) => shift(t).toISOString().slice(0, 10);
/** HH:MM in Thailand. */
export const bkkTime = (t: string | number) => shift(t).toISOString().slice(11, 16);
export const dayStart = (day: string) => Date.parse(`${day}T00:00:00+07:00`);
export const addDays = (day: string, n: number) => bkkDay(dayStart(day) + n * DAY);
export const isClock = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
export const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(dayStart(v));
export const at = (day: string, clock: string) => new Date(`${day}T${clock}:00+07:00`).toISOString();
const WEEK = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const MONTH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
/** "25 ธ.ค." and, when the year is not this year, "25 ธ.ค. 69". */
export function shortDay(day: string, today = bkkDay(Date.now())) {
  const [y, m, d] = day.split("-").map(Number);
  return `${d} ${MONTH[m - 1]}${y === Number(today.slice(0, 4)) ? "" : ` ${String(y + 543).slice(2)}`}`;
}
export const longDay = (day: string, today?: string) => `${WEEK[new Date(`${day}T00:00:00Z`).getUTCDay()]} ${shortDay(day, today)}`;
export function dayName(day: string, today = bkkDay(Date.now())) {
  return day === today ? "วันนี้" : day === addDays(today, 1) ? "พรุ่งนี้" : day === addDays(today, -1) ? "เมื่อวาน" : longDay(day, today);
}
/** "08:00–17:00", or with dates when the work ends on another day. */
export function span(startsAt: string, endsAt: string, today?: string) {
  const a = bkkDay(startsAt), b = bkkDay(endsAt);
  return a === b ? `${bkkTime(startsAt)}–${bkkTime(endsAt)}` : `${shortDay(a, today)} ${bkkTime(startsAt)} – ${shortDay(b, today)} ${bkkTime(endsAt)}`;
}
export function lasting(ms: number) {
  const m = Math.max(0, Math.round(ms / MINUTE));
  if (m < 1) return "ไม่ถึงนาที";
  if (m < 60) return `${m} นาที`;
  if (m < 1440) return `${Math.floor(m / 60)} ชม.${m % 60 ? ` ${m % 60} นาที` : ""}`;
  const h = Math.floor((m % 1440) / 60);
  return `${Math.floor(m / 1440)} วัน${h ? ` ${h} ชม.` : ""}`;
}
/** "25 ธ.ค. 2569 08:00": complete on its own, for paper. */
export function fullStamp(t: string | number) {
  const [y, m, d] = bkkDay(t).split("-").map(Number);
  return `${d} ${MONTH[m - 1]} ${y + 543} ${bkkTime(t)}`;
}
/** Date and time for history lines: only the time when it happened today. */
export const stamp = (t: string, today = bkkDay(Date.now())) => (bkkDay(t) === today ? bkkTime(t) : `${shortDay(bkkDay(t), today)} ${bkkTime(t)}`);
