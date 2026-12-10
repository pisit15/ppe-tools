'use client';
export const dynamic = 'force-dynamic';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, ChevronLeft, ChevronRight, Printer, RefreshCw } from 'lucide-react';
import type { FaOverview, FaOverviewCompany } from '@/lib/first-aid/types';
import { FA_GREEN, Spinner, VIZ, errMsg, fmtInt, getJson, thaiDate, thaiPeriod, useFa } from '../../_components/fa';

const card = 'bg-white rounded-xl border border-gray-100 shadow-sm p-4 sm:p-5 print:break-inside-avoid print:shadow-none print:border-gray-300';
const h = 'text-sm font-semibold text-gray-900';
const sub = 'text-xs text-gray-600';
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
type Open = (id: string, page?: string) => void;

/**
 * Admin home: every company that uses First Aid on one page, for EA SHE and management.
 * Counts only — no person is named. Use is the chosen month next to the month before (never a percentage: the
 * numbers are small, 3 → 16 would read as +433%); stock, expiry and set-up are always today's.
 */
export default function OverviewPage() {
  const { isAdmin, setCompany } = useFa();
  const router = useRouter();
  const [data, setData] = useState<FaOverview | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setData(await getJson<FaOverview>('/api/first-aid/overview')); } catch (e) { setError(errMsg(e, 'โหลดภาพรวมไม่สำเร็จ')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { if (isAdmin) void load(); }, [isAdmin, load]);
  const open: Open = (id, page = '/first-aid/report') => { setCompany(id); router.push(page); };

  if (!isAdmin) return <p className="text-sm text-gray-500">หน้านี้สำหรับผู้ดูแลระบบ</p>;
  if (error && !data) return <div className={card}><p className="text-sm" style={{ color: VIZ.accent }}>{error}</p><button type="button" className="mt-2 text-sm underline" onClick={() => void load()}>ลองใหม่</button></div>;
  if (!data) return <Spinner />;
  return <Overview data={data} loading={loading} reload={() => void load()} open={open} />;
}

type Stage = { key: 'active' | 'quiet' | 'ready' | 'setup'; label: string; color: string };
/** Where a company stands: no stock yet → stocked but nothing dispensed → dispensing. */
function stageOf(c: FaOverviewCompany, tickets: number): Stage {
  if (tickets > 0) return { key: 'active', label: 'ใช้งานอยู่', color: VIZ.positive };
  if (c.lastIssue) return { key: 'quiet', label: 'ไม่มีการจ่ายเดือนนี้', color: VIZ.secondary };
  if (c.stocked > 0) return { key: 'ready', label: 'มีสต๊อก ยังไม่เคยจ่าย', color: VIZ.primary };
  return { key: 'setup', label: 'ยังไม่รับยาเข้า', color: VIZ.lightText };
}

