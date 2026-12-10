'use client';

/** Charts shared by the First Aid overview and report pages. Plain SVG and CSS — no chart library. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown } from 'lucide-react';
import { VIZ, fmtInt, thaiPeriod } from './fa';

/** Ranked lists: by the 12-month total or by the chosen month. */
export type Rank = 'year' | 'month';

/** Bars for tickets, dots for people, one axis: both count the same visits. Click a bar to choose the month. */
export function Trend({ rows, selected = -1, onPick, partialDay = 0, unit = 'ใบ' }: { rows: { month: string; tickets: number; identified: number; imported: number; people: number }[]; selected?: number; onPick?: (i: number) => void; /** Day of the month the last bar runs to; 0 = the last month is complete. */ partialDay?: number; unit?: string }) {
  const W = 640, H = 300, L = 32, R = 8, T = 22, B = 36;
  const max = Math.max(4, ...rows.map(r => Math.max(r.tickets, r.people)));
  const step = Math.ceil(max / 4); const top = step * 4;
  const slot = (W - L - R) / rows.length; const x = (i: number) => L + slot * (i + 0.5); const bw = slot * 0.62;
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const [hover, setHover] = useState<number | null>(null);
  return (
    <ScrollEnd className="mt-2 min-w-0 flex-1">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[540px] print:min-w-0 print:max-h-[215px]" role="img" aria-label="กราฟใบจ่ายยาและผู้รับยา 12 เดือน">
        <defs><pattern id="fa-imported" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill={`${VIZ.primary}22`} /><rect width="2" height="5" fill={`${VIZ.primary}77`} /></pattern></defs>
        {[0, 1, 2, 3, 4].map(k => <g key={k}><line x1={L} x2={W - R} y1={y(k * step)} y2={y(k * step)} stroke={k ? VIZ.grid : VIZ.neutral} /><text x={L - 6} y={y(k * step) + 4} textAnchor="end" fontSize="11" fill={VIZ.lightText}>{k * step}</text></g>)}
        {rows.map((r, i) => { const imported = r.tickets > 0 && r.imported >= r.tickets; const on = selected < 0 ? i === rows.length - 1 : i === selected; return (
          <g key={r.month} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={onPick ? () => onPick(i) : undefined} style={{ cursor: onPick ? 'pointer' : 'default' }}>
            <rect x={x(i) - slot / 2 + 2} y={T - 18} width={slot - 4} height={H - T - B + 50} fill={on && selected >= 0 ? `${VIZ.primary}14` : hover === i ? '#F3F4F6' : 'transparent'} rx="6" />
            <rect x={x(i) - bw / 2} y={y(r.tickets)} width={bw} height={Math.max(0, y(0) - y(r.tickets))} rx="3" fill={imported ? 'url(#fa-imported)' : on ? VIZ.primary : `${VIZ.primary}99`} />
            {r.tickets > 0 && <text x={x(i)} y={y(r.tickets) - 6} textAnchor="middle" fontSize="11" fontWeight="600" fill={VIZ.text}>{r.tickets}</text>}
            <text x={x(i)} y={H - B + 17} textAnchor="middle" fontSize="11" fontWeight={on ? 700 : 400} fill={on ? VIZ.primary : VIZ.lightText}>{thaiPeriod(r.month).split(' ')[0]}</text>
            {i === rows.length - 1 && partialDay ? <text x={x(i)} y={H - B + 30} textAnchor="middle" fontSize="9.5" fill={VIZ.lightText}>ถึงวันที่ {partialDay}</text>
              : (i === 0 || r.month.endsWith('-01')) && <text x={x(i)} y={H - B + 30} textAnchor="middle" fontSize="9.5" fill={VIZ.lightText}>{r.month.slice(0, 4)}</text>}
          </g>); })}
        {/* People only where tickets name someone: a line through zeros would read as nobody being treated. */}
        {rows.map((r, i) => { const n = rows[i + 1]; return r.identified && n?.identified ? <line key={r.month} x1={x(i)} y1={y(r.people)} x2={x(i + 1)} y2={y(n.people)} stroke={VIZ.secondary} strokeWidth="2" pointerEvents="none" /> : null; })}
        {rows.map((r, i) => r.identified ? <circle key={r.month} cx={x(i)} cy={y(r.people)} r="4" fill="#fff" stroke={VIZ.secondary} strokeWidth="2" pointerEvents="none" /> : null)}
        {hover !== null && (() => { const r = rows[hover]; const bx = Math.min(Math.max(x(hover) - 66, L), W - R - 132); return (
          <g pointerEvents="none"><rect x={bx} y={2} width="132" height="42" rx="6" fill="#fff" stroke={VIZ.neutral} /><text x={bx + 9} y={19} fontSize="11.5" fontWeight="600" fill={VIZ.text}>{thaiPeriod(r.month)}</text><text x={bx + 9} y={35} fontSize="11.5" fill={VIZ.lightText}>{fmtInt(r.tickets)} {unit} · {r.identified ? `${fmtInt(r.people)} คน` : 'ไม่ระบุคน'}</text></g>); })()}
      </svg>
    </ScrollEnd>
  );
}

