'use client';

/** The look shared by the report's three tabs: one card on the left with the overview, one list on the right. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { VIZ } from '../../_components/fa';

export const TONE = {
  ink: '#1F2937', soft: '#4B5563', muted: '#5B6470', faint: '#6B7280', link: '#35597F',
  blue: VIZ.primary, navy: '#27466B', // wounds: the same blue, darker
  picked: '#EAF0F6', pickedStrong: '#DCE6F0', weekend: '#F0F2F5', before: '#F6F7F9',
  warn: '#9A4A08', danger: '#B0282E', // text on white; orange and red are kept for something to act on
};
export const card = 'min-w-0 overflow-hidden rounded-xl border border-[#E3E7EC] bg-white';
export const rule = 'border-[#E9ECF0]';
/** Overview and list side by side from 1000 px, one above the other below that; --list and --lab get narrower on small computers (page.tsx). */
export const columns = 'grid items-start gap-4 max-sm:gap-3 min-[1000px]:grid-cols-[minmax(0,1fr)_var(--list)]';
/** A label column with the time columns beside it; on a phone only the label column is left. */
export const labelled = 'grid sm:grid-cols-[var(--lab)_minmax(0,1fr)]';
export const plainButton = 'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-[#D5DAE0] bg-white px-3 text-sm font-semibold text-[#1F2937] hover:bg-[#F1F4F7] disabled:opacity-50 h-9 max-sm:h-11';
export const fine = 'text-[12.5px] leading-[1.5] text-[#5B6470]';

/** Pressed-in switch between a few views. */
export function Switch<T extends string>({ label, options, value, onPick, grow = false, small = false }: { label: string; options: { id: T; label: string; /** something in this view needs attention */ alert?: boolean }[]; value: T; onPick: (id: T) => void; grow?: boolean; small?: boolean }) {
  return (
    <div role="group" aria-label={label} className={`flex gap-0.5 rounded-[10px] bg-[#E8ECF0] p-[3px] ${grow ? 'w-full' : ''}`}>
      {options.map(o => { const on = o.id === value; return (
        <button key={o.id} type="button" aria-pressed={on} onClick={() => onPick(o.id)} className={`relative whitespace-nowrap rounded-lg font-semibold max-sm:h-11 ${small ? 'h-[30px] px-3 text-[13px]' : 'h-8 px-4'} ${grow ? 'flex-1 px-1.5!' : ''} ${on ? 'bg-white text-[#1F2937] shadow-[0_1px_2px_rgba(16,24,40,.14)]' : 'text-[#4B5563] hover:text-[#1F2937]'}`}>
          {o.label}{o.alert && <i className="ml-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ background: VIZ.accent }} aria-label="มีเรื่องต้องดู" />}
        </button>); })}
    </div>
  );
}

export type Cell = { key: string; label: string; value: string; unit?: string; sub?: ReactNode; /** colour of the number when it asks for something */ tone?: string; subTone?: string; swatch?: { fill: string; line: string }; on?: boolean; off?: boolean; onPick?: () => void };
/** The row of numbers on top of the left card. A cell with `onPick` filters what is below and beside it. */
export function Cells({ cells, first = '1fr' }: { cells: Cell[]; /** width of the first cell */ first?: string }) {
  return (
    <div className={`grid border-b max-sm:grid-cols-2! ${rule}`} style={{ gridTemplateColumns: `${first} repeat(${cells.length - 1}, minmax(0, 1fr))` }}>
      {cells.map((c, i) => {
        const inside = (<>
          <span className="flex items-center gap-[7px] self-end text-[13px] text-[#4B5563]">{c.swatch && <i aria-hidden="true" className="h-[11px] w-[11px] shrink-0 rounded-[3px] border-[1.5px]" style={{ background: c.swatch.fill, borderColor: c.swatch.line }} />}<span className="min-w-0 [text-wrap:pretty]">{c.label}</span></span>
          <span className="whitespace-nowrap"><strong className="text-[28px] leading-9 tracking-tight" style={{ color: c.tone || (c.off ? TONE.faint : TONE.ink) }}>{c.value}</strong>{c.unit && <span className="ml-1.5 text-[#4B5563]">{c.unit}</span>}</span>
          <span className="min-h-[19px] text-[12.5px] leading-[1.5] [text-wrap:pretty]" style={{ color: c.subTone || TONE.muted }}>{c.sub}</span>
        </>);
        // Three rows shared by all cells, so the numbers stay on one line when a label needs two.
        const box = `row-span-3 grid min-w-0 grid-rows-subgrid px-4 pb-2.5 pt-[11px] text-left ${rule} ${i < cells.length - 1 ? 'border-r' : ''} ${i % 2 ? 'max-sm:border-r-0' : ''} ${cells.length % 2 && i === cells.length - 1 ? 'max-sm:col-span-2' : ''} ${i < cells.length - (cells.length % 2 || 2) ? 'max-sm:border-b' : ''}`;
        return c.onPick
          ? <button key={c.key} type="button" aria-pressed={!!c.on} disabled={c.off} onClick={c.onPick} className={`${box} ${c.on ? '' : 'enabled:hover:bg-[#F1F4F7]'}`} style={{ background: c.on ? TONE.picked : undefined }}>{inside}</button>
          : <div key={c.key} className={box}>{inside}</div>;
      })}
    </div>
  );
}

/** "Show more" across the bottom of a list. */
export const MoreButton = ({ children, onClick, quiet = false, pressed }: { children: ReactNode; onClick: () => void; quiet?: boolean; pressed?: boolean }) => (
  <button type="button" aria-pressed={pressed} onClick={onClick} className={`h-11 w-full border-t ${rule} hover:bg-[#F1F4F7] ${quiet ? 'text-[#5B6470]' : 'font-semibold text-[#35597F]'}`}>{children}</button>);
export const Nothing = ({ children }: { children: ReactNode }) => <p className="px-4 py-7 text-center text-[#5B6470]">{children}</p>;

/**
 * The left card: it stays in view while the longer list beside it scrolls. Taller than the window, it sticks by its
 * bottom edge instead, so its last rows can still be reached.
 */
export function LeftCard({ label, sticky = true, className = card, children }: { label: string; /** false = no list beside it */ sticky?: boolean; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null); const [top, setTop] = useState(72);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const fit = () => setTop(Math.min((document.querySelector('header')?.clientHeight || 56) + 16, window.innerHeight - el.offsetHeight - 16));
    const watch = new ResizeObserver(fit); watch.observe(el); window.addEventListener('resize', fit);
    return () => { watch.disconnect(); window.removeEventListener('resize', fit); };
  }, []);
  return <section ref={ref} aria-label={label} className={`${className} ${sticky ? 'min-[1000px]:sticky' : ''}`} style={sticky ? { top } : undefined}>{children}</section>;
}
