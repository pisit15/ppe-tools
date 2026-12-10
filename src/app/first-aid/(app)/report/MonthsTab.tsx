'use client';

import { useMemo } from 'react';
import type { FaEvent, FaItem, WriteOffReason } from '@/lib/first-aid/types';
import { TIME_BANDS, WEEKDAYS, headline, monthSeries, timePattern } from '@/lib/first-aid/report-stats';
import { ItemImage, Spinner, Stat, VIZ, bangkokToday, currentPeriod, fmtInt, shiftPeriod, thaiPeriod, useFa, writeOffReason } from '../../_components/fa';
import { ScrollEnd, Trend } from '../../_components/charts';

const card = 'bg-white rounded-xl border border-gray-100 shadow-sm print:break-inside-avoid print:border-gray-300 print:shadow-none';
const h = 'font-semibold text-gray-900';
const tallyUnit = (item: FaItem | undefined) => (item?.dispenseMode === 'shared' ? 'ครั้ง' : item?.unit || '');
const REASONS: { id: WriteOffReason; label: string }[] = [{ id: 'damaged', label: 'ชำรุด' }, { id: 'lost', label: 'สูญหาย' }, { id: 'expired', label: 'หมดอายุ' }, { id: 'uncounted', label: 'นับแล้วขาด' }, { id: 'other', label: 'อื่น ๆ' }];
const exact = { printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' } as const;

/** The last 12 months: how dispensing moved, when in the week people come, which medicines, and what was written off. */
export function MonthsTab({ events }: { events: FaEvent[] | null }) {
  const { state, scope } = useFa();
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => shiftPeriod(currentPeriod(), i - 11)), []);
  const scoped = useMemo(() => (events || []).filter(e => !e.voided && (scope === 'all' || e.locationId === scope) && months.includes(e.date.slice(0, 7))), [events, scope, months]);
  const series = useMemo(() => monthSeries(scoped, months), [scoped, months]);
  const pattern = useMemo(() => timePattern(scoped), [scoped]);
  const rows = useMemo(() => {
    if (!state) return [];
    const byItem = new Map<string, number[]>();
    for (const e of scoped) { if (e.kind !== 'issue' || e.usage === 'open') continue; const idx = months.indexOf(e.date.slice(0, 7)); const arr = byItem.get(e.itemId) || Array(12).fill(0); arr[idx] += e.quantity; byItem.set(e.itemId, arr); }
    return [...byItem.entries()].map(([id, arr]) => ({ item: state.items.find(i => i.id === id) || state.archivedItems.find(i => i.id === id), arr, total: arr.reduce((a, b) => a + b, 0) })).filter(r => r.item).sort((a, b) => b.total - a.total);
  }, [scoped, months, state]);
  if (!state) return null;
  if (events === null) return <Spinner />;

  const head = headline(scoped); const active = series.filter(p => p.tickets > 0);
  const busiest = [...series].sort((a, b) => b.tickets - a.tickets)[0];
  const imported = series.some(p => p.imported > 0);
  const maxBand = Math.max(1, ...pattern.grid.flat());
  const peak = pattern.grid.flatMap((row, d) => row.map((n, b) => ({ d, b, n }))).sort((a, b) => b.n - a.n)[0];
  const shown = rows.slice(0, 40);
  // Written off in the same 12 months, by reason and point (units).
  const disposals = scoped.filter(e => e.kind === 'dispose');
  const offByLocation = new Map<string, Record<WriteOffReason, number>>();
  for (const e of disposals) { const row = offByLocation.get(e.locationId) || { damaged: 0, lost: 0, expired: 0, uncounted: 0, other: 0 }; row[writeOffReason(e.note)] += e.quantity; offByLocation.set(e.locationId, row); }
  const lostItems = new Map<string, number>();
  for (const e of disposals) { const r = writeOffReason(e.note); if (r === 'lost' || r === 'damaged') lostItems.set(e.itemId, (lostItems.get(e.itemId) || 0) + e.quantity); }
  const itemName = (id: string) => state.items.find(i => i.id === id)?.name || state.archivedItems.find(i => i.id === id)?.name || '?';
  const topLost = [...lostItems.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id, n]) => `${itemName(id)} ${fmtInt(n)}`);
  const pointName = (id: string) => state.locations.find(l => l.id === id)?.name || state.archivedLocations.find(l => l.id === id)?.name || '—';

  if (head.tickets === 0 && disposals.length === 0) return <section className={card}><p className="px-4 py-12 text-center text-sm text-gray-500">ยังไม่มีการจ่ายยาใน 12 เดือนที่ผ่านมา</p></section>;
  return (
    <div className="space-y-4" style={exact}>
      <section className="grid grid-cols-2 lg:grid-cols-4 print:grid-cols-4 gap-2 sm:gap-3">
        <Stat label="ใบจ่ายยา 12 เดือน" value={fmtInt(head.tickets)} color={VIZ.primary} sub={`${fmtInt(head.lines)} รายการยา`} />
        <Stat label="เฉลี่ยต่อเดือน" value={active.length ? fmtInt(Math.round(head.tickets / active.length)) : '0'} sub={`ใบ · จาก ${fmtInt(active.length)} เดือนที่มีการจ่าย`} />
        <Stat label="เดือนที่จ่ายมากที่สุด" value={<span className="text-base">{busiest?.tickets ? thaiPeriod(busiest.month, true) : '—'}</span>} sub={busiest?.tickets ? `${fmtInt(busiest.tickets)} ใบ` : undefined} />
        <Stat label="ผู้รับยา" value={fmtInt(head.people)} sub={head.unknown ? `คน (ไม่นับซ้ำ) · ไม่ระบุตัว ${fmtInt(head.unknown)} ใบ` : 'คน (ไม่นับซ้ำ)'} />
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5 print:grid-cols-5">
        <section className={`${card} min-w-0 p-4 lg:col-span-3 print:col-span-3`}>
          <h3 className={h}>ใบจ่ายยาและผู้รับยารายเดือน</h3>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
            <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-3 rounded-sm" style={{ background: VIZ.primary }} />ใบจ่ายยา</span>
            {imported && <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-3 rounded-sm" style={{ background: `repeating-linear-gradient(135deg, ${VIZ.primary}77 0 2px, ${VIZ.primary}22 2px 4px)` }} />นำเข้าจาก Excel (ไม่ระบุตัวผู้รับยา)</span>}
            <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-full border-2 bg-white" style={{ borderColor: VIZ.secondary }} />ผู้รับยา (คน)</span>
          </div>
          <Trend rows={series} partialDay={Number(bangkokToday().slice(8, 10))} />
        </section>
        <section className={`${card} min-w-0 p-4 lg:col-span-2 print:col-span-2`}>
          <h3 className={h}>วันและเวลาที่มาเบิกยา</h3>
          <p className="text-xs text-gray-600">นับเป็นใบจ่ายยา · เฉพาะใบที่บันทึกในวันเดียวกับที่เบิก ({fmtInt(pattern.counted)} จาก {fmtInt(pattern.total)} ใบ)</p>
          {pattern.counted === 0 ? <p className="mt-6 text-center text-sm text-gray-500">ยังไม่มีใบจ่ายยาที่รู้เวลา — ข้อมูลที่นำเข้าจาก Excel ไม่มีเวลา</p> : (<>
            <table className="mt-3 w-full table-fixed border-separate text-xs" style={{ borderSpacing: 3 }}>
              <thead><tr><th className="w-9" />{TIME_BANDS.map(b => <th key={b.label} className="font-normal text-gray-500">{b.label}</th>)}</tr></thead>
              <tbody>{WEEKDAYS.map((day, d) => (
                <tr key={day}><td className="pr-1 text-right text-gray-600">{day}</td>
                  {pattern.grid[d].map((n, b) => { const a = n ? 0.14 + 0.86 * (n / maxBand) : 0; return <td key={b} title={`${day} ${TIME_BANDS[b].label} น. · ${fmtInt(n)} ใบ`} className="h-7 rounded text-center tabular-nums print:h-6" style={{ background: n ? `rgba(78,121,167,${a.toFixed(2)})` : d >= 5 ? '#EEEEEE' : '#F6F7F8', color: a > 0.55 ? '#fff' : VIZ.text }}>{n || ''}</td>; })}
                </tr>))}</tbody>
            </table>
            {peak?.n ? <p className="mt-2 text-xs text-gray-600">มากที่สุด: วัน{WEEKDAYS[peak.d]} ช่วง {TIME_BANDS[peak.b].label} น. ({fmtInt(peak.n)} ใบ)</p> : null}
          </>)}
        </section>
      </div>

      <section className={`${card} print:break-inside-auto`}>
        <div className="px-4 pt-4"><h3 className={h}>ยาที่จ่าย · รายเดือน</h3><p className="text-xs text-gray-600">จำนวนที่จ่าย (หน่วยตามชื่อยา · ยาแบ่งใช้นับเป็นครั้ง) · สีเข้ม = มากเมื่อเทียบกับเดือนอื่นของยาตัวเดียวกัน{rows.length > shown.length ? ` · แสดง ${fmtInt(shown.length)} อันดับแรกจาก ${fmtInt(rows.length)}` : ''}</p></div>
        {shown.length === 0 ? <p className="px-4 py-10 text-center text-sm text-gray-500">ไม่มีการจ่ายใน 12 เดือน</p> : (
          <ScrollEnd className="mt-2">
            <table className="w-full min-w-[760px] text-xs border-separate border-spacing-0 print:min-w-0">
              <thead><tr className="text-gray-600"><th className="sticky left-0 z-10 bg-gray-50 text-left font-medium px-4 py-2 min-w-[200px] border-y border-gray-100">ยา</th>{months.map((m, i) => <th key={m} className="bg-gray-50 px-1 py-2 text-center font-medium border-y border-gray-100" style={i === 11 ? { color: VIZ.primary } : undefined}>{thaiPeriod(m).split(' ')[0]}</th>)}<th className="px-3 py-2 text-right font-semibold border-y border-gray-100" style={{ background: '#EAF1EC' }}>รวม</th></tr></thead>
              <tbody>{shown.map(r => { const max = Math.max(1, ...r.arr); return (
                <tr key={r.item!.id} className="group">
                  <td className="sticky left-0 z-10 bg-white group-hover:bg-gray-50 px-4 py-1 whitespace-nowrap border-b border-gray-50"><div className="flex items-center gap-2"><ItemImage item={r.item!} size={22} rounded={5} /><b className="text-gray-900">{r.item!.name}</b><span className="text-gray-500">{tallyUnit(r.item)}</span></div></td>
                  {r.arr.map((v, i) => <td key={i} className="p-0.5 text-center border-b border-gray-50"><span className="flex h-6 items-center justify-center rounded tabular-nums" style={{ background: v ? `rgba(78,121,167,${(0.1 + 0.45 * (v / max)).toFixed(2)})` : undefined, color: v ? VIZ.text : '#D4D4D4' }}>{v ? fmtInt(v) : '·'}</span></td>)}
                  <td className="px-3 py-1 text-right tabular-nums font-semibold border-b border-gray-50" style={{ background: '#F3F8F4' }}>{fmtInt(r.total)}</td>
                </tr>); })}</tbody>
            </table>
          </ScrollEnd>)}
      </section>

      {offByLocation.size > 0 && (
        <section className={`${card} overflow-x-auto`}>
          <div className="px-4 py-3 border-b border-gray-100"><h3 className={h}>ตัดออกจากสต๊อก 12 เดือน · แยกตามเหตุผล</h3><p className="text-xs text-gray-600">จำนวนชิ้นที่ตัดออกโดยไม่ได้จ่าย — “สูญหาย” สูงที่จุดใด ควรดูการเข้าถึงตู้จุดนั้น{topLost.length > 0 ? ` · ชำรุด/หายมากสุด: ${topLost.join(' · ')}` : ''}</p></div>
          <table className="w-full text-sm"><thead><tr className="text-xs text-gray-600 bg-gray-50/80"><th className="text-left font-medium px-4 py-2">จุด</th>{REASONS.map(r => <th key={r.id} className="text-right font-medium px-2 py-2">{r.label}</th>)}<th className="text-right font-medium px-4 py-2">รวม</th></tr></thead>
            <tbody>{[...offByLocation.entries()].map(([locId, row]) => <tr key={locId} className="border-t border-gray-50"><td className="px-4 py-1.5 text-gray-900">{pointName(locId)}</td>{REASONS.map(r => <td key={r.id} className="px-2 py-1.5 text-right tabular-nums" style={{ color: row[r.id] ? (r.id === 'lost' ? VIZ.accent : VIZ.text) : VIZ.muted, fontWeight: row[r.id] && r.id === 'lost' ? 600 : 400 }}>{row[r.id] ? fmtInt(row[r.id]) : '·'}</td>)}<td className="px-4 py-1.5 text-right tabular-nums font-semibold">{fmtInt(REASONS.reduce((s, r) => s + row[r.id], 0))}</td></tr>)}</tbody></table>
        </section>)}
    </div>
  );
}
