'use client';
export const dynamic = 'force-dynamic';

import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Download, Printer } from 'lucide-react';
import type { FaEvent, FaItem } from '@/lib/first-aid/types';
import { ItemImage, Spinner, Stat, ToastView, VIZ, bangkokToday, btnSecondary, currentPeriod, errMsg, fmtInt, loadHistory, personLabel, shiftPeriod, thaiDate, thaiPeriod, useFa, useToast, FA_GREEN } from '../../_components/fa';
import { headline } from '@/lib/first-aid/report-stats';
import { HealthTab } from './HealthTab';
import { MonthlySummary } from './MonthlySummary';
import { MonthsTab } from './MonthsTab';
import { ExpiryTab } from './ExpiryTab';
import { HistoryTab } from './HistoryTab';
import { WatchTab } from './WatchTab';
import { WATCH_DAYS } from '@/lib/first-aid/health-watch';

/** Shared-use items are counted in uses, everything else in its own unit. */
const tallyUnit = (item: FaItem | undefined) => (item?.dispenseMode === 'shared' ? 'ครั้ง' : item?.unit || '');

type Tab = 'summary' | 'tally' | 'months' | 'health' | 'watch' | 'expiry' | 'history';
/** `monthly` tabs follow the month picker; the others always show their own window (12 months back, or 12 months ahead). */
const TABS: { id: Tab; label: string; monthly: boolean; print: boolean }[] = [
  { id: 'summary', label: 'สรุปรายเดือน', monthly: true, print: true },
  { id: 'tally', label: 'ตารางรายวัน', monthly: true, print: true },
  { id: 'months', label: 'แนวโน้ม 12 เดือน', monthly: false, print: true },
  { id: 'health', label: 'อาการเจ็บป่วย', monthly: false, print: true },
  // Names people: not offered for printing, so a list of who is unwell is not left on a printer.
  { id: 'watch', label: 'เฝ้าระวังสุขภาพ', monthly: false, print: false },
  { id: 'expiry', label: 'วันหมดอายุ', monthly: false, print: true },
  { id: 'history', label: 'ประวัติรายการ', monthly: true, print: false },
];
const TAB_KEY = 'fa.reportTab';
const isTab = (value: string | null): value is Tab => TABS.some(t => t.id === value);
const daysIn = (period: string) => { const [y, m] = period.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
const isWeekend = (period: string, d: number) => { const [y, m] = period.split('-').map(Number); const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); return w === 0 || w === 6; };

export default function ReportPageWrapper() { return <Suspense fallback={<Spinner />}><ReportPage /></Suspense>; }

