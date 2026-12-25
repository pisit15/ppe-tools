import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useRef } from 'react';
import { button } from '@/components/ppe/stock/look';
import { dayISO, dayNumber } from '@/lib/ppe-stock';
import { dayText } from '@/components/ppe/stock/text';

const WEEKDAYS = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
export const weekdayText = (iso: string, today: string) => `${WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()]} ${dayText(iso, dayNumber(today))}`;

/** One day back or forward by its arrows, or any day from the calendar of the browser. Never after today. */
export default function SlipDate({ label, value, today, onChange }: { label: string; value: string; today: string; onChange: (value: string) => void }) {
  const field = useRef<HTMLInputElement>(null);
  const move = (days: number) => onChange(dayISO(dayNumber(value) + days));
  const ago = dayNumber(today) - dayNumber(value);
  const open = () => { try { field.current?.showPicker(); } catch { field.current?.focus(); } };
  return (
    <div className="flex gap-1">
      <button type="button" aria-label="วันก่อนหน้า" onClick={() => move(-1)} className={`${button} !min-h-[46px] !px-2.5 max-md:!px-1.5`}><ChevronLeft size={18} aria-hidden="true" /></button>
      <span className="relative min-w-0 flex-1">
        <button type="button" aria-label={`${label} ${weekdayText(value, today)}`} onClick={open} className={`w-full ${button} !min-h-[46px] !gap-1.5 !px-1 !font-semibold`}>
          {weekdayText(value, today)}<span className="text-[12.5px] font-normal text-[#5B6470] max-md:hidden">{ago ? `${ago} วันก่อน` : 'วันนี้'}</span>
        </button>
        <input ref={field} type="date" tabIndex={-1} aria-hidden="true" value={value} max={today} onChange={event => { if (event.target.value && event.target.value <= today) onChange(event.target.value); }} className="pointer-events-none absolute inset-x-0 bottom-0 h-px opacity-0" />
      </span>
      <button type="button" aria-label="วันถัดไป" disabled={ago <= 0} onClick={() => move(1)} className={`${button} !min-h-[46px] !px-2.5 max-md:!px-1.5`}><ChevronRight size={18} aria-hidden="true" /></button>
    </div>
  );
}
