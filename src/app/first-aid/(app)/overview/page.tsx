'use client';
export const dynamic = 'force-dynamic';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, ArrowDown, ArrowUpRight, Building2, CalendarX2, Check, CheckCircle2, ChevronLeft, ChevronRight, ClipboardCheck, ClipboardList, HeartPulse, PackageOpen, Printer, RefreshCw, Users, type LucideIcon } from 'lucide-react';
import type { FaOverview, FaOverviewCompany } from '@/lib/first-aid/types';
import { FA_GREEN, Spinner, VIZ, errMsg, fmtInt, getJson, thaiDate, thaiPeriod, useFa } from '../../_components/fa';

/*
 * Colour rules of this page:
 *   green (FA_GREEN / VIZ.positive)  the module itself and "this is in order"
 *   blue  (VIZ.primary)              how much medicine was dispensed — every usage chart
 *   orange / red (VIZ.secondary / VIZ.accent)  something to act on, and nothing else
 */
const cardFlow = 'min-w-0 bg-white rounded-xl border border-gray-100 shadow-sm p-4 sm:p-5 print:shadow-none print:border-gray-300';
/** Kept on one printed page; a long list uses cardFlow and breaks between its rows instead. */
const card = `${cardFlow} print:break-inside-avoid`;
const h = 'text-[15px] font-semibold text-gray-900';
const sub = 'text-xs text-gray-600';
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const share = (a: number, b: number) => (b ? Math.min(1, a / b) : 0);
type Open = (id: string, page?: string) => void;
/** Ranked lists: by the 12-month total or by the chosen month. */
type Rank = 'year' | 'month';

/**
 * Admin home: every company that uses First Aid on one page, for EA SHE and management.
 * Counts only — no person is named. Use is the chosen month next to the month before (never a percentage: the
 * numbers are small, 3 → 16 would read as +433%); stock, expiry and set-up are always today's.
 */
export default function OverviewPage() {
  const { isAdmin, setCompany } = useFa();
  const router = useRouter();
  // The last answer is shown at once while a fresh one loads (counts only, nothing personal is kept in the browser).
  const [cached] = useState(readCache);
  const [data, setData] = useState<FaOverview | null>(cached?.data || null);
  const [stamp, setStamp] = useState<number | null>(cached?.at || null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const next = await getJson<FaOverview>('/api/first-aid/overview'); const at = Date.now();
      setData(next); setStamp(at);
      try { window.sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at, data: next })); } catch { /* private mode or full */ }
    } catch (e) { setError(errMsg(e, 'โหลดภาพรวมไม่สำเร็จ')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { if (isAdmin) void load(); }, [isAdmin, load]);
  const open: Open = (id, page = '/first-aid/report') => { setCompany(id); router.push(page); };

  if (!isAdmin) return <p className="text-sm text-gray-500">หน้านี้สำหรับผู้ดูแลระบบ</p>;
  if (error && !data) return <div className={card}><p className="text-sm" style={{ color: VIZ.accent }}>{error}</p><button type="button" className="mt-2 text-sm underline" onClick={() => void load()}>ลองใหม่</button></div>;
  if (!data) return <Spinner />;
  return <Overview data={data} loading={loading} stamp={stamp} error={error} reload={() => void load()} open={open} />;
}

