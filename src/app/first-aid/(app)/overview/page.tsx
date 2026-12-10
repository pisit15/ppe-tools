'use client';
export const dynamic = 'force-dynamic';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, RefreshCw } from 'lucide-react';
import type { FaOverview, FaOverviewCompany } from '@/lib/first-aid/types';
import { FA_GREEN, Spinner, VIZ, errMsg, fmtInt, getJson, thaiDate, thaiPeriod, useFa } from '../../_components/fa';

const card = 'bg-white rounded-xl border border-gray-100 shadow-sm p-4 sm:p-5';
const h = 'text-sm font-semibold text-gray-900';
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

/**
 * Admin home: every company that uses First Aid on one page, for EA SHE and management.
 * Counts only — no person is named. Usage is this month next to last month (never a percentage: the numbers are
 * small, 3 → 16 would read as +433%), stock is today's.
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
  const open = (id: string, page = '/first-aid/report') => { setCompany(id); router.push(page); };

  if (!isAdmin) return <p className="text-sm text-gray-500">หน้านี้สำหรับผู้ดูแลระบบ</p>;
  if (error && !data) return <div className={card}><p className="text-sm" style={{ color: VIZ.accent }}>{error}</p><button type="button" className="mt-2 text-sm underline" onClick={() => void load()}>ลองใหม่</button></div>;
  if (!data) return <Spinner />;
  return <Overview data={data} loading={loading} reload={() => void load()} open={open} />;
}

function Overview({ data, loading, reload, open }: { data: FaOverview; loading: boolean; reload: () => void; open: (id: string, page?: string) => void }) {
  const { companies, months } = data;
  const thisMonth = months[months.length - 1]; const lastMonth = months[months.length - 2];
  const at = (c: FaOverviewCompany, month: string) => c.months.find(m => m.month === month);
  const group = useMemo(() => months.map(month => ({
    month,
    tickets: sum(companies.map(c => at(c, month)?.tickets || 0)), identified: sum(companies.map(c => at(c, month)?.identified || 0)), people: sum(companies.map(c => at(c, month)?.people || 0)),
    illness: sum(companies.map(c => at(c, month)?.illness || 0)),
  })), [companies, months]);
  const now = group[group.length - 1]; const before = group[group.length - 2];
  const active = companies.filter(c => (at(c, thisMonth)?.tickets || 0) > 0).length;
  const health = useMemo(() => {
    const m = new Map<string, { label: string; count: number; thisMonth: number }>();
    for (const c of companies) for (const x of c.health) { const v = m.get(x.group) || { label: x.label, count: 0, thisMonth: 0 }; v.count += x.count; v.thisMonth += x.thisMonth; m.set(x.group, v); }
    return [...m.values()].sort((a, b) => b.count - a.count);
  }, [companies]);
  const meds = useMemo(() => {
    const m = new Map<string, { name: string; lines: number; companies: Set<string> }>();
    for (const c of companies) for (const x of c.meds) { const key = x.name.trim().toLocaleLowerCase(); const v = m.get(key) || { name: x.name, lines: 0, companies: new Set<string>() }; v.lines += x.lines; v.companies.add(c.short); m.set(key, v); }
    return [...m.values()].sort((a, b) => b.lines - a.lines).slice(0, 10);
  }, [companies]);
  const refill = companies.flatMap(c => c.refill.map(r => ({ ...r, company: c }))).sort((a, b) => Number(b.out) - Number(a.out) || (a.balance - a.min) - (b.balance - b.min));
  const points = sum(companies.map(c => c.points)); const counted = sum(companies.map(c => c.countedThisMonth));

  return (
    <div className="space-y-4">
      <section className={`${card} flex flex-wrap items-end justify-between gap-3`}>
        <div>
          <h1 className="text-lg font-semibold" style={{ color: VIZ.primary }}>ภาพรวม First Aid · ทุกบริษัท</h1>
          <p className="text-xs text-gray-600 mt-0.5">{fmtInt(companies.length)} บริษัทที่มีจุดปฐมพยาบาล · การจ่ายยาเป็นของ{thaiPeriod(thisMonth, true)} เทียบ{thaiPeriod(lastMonth, true)} · สต๊อกและวันหมดอายุ ณ {thaiDate(data.asOf)} · ไม่มีชื่อบุคคลในหน้านี้</p>
        </div>
        <button type="button" onClick={reload} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"><RefreshCw size={14} className={loading ? 'animate-spin' : ''} />รีเฟรช</button>
      </section>

      <section className="grid grid-cols-2 lg:grid-cols-6 gap-2 sm:gap-3">
        <Kpi label="ผู้รับยา" value={now.people} last={before.people} unit="คน (ไม่นับซ้ำ)" color={VIZ.primary} />
        <Kpi label="ใบจ่ายยา" value={now.tickets} last={before.tickets} unit="ใบ" color={VIZ.primary} />
        <Kpi label="บริษัทที่มีการจ่ายยา" value={active} unit={`จาก ${fmtInt(companies.length)} บริษัท`} color={FA_GREEN} />
        <Kpi label="ยาที่ต้องเติม" value={sum(companies.map(c => c.low + c.out))} unit={`หมดแล้ว ${fmtInt(sum(companies.map(c => c.out)))} รายการ`} color={VIZ.secondary} />
        <Kpi label="ล็อตหมดอายุค้างในตู้" value={sum(companies.map(c => c.expiredLots))} unit={`จะหมดใน 90 วัน ${fmtInt(sum(companies.map(c => c.nearLots)))} ล็อต`} color={VIZ.accent} />
        <Kpi label="จุดที่ตรวจนับเดือนนี้" value={counted} unit={`จาก ${fmtInt(points)} จุด`} color={counted < points ? VIZ.secondary : VIZ.positive} />
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section className={card}>
          <h2 className={h}>การจ่ายยา 12 เดือน · ทุกบริษัท</h2>
          <p className="text-xs text-gray-600">แท่ง = ใบจ่ายยา · จุด = ผู้รับยา (คน) · แกนเดียวกัน · เดือนที่ไม่มีจุดคือข้อมูลนำเข้าจาก Excel ซึ่งไม่ระบุตัวผู้รับยา</p>
          <Trend rows={group} />
        </section>
        <section className={card}>
          <h2 className={h}>อาการที่พบบ่อย · 12 เดือน</h2>
          <p className="text-xs text-gray-600">นับเป็นรายการเบิก · จากอาการที่ผู้เบิกเลือก หรืออนุมานจากยา</p>
          <Bars rows={health.slice(0, 8).map(x => ({ label: x.label, value: x.count, note: x.thisMonth ? `เดือนนี้ ${fmtInt(x.thisMonth)}` : '' }))} color={VIZ.primary} empty="ยังไม่มีการจ่ายยา" />
        </section>
      </div>

      <section className={`${card} overflow-x-auto`}>
        <h2 className={h}>รายบริษัท</h2>
        <p className="text-xs text-gray-600 mb-2">คลิกหัวคอลัมน์เพื่อเรียง · คลิกชื่อบริษัทเพื่อเปิดรายงานของบริษัทนั้น</p>
        <CompanyTable companies={companies} thisMonth={thisMonth} lastMonth={lastMonth} open={open} />
      </section>

      <section className={`${card} overflow-x-auto`}>
        <h2 className={h}>ใบจ่ายยารายเดือน · แยกบริษัท</h2>
        <p className="text-xs text-gray-600 mb-2">สีเข้ม = จ่ายมาก · ช่องว่าง = ไม่มีการจ่ายยาในเดือนนั้น (อาจยังไม่เริ่มใช้ระบบ)</p>
        <Heatmap companies={companies} months={months} />
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={card}>
          <h2 className={h}>ยาที่จ่ายมากที่สุด · 12 เดือน</h2>
          <p className="text-xs text-gray-600">นับเป็นจำนวนครั้งที่จ่าย · รวมทุกบริษัท</p>
          <Bars rows={meds.map(m => ({ label: m.name, value: m.lines, note: [...m.companies].slice(0, 4).join(', ') + (m.companies.size > 4 ? ` +${m.companies.size - 4}` : '') }))} color={FA_GREEN} empty="ยังไม่มีการจ่ายยา" />
        </section>
        <section className={card}>
          <h2 className={h}>ยาที่ต้องเติม · ทุกบริษัท</h2>
          <p className="text-xs text-gray-600">คงเหลือ / ขั้นต่ำ · หมดแล้วขึ้นก่อน</p>
          {refill.length === 0 ? <p className="mt-3 text-sm text-gray-600">ไม่มี</p> : (
            <ul className="mt-2 divide-y divide-gray-100 text-sm max-h-80 overflow-y-auto">{refill.slice(0, 30).map(r => (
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

function Kpi({ label, value, last, unit, color }: { label: string; value: number; last?: number; unit: string; color: string }) {
  return (
    <div className="bg-white rounded-xl border border-gray-100 shadow-sm px-4 py-3" style={{ borderLeft: `4px solid ${color}` }}>
      <div className="text-xs text-gray-600">{label}</div>
      <div className="flex items-baseline gap-1.5"><span className="text-2xl font-semibold tabular-nums" style={{ color: value ? color : VIZ.text }}>{fmtInt(value)}</span>{last !== undefined && <span className="text-xs tabular-nums text-gray-500">เดือนก่อน {fmtInt(last)}</span>}</div>
      <div className="text-xs text-gray-600">{unit}</div>
    </div>
  );
}

/** Bars for tickets, dots for people, one axis: both are counts of the same visits. */
function Trend({ rows }: { rows: { month: string; tickets: number; identified: number; people: number }[] }) {
  const W = 640, H = 230, L = 32, R = 8, T = 16, B = 34;
  const max = Math.max(4, ...rows.map(r => Math.max(r.tickets, r.people)));
  const step = Math.ceil(max / 4); const top = step * 4;
  const x = (i: number) => L + ((W - L - R) / rows.length) * (i + 0.5); const bw = ((W - L - R) / rows.length) * 0.6;
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const [hover, setHover] = useState<number | null>(null);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full mt-2" role="img" aria-label="กราฟใบจ่ายยาและผู้รับยา 12 เดือน">
      {[0, 1, 2, 3, 4].map(k => <g key={k}><line x1={L} x2={W - R} y1={y(k * step)} y2={y(k * step)} stroke={VIZ.grid} /><text x={L - 6} y={y(k * step) + 4} textAnchor="end" fontSize="10" fill={VIZ.lightText}>{k * step}</text></g>)}
      {rows.map((r, i) => (
        <g key={r.month} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
          <rect x={x(i) - bw / 2 - 4} y={T} width={bw + 8} height={H - T - B} fill={hover === i ? '#F3F4F6' : 'transparent'} />
          <rect x={x(i) - bw / 2} y={y(r.tickets)} width={bw} height={Math.max(0, y(0) - y(r.tickets))} rx="3" fill={i === rows.length - 1 ? VIZ.primary : `${VIZ.primary}99`} />
          {r.tickets > 0 && <text x={x(i)} y={y(r.tickets) - 4} textAnchor="middle" fontSize="10" fontWeight="600" fill={VIZ.text}>{r.tickets}</text>}
          <text x={x(i)} y={H - B + 16} textAnchor="middle" fontSize="10" fill={VIZ.lightText}>{thaiPeriod(r.month).split(' ')[0]}</text>
          {(i === 0 || r.month.endsWith('-01')) && <text x={x(i)} y={H - B + 28} textAnchor="middle" fontSize="9" fill={VIZ.neutral}>{r.month.slice(0, 4)}</text>}
        </g>))}
      {/* People only where tickets name someone: a line through zeros would read as nobody being treated. */}
      {rows.map((r, i) => { const n = rows[i + 1]; return r.identified && n?.identified ? <line key={r.month} x1={x(i)} y1={y(r.people)} x2={x(i + 1)} y2={y(n.people)} stroke={VIZ.secondary} strokeWidth="1.5" /> : null; })}
      {rows.map((r, i) => r.identified ? <circle key={r.month} cx={x(i)} cy={y(r.people)} r="3.5" fill="#fff" stroke={VIZ.secondary} strokeWidth="2" /> : null)}
      {hover !== null && (() => { const r = rows[hover]; const bx = Math.min(Math.max(x(hover) - 60, L), W - R - 120); return (
        <g pointerEvents="none"><rect x={bx} y={T} width="120" height="40" rx="6" fill="#fff" stroke={VIZ.neutral} /><text x={bx + 8} y={T + 16} fontSize="11" fill={VIZ.text}>{thaiPeriod(r.month)}</text><text x={bx + 8} y={T + 31} fontSize="11" fill={VIZ.lightText}>{fmtInt(r.tickets)} ใบ · {r.identified ? `${fmtInt(r.people)} คน` : 'ไม่ระบุคน'}</text></g>); })()}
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

type SortKey = 'name' | 'now' | 'year' | 'people' | 'refill' | 'out' | 'expired' | 'near' | 'counted' | 'last';
function CompanyTable({ companies, thisMonth, lastMonth, open }: { companies: FaOverviewCompany[]; thisMonth: string; lastMonth: string; open: (id: string, page?: string) => void }) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'now', desc: true });
  const val = (c: FaOverviewCompany, key: SortKey): number | string => {
    const m = c.months.find(x => x.month === thisMonth);
    switch (key) {
      case 'name': return c.short; case 'now': return m?.tickets || 0; case 'year': return sum(c.months.map(x => x.tickets)); case 'people': return m?.people || 0;
      case 'refill': return c.low + c.out; case 'out': return c.out; case 'expired': return c.expiredLots; case 'near': return c.nearLots;
      case 'counted': return c.points ? c.countedThisMonth / c.points : 0; case 'last': return c.lastIssue || '';
    }
  };
  const rows = [...companies].sort((a, b) => { const x = val(a, sort.key), y = val(b, sort.key); const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'th'); return (sort.desc ? -r : r) || a.short.localeCompare(b.short); });
  const maxNow = Math.max(1, ...companies.map(c => Number(val(c, 'now'))));
  const head = (key: SortKey, label: string, right = true) => (
    <th className={`px-2 py-2 font-medium whitespace-nowrap ${right ? 'text-right' : 'text-left'}`}>
      <button type="button" className="inline-flex items-center gap-0.5 hover:text-gray-900" onClick={() => setSort(s => ({ key, desc: s.key === key ? !s.desc : key !== 'name' }))}>{label}{sort.key === key && (sort.desc ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}</button>
    </th>);
  const warn = (n: number, color: string) => <span className="tabular-nums" style={{ color: n ? color : VIZ.muted, fontWeight: n ? 600 : 400 }}>{n ? fmtInt(n) : '–'}</span>;
  return (
    <table className="w-full text-sm min-w-[880px]">
      <thead><tr className="text-xs text-gray-500 bg-gray-50/80">
        {head('name', 'บริษัท', false)}{head('now', `ใบจ่ายยา ${thaiPeriod(thisMonth)}`, false)}{head('people', 'ผู้รับยา')}{head('year', '12 เดือน')}
        {head('refill', 'ต้องเติม')}{head('out', 'หมด')}{head('expired', 'หมดอายุค้าง')}{head('near', 'หมดใน 90 วัน')}{head('counted', 'ตรวจนับเดือนนี้')}{head('last', 'จ่ายล่าสุด')}
      </tr></thead>
      <tbody>{rows.map(c => { const m = c.months.find(x => x.month === thisMonth); const p = c.months.find(x => x.month === lastMonth); const now = m?.tickets || 0; return (
        <tr key={c.id} className="border-t border-gray-100 hover:bg-gray-50/60">
          <td className="px-2 py-1.5"><button type="button" className="font-medium hover:underline" style={{ color: VIZ.primary }} title={c.name} onClick={() => open(c.id)}>{c.short}</button></td>
          <td className="px-2 py-1.5 min-w-[180px]"><div className="flex items-center gap-2"><span className="h-2.5 rounded" style={{ width: `${Math.round((now / maxNow) * 110)}px`, minWidth: now ? 3 : 0, background: VIZ.primary }} /><span className="tabular-nums font-semibold">{fmtInt(now)}</span><span className="text-xs text-gray-500 tabular-nums">เดือนก่อน {fmtInt(p?.tickets || 0)}</span></div></td>
          <td className="px-2 py-1.5 text-right tabular-nums">{fmtInt(m?.people || 0)}</td>
          <td className="px-2 py-1.5 text-right tabular-nums">{fmtInt(Number(val(c, 'year')))}</td>
          <td className="px-2 py-1.5 text-right">{warn(c.low + c.out, VIZ.secondary)}</td>
          <td className="px-2 py-1.5 text-right">{warn(c.out, VIZ.accent)}</td>
          <td className="px-2 py-1.5 text-right">{warn(c.expiredLots, VIZ.accent)}</td>
          <td className="px-2 py-1.5 text-right">{warn(c.nearLots, VIZ.secondary)}</td>
          <td className="px-2 py-1.5 text-right tabular-nums" style={{ color: c.points && c.countedThisMonth >= c.points ? VIZ.positive : c.points ? VIZ.secondary : VIZ.lightText }}>{c.points ? `${fmtInt(c.countedThisMonth)}/${fmtInt(c.points)}` : '–'}</td>
          <td className="px-2 py-1.5 text-right whitespace-nowrap text-gray-600">{c.lastIssue ? thaiDate(c.lastIssue) : 'ยังไม่มี'}</td>
        </tr>); })}</tbody>
    </table>
  );
}