function Overview({ data, loading, reload, open }: { data: FaOverview; loading: boolean; reload: () => void; open: Open }) {
  const { companies, months } = data;
  const [at, setAt] = useState(months.length - 1);
  const month = months[at]; const isCurrent = at === months.length - 1; const hasBefore = at > 0;
  const group = useMemo(() => months.map((mo, i) => ({
    month: mo, tickets: sum(companies.map(c => c.months[i]?.tickets || 0)), identified: sum(companies.map(c => c.months[i]?.identified || 0)),
    imported: sum(companies.map(c => c.months[i]?.imported || 0)), selfService: sum(companies.map(c => c.months[i]?.selfService || 0)), people: sum(companies.map(c => c.months[i]?.people || 0)),
  })), [companies, months]);
  const now = group[at]; const before = hasBefore ? group[at - 1] : null;
  const activeCount = companies.filter(c => (c.months[at]?.tickets || 0) > 0).length;
  const health = useMemo(() => {
    const map = new Map<string, { label: string; count: number; inMonth: number }>();
    for (const c of companies) for (const x of c.health) { const v = map.get(x.group) || { label: x.label, count: 0, inMonth: 0 }; v.count += x.count; v.inMonth += x.byMonth[at] || 0; map.set(x.group, v); }
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [companies, at]);
  const meds = useMemo(() => {
    const map = new Map<string, { name: string; lines: number; companies: Set<string> }>();
    for (const c of companies) for (const x of c.meds) { const key = x.name.trim().toLocaleLowerCase(); const v = map.get(key) || { name: x.name, lines: 0, companies: new Set<string>() }; v.lines += x.lines; v.companies.add(c.short); map.set(key, v); }
    return [...map.values()].sort((a, b) => b.lines - a.lines).slice(0, 10);
  }, [companies]);
  const refill = companies.flatMap(c => c.refill.map(r => ({ ...r, company: c }))).sort((a, b) => Number(b.out) - Number(a.out) || (a.balance - a.min) - (b.balance - b.min));
  const points = sum(companies.map(c => c.points)); const counted = sum(companies.map(c => c.countedThisMonth));
  const items = sum(companies.map(c => c.items)); const withMin = sum(companies.map(c => c.withMin));
  const noMin = companies.filter(c => c.stocked > 0 && c.withMin === 0);
  const monthLabel = `${thaiPeriod(month, true)}${isCurrent ? ` (ถึงวันที่ ${Number(data.asOf.slice(8, 10))})` : ''}`;
  const today = thaiPeriod(months[months.length - 1]);

  return (
    <div className="space-y-4" style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}>
      <section className={`${card} flex flex-wrap items-center justify-between gap-3`}>
        <div className="min-w-0">
          <h1 className="text-lg font-semibold" style={{ color: VIZ.primary }}>ภาพรวม First Aid · ทุกบริษัท</h1>
          <p className={`${sub} mt-0.5`}>{fmtInt(companies.length)} บริษัทที่มีจุดปฐมพยาบาล · การจ่ายยาเป็นของ{monthLabel} · สต๊อก วันหมดอายุ และความพร้อม ณ {thaiDate(data.asOf)} · ไม่มีชื่อบุคคลในหน้านี้</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <div className="inline-flex items-center rounded-lg border border-gray-300 bg-white">
            <button type="button" aria-label="เดือนก่อนหน้า" disabled={at === 0} onClick={() => setAt(i => Math.max(0, i - 1))} className="p-1.5 text-gray-600 hover:bg-gray-50 disabled:opacity-30 rounded-l-lg"><ChevronLeft size={16} /></button>
            <b className="px-2 text-sm min-w-[104px] text-center text-gray-900">{thaiPeriod(month, true)}</b>
            <button type="button" aria-label="เดือนถัดไป" disabled={isCurrent} onClick={() => setAt(i => Math.min(months.length - 1, i + 1))} className="p-1.5 text-gray-600 hover:bg-gray-50 disabled:opacity-30 rounded-r-lg"><ChevronRight size={16} /></button>
          </div>
          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"><Printer size={14} />พิมพ์ / PDF</button>
          <button type="button" onClick={reload} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"><RefreshCw size={14} className={loading ? 'animate-spin' : ''} />รีเฟรช</button>
        </div>
      </section>

      <div className="grid gap-3 lg:grid-cols-2 print:grid-cols-2">
        <KpiBand title={`การจ่ายยา · ${monthLabel}`}>
          <Kpi label="ผู้รับยา" value={now.people} last={before?.people} unit={now.tickets > now.identified ? `คน · ไม่ระบุตัว ${fmtInt(now.tickets - now.identified)} ใบ` : 'คน (ไม่นับซ้ำ)'} color={VIZ.primary} />
          <Kpi label="ใบจ่ายยา" value={now.tickets} last={before?.tickets} unit={now.selfService ? `หยิบเองผ่าน QR ${fmtInt(now.selfService)} ใบ` : 'ใบ'} color={VIZ.primary} />
          <Kpi label="บริษัทที่มีการจ่ายยา" value={activeCount} unit={`จาก ${fmtInt(companies.length)} บริษัท`} color={FA_GREEN} />
        </KpiBand>
        <KpiBand title={`สถานะวันนี้ · ${thaiDate(data.asOf)}`}>
          <Kpi label="ยาที่ต้องเติม" value={sum(companies.map(c => c.low + c.out))} unit={`ตั้งขั้นต่ำแล้ว ${fmtInt(withMin)} จาก ${fmtInt(items)} รายการ`} color={VIZ.secondary} />
          <Kpi label="ล็อตหมดอายุค้างในตู้" value={sum(companies.map(c => c.expiredLots))} unit={`จะหมดใน 90 วัน ${fmtInt(sum(companies.map(c => c.nearLots)))} ล็อต`} color={VIZ.accent} />
          <Kpi label={`จุดที่ตรวจนับ ${today}`} value={counted} unit={`จาก ${fmtInt(points)} จุด`} color={counted < points ? VIZ.secondary : VIZ.positive} />
        </KpiBand>
      </div>

      <Attention companies={companies} today={today} open={open} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] print:grid-cols-[3fr_2fr]">
        <section className={card}>
          <h2 className={h}>การจ่ายยา 12 เดือน · ทุกบริษัท</h2>
          <div className={`${sub} mt-1 flex flex-wrap items-center gap-x-4 gap-y-1`}>
            <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-3 rounded-sm" style={{ background: VIZ.primary }} />ใบจ่ายยา</span>
            {group.some(g => g.imported > 0) && <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-3 rounded-sm" style={{ background: `repeating-linear-gradient(135deg, ${VIZ.primary}77 0 2px, ${VIZ.primary}22 2px 4px)` }} />นำเข้าจาก Excel (ไม่ระบุตัวผู้รับยา)</span>}
            <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-full border-2 bg-white" style={{ borderColor: VIZ.secondary }} />ผู้รับยา (คน)</span>
            <span className="print:hidden">คลิกแท่งเพื่อเลือกเดือน</span>
          </div>
          <Trend rows={group} selected={at} onPick={setAt} />
        </section>
        <section className={card}>
          <h2 className={h}>อาการที่พบบ่อย · 12 เดือน</h2>
          <p className={sub}>นับเป็นรายการเบิก · จากอาการที่ผู้เบิกเลือก หรืออนุมานจากยา</p>
          <Bars rows={health.slice(0, 8).map(x => ({ label: x.label, value: x.count, note: x.inMonth ? `${thaiPeriod(month).split(' ')[0]} ${fmtInt(x.inMonth)}` : '' }))} color={VIZ.primary} empty="ยังไม่มีการจ่ายยา" />
        </section>
      </div>

      <section className={`${card} overflow-x-auto`}>
        <h2 className={h}>การจ่ายยารายบริษัท · {monthLabel}</h2>
        <p className={`${sub} mb-2 print:hidden`}>คลิกหัวคอลัมน์เพื่อเรียง · คลิกชื่อบริษัทเพื่อเปิดรายงานของบริษัทนั้น</p>
        <UsageTable companies={companies} months={months} at={at} open={open} />
      </section>

      <section className={`${card} overflow-x-auto`}>
        <h2 className={h}>ความพร้อมและสต๊อกรายบริษัท · ณ {thaiDate(data.asOf)}</h2>
        <p className={`${sub} mb-2`}>“ต้องเติม” นับได้เฉพาะยาที่ตั้งขั้นต่ำไว้ — บริษัทที่ยังไม่ตั้งขั้นต่ำจะไม่มีการเตือนเมื่อยาใกล้หมด</p>
        <ReadinessTable companies={companies} today={today} open={open} />
      </section>

      <section className={`${card} overflow-x-auto`}>
        <h2 className={h}>ใบจ่ายยารายเดือน · แยกบริษัท</h2>
        <p className={`${sub} mb-2`}>สีเข้ม = จ่ายมาก · ช่องว่าง = ไม่มีการจ่ายยาในเดือนนั้น (อาจยังไม่เริ่มใช้ระบบ)</p>
        <Heatmap companies={companies} months={months} at={at} onPick={setAt} />
      </section>

      <div className="grid gap-4 lg:grid-cols-2 print:grid-cols-2">
        <section className={card}>
          <h2 className={h}>ยาที่จ่ายมากที่สุด · 12 เดือน</h2>
          <p className={sub}>นับเป็นจำนวนครั้งที่จ่าย · รวมทุกบริษัท</p>
          <Bars rows={meds.map(x => ({ label: x.name, value: x.lines, note: [...x.companies].slice(0, 4).join(', ') + (x.companies.size > 4 ? ` +${x.companies.size - 4}` : '') }))} color={FA_GREEN} empty="ยังไม่มีการจ่ายยา" />
        </section>
        <section className={card}>
          <h2 className={h}>ยาที่ต้องเติม · ทุกบริษัท</h2>
          <p className={sub}>คงเหลือ / ขั้นต่ำ · หมดแล้วขึ้นก่อน</p>
          {refill.length === 0 ? (
            <div className="mt-3 text-sm text-gray-700">
              <p className="inline-flex items-center gap-1.5"><CheckCircle2 size={16} style={{ color: VIZ.positive }} />ไม่มียาที่ต่ำกว่าขั้นต่ำ</p>
              {noMin.length > 0 && <p className="mt-2 text-xs leading-relaxed" style={{ color: VIZ.lightText }}>แต่ {noMin.map(c => c.short).join(', ')} ยังไม่ได้ตั้งขั้นต่ำให้ยาเลย จึงยังบอกไม่ได้ว่ายาของบริษัทเหล่านี้พอหรือไม่</p>}
            </div>) : (
            <ul className="mt-2 divide-y divide-gray-100 text-sm max-h-80 overflow-y-auto print:max-h-none">{refill.slice(0, 30).map(r => (
              <li key={`${r.company.id}-${r.name}`} className="flex items-center justify-between gap-2 py-1.5">
                <span className="min-w-0 truncate"><button type="button" className="mr-1.5 rounded px-1.5 py-0.5 text-xs font-medium text-white" style={{ background: VIZ.primary }} onClick={() => open(r.company.id, '/first-aid')}>{r.company.short}</button>{r.name}</span>
                <span className="shrink-0 tabular-nums" style={{ color: r.out ? VIZ.accent : VIZ.secondary }}>{r.out ? 'หมด' : `${fmtInt(r.balance)} / ${fmtInt(r.min)}`}</span>
              </li>))}</ul>)}
          {refill.length > 30 && <p className="mt-1 text-xs text-gray-500">และอีก {fmtInt(refill.length - 30)} รายการ</p>}
        </section>
      </div>
    </div>
  );
}

