// Dates here are text: YYYY-MM-DD, or YYYY-MM when only the month is known.

export const MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
export const MONTHS_LONG = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
export const MONTHS_EN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export const todayInBangkok = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
export const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86400000;
export const dayText = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from);
export const monthText = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`;

/** 2026-08-27 → 27 ส.ค. 2569 (short: 27 ส.ค. 69) · 2026-08 → ส.ค. 2569 */
export function thaiDate(date: string, short = false) {
  if (!date) return '';
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m) return '';
  const year = short ? String(y + 543).slice(2) : String(y + 543);
  return d ? `${d} ${MONTHS_SHORT[m - 1]} ${year}` : `${MONTHS_SHORT[m - 1]} ${year}`;
}

/** 2026-02 → กุมภาพันธ์ 2569 */
export const thaiMonth = (period: string) => `${MONTHS_LONG[Number(period.slice(5, 7)) - 1]} ${Number(period.slice(0, 4)) + 543}`;

/** 45 → 45 วัน · 400 → 1 ปี 1 เดือน */
export function spanText(days: number) {
  const n = Math.abs(days);
  if (n < 60) return `${n} วัน`;
  const months = Math.floor(n / 30.4375), years = Math.floor(months / 12);
  if (!years) return `${months} เดือน`;
  return `${years} ปี${months % 12 ? ` ${months % 12} เดือน` : ''}`;
}

/** Months of the given dates as ranges: ก.ย.–ธ.ค. 69 */
export function monthRanges(dates: string[]) {
  const months = [...new Set(dates.map(d => Number(d.slice(5, 7))))].sort((a, b) => a - b);
  if (!months.length) return '';
  const runs: [number, number][] = [];
  for (const m of months) {
    const last = runs[runs.length - 1];
    if (last && last[1] === m - 1) last[1] = m; else runs.push([m, m]);
  }
  const text = runs.map(([a, b]) => MONTHS_SHORT[a - 1] + (b > a ? `–${MONTHS_SHORT[b - 1]}` : '')).join(', ');
  return `${text} ${String(Number(dates[0].slice(0, 4)) + 543).slice(2)}`;
}

export function fileSizeText(bytes: number) {
  const kb = Math.max(1, Math.round(bytes / 1024));
  return kb >= 1000 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`;
}
