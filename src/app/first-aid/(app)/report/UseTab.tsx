'use client';

import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { healthShort } from '@/lib/first-aid/health';
import type { HealthWatch } from '@/lib/first-aid/health-watch';
import { PILE_LABEL, peopleIn, type Visit, type VisitPile } from '@/lib/first-aid/visits';
import { VOID_WINDOW_DAYS, type FaEvent, type FaState } from '@/lib/first-aid/types';
import { VIZ, addDays, fmtInt, shiftPeriod, thaiDate, thaiDateTime, thaiPeriod } from '../../_components/fa';
import { Cells, LeftCard, MoreButton, Nothing, Switch, TONE, card, columns, fine, labelled, plainButton, rule, type Cell } from './look';
import { PILE_MARK, Stripes, TimeChart, columnOf, dayColumns, dayMonth, gridOf, lastDayOf, matrixRows, monthColumns, monthName, monthOf, rowsOf, tint, weekdayColumns, type By } from './matrix';

type Pick = { by: By; key: string; label: string };
/** What the page is narrowed down to. It belongs to one month (or the year) and is dropped when another is opened. */
type Filters = { span: string; pile: VisitPile | ''; row: Pick | null; col: string; pinned: Pick[]; query: string; open: string; all: boolean; allRows: boolean; cancelled: boolean };
const NONE = { pile: '' as const, row: null, col: '', pinned: [], open: '', all: false, allRows: false, cancelled: false };
const VIEWS: { id: By; label: string }[] = [{ id: 'symptom', label: 'อาการ' }, { id: 'item', label: 'ยา' }, { id: 'department', label: 'แผนก' }, { id: 'time', label: 'เวลา' }];
const LIST = 9; const ROWS = 8;
const has = (v: Visit, p: Pick) => rowsOf(v, p.by).includes(p.key);
/** One day with this many visits, and more than half of the month's, is rather a box being refilled than people falling ill. */
const SPIKE = 15;
const spikeOf = (visits: Visit[]) => {
  const days = new Map<string, number>(); for (const v of visits) if (v.dayKnown) days.set(v.date, (days.get(v.date) || 0) + 1);
  const [date, n] = [...days].sort((a, b) => b[1] - a[1])[0] || ['', 0];
  return n >= SPIKE && n > visits.length / 2 ? { date, text: `${dayMonth(date)} วันเดียวมี ${fmtInt(n)} จาก ${fmtInt(visits.length)} ครั้งของเดือน ควรตรวจว่าเป็นการเติมกล่องหรือไม่` } : null;
};
const lotText = (e: FaEvent) => e.allocations.map(a => `${a.code}${a.expiry ? ` หมดอายุ ${thaiDate(a.expiry)}` : ''}`);