function KpiBand({ title, children }: { title: string; children: React.ReactNode }) {
  return <section><h2 className="mb-1.5 px-1 text-xs font-semibold tracking-wide text-gray-500">{title}</h2><div className="grid grid-cols-3 gap-2 sm:gap-3">{children}</div></section>;
}
function Kpi({ label, value, last, unit, color }: { label: string; value: number; last?: number; unit: string; color: string }) {
  return (
    <div className="bg-white rounded-xl border border-gray-100 shadow-sm px-3 sm:px-4 py-3 print:shadow-none print:border-gray-300" style={{ borderLeft: `4px solid ${color}` }}>
      <div className="text-xs text-gray-600 truncate" title={label}>{label}</div>
      <div className="flex flex-wrap items-baseline gap-x-1.5"><span className="text-2xl sm:text-3xl font-semibold tabular-nums leading-tight" style={{ color: value ? color : VIZ.text }}>{fmtInt(value)}</span>{last !== undefined && <span className="text-xs tabular-nums text-gray-500">เดือนก่อน {fmtInt(last)}</span>}</div>
      <div className="text-xs text-gray-600">{unit}</div>
    </div>
  );
}

/** What someone has to do something about today, worst first; each chip opens that company. */
function Attention({ companies, today, open }: { companies: FaOverviewCompany[]; today: string; open: Open }) {
  type Row = { key: string; label: string; hint: string; color: string; page: string; chips: { c: FaOverviewCompany; text: string }[] };
  const pick = (value: (c: FaOverviewCompany) => number, text: (n: number, c: FaOverviewCompany) => string) => companies.map(c => ({ c, n: value(c) })).filter(x => x.n > 0).sort((a, b) => b.n - a.n).map(x => ({ c: x.c, text: text(x.n, x.c) }));
  const rows: Row[] = [
    { key: 'expired', label: 'ยาหมดอายุค้างในตู้', hint: 'นำออกและตัดทิ้งในระบบ', color: VIZ.accent, page: '/first-aid/count', chips: pick(c => c.expiredLots, n => `${fmtInt(n)} ล็อต`) },
    { key: 'opened', label: 'ขวดที่เปิดใช้เกินกำหนด', hint: 'เปลี่ยนขวดใหม่', color: VIZ.accent, page: '/first-aid', chips: pick(c => c.openedExpired, n => `${fmtInt(n)} รายการ`) },
    { key: 'out', label: 'ยาหมด', hint: 'สั่งและรับเข้า', color: VIZ.accent, page: '/first-aid', chips: pick(c => c.out, n => `${fmtInt(n)} รายการ`) },
    { key: 'low', label: 'ยาต่ำกว่าขั้นต่ำ', hint: 'เติมให้ถึงขั้นต่ำ', color: VIZ.secondary, page: '/first-aid', chips: pick(c => c.low, n => `${fmtInt(n)} รายการ`) },
    { key: 'reports', label: 'ปัญหาที่ผู้ใช้แจ้ง ยังไม่ปิด', hint: 'ตรวจและปิดเรื่อง', color: VIZ.secondary, page: '/first-aid', chips: pick(c => c.openReports, n => `${fmtInt(n)} เรื่อง`) },
    { key: 'near', label: 'ยาจะหมดอายุใน 90 วัน', hint: 'ใช้ก่อนหรือเตรียมสั่งทดแทน', color: VIZ.secondary, page: '/first-aid/report', chips: pick(c => c.nearLots, n => `${fmtInt(n)} ล็อต`) },
    { key: 'pending', label: 'ล็อตที่ยังไม่ใส่วันหมดอายุ', hint: 'จ่ายไม่ได้จนกว่าจะใส่วันหมดอายุ', color: VIZ.secondary, page: '/first-aid', chips: pick(c => c.pendingLots, n => `${fmtInt(n)} ล็อต`) },
    { key: 'count', label: `ยังไม่ตรวจนับ ${today}`, hint: 'ตรวจนับเดือนละครั้ง', color: VIZ.secondary, page: '/first-aid/count', chips: pick(c => (c.stocked > 0 ? c.points - c.countedThisMonth : 0), n => `${fmtInt(n)} จุด`) },
    { key: 'min', label: 'ยังไม่ตั้งขั้นต่ำ', hint: 'ระบบจึงเตือนยาใกล้หมดไม่ได้', color: VIZ.primary, page: '/first-aid', chips: pick(c => (c.stocked > 0 && c.withMin === 0 ? c.items : 0), n => `0 / ${fmtInt(n)} รายการ`) },
    { key: 'setup', label: 'มีรายการยาแล้ว แต่ยังไม่รับยาเข้า', hint: 'ยังไม่เริ่มใช้งานจริง', color: VIZ.lightText, page: '/first-aid/count', chips: pick(c => (c.stocked === 0 ? c.items || 1 : 0), (n, c) => (c.items ? `${fmtInt(c.items)} รายการ` : 'ยังไม่มีรายการ')) },
  ].filter(r => r.chips.length > 0);
  return (
    <section className={card}>
      <h2 className={`${h} inline-flex items-center gap-1.5`}><AlertTriangle size={16} style={{ color: rows.length ? VIZ.secondary : VIZ.positive }} />เรื่องที่ต้องติดตาม</h2>
      <p className={`${sub} print:hidden`}>เรียงจากเร่งด่วนที่สุด · คลิกชื่อบริษัทเพื่อเข้าไปจัดการ</p>
      {rows.length === 0 ? <p className="mt-3 inline-flex items-center gap-1.5 text-sm text-gray-700"><CheckCircle2 size={16} style={{ color: VIZ.positive }} />ไม่มีเรื่องค้าง</p> : (
        <ul className="mt-2 divide-y divide-gray-100">{rows.map(r => (
          <li key={r.key} className="grid gap-x-3 gap-y-1 py-2 sm:grid-cols-[minmax(0,280px)_minmax(0,1fr)] sm:items-center print:grid-cols-[280px_1fr]">
            <div className="flex items-start gap-2"><span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: r.color }} /><div><div className="text-sm font-medium text-gray-900">{r.label} <span className="font-normal tabular-nums text-gray-500">· {fmtInt(r.chips.length)} บริษัท</span></div><div className="text-xs text-gray-500">{r.hint}</div></div></div>
            <div className="flex flex-wrap gap-1.5 pl-[18px] sm:pl-0">{r.chips.map(x => (
              <button key={x.c.id} type="button" title={x.c.name} onClick={() => open(x.c.id, r.page)} className="inline-flex items-center gap-1.5 rounded-full border bg-white px-2.5 py-1 text-xs hover:bg-gray-50" style={{ borderColor: `${r.color}66` }}>
                <b className="text-gray-900">{x.c.short}</b><span className="tabular-nums" style={{ color: r.color }}>{x.text}</span>
              </button>))}</div>
          </li>))}</ul>)}
    </section>
  );
}

