'use client';
export const dynamic = 'force-dynamic';

import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Download, Printer } from 'lucide-react';
import { CHANNEL_LABEL, HEALTH_GROUPS, SOURCE_LABEL, healthLabel, itemHealthGroup } from '@/lib/first-aid/health';
import { healthWatch } from '@/lib/first-aid/health-watch';
import { registerOf } from '@/lib/first-aid/register';
import { stockTodo, todoCount } from '@/lib/first-aid/stock-todo';
import type { FaEvent, FaState } from '@/lib/first-aid/types';
import { PILE_LABEL, visitRows, visitsOf, type Visit } from '@/lib/first-aid/visits';
import { FA_GREEN, Spinner, ToastView, bangkokToday, currentPeriod, errMsg, shiftPeriod, thaiDate, thaiPeriod, useFa, useToast } from '../../_components/fa';
import { VoidTicketModal } from '../../_components/actions';
import { MonthPaper } from './MonthPaper';
import { StockTab } from './StockTab';
import { UseTab } from './UseTab';
import { WatchTab } from './WatchTab';
import { useReportHistory } from './history';
import { Switch, plainButton } from './look';
import { daysIn, monthName } from './matrix';

type TabId = 'use' | 'watch' | 'stock';
const TABS: { id: TabId; label: string }[] = [{ id: 'use', label: 'การเบิกยา' }, { id: 'watch', label: 'เฝ้าระวังสุขภาพ' }, { id: 'stock', label: 'สต๊อก' }];
/** The seven tabs of the report before 25 Dec 2026: saved links and the tab remembered in a browser still open the right place. */
const EARLIER = new Map<string, TabId>([['summary', 'use'], ['tally', 'use'], ['months', 'use'], ['health', 'use'], ['history', 'use'], ['expiry', 'stock']]);
const tabOf = (value: string | null): TabId | null => TABS.find(t => t.id === value)?.id || EARLIER.get(value || '') || null;
const TAB_KEY = 'fa.reportTab';
const remembered = () => { try { return tabOf(window.localStorage.getItem(TAB_KEY)); } catch { return null; } };

/** What utilities cannot say: narrower side columns on a small computer, day labels that give way, and only the A4 page reaching the printer. */
const CSS = `
.fa-report { --lab: 252px; --list: 404px; }
@media (max-width: 1240px) { .fa-report { --lab: 204px; --list: 352px; } }
@media (min-width: 1000px) and (max-width: 1240px) { .fa-cell, .fa-tick { font-size: 10.5px; } }
@media (min-width: 1000px) and (max-width: 1240px), (max-width: 780px) { .fa-minor { visibility: hidden; } }
@media print { .fa-paper-box { width: auto !important; height: auto !important; margin: 0 !important; } .fa-paper { transform: none !important; } .fa-paper * { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }`;

/** The month's page draws its own margins; the stock tab prints as it stands. */
const sheet = (margin: string) => `@media print { @page { size: A4 portrait; margin: ${margin}; } }`;

export default function ReportPageWrapper() { return <Suspense fallback={<Spinner />}><ReportPage /></Suspense>; }