/** Who came, for what, and what they were given: one month or twelve, with the visits behind every number on the right. */
export function UseTab({ state, visits, cancelled, first, watch, period, year, scope, truncated, onWindow, onWatch, onCancel }: {
  state: FaState; /** every point, oldest first */ visits: Visit[]; /** cancelled tickets, one array of lines each */ cancelled: FaEvent[][]; /** the company's first record */ first: string; watch: HealthWatch;
  period: string; year: boolean; scope: string; truncated: boolean; onWindow: (year: boolean, period: string) => void; onWatch: () => void; onCancel: (events: FaEvent[]) => void;
}) {
  const [by, setBy] = useState<By>('symptom');
  const today = state.asOf; const now = today.slice(0, 7); const span = year ? 'year' : period;
  const [kept, setKept] = useState<Filters>({ span, query: '', ...NONE });
  const f: Filters = kept.span === span ? kept : { ...kept, ...NONE, span };
  const go = (patch: Partial<Filters>) => setKept({ ...f, open: '', all: false, ...patch });
  const openWindow = (toYear: boolean, toPeriod: string, patch: Partial<Filters> = {}) => { setKept({ ...f, ...NONE, span: toYear ? 'year' : toPeriod, ...patch }); onWindow(toYear, toPeriod); };

  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => shiftPeriod(now, i - 11)), [now]);
  const mine = useMemo(() => visits.filter(v => scope === 'all' || v.locationId === scope), [visits, scope]);
  const month = useMemo(() => monthOf(mine, period, today, first), [mine, period, today, first]);
  const base = useMemo(() => (year ? mine.filter(v => v.date.slice(0, 7) >= months[0] && v.date <= today) : month.visits), [year, mine, month, months, today]);
  const point = useMemo(() => new Map([...state.locations, ...state.archivedLocations].map(l => [l.id, l.name])), [state]);
  const item = useMemo(() => new Map([...state.items, ...state.archivedItems].map(i => [i.id, i])), [state]);
  const staff = useMemo(() => { const m = new Map<string, number>(); for (const e of state.employees) { const d = e.department.replace(/\s+/g, ' ').trim(); if (d) m.set(d, (m.get(d) || 0) + 1); } return m; }, [state]);
  // What the search box looks through: everything a row shows, open or closed.
  const words = useMemo(() => new Map(base.map(v => [v.id, [v.name || 'ไม่ระบุชื่อ', v.department, healthShort(v.group), PILE_LABEL[v.pile], point.get(v.locationId), ...v.lines.map(l => l.name),
    ...v.events.flatMap(e => [e.recordingMode === 'legacy' ? '' : e.note, e.recordedBy.name, (e.recipientPerson || e.requester)?.code, e.requester?.name, ...e.allocations.map(a => a.code)])].join(' ').toLocaleLowerCase()])), [base, point]);

  const column = year ? (by === 'time' ? columnOf.weekday : columnOf.month) : columnOf.day;
  const cols = useMemo(() => (year ? (by === 'time' ? weekdayColumns() : monthColumns(months, first)) : dayColumns(period, today, first)), [year, by, months, first, period, today]);
  const set = base.filter(v => (!f.pile || v.pile === f.pile) && f.pinned.every(p => has(v, p)));
  const query = f.query.trim().toLocaleLowerCase();
  const matches = (v: Visit) => (!f.row || has(v, f.row)) && (!f.col || column(v) === f.col) && (!query || !!words.get(v.id)?.includes(query));
  const list = set.filter(matches).reverse(); const narrowed = !!(f.row || f.col || query || f.pinned.length || f.pile);

  const recorded = new Set(base.map(v => v.date.slice(0, 7))); const gaps = year ? months.filter(m => !!first && m >= first.slice(0, 7) && !recorded.has(m)) : [];
  const cells: Cell[] = (['', 'ill', 'wound', 'supply'] as const).map(id => {
    const of = (l: Visit[]) => (id ? l.filter(v => v.pile === id) : l); const n = of(base).length; const people = id ? 0 : peopleIn(base); const before = month.before && of(month.before.visits); const peopleBefore = id || !before ? 0 : peopleIn(before);
    return {
      key: id || 'all', label: id ? PILE_LABEL[id] : 'มาเบิกทั้งหมด', value: fmtInt(n), unit: people ? `ครั้ง · ${fmtInt(people)} คน` : 'ครั้ง', swatch: id ? PILE_MARK[id] : undefined, on: f.pile === id, off: !n && !!id,
      sub: year ? (id || !recorded.size ? '' : recorded.size > 2 ? `เฉลี่ย ${fmtInt(Math.round(n / recorded.size))} ครั้งต่อเดือน (${fmtInt(recorded.size)} เดือนที่มีบันทึก)` : `มีบันทึก ${fmtInt(recorded.size)} เดือน`)
        : before ? `${month.before!.label} ${fmtInt(before.length)}${peopleBefore ? ` ครั้ง ${fmtInt(peopleBefore)} คน` : ''}` : '',
      onPick: () => go({ ...NONE, pile: f.pile === id ? '' : id }),
    };
  });

  const rows = matrixRows(set, by, column); const showAll = f.allRows || rows.length <= ROWS + 1; const most = Math.max(1, ...rows.map(r => r.visits.length)); const cellMost = Math.max(1, ...rows.flatMap(r => [...r.cells.values()])); const at = new Map(cols.map((c, i) => [c.key, i]));
  // The choice made in one view stays when another is opened: pick "ปวดหัว / ไข้", then "ยา", to see what was given for it.
  const view = (id: By) => { if (id === by) return; const picks = f.row ? [...f.pinned, f.row] : f.pinned; const back = picks.find(p => p.by === id) || null; setBy(id); go({ allRows: false, row: back, pinned: picks.filter(p => p !== back), col: year && (id === 'time' || by === 'time') ? '' : f.col }); };
  const chips = [
    ...(f.pile ? [{ label: PILE_LABEL[f.pile], drop: () => go({ ...NONE }) }] : []), ...f.pinned.map(p => ({ label: p.label, drop: () => go({ pinned: f.pinned.filter(x => x !== p) }) })),
    ...(f.row ? [{ label: f.row.label, drop: () => go({ row: null }) }] : []), ...(f.col ? [{ label: cols[at.get(f.col) ?? 0].title, drop: () => go({ col: '' }) }] : []),
  ];

  // Shown only when there is something to say, each with the button that leads to it.
  const tips: { text: string; cta?: string; go?: () => void }[] = []; const last = mine[mine.length - 1];
  if (truncated) tips.push({ text: 'รายการในช่วงนี้มีมากกว่าที่ระบบดึงได้ในครั้งเดียว ตัวเลขของเดือนแรก ๆ อาจต่ำกว่าจริง' });
  if (year) {
    if (gaps.length) tips.push({ text: `ไม่มีบันทึก ${fmtInt(gaps.length)} เดือน (${gaps.map(monthName).join(' ')}) ช่องว่างไม่ได้แปลว่าไม่มีคนป่วย` });
    for (const m of months) { const spike = spikeOf(base.filter(v => v.date.startsWith(m))); if (spike) tips.push({ text: spike.text, cta: `ดู ${monthName(m)}`, go: () => openWindow(false, m, { col: spike.date }) }); }
  } else if (!base.length) {
    if (last && period >= first.slice(0, 7)) tips.push({ text: `${thaiPeriod(period)} ไม่มีการบันทึก รายการล่าสุดคือ ${thaiDate(last.date)} เลข 0 จึงไม่ได้แปลว่าไม่มีคนป่วย`, cta: `ดู ${thaiPeriod(last.date.slice(0, 7))}`, go: () => openWindow(false, last.date.slice(0, 7)) });
  } else {
    if (period === now) {
      for (const c of watch.clusters.slice(0, 1)) {
        const same = base.filter(v => v.group === c.group); const n = same.filter(v => v.department === c.department).length;
        tips.push({ text: `${healthShort(c.group)} ${fmtInt(c.people)} คน ในแผนก ${c.department} ภายใน 30 วัน ควรดูที่หน้างาน`, ...(n ? { cta: `ดู ${fmtInt(n)} ครั้ง`, go: () => { setBy('symptom'); go({ ...NONE, row: { by: 'symptom', key: c.group, label: healthShort(c.group) }, pinned: n === same.length ? [] : [{ by: 'department', key: c.department, label: c.department }] }); } } : {}) });
      }
      const often = watch.people.filter(p => p.level === 'watch');
      if (often.length) tips.push({ text: `${fmtInt(often.length)} คนมาบ่อยเกินเกณฑ์ มากที่สุด ${fmtInt(often[0].counts[0])} วันใน 30 วัน ควรสอบถามอาการ`, cta: 'ดูชื่อ', go: onWatch });
    }
    const spike = spikeOf(base); if (spike) tips.push({ text: spike.text, cta: 'ดูวันนี้', go: () => go({ ...NONE, col: spike.date }) });
  }

  const inferred = set.filter(v => v.source === 'medicine' && v.pile !== 'supply').length; const imported = set.some(v => v.channel === 'legacy'); const undated = year ? 0 : set.filter(v => !v.dayKnown).length;
  const note = [by === 'item' ? 'ตัวเลขในตาราง = จำนวนที่จ่าย ตามหน่วยของยาแต่ละตัว' : `1 ครั้ง = 1 คนมา 1 รอบ${imported ? ' (ข้อมูลจาก Excel: 1 แถว = 1 ครั้ง ไม่มีชื่อคน)' : ''}`,
    by !== 'item' && inferred && !imported ? `${fmtInt(inferred)} ครั้งไม่ได้บอกอาการ ดูจากยาแทน` : '', undated ? `${fmtInt(undated)} ครั้งมีแค่เดือน ไม่ทราบวัน จึงไม่อยู่ในกราฟ` : ''].filter(Boolean).join(' · ');
  const earlier = cols.filter(c => c.before).length;
  const tickets = cancelled.filter(t => t[0].date >= (year ? `${months[0]}-01` : `${period}-01`) && t[0].date <= (year ? today : lastDayOf(period)) && (scope === 'all' || t[0].locationId === scope));

  const cutoff = addDays(today, -VOID_WINDOW_DAYS);
  const whyKept = (v: Visit) => (v.channel === 'legacy' ? 'นำเข้าจาก Excel ยกเลิกที่นี่ไม่ได้' : v.date < cutoff ? `เกิน ${VOID_WINDOW_DAYS} วันแล้ว ยกเลิกไม่ได้ ถ้ายอดผิดให้แก้ที่หน้าตรวจนับ` : v.events.some(e => e.usage === 'open') ? 'ใบนี้เปิดขวดใหม่แล้ว ยกเลิกไม่ได้ ถ้ายอดผิดให้แก้ที่หน้าตรวจนับ' : '');
  const recordedBy = (v: Visit) => { const e = v.events[0]; const later = !v.time && v.channel !== 'legacy' ? ` (ลงเมื่อ ${thaiDateTime(e.recordedAt)})` : ''; return v.channel === 'legacy' ? 'นำเข้าจาก Excel' : v.channel === 'self_service' ? `หยิบเอง สแกน QR${later}` : `${e.recordedBy.name}${later}`; };

  return (<>
    {tips.length > 0 && (
      <section aria-label="เรื่องที่ควรดู" className="flex flex-wrap gap-2.5">{tips.map(t => (
        <div key={t.text} className="flex min-h-12 flex-[1_1_340px] items-center gap-3 rounded-xl border border-[#F1CFA3] bg-[#FEF7EE] py-1.5 pl-3.5 pr-2 text-[#6B3A0B]">
          <span className="min-w-0 flex-1">{t.text}</span>
          {t.cta && <button type="button" onClick={t.go} className="h-9 shrink-0 whitespace-nowrap rounded-lg border border-[#E9BE88] bg-white px-3 font-semibold hover:brightness-95 max-sm:h-11">{t.cta}</button>}
        </div>))}</section>)}

    <div className={columns}>
      <LeftCard label="ภาพรวมของช่วงเวลา">
        <Cells cells={cells} first="1.35fr" />
        <div className="px-4 pb-3.5 pt-3">
          <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="max-sm:w-full max-sm:[&>div]:w-full max-sm:[&_button]:flex-1 max-sm:[&_button]:px-0"><Switch label="แยกตาม" options={VIEWS} value={by} onPick={view} /></div>
            <span className={`ml-auto ${fine}`}>{year && by === 'time' ? 'รวม 12 เดือน แยกตามวันในสัปดาห์' : year ? 'ครั้งต่อเดือน' : 'ครั้งต่อวัน'}</span>
          </div>
          <div className={labelled}>
            <div className="max-sm:hidden" />
            <div className="relative min-w-0">
              {earlier > 0 && <div aria-hidden="true" className="absolute inset-x-0 top-0 grid h-[84px]" style={gridOf(cols.length)}><div className={`grid place-items-center rounded-t-lg text-center ${fine}`} style={{ gridColumn: `1 / ${earlier + 1}`, background: TONE.before }}>{earlier > 3 ? `เริ่มใช้ระบบ ${thaiDate(first)}` : ''}</div></div>}
              {gaps.length > 0 && by !== 'time' && <div aria-hidden="true" className="absolute inset-0 grid" style={gridOf(cols.length)}>{gaps.map(m => <div key={m} className="mx-0.5 grid h-[84px] place-items-center rounded-t-md border border-b-0 border-dashed border-[#C9CFD7] text-center text-[11px] leading-[1.3] text-[#5B6470]" style={{ gridRow: 1, gridColumn: (at.get(m) ?? 0) + 1 }}><span className="max-sm:hidden">ไม่มี<br />บันทึก</span></div>)}</div>}
              {!set.length && earlier < cols.length && <div className="absolute inset-x-0 top-0 z-[1] grid h-[84px]" style={gridOf(cols.length)}><span className="self-center text-center text-[#4B5563]" style={{ gridColumn: `${earlier + 1} / -1` }}>ไม่มีบันทึกในช่วงนี้</span></div>}
              <TimeChart cols={cols} visits={set} column={column} matches={matches} picked={f.col} onPick={key => go({ col: f.col === key ? '' : key })} labelClass="fa-minor" />
            </div>
          </div>
          {rows.length > 0 && (<>
            <div className="relative">
              <Stripes cols={cols} picked={f.col} left="var(--lab)" className="max-sm:hidden" />
              {(showAll ? rows : rows.slice(0, ROWS)).map(r => {
                const on = !!f.row && f.row.by === by && f.row.key === r.key; const pick: Pick = { by, key: r.key, label: r.label }; const people = by === 'department' ? peopleIn(r.visits) : 0; const team = by === 'department' ? staff.get(r.key) || 0 : 0; const max = by === 'item' ? Math.max(...r.cells.values(), 1) : cellMost;
                return (
                  <div key={r.key} className={`relative border-t ${labelled} ${rule}`} style={{ opacity: f.row && f.row.by === by && !on ? 0.5 : 1 }}>
                    <button type="button" title={r.label} aria-pressed={on} onClick={() => go({ row: on ? null : pick })} className="flex h-[33px] min-w-0 items-center gap-2 rounded-md pl-2 pr-3 text-left hover:bg-[#F1F4F7] max-sm:h-11 max-sm:px-0" style={{ background: on ? TONE.pickedStrong : undefined }}>
                      <span className="min-w-0 flex-1 truncate">{r.label}</span>
                      <span className={`whitespace-nowrap ${fine}`}>{by === 'item' ? `${fmtInt(r.visits.length)} ครั้ง` : people ? (team >= people ? `${fmtInt(people)} จาก ${fmtInt(team)} คน` : `${fmtInt(people)} คน`) : ''}</span>
                      <strong>{fmtInt(r.total)}</strong>{r.unit && <span className={`whitespace-nowrap ${fine}`}>{r.unit}</span>}
                    </button>
                    <div className="grid min-w-0 py-1 max-sm:hidden" style={gridOf(cols.length)}>{[...r.cells].map(([key, n]) => { const i = at.get(key); if (i === undefined) return null; const name = `${r.label} ${cols[i].title} ${fmtInt(n)} ${r.unit || 'ครั้ง'}`; const both = on && f.col === key; return (
                      <button key={key} type="button" title={name} aria-label={name} aria-pressed={both} onClick={() => go(both ? { row: null, col: '' } : { row: pick, col: key })} className="fa-cell mx-px h-[25px] min-w-0 rounded-[5px] text-xs font-semibold hover:brightness-95" style={{ gridRow: 1, gridColumn: i + 1, background: tint(n / max) }}>{fmtInt(n)}</button>); })}</div>
                    <span aria-hidden="true" className="-mt-[7px] mb-2.5 block h-1.5 rounded-full bg-[#EBEEF2] sm:hidden"><span className="block h-full rounded-full" style={{ width: `${Math.max(3, Math.round((r.visits.length / most) * 100))}%`, background: VIZ.primary }} /></span>
                  </div>); })}
            </div>
            {!showAll && <button type="button" onClick={() => go({ allRows: true, open: f.open, all: f.all })} className="mt-1.5 h-[34px] rounded-lg px-2 font-semibold text-[#35597F] hover:bg-[#F1F4F7] max-sm:h-11">แสดงอีก {fmtInt(rows.length - ROWS)}</button>}
            <p className={`mt-2.5 ${fine}`}>{note}</p>
          </>)}
        </div>
      </LeftCard>

      <section aria-label="รายการเบิกยา" className={card}>
        <div className={`flex flex-col gap-2.5 border-b px-4 py-3 ${rule}`}>
          <div className="flex items-baseline gap-2"><h2 className="text-[17px] font-bold leading-[26px]">{fmtInt(list.length)} ครั้ง</h2>{peopleIn(list) > 0 && <span className="text-[#4B5563]">{fmtInt(peopleIn(list))} คน</span>}{narrowed && <span className="text-[#5B6470]">จาก {fmtInt(base.length)}</span>}</div>
          {chips.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {chips.map(c => <button key={c.label} type="button" aria-label={`เลิกกรอง ${c.label}`} onClick={c.drop} className="flex min-h-8 items-center gap-2 rounded-full bg-[#DCE6F0] pl-3 pr-2.5 text-left font-semibold hover:brightness-95 max-sm:min-h-11">{c.label}<X size={13} strokeWidth={2.5} aria-hidden="true" /></button>)}
              {year && by !== 'time' && f.col && <button type="button" onClick={() => openWindow(false, f.col, { pile: f.pile, row: f.row, pinned: f.pinned })} className="min-h-8 rounded-full border border-[#C9D3DE] bg-white px-3 font-semibold text-[#35597F] hover:bg-[#F1F4F7] max-sm:min-h-11">ดู {thaiPeriod(f.col)} เป็นรายวัน</button>}
            </div>)}
          <label className="relative block"><Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#5B6470]" />
            <input value={f.query} onChange={e => go({ query: e.target.value })} placeholder="ค้นหาชื่อ ยา อาการ หรือล็อต" aria-label="ค้นหาในรายการ" className="h-10 w-full rounded-[9px] border border-[#D5DAE0] bg-white pl-[34px] pr-3 text-gray-900 placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-[#4E79A7] max-sm:h-11 max-sm:text-base" /></label>
        </div>
        {(f.all || list.length <= LIST + 1 ? list : list.slice(0, LIST)).map((v, i, shown) => {
          const open = f.open === v.id; const newDay = !i || shown[i - 1].date !== v.date; const kept = open ? whyKept(v) : ''; const e = v.events[0]; const lots = open ? [...new Set(v.events.flatMap(lotText))] : [];
          const details: [string, string][] = open ? [...(v.typed ? [['พิมพ์มาว่า', v.typed] as [string, string]] : []), ['แผนก', v.department || 'ไม่ระบุ'], ['จุด', point.get(v.locationId) || '—'], ...(e.onBehalf && e.requester?.name ? [['เบิกแทนโดย', e.requester.name] as [string, string]] : []), ...(e.note && v.channel !== 'legacy' ? [['ที่บอกไว้', e.note] as [string, string]] : []), ...(lots.length ? [['ล็อต', lots.join(', ')] as [string, string]] : []), ['บันทึก', recordedBy(v)]] : [];
          return (
            <div key={v.id} className="px-4" style={{ background: open ? '#F6F8FA' : undefined }}>
              <button type="button" aria-expanded={open} onClick={() => setKept({ ...f, open: open ? '' : v.id })} className={`grid w-full grid-cols-[54px_minmax(0,1fr)_auto] gap-x-2.5 py-[9px] text-left ${newDay && i ? 'border-t border-[#E5E7EB]' : ''}`}>
                <strong className="text-[13.5px]">{newDay ? (v.dayKnown ? dayMonth(v.date) : monthName(v.date.slice(0, 7))) : ''}</strong>
                <span className="flex min-w-0 flex-col"><span><strong>{healthShort(v.group)}</strong>{v.source === 'medicine' && v.pile !== 'supply' && <span className={fine}> (ดูจากยา)</span>}{v.channel !== 'legacy' && <span className="text-[#4B5563]"> · {v.name || 'ไม่ระบุชื่อ'}</span>}</span>
                  <span className="text-[13px] text-[#5B6470]">{v.lines.map(l => `${l.name}${l.opened && l.usage === 'open' ? '' : ` ${fmtInt(l.quantity)} ${l.unit}`}${l.opened ? ' (เปิดขวดใหม่)' : ''}`).join(', ')}</span></span>
                <span className={`flex flex-col text-right ${fine}`}><span>{v.time}</span><span>{v.channel === 'self_service' ? 'QR' : ''}</span></span>
              </button>
              {open && (
                <div className="ml-16 flex flex-col gap-2.5 pb-3">
                  <dl className="grid grid-cols-[74px_minmax(0,1fr)] gap-x-2.5 gap-y-[3px] text-[13px]">{details.map(([k, t]) => <div key={k} className="contents"><dt className="text-[#5B6470]">{k}</dt><dd className="[overflow-wrap:anywhere]">{t}</dd></div>)}</dl>
                  {kept ? <span className={fine}>{kept}</span> : <button type="button" onClick={() => onCancel(v.events)} className={`self-start ${plainButton}`}>ยกเลิกใบนี้</button>}
                </div>)}
            </div>); })}
        {!list.length && <Nothing>{base.length ? 'ไม่พบรายการที่ตรงกับที่เลือก' : 'ไม่มีการเบิกยาในช่วงนี้'}</Nothing>}
        {f.cancelled && !narrowed && tickets.map(t => (
          <div key={t[0].documentId} className="mx-4 grid grid-cols-[54px_minmax(0,1fr)] gap-x-2.5 border-t border-[#E5E7EB] py-[9px] text-[#5B6470]"><s className="text-[13.5px]">{dayMonth(t[0].date)}</s><span className="flex min-w-0 flex-col"><s>{t.map(e => `${item.get(e.itemId)?.name || '?'} ${fmtInt(e.quantity)} ${e.usage === 'use' ? 'ครั้ง' : item.get(e.itemId)?.unit || ''}`).join(', ')}</s><span className="text-[13px]">ยกเลิกแล้ว: {t[0].voided?.reason}{t[0].voided?.by ? ` · โดย ${t[0].voided.by}` : ''}</span></span></div>))}
        {tickets.length > 0 && !narrowed && <MoreButton quiet pressed={f.cancelled} onClick={() => setKept({ ...f, cancelled: !f.cancelled })}>{f.cancelled ? 'ซ่อนใบที่ยกเลิก' : 'ดูใบที่ยกเลิก'} {fmtInt(tickets.length)}</MoreButton>}
        {!f.all && list.length > LIST + 1 && <MoreButton onClick={() => setKept({ ...f, all: true })}>แสดงอีก {fmtInt(list.length - LIST)} ครั้ง</MoreButton>}
      </section>
    </div>
  </>);
}