/** Bars for tickets, dots for people, one axis: both count the same visits. Click a bar to choose the month. */
function Trend({ rows, selected, onPick }: { rows: { month: string; tickets: number; identified: number; imported: number; people: number }[]; selected: number; onPick: (i: number) => void }) {
  const W = 640, H = 240, L = 32, R = 8, T = 18, B = 36;
  const max = Math.max(4, ...rows.map(r => Math.max(r.tickets, r.people)));
  const step = Math.ceil(max / 4); const top = step * 4;
  const slot = (W - L - R) / rows.length; const x = (i: number) => L + slot * (i + 0.5); const bw = slot * 0.62;
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const [hover, setHover] = useState<number | null>(null);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full mt-2" role="img" aria-label="กราฟใบจ่ายยาและผู้รับยา 12 เดือน">
      <defs><pattern id="fa-imported" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill={`${VIZ.primary}22`} /><rect width="2" height="5" fill={`${VIZ.primary}77`} /></pattern></defs>
      {[0, 1, 2, 3, 4].map(k => <g key={k}><line x1={L} x2={W - R} y1={y(k * step)} y2={y(k * step)} stroke={VIZ.grid} /><text x={L - 6} y={y(k * step) + 4} textAnchor="end" fontSize="10" fill={VIZ.lightText}>{k * step}</text></g>)}
      {rows.map((r, i) => { const imported = r.tickets > 0 && r.imported >= r.tickets; const on = i === selected; return (
        <g key={r.month} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => onPick(i)} style={{ cursor: 'pointer' }}>
          <rect x={x(i) - slot / 2} y={T - 14} width={slot} height={H - T - B + 46} fill={on ? `${VIZ.primary}12` : hover === i ? '#F3F4F6' : 'transparent'} rx="4" />
          <rect x={x(i) - bw / 2} y={y(r.tickets)} width={bw} height={Math.max(0, y(0) - y(r.tickets))} rx="3" fill={imported ? 'url(#fa-imported)' : on ? VIZ.primary : `${VIZ.primary}99`} />
          {r.tickets > 0 && <text x={x(i)} y={y(r.tickets) - 5} textAnchor="middle" fontSize="10" fontWeight="600" fill={VIZ.text}>{r.tickets}</text>}
          <text x={x(i)} y={H - B + 16} textAnchor="middle" fontSize="10" fontWeight={on ? 700 : 400} fill={on ? VIZ.primary : VIZ.lightText}>{thaiPeriod(r.month).split(' ')[0]}</text>
          {(i === 0 || r.month.endsWith('-01')) && <text x={x(i)} y={H - B + 28} textAnchor="middle" fontSize="9" fill={VIZ.neutral}>{r.month.slice(0, 4)}</text>}
        </g>); })}
      {/* People only where tickets name someone: a line through zeros would read as nobody being treated. */}
      {rows.map((r, i) => { const n = rows[i + 1]; return r.identified && n?.identified ? <line key={r.month} x1={x(i)} y1={y(r.people)} x2={x(i + 1)} y2={y(n.people)} stroke={VIZ.secondary} strokeWidth="1.5" pointerEvents="none" /> : null; })}
      {rows.map((r, i) => r.identified ? <circle key={r.month} cx={x(i)} cy={y(r.people)} r="3.5" fill="#fff" stroke={VIZ.secondary} strokeWidth="2" pointerEvents="none" /> : null)}
      {hover !== null && (() => { const r = rows[hover]; const bx = Math.min(Math.max(x(hover) - 64, L), W - R - 128); return (
        <g pointerEvents="none"><rect x={bx} y={T} width="128" height="40" rx="6" fill="#fff" stroke={VIZ.neutral} /><text x={bx + 8} y={T + 16} fontSize="11" fill={VIZ.text}>{thaiPeriod(r.month)}</text><text x={bx + 8} y={T + 31} fontSize="11" fill={VIZ.lightText}>{fmtInt(r.tickets)} ใบ · {r.identified ? `${fmtInt(r.people)} คน` : 'ไม่ระบุคน'}</text></g>); })()}
    </svg>
  );
}