function ReportPage() {
  const { state, scope, company, error: stateError } = useFa();
  const { toast, setToast } = useToast();
  // ?tab=… wins (other pages link to the tab they mean), then the tab used last.
  const params = useSearchParams();
  const [tab, setTabState] = useState<TabId>(() => tabOf(params.get('tab')) || remembered() || 'use');
  const setTab = (next: TabId) => { setTabState(next); setPaper(false); try { window.localStorage.setItem(TAB_KEY, next); } catch { /* private mode */ } };
  const [year, setYear] = useState(false); const [period, setPeriod] = useState(currentPeriod()); const [paper, setPaper] = useState(false);
  const [cancelling, setCancelling] = useState<FaEvent[] | null>(null);

  // The records are asked for alongside the state, not after it.
  const history = useReportHistory(company);
  const register = useMemo(() => registerOf(state ? [...state.employees, ...state.formerEmployees] : []), [state]);
  const { visits, openings } = useMemo(() => visitsOf(history.events, state ? [...state.items, ...state.archivedItems] : [], register), [history.events, state, register]);
  const cancelled = useMemo(() => { const m = new Map<string, FaEvent[]>(); for (const e of history.events) if (e.kind === 'issue' && e.voided) m.set(e.documentId, [...(m.get(e.documentId) || []), e]); return [...m.values()]; }, [history.events]);
  const watch = useMemo(() => (state ? healthWatch(visits, state.asOf, register) : null), [visits, state, register]);
  const todo = useMemo(() => (state ? stockTodo(state, scope) : null), [state, scope]);
  const paperTodo = useMemo(() => (state ? stockTodo(state, scope, period) : null), [state, scope, period]);

  const now = currentPeriod(); const isNow = period === now; const day = Number(bangkokToday().slice(8, 10));
  const first = history.first; const ready = !!state && history.loaded;
  // A month needs the one before it as well, for the comparison.
  const covered = ready && (tab === 'use' && year && !paper ? history.complete : `${shiftPeriod(period, -1)}-01` >= history.from);
  const done = (msg: string, type: 'success' | 'error' = 'success') => { setToast({ type, msg }); history.reload(); };
  const fresh = `${company}|${scope}`; const badge = { use: 0, watch: watch && history.loaded ? watch.people.filter(p => p.level === 'watch').length + watch.clusters.length : 0, stock: todo ? todoCount(todo) : 0 };

  return (
    <div className="fa-report flex flex-col gap-3.5 text-sm tabular-nums text-[#1F2937] max-sm:gap-3">
      <style>{CSS + sheet(tab === 'use' ? '0' : '12mm')}</style>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5 max-sm:gap-2 print:hidden">
        <div role="tablist" aria-label="รายงาน" className="flex gap-0.5 rounded-xl border border-[#E3E7EC] bg-white p-[3px] max-sm:w-full">
          {TABS.map(t => { const on = tab === t.id; const n = badge[t.id]; return (
            <button key={t.id} type="button" role="tab" aria-selected={on} onClick={() => setTab(t.id)} className={`flex h-[38px] items-center justify-center gap-[7px] whitespace-nowrap rounded-[9px] px-4 font-semibold max-sm:h-11 max-sm:flex-auto max-sm:px-2 ${on ? 'text-white' : 'text-[#4B5563] hover:bg-[#F1F4F7]'}`} style={on ? { background: FA_GREEN } : undefined}>
              {t.label}{n > 0 && <span className="h-5 min-w-5 rounded-full px-1.5 text-center text-xs leading-5" style={on ? { background: '#fff', color: FA_GREEN } : { background: '#FCE8D2', color: '#7A420C' }}>{n}</span>}
            </button>); })}
        </div>
        {tab === 'use' && (<>
          <div className="flex h-11 items-center rounded-[10px] border border-[#D5DAE0] bg-white max-sm:h-[46px] max-sm:w-full">
            {year && !paper ? <strong className="flex-1 whitespace-nowrap px-3 text-center text-[15px]">{thaiPeriod(shiftPeriod(now, -11))} – {thaiPeriod(now)}</strong> : (<>
              <button type="button" aria-label="เดือนก่อนหน้า" disabled={!first || period <= first.slice(0, 7) || period <= shiftPeriod(now, -11)} onClick={() => setPeriod(shiftPeriod(period, -1))} className="grid h-[42px] w-10 place-items-center rounded-l-[9px] hover:bg-[#F1F4F7] disabled:opacity-30 max-sm:h-11 max-sm:w-11"><ChevronLeft size={18} /></button>
              <span className="flex-1 whitespace-nowrap px-3 text-center"><strong className="text-[15px]">{thaiPeriod(period, true)}</strong>{isNow && <span className="ml-1.5 text-[12.5px] text-[#5B6470]">ถึงวันที่ {day}</span>}</span>
              <button type="button" aria-label="เดือนถัดไป" disabled={isNow} onClick={() => setPeriod(shiftPeriod(period, 1))} className="grid h-[42px] w-10 place-items-center rounded-r-[9px] hover:bg-[#F1F4F7] disabled:opacity-30 max-sm:h-11 max-sm:w-11"><ChevronRight size={18} /></button>
            </>)}
          </div>
          {!isNow && (!year || paper) && <button type="button" onClick={() => setPeriod(now)} className="h-11 whitespace-nowrap rounded-[10px] px-3 font-semibold text-[#35597F] hover:bg-[#F1F4F7]">กลับเดือนนี้</button>}
          {!paper && <Switch label="ช่วงเวลา" value={year ? 'year' : 'month'} onPick={id => setYear(id === 'year')} options={[{ id: 'month', label: '1 เดือน' }, { id: 'year', label: '12 เดือน' }]} />}
        </>)}
        {tab === 'watch' && watch && <span className="text-[#5B6470]">90 วันล่าสุด · {thaiDate(watch.from)} – {thaiDate(watch.to)} · ทุกจุด</span>}
        {tab === 'stock' && state && <span className="text-[#5B6470]">สถานะวันนี้ · {thaiDate(state.asOf)}</span>}
        {tab === 'use' && <div className="ml-auto flex gap-2">{paper
          ? <><button type="button" onClick={() => setPaper(false)} className={`${plainButton} h-11!`}><ChevronLeft size={16} />กลับ</button><button type="button" disabled={!covered} onClick={() => window.print()} className="inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-lg px-4 font-semibold text-white hover:brightness-95 disabled:opacity-50" style={{ background: FA_GREEN }}><Printer size={16} />พิมพ์ / บันทึก PDF</button></>
          : state && <ExportMenu state={state} company={company} scope={scope} visits={visits} period={period} monthReady={covered || (ready && `${period}-01` >= history.from)} yearReady={history.complete && history.loaded} onPaper={() => setPaper(true)} onError={msg => setToast({ type: 'error', msg })} />}</div>}
      </div>

      {history.error && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E9B4B5] bg-[#FDF1F1] px-3.5 py-2.5 text-[#8E1F25] print:hidden"><span className="flex-1">{history.error}{history.loaded || tab === 'stock' ? '' : ' ยังไม่มีตัวเลขให้แสดง'}</span><button type="button" onClick={history.reload} className={plainButton}>ลองใหม่</button></div>}
      {/* What the cabinets hold comes with the state, so the stock tab does not wait for the records. */}
      {!state || !todo || !paperTodo || !watch || (!ready && tab !== 'stock') ? !history.error && !stateError && <Spinner />
        : tab === 'use' ? (!covered ? !history.error && <Spinner label={year ? 'กำลังโหลดประวัติ 12 เดือน…' : undefined} /> : (<>
          {!paper && <div className="flex flex-col gap-3.5 max-sm:gap-3 print:hidden"><UseTab key={fresh} state={state} visits={visits} cancelled={cancelled} first={first} watch={watch} period={period} year={year} scope={scope} truncated={history.truncated} onWindow={(toYear, toPeriod) => { setYear(toYear); setPeriod(toPeriod); }} onWatch={() => setTab('watch')} onCancel={setCancelling} /></div>}
          {/* Always there, so that Ctrl+P prints the month's page from either view. */}
          <MonthPaper key={`${fresh}|${period}`} state={state} visits={visits} events={history.events} first={first} period={period} scope={scope} todo={paperTodo} preview={paper} />
        </>))
          : tab === 'watch' ? (<>
            <div className="flex flex-col gap-3.5 max-sm:gap-3 print:hidden"><WatchTab key={company} watch={watch} register={register} /></div>
            <p className="hidden print:block">หน้าเฝ้าระวังสุขภาพมีชื่อคน จึงไม่ให้พิมพ์ · รายงานสำหรับพิมพ์อยู่ที่ การเบิกยา → ส่งออก → รายงานประจำเดือน A4</p>
          </>) : <StockTab key={fresh} state={state} todo={todo} scope={scope} events={history.events} openings={openings} loadedFrom={history.loaded ? history.from : '9999-12-31'} failed={!!history.error} first={first} startList={params.get('list') === 'moves' ? 'moves' : 'todo'} onDone={done} onCancel={setCancelling} />}
      <VoidTicketModal events={cancelling} onClose={() => setCancelling(null)} onDone={done} />
      <ToastView toast={toast} />
    </div>
  );
}

function saveFile(data: BlobPart, name: string) {
  const href = URL.createObjectURL(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a'); a.href = href; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(href), 2000);
}

/** The paper report and the two Excel files, all for the point chosen above. Nothing here carries a person's name. */
function ExportMenu({ state, company, scope, visits, period, monthReady, yearReady, onPaper, onError }: { state: FaState; company: string; scope: string; visits: Visit[]; period: string; monthReady: boolean; yearReady: boolean; onPaper: () => void; onError: (msg: string) => void }) {
  const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false); const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }; const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', away); window.addEventListener('keydown', key); return () => { window.removeEventListener('mousedown', away); window.removeEventListener('keydown', key); };
  }, [open]);
  const mine = visits.filter(v => scope === 'all' || v.locationId === scope); const point = state.locations.find(l => l.id === scope)?.name || '';
  const run = async (work: () => Promise<void>) => { setOpen(false); setBusy(true); try { await work(); } catch (e) { onError(errMsg(e, 'สร้างไฟล์ไม่สำเร็จ')); } finally { setBusy(false); } };

  /** Medicine × day, in the layout of the "First aid report" workbook the sites have always used. */
  const daily = () => run(async () => {
    const days = daysIn(period); const rows = new Map<string, { name: string; unit: string; days: number[]; total: number }>();
    for (const v of mine) if (v.date.startsWith(period)) for (const l of v.lines) { const r = rows.get(l.key) || { name: l.name, unit: l.unit, days: Array<number>(days).fill(0), total: 0 }; r.total += l.quantity; if (v.dayKnown) r.days[Number(v.date.slice(8, 10)) - 1] += l.quantity; rows.set(l.key, r); }
    if (!rows.size) { onError(`ไม่มีการจ่ายยาใน${thaiPeriod(period, true)}`); return; }
    const { tallyWorkbook } = await import('@/lib/first-aid/report-export');
    saveFile(await tallyWorkbook(company, period, days, [...rows.values()].sort((a, b) => b.total - a.total), point), `First aid report_${company.toUpperCase()}_${period}.xlsx`);
  });
  const illness = () => run(async () => {
    const months = Array.from({ length: 12 }, (_, i) => shiftPeriod(currentPeriod(), i - 11)); const year = mine.filter(v => v.date.slice(0, 7) >= months[0]);
    if (!year.length) { onError('ไม่มีการเบิกยาใน 12 เดือนนี้'); return; }
    const isIllness = new Map(HEALTH_GROUPS.map(g => [g.id, g.illness])); const times = new Map<string, number>(); for (const v of year) for (const id of new Set(v.lines.map(l => l.itemId))) times.set(id, (times.get(id) || 0) + 1);
    const rows = visitRows(year, [...state.locations, ...state.archivedLocations]).map(r => ({ ...r, group: healthLabel(r.group), illness: !!isIllness.get(r.group), pile: PILE_LABEL[r.pile], source: SOURCE_LABEL[r.source], channel: CHANNEL_LABEL[r.channel] }));
    const items = [...state.items.filter(i => i.dispenseMode !== 'fixed' || times.has(i.id)), ...state.archivedItems.filter(i => times.has(i.id))].map(i => ({ item: i.name, category: i.category, group: healthLabel(itemHealthGroup(i)), visits: times.get(i.id) || 0 })).sort((a, b) => b.visits - a.visits || a.item.localeCompare(b.item, 'th'));
    const { healthWorkbook } = await import('@/lib/first-aid/report-export');
    saveFile(await healthWorkbook(company, months, rows, HEALTH_GROUPS, Object.values(PILE_LABEL), items, point, bangkokToday()), `First aid illness_${company.toUpperCase()}_${months[0]}_${months[11]}.xlsx`);
  });
  const choice = (label: string, hint: string, enabled: boolean, go: () => void) => <button type="button" role="menuitem" disabled={!enabled} onClick={go} className="flex flex-col rounded-lg px-3 py-[9px] text-left enabled:hover:bg-[#F1F4F7] disabled:opacity-60"><span className="font-semibold">{label}</span><span className="text-[12.5px] text-[#5B6470]">{enabled ? hint : 'กำลังโหลดข้อมูล…'}</span></button>;
  return (
    <div ref={box} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} disabled={busy} onClick={() => setOpen(o => !o)} className="flex h-11 items-center gap-2 rounded-[10px] border border-[#D5DAE0] bg-white px-3.5 font-semibold hover:bg-[#F1F4F7] disabled:opacity-60"><Download size={16} />{busy ? 'กำลังสร้างไฟล์…' : 'ส่งออก'}<ChevronDown size={14} /></button>
      {open && (
        <div role="menu" className="absolute right-0 top-[50px] z-20 flex w-[288px] flex-col rounded-xl border border-[#D5DAE0] bg-white p-1.5 shadow-[0_12px_30px_rgba(16,24,40,.18)]">
          {choice(`รายงานประจำเดือน A4 · ${monthName(period)}`, 'หน้าเดียว พิมพ์หรือบันทึก PDF ไม่มีชื่อคน', monthReady, () => { setOpen(false); onPaper(); })}
          {choice(`Excel ตารางรายวัน · ${monthName(period)}`, 'รูปแบบ First aid report เดิม', monthReady, daily)}
          {choice('Excel อาการเจ็บป่วย', '12 เดือน ไว้วิเคราะห์ต่อ ไม่มีชื่อคน', yearReady, illness)}
        </div>)}
    </div>
  );
}
