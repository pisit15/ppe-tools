'use client';

import { useEffect, useRef, useState } from 'react';
import { CalendarRange, ChevronLeft, ChevronRight } from 'lucide-react';
import { button, press } from '@/components/ppe/stock/look';
import { monthText } from '@/components/ppe/stock/text';
import { monthKey } from '@/lib/ppe-order';
import { monthsBetween } from '@/lib/ppe-usage';

export type Range = { from: string; to: string };
const yearText = (key: string) => String(Number(key.slice(0, 4)) + 543);
export const monthYear = (key: string) => `${monthText(key)} ${yearText(key).slice(2)}`;
export const rangeText = ({ from, to }: Range) => from === to ? monthYear(from) : `${monthYear(from)} ถึง ${monthYear(to)}`;

/** Ready-made periods, or a first and a last month pressed in turn. Fits a phone. */
export default function MonthRange({ range, first, current, onChange }: { range: Range; first: string; current: string; onChange: (range: Range) => void }) {
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(Number(range.to.slice(0, 4)));
  const [start, setStart] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);

  const [thisYear, thisMonth] = [Number(current.slice(0, 4)), Number(current.slice(5)) - 1];
  const back = (months: number) => monthKey(thisYear, thisMonth - months);
  const presets: (Range & { label: string })[] = [
    { label: 'เดือนนี้', from: current, to: current },
    { label: 'เดือนที่แล้ว', from: back(1), to: back(1) },
    { label: '3 เดือนล่าสุด', from: back(2), to: current },
    { label: '6 เดือนล่าสุด', from: back(5), to: current },
    { label: 'ปีนี้', from: `${thisYear}-01`, to: current },
    { label: 'ปีที่แล้ว', from: `${thisYear - 1}-01`, to: `${thisYear - 1}-12` },
    { label: 'ทั้งหมด', from: first < current ? first : current, to: current },
  ];
  const choose = ({ from, to }: Range) => { onChange({ from, to }); setOpen(false); trigger.current?.focus(); };
  const pick = (month: string) => {
    if (!start) return setStart(month);
    choose(month < start ? { from: month, to: start } : { from: start, to: month });
  };
  const inside = (month: string) => start ? month === start : month >= range.from && month <= range.to;

  return (
    <div ref={box} className="relative max-md:flex-1">
      <button ref={trigger} type="button" aria-label={`เลือกช่วงเดือน ${rangeText(range)}`} aria-expanded={open} className={`w-full ${button}`}
        onClick={() => { setOpen(value => !value); setStart(''); setYear(Number(range.to.slice(0, 4))); }}>
        <CalendarRange size={17} strokeWidth={1.7} aria-hidden="true" />{rangeText(range)}
      </button>
      {open && (
        <div role="group" aria-label="ช่วงเดือน" className="absolute top-full z-40 mt-1.5 w-[340px] max-w-[calc(100vw-24px)] rounded-[10px] border border-[#C3CAD2] bg-white p-3 shadow-lg max-md:left-0 md:right-0">
          <div className="flex flex-wrap gap-1.5">
            {presets.map(preset => { const on = !start && preset.from === range.from && preset.to === range.to; return (
              <button key={preset.label} type="button" aria-pressed={on} onClick={() => choose(preset)} className={`min-h-10 rounded-full border px-3 text-[13px] md:min-h-[34px] ${press} ${on ? 'border-[#1F2A37] bg-[#1F2A37] text-white' : 'border-[#D5DAE0] hover:bg-[#F6F8FA]'}`}>{preset.label}</button>
            ); })}
          </div>
          <div className="mt-3 flex items-center border-t border-[#E6E9ED] pt-2">
            <button type="button" aria-label="ปีก่อนหน้า" onClick={() => setYear(value => value - 1)} className={`flex size-10 items-center justify-center rounded-lg hover:bg-[#F6F8FA] ${press}`}><ChevronLeft size={18} aria-hidden="true" /></button>
            <span className="flex-1 text-center font-semibold">{year + 543}</span>
            <button type="button" aria-label="ปีถัดไป" disabled={year >= thisYear} onClick={() => setYear(value => value + 1)} className={`flex size-10 items-center justify-center rounded-lg hover:bg-[#F6F8FA] disabled:text-[#B4BBC4] ${press}`}><ChevronRight size={18} aria-hidden="true" /></button>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {monthsBetween(`${year}-01`, `${year}-12`).map(month => (
              <button key={month} type="button" disabled={month > current} aria-pressed={inside(month)} aria-label={monthYear(month)} onClick={() => pick(month)}
                className={`min-h-10 rounded-md disabled:text-[#B4BBC4] ${press} ${inside(month) ? 'bg-[#2F5B88] font-semibold text-white' : 'enabled:hover:bg-[#F1F4F7]'}`}>{monthText(month)}</button>
            ))}
          </div>
          <p aria-live="polite" className="pt-2 text-center text-[13px] text-[#5B6470]">{start ? `เริ่ม ${monthYear(start)} กดเดือนสุดท้าย` : 'หรือกดเดือนแรก แล้วกดเดือนสุดท้าย'}</p>
        </div>
      )}
    </div>
  );
}