const CACHE_KEY = 'fa.overview.v3';
function readCache(): { at: number; data: FaOverview } | null {
  if (typeof window === 'undefined') return null;
  try {
    const c = JSON.parse(window.sessionStorage.getItem(CACHE_KEY) || 'null') as { at: number; data: FaOverview } | null;
    return c && Array.isArray(c.data?.companies) && c.data.months?.length === 12 ? c : null;
  } catch { return null; }
}
const clock = (at: number) => new Date(at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' });

type Stage = { key: 'active' | 'quiet' | 'ready' | 'setup'; label: string; color: string };
/** Where a company stands: no stock yet → stocked but nothing dispensed → dispensing. */
function stageOf(c: FaOverviewCompany, tickets: number, past = ''): Stage {
  if (tickets > 0) return { key: 'active', label: past ? `มีการจ่ายใน ${past}` : 'ใช้งานอยู่', color: VIZ.positive };
  if (c.lastIssue) return { key: 'quiet', label: past ? `ไม่มีการจ่ายใน ${past}` : 'ไม่มีการจ่ายเดือนนี้', color: VIZ.secondary };
  if (c.stocked > 0) return { key: 'ready', label: 'มีสต๊อก ยังไม่เคยจ่าย', color: VIZ.primary };
  return { key: 'setup', label: 'ยังไม่รับยาเข้า', color: VIZ.lightText };
}

function Overview({ data, loading, stamp, error, reload, open }: { data: FaOverview; loading: boolean; stamp: number | null; error: string; reload: () => void; open: Open }) {
  const { companies, months } = data;
  const [at, setAt] = useState(months.length - 1);
  const [rank, setRank] = useState<Rank>('year');
  const month = months[at]; const isCurrent = at === months.length - 1; const hasBefore = at > 0;
  const group = useMemo(() => months.map((mo, i) => ({
    month: mo, tickets: sum(companies.map(c => c.months[i]?.tickets || 0)), identified: sum(companies.map(c => c.months[i]?.identified || 0)),
    imported: sum(companies.map(c => c.months[i]?.imported || 0)), monthOnly: sum(companies.map(c => c.months[i]?.monthOnly || 0)),
    ticketsToDay: sum(companies.map(c => c.months[i]?.ticketsToDay || 0)), peopleToDay: sum(companies.map(c => c.months[i]?.peopleToDay || 0)), selfService: sum(companies.map(c => c.months[i]?.selfService || 0)), people: sum(companies.map(c => c.months[i]?.people || 0)),
  })), [companies, months]);
  const now = group[at]; const before = hasBefore ? group[at - 1] : null;
  const activeCount = companies.filter(c => (c.months[at]?.tickets || 0) > 0).length;
  const health = useMemo(() => {
    const map = new Map<string, { label: string; count: number; inMonth: number }>();
    for (const c of companies) for (const x of c.health) { const v = map.get(x.group) || { label: x.label, count: 0, inMonth: 0 }; v.count += x.count; v.inMonth += x.byMonth[at] || 0; map.set(x.group, v); }
    return [...map.values()].sort((a, b) => (rank === 'month' ? b.inMonth - a.inMonth : 0) || b.count - a.count);
  }, [companies, at, rank]);
  const meds = useMemo(() => {
    const map = new Map<string, { name: string; lines: number; inMonth: number; companies: Set<string> }>();
    for (const c of companies) for (const x of c.meds) { const key = x.name.trim().toLocaleLowerCase(); const v = map.get(key) || { name: x.name, lines: 0, inMonth: 0, companies: new Set<string>() }; v.lines += x.lines; v.inMonth += x.byMonth[at] || 0; v.companies.add(c.short); map.set(key, v); }
    return [...map.values()].sort((a, b) => (rank === 'month' ? b.inMonth - a.inMonth : 0) || b.lines - a.lines).slice(0, 8);
  }, [companies, at, rank]);
  const refill = companies.flatMap(c => c.refill.map(r => ({ ...r, company: c }))).sort((a, b) => Number(b.out) - Number(a.out) || (a.balance - a.min) - (b.balance - b.min));
  const points = sum(companies.map(c => c.points)); const counted = sum(companies.map(c => c.countedThisMonth));
  const items = sum(companies.map(c => c.items)); const withMin = sum(companies.map(c => c.withMin));
  const out = sum(companies.map(c => c.out)); const toRefill = sum(companies.map(c => c.low + c.out));
  const expired = sum(companies.map(c => c.expiredLots)); const near = sum(companies.map(c => c.nearLots));
  const noMin = companies.filter(c => c.stocked > 0 && c.withMin === 0);
  const short = thaiPeriod(month); const monthLabel = `${thaiPeriod(month, true)}${isCurrent ? ` (ถึงวันที่ ${Number(data.asOf.slice(8, 10))})` : ''}`;
  const today = thaiPeriod(months[months.length - 1]);
  // An unfinished month is compared with the same days of the month before, not with that whole month.
  const dayN = Number(data.asOf.slice(8, 10)); const prevShort = hasBefore ? thaiPeriod(months[at - 1]).split(' ')[0] : '';
  const like = isCurrent && !!before && before.monthOnly === 0;
  const versus = (same: number, whole: number) => (!before ? undefined : like ? <>1–{dayN} {prevShort} <b className="text-gray-700">{fmtInt(same)}</b> · ทั้งเดือน {fmtInt(whole)}</> : <>เดือนก่อน <b className="text-gray-700">{fmtInt(whole)}</b></>);
  const glass = 'inline-flex items-center gap-1.5 rounded-lg border border-white/30 bg-white/10 px-3 py-1.5 text-sm font-medium text-white hover:bg-white/20 disabled:opacity-50';

  return (
    <div className="space-y-4 print:space-y-3" style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}>
      {/* Printed as a landscape report on white paper; the rules live only while this page is open. */}
      <style>{'@media print { @page { size: A4 landscape; margin: 8mm; } html, body, .min-h-screen { background: #fff !important; } main { max-width: none !important; padding: 0 !important; } }'}</style>

      {/* Header band with the headline numbers resting on its lower edge */}
      <div>
        <section className="rounded-2xl px-4 pt-5 pb-16 sm:px-6 sm:pt-6 sm:pb-20 text-white print:pb-14" style={{ background: `linear-gradient(120deg, ${FA_GREEN} 0%, #2F7A5A 100%)` }}>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15 sm:h-12 sm:w-12"><HeartPulse size={26} /></span>
              <div className="min-w-0">
                <h1 className="text-xl font-semibold leading-tight sm:text-2xl">ภาพรวม First Aid ทุกบริษัท</h1>
                <p className="mt-0.5 text-xs text-white/80 sm:text-sm">{fmtInt(companies.length)} บริษัทที่มีจุดปฐมพยาบาล · สต๊อกและความพร้อม ณ {thaiDate(data.asOf)}{stamp ? ` ${clock(stamp)} น.` : ''} · ไม่มีชื่อบุคคลในหน้านี้{loading ? <span className="print:hidden"> · กำลังอัปเดต…</span> : null}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <div className="inline-flex items-center rounded-lg bg-white text-gray-900 shadow-sm">
                <button type="button" aria-label="เดือนก่อนหน้า" disabled={at === 0} onClick={() => setAt(i => Math.max(0, i - 1))} className="rounded-l-lg p-2 text-gray-600 hover:bg-gray-100 disabled:opacity-30"><ChevronLeft size={16} /></button>
                <b className="min-w-[112px] px-1 text-center text-sm">{thaiPeriod(month, true)}</b>
                <button type="button" aria-label="เดือนถัดไป" disabled={isCurrent} onClick={() => setAt(i => Math.min(months.length - 1, i + 1))} className="rounded-r-lg p-2 text-gray-600 hover:bg-gray-100 disabled:opacity-30"><ChevronRight size={16} /></button>
              </div>
              <button type="button" onClick={() => window.print()} className={glass}><Printer size={15} /><span className="hidden sm:inline">พิมพ์ / PDF</span></button>
              <button type="button" onClick={reload} disabled={loading} aria-label="รีเฟรช" className={glass}><RefreshCw size={15} className={loading ? 'animate-spin' : ''} /><span className="hidden sm:inline">รีเฟรช</span></button>
            </div>
            <div className="hidden text-sm font-medium text-white/90 print:block">การจ่ายยาของ{monthLabel}</div>
          </div>
        </section>
        <section className="-mt-12 grid grid-cols-2 gap-2 px-2 sm:-mt-14 sm:grid-cols-3 sm:gap-3 sm:px-4 xl:grid-cols-6 print:-mt-10 print:grid-cols-6 print:gap-2 print:px-3">
          <Kpi icon={Users} tag={short} label="ผู้รับยา" value={now.people} compare={versus(before?.peopleToDay || 0, before?.people || 0)} unit={now.tickets > now.identified ? `คน · ไม่ระบุตัว ${fmtInt(now.tickets - now.identified)} ใบ` : 'คน (ไม่นับซ้ำ)'} color={VIZ.primary} />
          <Kpi icon={ClipboardList} tag={short} label="ใบจ่ายยา" value={now.tickets} compare={versus(before?.ticketsToDay || 0, before?.tickets || 0)} unit={now.selfService ? `หยิบเองผ่าน QR ${fmtInt(now.selfService)} ใบ` : 'ใบ'} color={VIZ.primary} />
          <Kpi icon={Building2} tag={short} label="บริษัทที่มีการจ่ายยา" value={activeCount} of={companies.length} unit="บริษัท" color={FA_GREEN} meter={share(activeCount, companies.length)} />
          <Kpi icon={PackageOpen} tag="วันนี้" label="ยาที่ต้องเติม" value={toRefill} unit={out ? `หมดแล้ว ${fmtInt(out)} รายการ` : `ตั้งขั้นต่ำแล้ว ${fmtInt(withMin)} จาก ${fmtInt(items)}`} color={VIZ.secondary} alert={out > 0} alertColor={VIZ.accent} />
          <Kpi icon={CalendarX2} tag="วันนี้" label="ล็อตหมดอายุค้างในตู้" value={expired} unit={`จะหมดใน 90 วัน ${fmtInt(near)} ล็อต`} color={VIZ.accent} alert={expired > 0} alertColor={VIZ.accent} />
          <Kpi icon={ClipboardCheck} tag={today} label="จุดที่ตรวจนับแล้ว" value={counted} of={points} unit="จุด" color={counted >= points && points > 0 ? VIZ.positive : VIZ.secondary} meter={share(counted, points)} />
        </section>
      </div>

      {error && <div className="rounded-xl border px-4 py-2.5 text-sm print:hidden" style={{ borderColor: `${VIZ.accent}66`, background: `${VIZ.accent}12`, color: '#B4353A' }}>อัปเดตข้อมูลไม่สำเร็จ ({error}) — ตัวเลขที่เห็นเป็นของรอบก่อน <button type="button" className="ml-1 underline" onClick={reload}>ลองใหม่</button></div>}
      {companies.length === 0 && <section className={card}><p className="text-sm text-gray-700">ยังไม่มีบริษัทที่ตั้งจุดปฐมพยาบาลในระบบ — เปิดบริษัทจากปุ่มมุมขวาบน แล้วเพิ่มจุดที่หน้า “ตั้งค่า”</p></section>}

      <Attention companies={companies} today={today} open={open} />

      {/* Screen: chart + complaints, month grid, companies, medicines + refill. Paper: page 2 = chart, complaints, month grid, medicines; page 3 = companies, refill. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-10 print:grid-cols-10 print:gap-3">
        <section className={`${card} flex flex-col lg:col-span-6 print:order-1 print:col-span-6`}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className={h}>การจ่ายยา 12 เดือน</h2>
              <div className={`${sub} mt-1 flex flex-wrap items-center gap-x-4 gap-y-1`}>
                <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-3 rounded-sm" style={{ background: VIZ.primary }} />ใบจ่ายยา</span>
                {group.some(g => g.imported > 0) && <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-3 rounded-sm" style={{ background: `repeating-linear-gradient(135deg, ${VIZ.primary}77 0 2px, ${VIZ.primary}22 2px 4px)` }} />นำเข้าจาก Excel (ไม่ระบุตัวผู้รับยา)</span>}
                <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-full border-2 bg-white" style={{ borderColor: VIZ.secondary }} />ผู้รับยา (คน)</span>
              </div>
            </div>
            <div className="shrink-0 text-right"><div className="text-2xl font-semibold leading-none tabular-nums" style={{ color: VIZ.primary }}>{fmtInt(sum(group.map(g => g.tickets)))}</div><div className={sub}>ใบ ใน 12 เดือน</div></div>
          </div>
          <Trend rows={group} selected={at} onPick={setAt} partialDay={dayN} />
          <p className={`${sub} mt-1 print:hidden`}>แตะแท่งเพื่อดูตัวเลขของเดือนนั้นทั้งหน้า</p>
        </section>
        <section className={`${card} lg:col-span-4 print:order-2 print:col-span-4`}>
          <h2 className={h}>อาการที่พบบ่อย</h2>
          <p className={sub}>นับเป็นรายการเบิก · จากอาการที่ผู้เบิกเลือก หรืออนุมานจากยา</p>
          <Bars rows={health.slice(0, 8).map(x => ({ label: x.label, value: x.count, part: x.inMonth }))} partLabel={short.split(' ')[0]} rank={rank} onRank={setRank} empty="ยังไม่มีการจ่ายยา" />
        </section>

        <section className={`${card} lg:col-span-10 print:order-3 print:col-span-6`}>
          <h2 className={h}>ใบจ่ายยารายเดือน · แยกบริษัท</h2>
          <p className={`${sub} mb-2`}>สีเข้ม = จ่ายมาก · ช่องว่าง = ไม่มีการจ่ายยาในเดือนนั้น (อาจยังไม่เริ่มใช้ระบบ)</p>
          <ScrollEnd><Heatmap companies={companies} months={months} at={at} onPick={setAt} /></ScrollEnd>
        </section>

        <Companies className="lg:col-span-10 print:order-5 print:col-span-10" companies={companies} at={at} isCurrent={isCurrent} dayN={dayN} short={short} prevShort={prevShort} today={today} open={open} />

        <section className={`${card} lg:col-span-5 print:order-4 print:col-span-4`}>
          <h2 className={h}>ยาที่จ่ายมากที่สุด</h2>
          <p className={sub}>นับเป็นจำนวนครั้งที่จ่าย · รวมทุกบริษัท</p>
          <Bars rows={meds.map(x => ({ label: x.name, value: x.lines, part: x.inMonth, note: [...x.companies].slice(0, 3).join(', ') + (x.companies.size > 3 ? ` +${x.companies.size - 3}` : '') }))} partLabel={short.split(' ')[0]} rank={rank} onRank={setRank} empty="ยังไม่มีการจ่ายยา" />
        </section>
        <section className={`${card} flex flex-col lg:col-span-5 print:order-6 print:col-span-10`}>
          <h2 className={h}>ยาที่ต้องเติม · ทุกบริษัท</h2>
          <p className={sub}>คงเหลือ / ขั้นต่ำ · หมดแล้วขึ้นก่อน</p>
          {refill.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center print:flex-row print:justify-start print:gap-3 print:py-2 print:text-left">
              <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full print:h-8 print:w-8" style={{ background: `${VIZ.positive}1F` }}><CheckCircle2 size={26} style={{ color: VIZ.positive }} /></span>
              <p className="text-sm font-medium text-gray-900">ไม่มียาที่ต่ำกว่าขั้นต่ำ</p>
              {noMin.length > 0 && <p className="max-w-sm text-xs leading-relaxed text-gray-600 print:max-w-none">แต่ <b>{noMin.map(c => c.short).join(', ')}</b> ยังไม่ได้ตั้งขั้นต่ำให้ยาเลย จึงยังบอกไม่ได้ว่ายาของบริษัทเหล่านี้พอหรือไม่</p>}
            </div>) : (
            <ul className="mt-2 divide-y divide-gray-100 text-sm max-h-[22rem] overflow-y-auto print:max-h-none print:columns-3 print:gap-6 print:divide-y-0">{refill.slice(0, 30).map(r => (
              <li key={`${r.company.id}-${r.name}`} className="flex items-center justify-between gap-2 py-1.5 print:break-inside-avoid print:py-1">
                <span className="flex min-w-0 items-center gap-2"><button type="button" className="shrink-0 rounded-md border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-xs font-semibold text-gray-700 hover:bg-gray-100" onClick={() => open(r.company.id, '/first-aid')}>{r.company.short}</button><span className="truncate text-gray-800">{r.name}</span></span>
                <span className="shrink-0 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums" style={{ background: `${r.out ? VIZ.accent : VIZ.secondary}1A`, color: r.out ? '#B4353A' : '#9A5410' }}>{r.out ? 'หมด' : `${fmtInt(r.balance)} / ${fmtInt(r.min)}`}</span>
              </li>))}</ul>)}
          {refill.length > 30 && <p className="mt-1 text-xs text-gray-500">และอีก {fmtInt(refill.length - 30)} รายการ</p>}
        </section>
      </div>
    </div>
  );
}

function Kpi({ icon: Icon, tag, label, value, of, compare, unit, color, alert, alertColor, meter }: { icon: LucideIcon; tag: string; label: string; value: number; of?: number; compare?: ReactNode; unit: string; color: string; alert?: boolean; alertColor?: string; meter?: number }) {
  const tone = alert && alertColor ? alertColor : color;
  return (
    <div className="relative flex flex-col rounded-xl border bg-white px-3 py-3 shadow-sm sm:px-4 print:px-2.5 print:py-2 print:shadow-none" style={{ borderColor: alert ? `${tone}66` : '#F1F1F1', background: alert ? `linear-gradient(0deg, ${tone}0F, ${tone}0F), #fff` : '#fff' }}>
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-full print:h-7 print:w-7" style={{ background: `${tone}1F`, color: tone }}><Icon size={18} /></span>
        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">{tag}</span>
      </div>
      <div className="mt-2 text-xs text-gray-600 print:mt-1">{label}</div>
      <div className="flex flex-wrap items-baseline gap-x-1.5">
        <span className="text-3xl font-semibold leading-tight tabular-nums print:text-2xl" style={{ color: value || of !== undefined ? tone : VIZ.text }}>{fmtInt(value)}</span>
        {of !== undefined && <span className="text-sm tabular-nums text-gray-500">/ {fmtInt(of)}</span>}
      </div>
      {compare !== undefined && <div className="text-xs tabular-nums text-gray-500">{compare}</div>}
      <div className="text-xs text-gray-600">{unit}</div>
      {meter !== undefined && <span className="mt-auto block pt-2"><span className="block h-1.5 overflow-hidden rounded-full bg-gray-100"><span className="block h-full rounded-full" style={{ width: `${Math.round(meter * 100)}%`, background: tone }} /></span></span>}
    </div>
  );
}

/** What someone has to do something about today, worst first; each chip opens that company. */
function Attention({ companies, today, open }: { companies: FaOverviewCompany[]; today: string; open: Open }) {
  type Level = 'urgent' | 'todo' | 'setup';
  type Row = { key: string; level: Level; label: string; hint: string; page: string; chips: { c: FaOverviewCompany; text: string }[] };
  const LEVEL: Record<Level, { label: string; color: string; text: string }> = {
    urgent: { label: 'เร่งด่วน', color: VIZ.accent, text: '#B4353A' }, todo: { label: 'ควรทำ', color: VIZ.secondary, text: '#9A5410' }, setup: { label: 'ตั้งค่าให้ครบ', color: VIZ.primary, text: '#3B6088' },
  };
  const pick = (value: (c: FaOverviewCompany) => number, text: (n: number, c: FaOverviewCompany) => string) => companies.map(c => ({ c, n: value(c) })).filter(x => x.n > 0).sort((a, b) => b.n - a.n || a.c.short.localeCompare(b.c.short)).map(x => ({ c: x.c, text: text(x.n, x.c) }));
  const rows: Row[] = ([
    { key: 'expired', level: 'urgent', label: 'ยาหมดอายุค้างในตู้', hint: 'นำออกและตัดทิ้งในระบบ', page: '/first-aid/count', chips: pick(c => c.expiredLots, n => `${fmtInt(n)} ล็อต`) },
    { key: 'opened', level: 'urgent', label: 'ขวดที่เปิดใช้เกินกำหนด', hint: 'เปลี่ยนขวดใหม่', page: '/first-aid', chips: pick(c => c.openedExpired, n => `${fmtInt(n)} รายการ`) },
    { key: 'out', level: 'urgent', label: 'ยาหมด', hint: 'สั่งและรับเข้า', page: '/first-aid', chips: pick(c => c.out, n => `${fmtInt(n)} รายการ`) },
    { key: 'low', level: 'todo', label: 'ยาต่ำกว่าขั้นต่ำ', hint: 'เติมให้ถึงขั้นต่ำ', page: '/first-aid', chips: pick(c => c.low, n => `${fmtInt(n)} รายการ`) },
    { key: 'reports', level: 'todo', label: 'ปัญหาที่ผู้ใช้แจ้ง ยังไม่ปิด', hint: 'ตรวจและปิดเรื่อง', page: '/first-aid', chips: pick(c => c.openReports, n => `${fmtInt(n)} เรื่อง`) },
    { key: 'near', level: 'todo', label: 'ยาจะหมดอายุใน 90 วัน', hint: 'ใช้ก่อนหรือเตรียมสั่งทดแทน', page: '/first-aid/report', chips: pick(c => c.nearLots, n => `${fmtInt(n)} ล็อต`) },
    { key: 'pending', level: 'todo', label: 'ล็อตที่ยังไม่ใส่วันหมดอายุ', hint: 'จ่ายไม่ได้จนกว่าจะใส่วันหมดอายุ', page: '/first-aid', chips: pick(c => c.pendingLots, n => `${fmtInt(n)} ล็อต`) },
    { key: 'count', level: 'todo', label: `ยังไม่ตรวจนับ ${today}`, hint: 'ตรวจนับเดือนละครั้ง', page: '/first-aid/count', chips: pick(c => (c.stocked > 0 ? c.points - c.countedThisMonth : 0), n => `${fmtInt(n)} จุด`) },
    { key: 'min', level: 'setup', label: 'ยังไม่ตั้งขั้นต่ำ', hint: 'ระบบจึงเตือนยาใกล้หมดไม่ได้', page: '/first-aid', chips: pick(c => (c.stocked > 0 && c.withMin === 0 ? c.items : 0), n => `0 / ${fmtInt(n)} รายการ`) },
    { key: 'setup', level: 'setup', label: 'มีรายการยาแล้ว แต่ยังไม่รับยาเข้า', hint: 'ยังไม่เริ่มใช้งานจริง', page: '/first-aid/count', chips: pick(c => (c.stocked === 0 ? c.items || 1 : 0), (n, c) => (c.items ? `${fmtInt(c.items)} รายการ` : 'ยังไม่มีรายการ')) },
  ] as Row[]).filter(r => r.chips.length > 0);
  const count = (level: Level) => rows.filter(r => r.level === level).length;
  return (
    <section className={cardFlow}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={`${h} inline-flex items-center gap-2`}><span className="inline-flex h-7 w-7 items-center justify-center rounded-full" style={{ background: `${rows.length ? VIZ.secondary : VIZ.positive}1F` }}><AlertTriangle size={15} style={{ color: rows.length ? VIZ.secondary : VIZ.positive }} /></span>เรื่องที่ต้องติดตาม</h2>
        <div className="flex flex-wrap gap-1.5">{(Object.keys(LEVEL) as Level[]).filter(l => count(l) > 0).map(l => <span key={l} className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium" style={{ background: `${LEVEL[l].color}1A`, color: LEVEL[l].text }}><i className="h-1.5 w-1.5 rounded-full" style={{ background: LEVEL[l].color }} />{LEVEL[l].label} {fmtInt(count(l))}</span>)}</div>
      </div>
      {rows.length === 0 ? <p className="mt-3 inline-flex items-center gap-1.5 text-sm text-gray-700"><CheckCircle2 size={16} style={{ color: VIZ.positive }} />ไม่มีเรื่องค้าง</p> : (
        <ul className="mt-3 space-y-1.5">{rows.map(r => { const lv = LEVEL[r.level]; return (
          <li key={r.key} className="grid gap-x-4 gap-y-1.5 rounded-lg py-2 pl-3 pr-2 sm:grid-cols-[minmax(0,300px)_minmax(0,1fr)] sm:items-center print:break-inside-avoid print:py-1.5" style={{ borderLeft: `4px solid ${lv.color}`, background: r.level === 'urgent' ? `${lv.color}0D` : '#FAFAFA' }}>
            <div><div className="text-sm font-medium text-gray-900">{r.label} <span className="font-normal tabular-nums text-gray-500">· {fmtInt(r.chips.length)} บริษัท</span></div><div className="text-xs text-gray-600">{r.hint}</div></div>
            <div className="flex flex-wrap gap-1.5">{r.chips.map(x => (
              <button key={x.c.id} type="button" title={`${x.c.name} — เปิดเพื่อจัดการ`} onClick={() => open(x.c.id, r.page)} className="inline-flex items-center gap-1.5 rounded-full border bg-white px-2.5 py-1 text-xs shadow-sm hover:bg-gray-50" style={{ borderColor: `${lv.color}55` }}>
                <b className="text-gray-900">{x.c.short}</b><span className="tabular-nums" style={{ color: lv.text }}>{x.text}</span>
              </button>))}</div>
          </li>); })}</ul>)}
    </section>
  );
}

/** Bars for tickets, dots for people, one axis: both count the same visits. Click a bar to choose the month. */
function Trend({ rows, selected, onPick, partialDay }: { rows: { month: string; tickets: number; identified: number; imported: number; people: number }[]; selected: number; onPick: (i: number) => void; partialDay: number }) {
  const W = 640, H = 300, L = 32, R = 8, T = 22, B = 36;
  const max = Math.max(4, ...rows.map(r => Math.max(r.tickets, r.people)));
  const step = Math.ceil(max / 4); const top = step * 4;
  const slot = (W - L - R) / rows.length; const x = (i: number) => L + slot * (i + 0.5); const bw = slot * 0.62;
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const [hover, setHover] = useState<number | null>(null);
  return (
    <ScrollEnd className="mt-2 min-w-0 flex-1">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[540px] print:max-h-[215px]" role="img" aria-label="กราฟใบจ่ายยาและผู้รับยา 12 เดือน">
        <defs><pattern id="fa-imported" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill={`${VIZ.primary}22`} /><rect width="2" height="5" fill={`${VIZ.primary}77`} /></pattern></defs>
        {[0, 1, 2, 3, 4].map(k => <g key={k}><line x1={L} x2={W - R} y1={y(k * step)} y2={y(k * step)} stroke={k ? VIZ.grid : VIZ.neutral} /><text x={L - 6} y={y(k * step) + 4} textAnchor="end" fontSize="11" fill={VIZ.lightText}>{k * step}</text></g>)}
        {rows.map((r, i) => { const imported = r.tickets > 0 && r.imported >= r.tickets; const on = i === selected; return (
          <g key={r.month} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => onPick(i)} style={{ cursor: 'pointer' }}>
            <rect x={x(i) - slot / 2 + 2} y={T - 18} width={slot - 4} height={H - T - B + 50} fill={on ? `${VIZ.primary}14` : hover === i ? '#F3F4F6' : 'transparent'} rx="6" />
            <rect x={x(i) - bw / 2} y={y(r.tickets)} width={bw} height={Math.max(0, y(0) - y(r.tickets))} rx="3" fill={imported ? 'url(#fa-imported)' : on ? VIZ.primary : `${VIZ.primary}99`} />
            {r.tickets > 0 && <text x={x(i)} y={y(r.tickets) - 6} textAnchor="middle" fontSize="11" fontWeight="600" fill={VIZ.text}>{r.tickets}</text>}
            <text x={x(i)} y={H - B + 17} textAnchor="middle" fontSize="11" fontWeight={on ? 700 : 400} fill={on ? VIZ.primary : VIZ.lightText}>{thaiPeriod(r.month).split(' ')[0]}</text>
            {i === rows.length - 1 ? <text x={x(i)} y={H - B + 30} textAnchor="middle" fontSize="9.5" fill={VIZ.lightText}>ถึงวันที่ {partialDay}</text>
              : (i === 0 || r.month.endsWith('-01')) && <text x={x(i)} y={H - B + 30} textAnchor="middle" fontSize="9.5" fill={VIZ.lightText}>{r.month.slice(0, 4)}</text>}
          </g>); })}
        {/* People only where tickets name someone: a line through zeros would read as nobody being treated. */}
        {rows.map((r, i) => { const n = rows[i + 1]; return r.identified && n?.identified ? <line key={r.month} x1={x(i)} y1={y(r.people)} x2={x(i + 1)} y2={y(n.people)} stroke={VIZ.secondary} strokeWidth="2" pointerEvents="none" /> : null; })}
        {rows.map((r, i) => r.identified ? <circle key={r.month} cx={x(i)} cy={y(r.people)} r="4" fill="#fff" stroke={VIZ.secondary} strokeWidth="2" pointerEvents="none" /> : null)}
        {hover !== null && (() => { const r = rows[hover]; const bx = Math.min(Math.max(x(hover) - 66, L), W - R - 132); return (
          <g pointerEvents="none"><rect x={bx} y={2} width="132" height="42" rx="6" fill="#fff" stroke={VIZ.neutral} /><text x={bx + 9} y={19} fontSize="11.5" fontWeight="600" fill={VIZ.text}>{thaiPeriod(r.month)}</text><text x={bx + 9} y={35} fontSize="11.5" fill={VIZ.lightText}>{fmtInt(r.tickets)} ใบ · {r.identified ? `${fmtInt(r.people)} คน` : 'ไม่ระบุคน'}</text></g>); })()}
      </svg>
    </ScrollEnd>
  );
}

/** Wide content on a narrow screen scrolls sideways and starts at its right edge, where the latest month is. */
function ScrollEnd({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = ref.current; if (el) el.scrollLeft = el.scrollWidth; }, []);
  return <div ref={ref} className={`overflow-x-auto print:overflow-visible ${className}`}>{children}</div>;
}

/**
 * The chosen month is the dark part of the bar and has its own column of numbers, so "how much of this was this
 * month" is read off the bar. A column heading ranks the list by that column.
 */
function Bars({ rows, partLabel, rank, onRank, empty }: { rows: { label: string; value: number; part: number; note?: string }[]; partLabel: string; rank: Rank; onRank: (rank: Rank) => void; empty: string }) {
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
        <li key={r.label} className={`${cols} text-sm ${index >= 5 ? 'print:hidden' : ''}`}>
          <span className="min-w-0"><span className="flex items-baseline gap-2"><span className="truncate text-gray-800">{r.label}</span>{r.note && <span className="shrink-0 text-xs text-gray-500">{r.note}</span>}</span>
            <span className="mt-1 block h-2.5 rounded-full bg-gray-100"><span className="flex h-full overflow-hidden rounded-full" style={{ width: `${total}%`, background: `${VIZ.primary}55` }}>{r.part > 0 && <span className="h-full" style={{ width: `${part}%`, minWidth: 4, background: VIZ.primary }} />}</span></span></span>
          <b className="text-right tabular-nums" style={{ color: r.part ? VIZ.primary : VIZ.muted, fontWeight: r.part ? 700 : 400 }}>{r.part ? fmtInt(r.part) : '–'}</b>
          <span className="text-right font-semibold tabular-nums text-gray-900">{fmtInt(r.value)}</span>
        </li>); })}</ul>
    </div>
  );
}

