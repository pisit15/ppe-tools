'use client';

import { useMemo, useState } from 'react';
import { ItemImage, ToastView, VIZ, btnSecondary, errMsg, expiryDays, fmtInt, manage, openedContainers, openedUseLabel, shiftPeriod, thaiDate, thaiPeriod, useFa, useToast } from '../../_components/fa';
import { Columns } from '../../_components/charts';

const card = 'bg-white rounded-xl border border-gray-100 shadow-sm print:break-inside-avoid print:border-gray-300 print:shadow-none';
const h = 'font-semibold text-gray-900';
const exact = { printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' } as const;
type Bucket = { key: string; label: string; sub?: string; tone: string; test: (expiry: string, days: number) => boolean };

/** What runs out of date and when: opened bottles first, then every lot of the next 12 months on a month-by-month line. */
export function ExpiryTab() {
  const { state, scope, company, refresh } = useFa();
  const { toast, setToast } = useToast();
  const [busyKey, setBusyKey] = useState('');
  const [pick, setPick] = useState('');
  const asOf = state?.asOf || '';
  const buckets = useMemo<Bucket[]>(() => {
    if (!asOf) return [];
    const now = asOf.slice(0, 7);
    return [
      { key: 'expired', label: 'หมดแล้ว', tone: VIZ.accent, test: (_e, d) => d < 0 },
      ...Array.from({ length: 12 }, (_, i) => { const month = shiftPeriod(now, i); const [name, year] = thaiPeriod(month).split(' '); return { key: month, label: name, sub: i === 0 || month.endsWith('-01') ? year : undefined, tone: i === 0 ? VIZ.accent : i <= 2 ? VIZ.secondary : VIZ.primary, test: (e: string, d: number) => d >= 0 && e.startsWith(month) }; }),
    ];
  }, [asOf]);
  if (!state) return null;
  const opened = state.items.filter(i => i.dispenseMode === 'shared').flatMap(i => openedContainers(state, i.id, scope).map(o => ({ item: i, o }))).sort((a, b) => (a.o.until || '9999').localeCompare(b.o.until || '9999'));
  async function closeOpened(itemId: string, locationId: string) {
    setBusyKey(`${itemId}:${locationId}`);
    try { await manage(company, { action: 'close-opened', itemId, locationId }); await refresh(); setToast({ type: 'success', msg: 'บันทึกว่าทิ้งขวดที่เปิดแล้ว' }); }
    catch (e) { setToast({ type: 'error', msg: errMsg(e) }); } finally { setBusyKey(''); }
  }
  const days = (expiry: string | null) => expiryDays(expiry, state.asOf) ?? 999;
  const lots = state.lots.filter(l => l.quantity > 0 && l.expiry && (scope === 'all' || l.locationId === scope) && days(l.expiry) <= 366).sort((a, b) => a.expiry!.localeCompare(b.expiry!));
  const inBucket = (b: Bucket) => lots.filter(l => b.test(l.expiry!, days(l.expiry)));
  const chosen = buckets.find(b => b.key === pick);
  const shown = chosen ? inBucket(chosen) : lots;
  const count = (test: (d: number) => boolean) => lots.filter(l => test(days(l.expiry))).length;
  const tiles = [
    { label: 'หมดอายุแล้ว', n: count(d => d < 0), color: VIZ.accent, hint: 'นำออกและตัดทิ้ง' },
    { label: 'ภายใน 30 วัน', n: count(d => d >= 0 && d <= 30), color: VIZ.accent, hint: 'ใช้ก่อน / สั่งทดแทน' },
    { label: '31–90 วัน', n: count(d => d > 30 && d <= 90), color: VIZ.secondary, hint: 'เตรียมสั่งทดแทน' },
    { label: '91–365 วัน', n: count(d => d > 90), color: VIZ.text, hint: 'ยังไม่ต้องทำอะไร' },
  ];
  const pending = state.lots.filter(l => l.quantity > 0 && !l.expiry && (scope === 'all' || l.locationId === scope) && state.items.find(i => i.id === l.itemId)?.trackExpiry).length;
  return (
    <div className="space-y-4" style={exact}>
      <section className="grid grid-cols-2 lg:grid-cols-4 print:grid-cols-4 gap-2 sm:gap-3">{tiles.map(t => (
        <div key={t.label} className="rounded-xl border bg-white px-4 py-3 shadow-sm print:shadow-none" style={{ borderColor: t.n && t.color === VIZ.accent ? `${VIZ.accent}66` : '#F1F1F1', background: t.n && t.color === VIZ.accent ? `linear-gradient(0deg, ${VIZ.accent}0D, ${VIZ.accent}0D), #fff` : '#fff' }}>
          <div className="text-xs text-gray-600">{t.label}</div>
          <div className="text-2xl font-semibold tabular-nums" style={{ color: t.n ? t.color : VIZ.muted }}>{fmtInt(t.n)} <span className="text-xs font-normal text-gray-500">ล็อต</span></div>
          <div className="text-xs text-gray-600">{t.hint}</div>
        </div>))}</section>

      {opened.length > 0 && (
        <section className={`${card} overflow-x-auto`}>
          <div className="px-4 py-3 border-b border-gray-100"><h3 className={h}>ขวด / หลอดที่เปิดใช้อยู่</h3><p className="text-xs text-gray-600">ยาแบ่งใช้ — นับอายุหลังเปิดแยกจากวันหมดอายุบนฉลาก · ใช้หมดหรือทิ้งแล้วให้กด “ทิ้งแล้ว” เพื่อเริ่มนับขวดใหม่</p></div>
          <table className="w-full text-sm"><thead><tr className="text-xs text-gray-600 bg-gray-50/80"><th className="text-left font-medium px-4 py-2">ยา</th><th className="text-left font-medium px-2 py-2 hidden sm:table-cell">จุด · ล็อต</th><th className="text-left font-medium px-2 py-2">เปิดเมื่อ</th><th className="text-left font-medium px-2 py-2">ใช้ได้ถึง</th><th className="px-2 py-2 print:hidden" /></tr></thead>
            <tbody>{opened.map(({ item, o }) => { const c = o.expired ? VIZ.accent : o.days !== null && o.days <= 7 ? '#9A5410' : VIZ.text; const key = `${item.id}:${o.locationId}`; return (
              <tr key={key} className="border-t border-gray-50" style={o.expired ? { background: `${VIZ.accent}0A` } : undefined}><td className="px-4 py-1.5"><div className="flex items-center gap-2"><ItemImage item={item} size={26} rounded={6} /><span className="font-medium text-gray-900">{item.name}</span></div></td><td className="px-2 py-1.5 text-gray-500 hidden sm:table-cell">{state.locations.find(x => x.id === o.locationId)?.name}{o.lotCode ? ` · ${o.lotCode}` : ''}</td><td className="px-2 py-1.5 whitespace-nowrap">{thaiDate(o.openedAt)}{openedUseLabel(o) && <span className="block text-xs" style={{ color: o.nearlyEmpty ? '#9A5410' : VIZ.lightText }}>{openedUseLabel(o)}{o.nearlyEmpty ? ' · ใกล้หมด' : ''}</span>}</td><td className="px-2 py-1.5 whitespace-nowrap" style={{ color: c }}>{o.until ? <>{thaiDate(o.until)}<span className="text-xs"> · {o.expired ? `เกินกำหนด ${-(o.days ?? 0)} วัน — ทิ้ง` : `อีก ${o.days} วัน`}</span></> : <span className="text-gray-500">ไม่กำหนด</span>}</td><td className="px-2 py-1.5 text-right print:hidden">{state.permissions.canManage && <button type="button" className={btnSecondary} disabled={busyKey === key} onClick={() => void closeOpened(item.id, o.locationId)}>ทิ้งแล้ว</button>}</td></tr>); })}</tbody></table>
        </section>)}

      <section className={`${card} p-4`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2"><div><h3 className={h}>ล็อตที่จะหมดอายุ · รายเดือน</h3><p className="text-xs text-gray-600">จำนวนล็อตที่มีของเหลืออยู่ · แตะแท่งเพื่อดูเฉพาะเดือนนั้น</p></div>{chosen && <button type="button" className="text-xs font-medium underline print:hidden" style={{ color: VIZ.primary }} onClick={() => setPick('')}>ดูทั้งหมด</button>}</div>
        <div className="mt-2 overflow-x-auto"><div className="min-w-[560px] print:min-w-0"><Columns label="ล็อตที่จะหมดอายุรายเดือน" height={130} onPick={key => setPick(p => (p === key ? '' : key))} rows={buckets.map(b => ({ key: b.key, label: b.label, sub: b.sub ?? '', value: inBucket(b).length, tone: b.tone, on: pick ? pick === b.key : undefined }))} /></div></div>
        {pending > 0 && <p className="mt-2 text-xs" style={{ color: '#9A5410' }}>ยังมี {fmtInt(pending)} ล็อตที่ไม่ได้ใส่วันหมดอายุ จึงไม่อยู่ในกราฟนี้ และยังจ่ายไม่ได้ — ใส่วันหมดอายุที่หน้ารายการยา</p>}
      </section>

      <section className={`${card} overflow-x-auto print:break-inside-auto`}>
        <div className="px-4 py-3 border-b border-gray-100"><h3 className={h}>{chosen ? (chosen.key === 'expired' ? 'ล็อตที่หมดอายุแล้ว' : `ล็อตที่หมดอายุใน${thaiPeriod(chosen.key, true)}`) : 'ล็อตที่หมดอายุแล้ว และจะหมดใน 12 เดือน'} <span className="text-sm font-normal text-gray-500">· {fmtInt(shown.length)} ล็อต</span></h3></div>
        {shown.length === 0 ? <p className="px-4 py-10 text-center text-sm text-gray-500">{chosen ? 'ไม่มีล็อตในช่วงนี้' : 'ไม่มีล็อตที่จะหมดอายุใน 12 เดือน'}</p> : (
          <table className="w-full text-sm"><thead><tr className="text-xs text-gray-600 bg-gray-50/80"><th className="text-left font-medium px-4 py-2">หมดอายุ</th><th className="text-left font-medium px-2 py-2">ยา</th><th className="text-left font-medium px-2 py-2 hidden sm:table-cell">จุด · ล็อต</th><th className="text-right font-medium px-2 py-2">คงเหลือ</th><th className="text-left font-medium px-4 py-2">ต้องทำอะไร</th></tr></thead>
            <tbody>{shown.map(l => { const it = state.items.find(i => i.id === l.itemId); const d = days(l.expiry); const tone = d <= 30 ? VIZ.accent : d <= 90 ? VIZ.secondary : VIZ.neutral; const fg = d <= 30 ? '#B4353A' : d <= 90 ? '#9A5410' : VIZ.lightText; return (
              <tr key={l.id} className="border-t border-gray-50 print:break-inside-avoid" style={d < 0 ? { background: `${VIZ.accent}0A` } : undefined}>
                <td className="px-4 py-1.5 whitespace-nowrap" style={{ boxShadow: `inset 3px 0 0 ${tone}` }}><span className="font-medium" style={{ color: d <= 90 ? fg : VIZ.text }}>{thaiDate(l.expiry)}</span><span className="block text-xs" style={{ color: fg }}>{d < 0 ? `หมดอายุแล้ว ${fmtInt(-d)} วัน` : d === 0 ? 'หมดอายุวันนี้' : `อีก ${fmtInt(d)} วัน`}</span></td>
                <td className="px-2 py-1.5"><div className="flex items-center gap-2">{it && <ItemImage item={it} size={26} rounded={6} />}<span className="font-medium text-gray-900">{it?.name || '—'}</span></div></td>
                <td className="px-2 py-1.5 text-gray-500 hidden sm:table-cell">{state.locations.find(x => x.id === l.locationId)?.name} · {l.code}</td>
                <td className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">{fmtInt(l.quantity)} {it?.unit}</td>
                <td className="px-4 py-1.5 text-xs"><span className="inline-block rounded-full px-2 py-0.5 font-medium" style={{ background: `${tone}22`, color: fg }}>{d < 0 ? 'นำออก แล้วตัดทิ้งที่หน้าตรวจนับ' : d <= 30 ? 'ใช้ให้หมดก่อน / สั่งทดแทน' : d <= 90 ? 'เตรียมสั่งทดแทน' : 'ปกติ'}</span></td>
              </tr>); })}</tbody></table>)}
      </section>
      <ToastView toast={toast} />
    </div>
  );
}