/** Wide content on a narrow screen scrolls sideways and starts at its right edge, where the latest month is. */
export function ScrollEnd({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = ref.current; if (el) el.scrollLeft = el.scrollWidth; }, []);
  return <div ref={ref} className={`overflow-x-auto print:overflow-visible ${className}`}>{children}</div>;
}

/**
 * The chosen month is the dark part of the bar and has its own column of numbers, so "how much of this was this
 * month" is read off the bar. A column heading ranks the list by that column.
 */
export function Bars({ rows, partLabel, rank, onRank, empty, printRows = 5 }: { rows: { label: string; value: number; part: number; note?: string }[]; partLabel: string; rank: Rank; onRank: (rank: Rank) => void; empty: string; /** Rows kept on paper. */ printRows?: number }) {
  if (rows.length === 0) return <p className="mt-3 text-sm text-gray-600">{empty}</p>;
  const max = Math.max(...rows.map(r => r.value), 1);
  const cols = 'grid grid-cols-[minmax(0,1fr)_2.75rem_3.5rem] items-end gap-x-2';
  const heading = (key: Rank, label: string, color: string) => (
    <button type="button" aria-pressed={rank === key} title={`เรียงตาม ${label}`} onClick={() => onRank(key)} className="inline-flex items-center justify-end gap-0.5 text-right hover:underline" style={{ color, fontWeight: rank === key ? 700 : 500 }}>{label}{rank === key && <ArrowDown size={11} className="print:hidden" />}</button>);
  return (
    <div className="mt-3">
      <div className={`${cols} border-b border-gray-100 pb-1.5 text-[11px]`}>
        <span className="flex flex-wrap items-center gap-x-3 text-gray-600">
          <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2 w-3 rounded-sm" style={{ background: VIZ.primary }} />{partLabel}</span>
          <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2 w-3 rounded-sm" style={{ background: `${VIZ.primary}55` }} />เดือนอื่นใน 12 เดือน</span>
        </span>
        {heading('month', partLabel, VIZ.primary)}
        {heading('year', '12 เดือน', VIZ.lightText)}
      </div>
      <ul className="mt-2 space-y-2.5 print:space-y-1.5">{rows.map((r, index) => { const total = Math.max(3, (r.value / max) * 100); const part = r.value ? Math.min(100, (r.part / r.value) * 100) : 0; return (
        <li key={r.label} className={`${cols} text-sm ${index >= printRows ? 'print:hidden' : ''}`}>
          <span className="min-w-0"><span className="flex items-baseline gap-2"><span className="truncate text-gray-800">{r.label}</span>{r.note && <span className="shrink-0 text-xs text-gray-500">{r.note}</span>}</span>
            <span className="mt-1 block h-2.5 rounded-full bg-gray-100"><span className="flex h-full overflow-hidden rounded-full" style={{ width: `${total}%`, background: `${VIZ.primary}55` }}>{r.part > 0 && <span className="h-full" style={{ width: `${part}%`, minWidth: 4, background: VIZ.primary }} />}</span></span></span>
          <b className="text-right tabular-nums" style={{ color: r.part ? VIZ.primary : VIZ.muted, fontWeight: r.part ? 700 : 400 }}>{r.part ? fmtInt(r.part) : '–'}</b>
          <span className="text-right font-semibold tabular-nums text-gray-900">{fmtInt(r.value)}</span>
        </li>); })}</ul>
    </div>
  );
}

/** Plain columns with the value on top: one series, any labels. `tone` colours a column, `on` marks the chosen one. */
export function Columns({ rows, height = 150, onPick, label }: { rows: { key: string; label: string; sub?: string; value: number; tone?: string; on?: boolean }[]; height?: number; onPick?: (key: string) => void; label: string }) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return (
    <div className="flex items-end gap-1 sm:gap-1.5" role="img" aria-label={`${label}: ${rows.map(r => `${r.label} ${r.value}`).join(', ')}`}>
      {rows.map(r => { const tone = r.tone || VIZ.primary; return (
        <button key={r.key} type="button" disabled={!onPick} onClick={onPick ? () => onPick(r.key) : undefined} aria-pressed={r.on} className="group flex min-w-0 flex-1 flex-col items-center rounded-md px-0.5 pb-1 pt-1 disabled:cursor-default" style={{ background: r.on ? `${tone}14` : undefined }}>
          <span className="flex w-full flex-col items-center justify-end" style={{ height }}>
            <span className="text-[11px] font-semibold tabular-nums" style={{ color: r.value ? VIZ.text : VIZ.muted }}>{r.value ? fmtInt(r.value) : ''}</span>
            <span className="mt-0.5 w-full max-w-[44px] rounded-t" style={{ height: r.value ? Math.max(3, Math.round((r.value / max) * (height - 22))) : 2, background: r.value ? tone : '#E5E7EB', opacity: r.on === false ? 0.55 : 1 }} />
          </span>
          <span className="mt-1 w-full truncate text-center text-[11px]" style={{ color: r.on ? tone : VIZ.lightText, fontWeight: r.on ? 700 : 400 }}>{r.label}</span>
          {r.sub !== undefined && <span className="w-full truncate text-center text-[10px] text-gray-400">{r.sub}</span>}
        </button>); })}
    </div>
  );
}