type SortKey = 'use' | 'care' | 'name';
/** One card per company: what it dispensed in the chosen month, how far its set-up has come, and what is waiting. */
function Companies({ className, companies, at, isCurrent, dayN, short, prevShort, today, open }: { className: string; companies: FaOverviewCompany[]; at: number; isCurrent: boolean; dayN: number; short: string; prevShort: string; today: string; open: Open }) {
  const [sort, setSort] = useState<SortKey>('use');
  const rank = { active: 3, quiet: 2, ready: 1, setup: 0 };
  const care = (c: FaOverviewCompany) => (c.expiredLots + c.openedExpired + c.out) * 1000 + (c.low + c.openReports + c.nearLots + c.pendingLots);
  const rows = [...companies].sort((a, b) => {
    const ta = a.months[at]?.tickets || 0, tb = b.months[at]?.tickets || 0;
    if (sort === 'name') return a.short.localeCompare(b.short);
    if (sort === 'care') return care(b) - care(a) || a.short.localeCompare(b.short);
    return rank[stageOf(b, tb).key] - rank[stageOf(a, ta).key] || tb - ta || share(b.stocked, b.items) - share(a.stocked, a.items) || a.short.localeCompare(b.short);
  });
  const pill = (key: SortKey, label: string) => <button key={key} type="button" aria-pressed={sort === key} onClick={() => setSort(key)} className={`rounded-full px-3 py-1 text-xs font-medium ${sort === key ? 'text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`} style={sort === key ? { background: FA_GREEN } : undefined}>{label}</button>;
  return (
    <section className={`min-w-0 print:break-before-page ${className}`}>
      <div className="mb-2 flex flex-wrap items-end justify-between gap-2 px-1">
        <div><h2 className={h}>รายบริษัท</h2><p className={sub}>การจ่ายยาของ {short} · ความพร้อมและเรื่องค้าง ณ วันนี้ · ตรวจนับ = จุดที่ตรวจนับแล้วใน {today}<span className="print:hidden"> · แตะชื่อบริษัทเพื่อเปิด</span></p></div>
        <div className="flex items-center gap-1.5 print:hidden"><span className="text-xs text-gray-500">เรียงตาม</span>{pill('use', 'การจ่ายยา')}{pill('care', 'เรื่องค้าง')}{pill('name', 'ชื่อ')}</div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 print:grid-cols-4 print:gap-2">
        {rows.map(c => <CompanyCard key={c.id} c={c} at={at} past={isCurrent ? '' : short.split(' ')[0]} dayN={dayN} prevShort={prevShort} open={open} />)}
      </div>
    </section>
  );
}