function Bars({ rows, color, empty }: { rows: { label: string; value: number; note?: string }[]; color: string; empty: string }) {
  if (rows.length === 0) return <p className="mt-3 text-sm text-gray-600">{empty}</p>;
  const max = Math.max(...rows.map(r => r.value), 1);
  return (
    <ul className="mt-3 space-y-2">{rows.map(r => (
      <li key={r.label} className="grid grid-cols-[minmax(0,1fr)_3rem] items-center gap-2 text-sm">
        <span className="min-w-0"><span className="flex items-baseline gap-2"><span className="truncate text-gray-800">{r.label}</span>{r.note && <span className="shrink-0 text-xs text-gray-500">{r.note}</span>}</span><span className="mt-1 block h-2 rounded" style={{ width: `${Math.max(3, Math.round((r.value / max) * 100))}%`, background: color }} /></span>
        <b className="text-right tabular-nums text-gray-900">{fmtInt(r.value)}</b>
      </li>))}</ul>
  );
}

function useSort<K extends string>(first: K, desc = true) {
  const [sort, setSort] = useState<{ key: K; desc: boolean }>({ key: first, desc });
  const head = (key: K, label: string, right = true, nameKey = false) => (
    <th className={`px-2 py-2 font-medium whitespace-nowrap ${right ? 'text-right' : 'text-left'}`}>
      <button type="button" className="inline-flex items-center gap-0.5 hover:text-gray-900" onClick={() => setSort(s => ({ key, desc: s.key === key ? !s.desc : !nameKey }))}>{label}{sort.key === key && (sort.desc ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}</button>
    </th>);
  const order = <T,>(rows: T[], val: (row: T, key: K) => number | string, tie: (row: T) => string) => [...rows].sort((a, b) => { const p = val(a, sort.key), q = val(b, sort.key); const r = typeof p === 'number' && typeof q === 'number' ? p - q : String(p).localeCompare(String(q), 'th'); return (sort.desc ? -r : r) || tie(a).localeCompare(tie(b)); });
  return { head, order };
}
const CompanyLink = ({ c, open, page }: { c: FaOverviewCompany; open: Open; page?: string }) => <button type="button" className="font-medium hover:underline" style={{ color: VIZ.primary }} title={c.name} onClick={() => open(c.id, page)}>{c.short}</button>;

type UseKey = 'name' | 'stage' | 'now' | 'people' | 'self' | 'year' | 'last';
function UsageTable({ companies, months, at, open }: { companies: FaOverviewCompany[]; months: string[]; at: number; open: Open }) {
  const { head, order } = useSort<UseKey>('now');
  const stageRank = { active: 3, quiet: 2, ready: 1, setup: 0 };
  const val = (c: FaOverviewCompany, key: UseKey): number | string => {
    const m = c.months[at];
    switch (key) {
      case 'name': return c.short; case 'stage': return stageRank[stageOf(c, m?.tickets || 0).key]; case 'now': return m?.tickets || 0; case 'people': return m?.people || 0;
      case 'self': return m?.selfService || 0; case 'year': return sum(c.months.map(x => x.tickets)); case 'last': return c.lastIssue || '';
    }
  };
  const rows = order(companies, val, c => c.short);
  const maxNow = Math.max(1, ...companies.map(c => c.months[at]?.tickets || 0));
  return (
    <table className="w-full text-sm min-w-[760px]">
      <thead><tr className="text-xs text-gray-500 bg-gray-50/80">
        {head('name', 'บริษัท', false, true)}{head('stage', 'สถานะ', false)}{head('now', `ใบจ่ายยา ${thaiPeriod(months[at])}`, false)}{head('people', 'ผู้รับยา')}{head('self', 'หยิบเองผ่าน QR')}{head('year', '12 เดือน')}{head('last', 'จ่ายล่าสุด')}
      </tr></thead>
      <tbody>{rows.map(c => { const m = c.months[at]; const p = at > 0 ? c.months[at - 1] : null; const now = m?.tickets || 0; const st = stageOf(c, now); return (
        <tr key={c.id} className="border-t border-gray-100 hover:bg-gray-50/60">
          <td className="px-2 py-1.5"><CompanyLink c={c} open={open} /></td>
          <td className="px-2 py-1.5"><span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs" style={{ background: `${st.color}1A`, color: st.color }}><i className="h-1.5 w-1.5 rounded-full" style={{ background: st.color }} />{st.label}</span></td>
          <td className="px-2 py-1.5 min-w-[200px]"><div className="flex items-center gap-2"><span className="h-2.5 rounded" style={{ width: `${Math.round((now / maxNow) * 110)}px`, minWidth: now ? 3 : 0, background: VIZ.primary }} /><span className="tabular-nums font-semibold">{fmtInt(now)}</span>{p && <span className="text-xs text-gray-500 tabular-nums whitespace-nowrap">เดือนก่อน {fmtInt(p.tickets)}</span>}</div></td>
          <td className="px-2 py-1.5 text-right tabular-nums">{m && m.tickets > 0 && m.identified === 0 ? <span className="text-xs text-gray-400">ไม่ระบุ</span> : fmtInt(m?.people || 0)}</td>
          <td className="px-2 py-1.5 text-right tabular-nums">{m?.selfService ? fmtInt(m.selfService) : <span style={{ color: VIZ.muted }}>–</span>}</td>
          <td className="px-2 py-1.5 text-right tabular-nums">{fmtInt(Number(val(c, 'year')))}</td>
          <td className="px-2 py-1.5 text-right whitespace-nowrap text-gray-600">{c.lastIssue ? thaiDate(c.lastIssue) : 'ยังไม่มี'}</td>
        </tr>); })}</tbody>
    </table>
  );
}

type ReadyKey = 'name' | 'stocked' | 'min' | 'refill' | 'expired' | 'near' | 'pending' | 'counted' | 'qr';
function ReadinessTable({ companies, today, open }: { companies: FaOverviewCompany[]; today: string; open: Open }) {
  const { head, order } = useSort<ReadyKey>('stocked');
  const share = (a: number, b: number) => (b ? a / b : 0);
  const val = (c: FaOverviewCompany, key: ReadyKey): number | string => {
    switch (key) {
      case 'name': return c.short; case 'stocked': return share(c.stocked, c.items); case 'min': return share(c.withMin, c.items); case 'refill': return c.low + c.out;
      case 'expired': return c.expiredLots; case 'near': return c.nearLots; case 'pending': return c.pendingLots; case 'counted': return share(c.countedThisMonth, c.points); case 'qr': return share(c.qrPoints, c.points);
    }
  };
  const rows = order(companies, val, c => c.short);
  const meter = (a: number, b: number, color: string) => (
    <div className="flex items-center justify-end gap-2"><span className="hidden h-1.5 w-16 overflow-hidden rounded bg-gray-100 sm:block"><span className="block h-full rounded" style={{ width: `${Math.round(share(a, b) * 100)}%`, background: color }} /></span><span className="tabular-nums whitespace-nowrap" style={{ color: a === 0 && b > 0 ? VIZ.accent : VIZ.text }}>{fmtInt(a)}<span className="text-gray-400"> / {fmtInt(b)}</span></span></div>);
  const warn = (n: number, color: string) => <span className="tabular-nums" style={{ color: n ? color : VIZ.muted, fontWeight: n ? 600 : 400 }}>{n ? fmtInt(n) : '–'}</span>;
  return (
    <table className="w-full text-sm min-w-[900px]">
      <thead><tr className="text-xs text-gray-500 bg-gray-50/80">
        {head('name', 'บริษัท', false, true)}{head('stocked', 'มีสต๊อก / รายการยา')}{head('min', 'ตั้งขั้นต่ำแล้ว')}{head('refill', 'ต้องเติม')}{head('expired', 'หมดอายุค้าง')}{head('near', 'หมดใน 90 วัน')}{head('pending', 'รอวันหมดอายุ')}{head('counted', `ตรวจนับ ${today}`)}{head('qr', 'จุดที่มี QR')}
      </tr></thead>
      <tbody>{rows.map(c => (
        <tr key={c.id} className="border-t border-gray-100 hover:bg-gray-50/60">
          <td className="px-2 py-1.5"><CompanyLink c={c} open={open} page="/first-aid" /></td>
          <td className="px-2 py-1.5">{meter(c.stocked, c.items, FA_GREEN)}</td>
          <td className="px-2 py-1.5">{meter(c.withMin, c.items, VIZ.primary)}</td>
          <td className="px-2 py-1.5 text-right">{c.withMin === 0 ? <span className="text-xs text-gray-400" title="ยังไม่ตั้งขั้นต่ำ จึงนับไม่ได้">นับไม่ได้</span> : warn(c.low + c.out, c.out ? VIZ.accent : VIZ.secondary)}</td>
          <td className="px-2 py-1.5 text-right">{warn(c.expiredLots, VIZ.accent)}</td>
          <td className="px-2 py-1.5 text-right">{warn(c.nearLots, VIZ.secondary)}</td>
          <td className="px-2 py-1.5 text-right">{warn(c.pendingLots, VIZ.secondary)}</td>
          <td className="px-2 py-1.5 text-right tabular-nums" style={{ color: c.points && c.countedThisMonth >= c.points ? VIZ.positive : c.stocked ? VIZ.secondary : VIZ.lightText }}>{c.points ? `${fmtInt(c.countedThisMonth)} / ${fmtInt(c.points)}` : '–'}</td>
          <td className="px-2 py-1.5 text-right tabular-nums" style={{ color: c.qrPoints ? VIZ.text : VIZ.lightText }}>{c.points ? `${fmtInt(c.qrPoints)} / ${fmtInt(c.points)}` : '–'}</td>
        </tr>))}</tbody>
    </table>
  );
}

function Heatmap({ companies, months, at, onPick }: { companies: FaOverviewCompany[]; months: string[]; at: number; onPick: (i: number) => void }) {
  const max = Math.max(1, ...companies.flatMap(c => c.months.map(m => m.tickets)));
  const rows = [...companies].sort((a, b) => sum(b.months.map(m => m.tickets)) - sum(a.months.map(m => m.tickets)) || a.short.localeCompare(b.short));
  return (
    <table className="w-full min-w-[640px] table-fixed text-xs border-separate" style={{ borderSpacing: 3 }}>
      <colgroup><col style={{ width: 84 }} />{months.map(m => <col key={m} />)}<col style={{ width: 52 }} /></colgroup>
      <thead><tr><th />{months.map((m, i) => <th key={m} className="px-1 whitespace-nowrap" style={{ fontWeight: i === at ? 700 : 400, color: i === at ? VIZ.primary : VIZ.lightText }}><button type="button" onClick={() => onPick(i)}>{thaiPeriod(m).split(' ')[0]}</button></th>)}<th className="font-medium text-gray-600 pl-2 text-right">รวม</th></tr></thead>
      <tbody>{rows.map(c => (
        <tr key={c.id}><td className="pr-2 text-gray-700 whitespace-nowrap truncate">{c.short}</td>
          {months.map((month, i) => { const v = c.months[i]?.tickets || 0; const a = v ? 0.15 + 0.85 * (v / max) : 0; return (
            <td key={month} title={`${c.short} · ${thaiPeriod(month)} · ${fmtInt(v)} ใบ`} className="h-7 text-center rounded tabular-nums" style={{ background: v ? `rgba(78,121,167,${a.toFixed(2)})` : '#F7F7F7', color: a > 0.55 ? '#fff' : VIZ.text, outline: i === at ? `1.5px solid ${VIZ.primary}55` : undefined }}>{v || ''}</td>); })}
          <td className="pl-2 text-right font-semibold tabular-nums">{fmtInt(sum(c.months.map(m => m.tickets)))}</td>
        </tr>))}</tbody>
    </table>
  );
}