function ReportPage() {
  const { state, loading, scope, company } = useFa();
  const { toast, setToast } = useToast();
  // ?tab=… wins (the receive page links to the history, where a wrong receipt is cancelled); otherwise the tab used last; otherwise the summary.
  const asked = useSearchParams().get('tab');
  const [tab, setTabState] = useState<Tab>(() => { if (isTab(asked)) return asked; try { const kept = window.localStorage.getItem(TAB_KEY); if (isTab(kept)) return kept; } catch { /* private mode */ } return 'summary'; });
  const setTab = (next: Tab) => { setTabState(next); try { window.localStorage.setItem(TAB_KEY, next); } catch { /* private mode */ } };
  const [period, setPeriod] = useState(currentPeriod());
  // The month, remembered with what it was loaded for: while another company or month is on its way the tabs show a spinner, never the old month.
  const [monthData, setMonthData] = useState<{ key: string; events: FaEvent[] } | null>(null);
  const monthKey = `${company}|${period}`;
  // 12 months of history, remembered together with the company it belongs to (an admin can switch company without a reload).
  const [yearData, setYear] = useState<{ company: string; events: FaEvent[] } | null>(null);
  const year = yearData && yearData.company === company ? yearData.events : null;
  // The month is loaded with its cancelled records: the history tab shows them struck through, every other tab leaves them out.
  // It reloads whenever the state does, so a record cancelled here shows as cancelled straight away.
  useEffect(() => {
    if (!state) return; let cancelled = false;
    const to = period === currentPeriod() ? bangkokToday() : `${period}-${String(daysIn(period)).padStart(2, '0')}`;
    loadHistory(company, `${period}-01`, to, { voided: '1' }).then(r => { if (!cancelled) setMonthData({ key: monthKey, events: r.events }); }).catch(e => { if (!cancelled) { setMonthData({ key: monthKey, events: [] }); setToast({ type: 'error', msg: errMsg(e) }); } });
    return () => { cancelled = true; };
  }, [state, period, company, monthKey, setToast]);
  const events = monthData?.key === monthKey ? monthData.events : null;
  // The month before, for the comparison on the monthly summary (cancelled records left out by the server).
  const [prevData, setPrevData] = useState<{ key: string; events: FaEvent[] } | null>(null);
  const prevKey = `${company}|${period}`;
  useEffect(() => {
    if (!state || tab !== 'summary' || prevData?.key === prevKey) return; let cancelled = false;
    const p = shiftPeriod(period, -1);
    loadHistory(company, `${p}-01`, `${p}-${String(daysIn(p)).padStart(2, '0')}`).then(r => { if (!cancelled) setPrevData({ key: prevKey, events: r.events }); }).catch(() => { if (!cancelled) setPrevData({ key: prevKey, events: [] }); });
    return () => { cancelled = true; };
  }, [state, tab, period, company, prevKey, prevData]);
  const prevEvents = useMemo(() => (prevData?.key === prevKey ? prevData.events.filter(e => !e.voided && (scope === 'all' || e.locationId === scope)) : null), [prevData, prevKey, scope]);
  useEffect(() => {
    if (!state || (tab !== 'months' && tab !== 'health' && tab !== 'watch') || year) return; let cancelled = false;
    loadHistory(company, `${shiftPeriod(currentPeriod(), -11)}-01`, bangkokToday()).then(r => { if (!cancelled) setYear({ company, events: r.events }); }).catch(() => { if (!cancelled) setYear({ company, events: [] }); });
    return () => { cancelled = true; };
  }, [state, tab, year, company]);
  const monthAll = useMemo(() => (events || []).filter(e => scope === 'all' || e.locationId === scope), [events, scope]);
  const scoped = useMemo(() => monthAll.filter(e => !e.voided), [monthAll]);
  // The Excel button sits in the toolbar while the grid it exports is built inside the tab.
  const [exportTally, setExportTally] = useState<(() => void) | null>(null);
  const provideExport = useCallback((run: (() => void) | null) => setExportTally(() => run), []);
  const fail = useCallback((msg: string) => setToast({ type: 'error', msg }), [setToast]);
  const done = useCallback((msg: string) => setToast({ type: 'success', msg }), [setToast]);

  if (loading || !state) return <Spinner />;
  const meta = TABS.find(t => t.id === tab)!;
  const points = state.locations.filter(l => !l.isRegister);
  const locName = state.locations.find(l => l.id === scope)?.name || '';
  const isCurrent = period === currentPeriod();
  const where = `${state.company.short} · ${locName || `ทุกจุด (${points.length})`}`;
  const window12 = tab === 'expiry' ? '12 เดือนข้างหน้า' : tab === 'watch' ? `${WATCH_DAYS} วันที่ผ่านมา · ทุกจุด` : `${thaiPeriod(shiftPeriod(currentPeriod(), -11))} – ${thaiPeriod(currentPeriod())}`;
  return (
    <div className="space-y-4">
      {tab === 'tally' && <style>{'@media print { @page { size: A4 landscape; margin: 8mm; } }'}</style>}
      <section className="space-y-3 print:hidden">
        <div className="inline-flex max-w-full overflow-x-auto rounded-xl border border-gray-200 bg-white p-1 shadow-sm" role="tablist" aria-label="รายงาน">
          {TABS.map(t => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition sm:px-4 ${tab === t.id ? 'text-white shadow-sm' : 'text-gray-600 hover:bg-gray-100'}`} style={tab === t.id ? { background: FA_GREEN } : undefined}>{t.label}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {meta.monthly ? (<>
            <div className="inline-flex items-center rounded-lg border border-gray-300 bg-white shadow-sm">
              <button type="button" aria-label="เดือนก่อนหน้า" onClick={() => setPeriod(p => shiftPeriod(p, -1))} className="rounded-l-lg p-2 text-gray-600 hover:bg-gray-100"><ChevronLeft size={16} /></button>
              <b className="min-w-[118px] px-1 text-center text-sm text-gray-900">{thaiPeriod(period, true)}</b>
              <button type="button" aria-label="เดือนถัดไป" disabled={isCurrent} onClick={() => setPeriod(p => shiftPeriod(p, 1))} className="rounded-r-lg p-2 text-gray-600 hover:bg-gray-100 disabled:opacity-30"><ChevronRight size={16} /></button>
            </div>
            {!isCurrent && <button type="button" onClick={() => setPeriod(currentPeriod())} className="text-sm font-medium hover:underline" style={{ color: VIZ.primary }}>กลับเดือนนี้</button>}
          </>) : <span className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 shadow-sm"><CalendarDays size={15} className="text-gray-500" />{window12}</span>}
          <span className="text-sm text-gray-600">{where}{meta.monthly && isCurrent ? ` · ข้อมูลถึงวันที่ ${Number(bangkokToday().slice(8, 10))}` : ''}</span>
          <div className="flex-1" />
          {tab === 'tally' && <button type="button" className={btnSecondary} disabled={!exportTally} onClick={() => exportTally?.()}><Download size={15} />Excel (รูปแบบเดิม)</button>}
          {meta.print && <button type="button" className={btnSecondary} onClick={() => window.print()}><Printer size={15} />{tab === 'summary' ? 'พิมพ์ / บันทึกเป็น PDF' : 'พิมพ์'}</button>}
        </div>
      </section>
      {/* On paper every tab but the summary (which has its own heading) starts with what it is, whose, and for when. */}
      {tab !== 'summary' && <div className="hidden print:block"><div className="text-base font-semibold text-gray-900">First Aid · {meta.label}{meta.monthly ? ` · ${thaiPeriod(period, true)}` : ` · ${window12}`}</div><div className="text-xs text-gray-600">{state.company.name} · {locName || `ทุกจุด (${points.length})`} · พิมพ์ {thaiDate(state.asOf)}</div></div>}

      {tab === 'summary' && (events === null ? <Spinner /> : <MonthlySummary state={state} scope={scope} period={period} events={scoped} prev={prevEvents} locName={locName} />)}
      {tab === 'tally' && <TallyTab events={events === null ? null : scoped} period={period} locName={locName} onExport={provideExport} onError={fail} />}
      {tab === 'months' && <MonthsTab events={year} />}
      {tab === 'health' && <HealthTab events={year} onError={fail} />}
      {tab === 'watch' && <WatchTab events={year} />}
      {tab === 'expiry' && <ExpiryTab />}
      {tab === 'history' && <HistoryTab events={events === null ? null : monthAll} period={period} onDone={done} />}
      <ToastView toast={toast} />
    </div>
  );
}

/** Medicine × day of the month, the same grid as the old "First aid report" Excel, with the month's headline numbers above it. */
function TallyTab({ events, period, locName, onExport, onError }: { events: FaEvent[] | null; period: string; locName: string; onExport: (run: (() => void) | null) => void; onError: (msg: string) => void }) {
  const { state, company } = useFa();
  const [dayPick, setDayPick] = useState<{ itemId: string; day: number } | null>(null);
  const days = daysIn(period); const today = bangkokToday(); const todayDay = period === today.slice(0, 7) ? Number(today.slice(8, 10)) : 0;
  const issues = useMemo(() => (events || []).filter(e => e.kind === 'issue'), [events]);
  const tally = useMemo(() => {
    if (!state) return [];
    const map = new Map<string, number[]>();
    for (const e of issues) { if (e.usage === 'open') continue; const d = Number(e.date.slice(8, 10)); const arr = map.get(e.itemId) || Array(days).fill(0); arr[d - 1] += e.quantity; map.set(e.itemId, arr); }
    return [...map.entries()].map(([id, row]) => ({ item: state.items.find(i => i.id === id) || state.archivedItems.find(i => i.id === id), id, days: row, total: row.reduce((a, b) => a + b, 0) })).filter(r => r.item).sort((a, b) => b.total - a.total);
  }, [issues, days, state]);
  const totals = useMemo(() => Array.from({ length: days }, (_, i) => tally.reduce((s, r) => s + r.days[i], 0)), [tally, days]);
  // The Excel button lives in the page toolbar; hand it the export for this month.
  useEffect(() => {
    if (!state || tally.length === 0) { onExport(null); return; }
    onExport(async () => {
      try {
        const { tallyWorkbook } = await import('@/lib/first-aid/report-export');
        const buf = await tallyWorkbook(company, period, days, tally.map(r => ({ name: r.item!.name, unit: tallyUnit(r.item), days: r.days, total: r.total })), locName);
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); a.download = `First aid report_${company.toUpperCase()}_${period}.xlsx`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      } catch (e) { onError(errMsg(e)); }
    });
    return () => onExport(null);
  }, [state, tally, company, period, days, locName, onExport, onError]);
  // On a narrow screen the grid opens with today's column in view instead of the 1st of the month.
  const grid = useRef<HTMLElement>(null);
  const shownRows = tally.length;
  useEffect(() => { const box = grid.current; const mark = box?.querySelector<HTMLElement>('[data-today]'); if (box && mark) box.scrollLeft = Math.max(0, mark.offsetLeft - box.clientWidth + mark.offsetWidth + 70); }, [period, shownRows]);
  if (!state) return null;
  if (events === null) return <Spinner />;
  const head = headline(events);
  const workdays = Array.from({ length: days }, (_, i) => i + 1).filter(d => !isWeekend(period, d) && `${period}-${String(d).padStart(2, '0')}` <= today).length;
  const perDay = new Map<number, Set<string>>(); for (const e of issues) { if (e.datePrecision !== 'day') continue; const d = Number(e.date.slice(8, 10)); perDay.set(d, (perDay.get(d) || new Set()).add(e.documentId)); }
  const busiest = [...perDay.entries()].sort((a, b) => b[1].size - a[1].size || a[0] - b[0])[0];
  const maxCell = Math.max(1, ...tally.flatMap(r => r.days)); const maxTotal = Math.max(1, ...totals);
  const shade = (v: number, max: number) => (v ? `rgba(78,121,167,${(0.12 + 0.5 * (v / max)).toFixed(2)})` : undefined);
  const colTone = (d: number) => (d === todayDay ? `${VIZ.primary}14` : todayDay && d > todayDay ? '#FAFAFA' : isWeekend(period, d) ? '#F3F4F6' : undefined);
  const exact = { printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' } as const;
  let detail: ReactNode = null;
  if (dayPick) {
    const list = issues.filter(e => e.itemId === dayPick.itemId && Number(e.date.slice(8, 10)) === dayPick.day); const it = state.items.find(i => i.id === dayPick.itemId) || state.archivedItems.find(i => i.id === dayPick.itemId);
    detail = (
      <section className="bg-white rounded-xl border shadow-sm p-4 print:hidden" style={{ borderColor: `${VIZ.primary}55` }}>
        <div className="flex items-center justify-between mb-2"><h3 className="font-semibold text-gray-900">{it?.name} · {thaiDate(`${period}-${String(dayPick.day).padStart(2, '0')}`, { withDay: true })}</h3><button type="button" className="rounded-lg border border-gray-300 px-2.5 py-1 text-xs text-gray-600 hover:bg-gray-50" onClick={() => setDayPick(null)}>ปิด</button></div>
        <ul className="text-sm divide-y divide-gray-100">{list.map(e => <li key={e.id} className="py-1.5 flex flex-wrap justify-between gap-2"><span>{fmtInt(e.quantity)} {e.usage === 'use' ? 'ครั้ง' : it?.unit} {personLabel(e.requester) && <span className="text-gray-500">· {personLabel(e.requester)}</span>}{e.note && <span className="text-gray-500"> · {e.note}</span>}</span><span className="text-xs text-gray-500">{e.recordingMode === 'legacy' ? 'นำเข้าจาก Excel' : e.recordingMode === 'self_service' ? 'หยิบเอง (QR)' : e.recordedBy.name} · {state.locations.find(l => l.id === e.locationId)?.name}</span></li>)}</ul>
      </section>);
  }
  return (<>
    <section className="grid grid-cols-2 lg:grid-cols-5 gap-2 sm:gap-3 print:hidden">
      <Stat label="ใบจ่ายยา" value={fmtInt(head.tickets)} color={VIZ.primary} sub={`${fmtInt(head.lines)} รายการยา · ${fmtInt(head.people)} คน`} />
      <Stat label="เฉลี่ยต่อวันทำงาน" value={workdays ? (head.tickets / workdays).toFixed(1) : '0'} sub={`ใบ · ${fmtInt(workdays)} วันทำงาน`} />
      <Stat label="วันที่จ่ายมากที่สุด" value={<span className="text-base">{busiest ? thaiDate(`${period}-${String(busiest[0]).padStart(2, '0')}`, { short: true }) : '—'}</span>} sub={busiest ? `${fmtInt(busiest[1].size)} ใบ` : undefined} />
      <Stat label="ยาที่จ่ายมากที่สุด" value={<span className="text-base">{tally[0]?.item?.name || '—'}</span>} sub={tally[0] ? `${fmtInt(tally[0].total)} ${tallyUnit(tally[0].item)} · จาก ${fmtInt(tally.length)} รายการที่มีการจ่าย` : undefined} />
      <Stat label="รับเข้า / ตัดทิ้ง / โอน" value={`${fmtInt(events.filter(e => e.kind === 'receive').length)} / ${fmtInt(events.filter(e => e.kind === 'dispose').length)} / ${fmtInt(events.filter(e => e.kind === 'transfer').length)}`} sub="รายการ" />
    </section>
    <section ref={grid} className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-auto max-h-[72vh] print:max-h-none print:overflow-visible print:border-gray-300 print:shadow-none" style={exact}>
      {tally.length === 0 ? <p className="px-4 py-12 text-center text-sm text-gray-500">ไม่มีการจ่ายยาใน{thaiPeriod(period, true)}</p> : (
        <table className="text-xs border-separate border-spacing-0 min-w-full">
          <thead className="sticky top-0 z-20"><tr className="text-gray-600">
            <th className="sticky left-0 z-10 bg-gray-50 text-left font-medium px-3 py-2 min-w-[150px] sm:min-w-[190px] border-b border-r border-gray-200">ยา · จำนวนที่จ่าย</th>
            {Array.from({ length: days }, (_, i) => i + 1).map(d => <th key={d} className="px-1 py-2 text-center min-w-[28px] border-b border-gray-200 bg-gray-50" style={{ background: d === todayDay ? VIZ.primary : isWeekend(period, d) ? '#E9EBEE' : undefined, color: d === todayDay ? '#fff' : undefined, fontWeight: d === todayDay ? 700 : 500 }} title={d === todayDay ? 'วันนี้' : undefined} data-today={d === todayDay ? '' : undefined}>{d}</th>)}
            <th className="sm:sticky sm:right-0 z-10 px-3 py-2 text-right font-semibold border-b border-l border-gray-200" style={{ background: '#EAF1EC' }}>รวม</th>
          </tr></thead>
          <tbody>{tally.map(r => (
            <tr key={r.id} className="group">
              <td className="sticky left-0 z-10 bg-white group-hover:bg-gray-50 px-3 py-1.5 border-b border-r border-gray-100 whitespace-nowrap"><div className="flex items-center gap-2"><span className="hidden sm:block"><ItemImage item={r.item!} size={24} rounded={6} /></span><b className="text-gray-900">{r.item!.name}</b><span className="text-gray-500">{tallyUnit(r.item)}</span></div></td>
              {r.days.map((v, i) => <td key={i} className="p-0.5 text-center border-b border-gray-100" style={{ background: colTone(i + 1) }}>{v ? <button type="button" title="ดูรายการของวันนี้" className="h-6 w-full min-w-[24px] rounded tabular-nums font-semibold text-gray-900 hover:ring-2 hover:ring-[#4E79A7]" style={{ background: shade(v, maxCell) }} onClick={() => setDayPick({ itemId: r.id, day: i + 1 })}>{fmtInt(v)}</button> : null}</td>)}
              <td className="sm:sticky sm:right-0 z-10 px-3 py-1.5 text-right tabular-nums font-semibold border-b border-l border-gray-100" style={{ background: '#F3F8F4' }}>{fmtInt(r.total)}</td>
            </tr>))}
            <tr className="font-semibold"><td className="sticky left-0 z-10 bg-gray-50 px-3 py-2 border-r border-gray-200">รวมทุกรายการ</td>{totals.map((v, i) => <td key={i} className="p-0.5 text-center bg-gray-50"><span className="flex h-6 items-center justify-center rounded tabular-nums" style={{ background: shade(v, maxTotal) }}>{v || ''}</span></td>)}<td className="sm:sticky sm:right-0 z-10 px-3 py-2 text-right tabular-nums border-l border-gray-200" style={{ background: '#EAF1EC' }}>{fmtInt(tally.reduce((s, r) => s + r.total, 0))}</td></tr>
          </tbody>
        </table>)}
    </section>
    <p className="text-xs text-gray-500 print:hidden">ตัวเลข = จำนวนที่จ่าย (หน่วยตามชื่อยา · ยาแบ่งใช้นับเป็นครั้ง) · สีเข้ม = จ่ายมาก · คอลัมน์เทา = เสาร์–อาทิตย์{todayDay ? ' · หัวคอลัมน์สีน้ำเงิน = วันนี้' : ''} · คลิกตัวเลขเพื่อดูรายการของวันนั้น · แสดงเฉพาะยาที่มีการจ่าย ({fmtInt(tally.length)} จาก {fmtInt(state.items.length)}) · ช่องเดียวกับ Excel “First aid report” เดิม</p>
    {detail}
  </>);
}