function CompanyCard({ c, at, past, dayN, prevShort, open }: { c: FaOverviewCompany; at: number; past: string; dayN: number; prevShort: string; open: Open }) {
  const m = c.months[at]; const p = at > 0 ? c.months[at - 1] : null; const tickets = m?.tickets || 0;
  const st = stageOf(c, tickets, past);
  // Same days of the month before while the month is still running; the whole month otherwise.
  const like = !past && !!p && p.monthOnly === 0;
  const steps = [
    { label: 'รายการยา', value: fmtInt(c.items), ratio: c.items ? 1 : 0 },
    { label: 'รับยาเข้า', value: `${fmtInt(c.stocked)}/${fmtInt(c.items)}`, ratio: share(c.stocked, c.items) },
    { label: 'ตั้งขั้นต่ำ', value: `${fmtInt(c.withMin)}/${fmtInt(c.items)}`, ratio: share(c.withMin, c.items) },
    { label: 'ตรวจนับ', value: `${fmtInt(c.countedThisMonth)}/${fmtInt(c.points)}`, ratio: share(c.countedThisMonth, c.points) },
  ];
  const flags = [
    c.expiredLots && { text: `หมดอายุค้าง ${fmtInt(c.expiredLots)}`, color: VIZ.accent, fg: '#B4353A' },
    c.openedExpired && { text: `ขวดเปิดเกินกำหนด ${fmtInt(c.openedExpired)}`, color: VIZ.accent, fg: '#B4353A' },
    c.out && { text: `ยาหมด ${fmtInt(c.out)}`, color: VIZ.accent, fg: '#B4353A' },
    c.low && { text: `ต้องเติม ${fmtInt(c.low)}`, color: VIZ.secondary, fg: '#9A5410' },
    c.openReports && { text: `ปัญหาที่แจ้ง ${fmtInt(c.openReports)}`, color: VIZ.secondary, fg: '#9A5410' },
    c.nearLots && { text: `ใกล้หมดอายุ ${fmtInt(c.nearLots)}`, color: VIZ.secondary, fg: '#9A5410' },
    c.pendingLots && { text: `รอวันหมดอายุ ${fmtInt(c.pendingLots)}`, color: VIZ.secondary, fg: '#9A5410' },
  ].filter((f): f is { text: string; color: string; fg: string } => !!f);
  const urgent = c.expiredLots + c.openedExpired + c.out > 0;
  return (
    <article className="flex flex-col rounded-xl border bg-white p-4 shadow-sm print:break-inside-avoid print:p-2.5 print:shadow-none" style={{ borderColor: urgent ? `${VIZ.accent}55` : '#F1F1F1', borderTop: `3px solid ${st.color}` }}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <button type="button" onClick={() => open(c.id, '/first-aid')} className="group inline-flex items-center gap-1 text-base font-semibold text-gray-900 hover:underline">{c.short}<ArrowUpRight size={14} className="text-gray-400 group-hover:text-gray-700 print:hidden" /></button>
          <div className="truncate text-xs text-gray-500" title={c.name}>{c.name}</div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ background: `${st.color}1F`, color: st.key === 'active' ? '#3C7A34' : st.key === 'quiet' ? '#9A5410' : st.key === 'ready' ? '#3B6088' : VIZ.lightText }}><i className="h-1.5 w-1.5 rounded-full" style={{ background: st.color }} />{st.label}</span>
      </div>

      <div className="mt-3 flex items-baseline gap-1.5 print:mt-2">
        <span className="text-3xl font-semibold leading-none tabular-nums print:text-2xl" style={{ color: tickets ? VIZ.primary : VIZ.muted }}>{fmtInt(tickets)}</span>
        <span className="text-xs text-gray-600">ใบจ่ายยา{m && tickets > 0 && m.identified > 0 ? ` · ${fmtInt(m.people)} คน` : ''}</span>
        {p && <span className="ml-auto whitespace-nowrap text-xs tabular-nums text-gray-500" title={like ? `ทั้งเดือน ${prevShort} ${fmtInt(p.tickets)} ใบ` : undefined}>{like ? `1–${dayN} ${prevShort} ${fmtInt(p.ticketsToDay)}` : `เดือนก่อน ${fmtInt(p.tickets)}`}</span>}
      </div>
      <div className="mt-1 text-xs text-gray-500">{m?.selfService ? `หยิบเองผ่าน QR ${fmtInt(m.selfService)} ใบ · ` : ''}{c.lastIssue ? `จ่ายล่าสุด ${thaiDate(c.lastIssue)}` : 'ยังไม่เคยจ่ายยา'}</div>

      <ol className="mt-3 grid grid-cols-4 border-t border-gray-100 pt-3 print:mt-2 print:pt-2" aria-label="ความพร้อม">
        {steps.map((s, i) => { const done = s.ratio >= 0.8; const some = s.ratio > 0; const lineOn = i > 0 && steps[i - 1].ratio >= 0.8 && some; return (
          <li key={s.label} className="relative flex flex-col items-center text-center">
            {i > 0 && <span className="absolute right-1/2 top-[10px] h-0.5 w-full" style={{ background: lineOn ? VIZ.positive : '#E5E7EB' }} />}
            <span className="relative z-10 inline-flex h-[22px] w-[22px] items-center justify-center rounded-full" style={{ background: done ? VIZ.positive : some ? `conic-gradient(${VIZ.primary} ${Math.max(40, Math.round(s.ratio * 360))}deg, #E5E7EB 0)` : '#fff', border: done || some ? 'none' : '2px solid #D4D4D4' }}>
              {done ? <Check size={13} color="#fff" strokeWidth={3} /> : some ? <span className="h-3 w-3 rounded-full bg-white" /> : null}
            </span>
            <span className="mt-1 text-[11px] leading-tight text-gray-600">{s.label}</span>
            <span className="text-[11px] font-semibold tabular-nums" style={{ color: done ? '#3C7A34' : some ? VIZ.text : c.items > 0 && (i < 3 ? steps[i - 1]?.ratio > 0 : c.stocked > 0) ? '#9A5410' : VIZ.lightText }}>{s.value}</span>
          </li>); })}
      </ol>

      <div className="mt-3 flex flex-1 flex-wrap content-end items-end gap-1 print:mt-2">
        {flags.length === 0 ? <span className="inline-flex items-center gap-1 text-xs" style={{ color: c.stocked ? '#3C7A34' : VIZ.lightText }}>{c.stocked ? <><CheckCircle2 size={13} />ไม่มีเรื่องค้างในสต๊อก</> : 'ยังไม่มีสต๊อกให้ตรวจ'}</span>
          : flags.map(f => <span key={f.text} className="rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums" style={{ background: `${f.color}1A`, color: f.fg }}>{f.text}</span>)}
        <button type="button" onClick={() => open(c.id)} className="ml-auto text-xs font-medium hover:underline print:hidden" style={{ color: VIZ.primary }}>รายงาน ›</button>
      </div>
    </article>
  );
}