function Heatmap({ companies, months }: { companies: FaOverviewCompany[]; months: string[] }) {
  const max = Math.max(1, ...companies.flatMap(c => c.months.map(m => m.tickets)));
  const rows = [...companies].sort((a, b) => sum(b.months.map(m => m.tickets)) - sum(a.months.map(m => m.tickets)) || a.short.localeCompare(b.short));
  return (
    <table className="text-xs border-separate" style={{ borderSpacing: 3 }}>
      <thead><tr><th />{months.map(m => <th key={m} className="font-normal text-gray-500 px-1 whitespace-nowrap">{thaiPeriod(m).split(' ')[0]}</th>)}<th className="font-medium text-gray-600 pl-2 text-right">รวม</th></tr></thead>
      <tbody>{rows.map(c => (
        <tr key={c.id}><td className="pr-2 text-gray-700 whitespace-nowrap">{c.short}</td>
          {months.map(month => { const v = c.months.find(m => m.month === month)?.tickets || 0; const a = v ? 0.15 + 0.85 * (v / max) : 0; return (
            <td key={month} title={`${c.short} · ${thaiPeriod(month)} · ${fmtInt(v)} ใบ`} className="w-9 h-7 text-center rounded tabular-nums" style={{ background: v ? `rgba(78,121,167,${a.toFixed(2)})` : '#F7F7F7', color: a > 0.55 ? '#fff' : VIZ.text }}>{v || ''}</td>); })}
          <td className="pl-2 text-right font-semibold tabular-nums">{fmtInt(sum(c.months.map(m => m.tickets)))}</td>
        </tr>))}</tbody>
    </table>
  );
}