function Heatmap({ companies, months, at, onPick }: { companies: FaOverviewCompany[]; months: string[]; at: number; onPick: (i: number) => void }) {
  const max = Math.max(1, ...companies.flatMap(c => c.months.map(m => m.tickets)));
  const rows = [...companies].sort((a, b) => sum(b.months.map(m => m.tickets)) - sum(a.months.map(m => m.tickets)) || a.short.localeCompare(b.short));
  return (
    <table className="w-full min-w-[620px] table-fixed text-xs border-separate print:min-w-0" style={{ borderSpacing: 3 }}>
      <colgroup><col style={{ width: 78 }} />{months.map(m => <col key={m} />)}<col style={{ width: 46 }} /></colgroup>
      <thead><tr><th />{months.map((m, i) => <th key={m} className="px-1 whitespace-nowrap" style={{ fontWeight: i === at ? 700 : 400, color: i === at ? VIZ.primary : VIZ.lightText }}><button type="button" onClick={() => onPick(i)}>{thaiPeriod(m).split(' ')[0]}</button></th>)}<th className="pl-2 text-right font-medium text-gray-600">รวม</th></tr></thead>
      <tbody>{rows.map(c => (
        <tr key={c.id}><td className="truncate whitespace-nowrap pr-2 font-medium text-gray-700">{c.short}</td>
          {months.map((month, i) => { const v = c.months[i]?.tickets || 0; const a = v ? 0.16 + 0.84 * (v / max) : 0; return (
            <td key={month} title={`${c.short} · ${thaiPeriod(month)} · ${fmtInt(v)} ใบ`} className="h-7 rounded text-center tabular-nums print:h-5" style={{ background: v ? `rgba(78,121,167,${a.toFixed(2)})` : '#F6F7F8', color: a > 0.55 ? '#fff' : VIZ.text, boxShadow: i === at ? `inset 0 0 0 1.5px ${VIZ.primary}66` : undefined }}>{v || ''}</td>); })}
          <td className="pl-2 text-right font-semibold tabular-nums">{fmtInt(sum(c.months.map(m => m.tickets)))}</td>
        </tr>))}</tbody>
    </table>
  );
}
