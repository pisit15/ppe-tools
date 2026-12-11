'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, HeartPulse, ShieldCheck, Users } from 'lucide-react';
import type { FaEvent } from '@/lib/first-aid/types';
import { WATCH_DAYS, WATCH_RULES, healthWatch, type WatchPerson } from '@/lib/first-aid/health-watch';
import { Spinner, VIZ, fmtInt, thaiDate, useFa } from '../../_components/fa';

const card = 'bg-white rounded-xl border border-gray-100 shadow-sm print:break-inside-avoid print:border-gray-300 print:shadow-none';
const exact = { printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' } as const;
const RULE_TEXT = WATCH_RULES.map(r => `${r.visits} ครั้งใน ${r.days} วัน`).join(' หรือ ');
const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86400000);

/**
 * People who come for medicine often — the only report that names anyone. For whoever looks after the cabinet, so they
 * can ask how the person is; every point of the company is counted together, whichever point is chosen above.
 */
export function WatchTab({ events }: { events: FaEvent[] | null }) {
  const { state } = useFa();
  const [open, setOpen] = useState('');
  const watch = useMemo(() => (state && events ? healthWatch(events, [...state.items, ...state.archivedItems], state.asOf) : null), [events, state]);
  if (!state) return null;
  if (!watch) return <Spinner />;
  const listed = watch.people.filter(p => p.level === 'watch'); const near = watch.people.filter(p => p.level === 'near');
  const total = watch.namedTickets + watch.unnamedTickets;
  return (
    <div className="space-y-4" style={exact}>
      <section className="rounded-xl border px-4 py-3 text-sm" style={{ borderColor: `${VIZ.primary}55`, background: `${VIZ.primary}0D` }}>
        <div className="flex items-start gap-2.5"><ShieldCheck size={18} className="mt-0.5 shrink-0" style={{ color: VIZ.primary }} />
          <div><b className="text-gray-900">ข้อมูลสุขภาพรายบุคคล — ใช้เพื่อดูแลสุขภาพเท่านั้น</b>
            <p className="mt-0.5 text-gray-700">ใช้สอบถามอาการและแนะนำให้พบแพทย์ ไม่ใช้ประเมินผลงานหรือการลา · ไม่ส่งต่อรายชื่อนี้ออกนอกผู้ดูแลยาของบริษัท · หน้าภาพรวมทุกบริษัทและสรุปรายเดือนไม่มีรายชื่อ</p></div></div>
      </section>

      <section className="grid grid-cols-2 lg:grid-cols-4 print:grid-cols-4 gap-2 sm:gap-3">
        <Tile icon={<HeartPulse size={18} />} tone={listed.length ? VIZ.secondary : VIZ.positive} label="เข้าเกณฑ์ติดตาม" value={listed.length} unit="คน" note={RULE_TEXT} />
        <Tile icon={<Users size={18} />} tone={VIZ.primary} label="ใกล้ถึงเกณฑ์" value={near.length} unit="คน" note="ขาดอีก 1–2 ครั้ง" />
        <Tile tone={VIZ.lightText} label="ใบจ่ายยาเพราะอาการเจ็บป่วย" value={total} unit="ใบ" note={`${thaiDate(watch.from, { short: true })} – ${thaiDate(watch.to, { short: true })} (${WATCH_DAYS} วัน)`} />
        <Tile tone={watch.unnamedTickets ? VIZ.secondary : VIZ.lightText} label="ไม่ระบุตัวผู้รับยา" value={watch.unnamedTickets} unit="ใบ" note={watch.unnamedTickets ? 'ติดตามรายคนไม่ได้' : 'ระบุตัวครบทุกใบ'} />
      </section>

      <section className={card}>
        <div className="px-4 py-3 border-b border-gray-100">
          <h3 className="font-semibold text-gray-900">ผู้ที่ควรสอบถามอาการ <span className="text-sm font-normal text-gray-500">· {fmtInt(listed.length)} คน</span></h3>
          <p className="text-xs text-gray-600">เบิกยาเพราะอาการเจ็บป่วยตั้งแต่ {RULE_TEXT} · 1 ครั้ง = 1 วันที่มาเบิก (หลายใบในวันเดียวนับครั้งเดียว) · ไม่นับการเติมกล่องยา หน้ากาก หรือวัสดุ · นับรวมทุกจุดของบริษัท</p>
        </div>
        {listed.length === 0 ? <p className="px-4 py-10 text-center text-sm text-gray-600">ไม่มีผู้ที่เข้าเกณฑ์ในช่วง {WATCH_DAYS} วันที่ผ่านมา</p>
          : <ul className="divide-y divide-gray-100">{listed.map(p => <PersonRow key={p.key} p={p} today={watch.to} open={open === p.key} toggle={() => setOpen(k => (k === p.key ? '' : p.key))} />)}</ul>}
      </section>

      {near.length > 0 && (
        <section className={card}>
          <div className="px-4 py-3 border-b border-gray-100"><h3 className="font-semibold text-gray-900">ใกล้ถึงเกณฑ์ <span className="text-sm font-normal text-gray-500">· {fmtInt(near.length)} คน</span></h3><p className="text-xs text-gray-600">ยังไม่ต้องทำอะไร — ถ้ามาเบิกอีก 1–2 ครั้งจะขึ้นรายการด้านบน</p></div>
          <ul className="divide-y divide-gray-100">{near.map(p => <PersonRow key={p.key} p={p} today={watch.to} open={open === p.key} toggle={() => setOpen(k => (k === p.key ? '' : p.key))} />)}</ul>
        </section>)}

      {watch.clusters.length > 0 && (
        <section className={`${card} p-4`}>
          <h3 className="font-semibold text-gray-900">อาการเดียวกันหลายคนในแผนกเดียว · {WATCH_RULES[0].days} วัน</h3>
          <p className="text-xs text-gray-600">ตั้งแต่ 3 คนขึ้นไป — อาจมาจากลักษณะงานหรือสภาพแวดล้อม ควรดูที่หน้างาน ไม่ใช่ที่ตัวบุคคล · แสดงเป็นจำนวน ไม่มีชื่อ</p>
          <ul className="mt-2 divide-y divide-gray-100 text-sm">{watch.clusters.map(c => (
            <li key={`${c.department}-${c.group}`} className="flex flex-wrap items-center justify-between gap-2 py-1.5"><span><b className="text-gray-900">{c.department}</b> <span className="text-gray-600">· {c.group}</span></span><span className="tabular-nums text-gray-700">{fmtInt(c.people)} คน · {fmtInt(c.visits)} ครั้ง</span></li>))}</ul>
        </section>)}

      <p className="text-xs text-gray-500">เกณฑ์นี้เป็นจุดเริ่มต้นสำหรับการสอบถาม ไม่ใช่การวินิจฉัย · ข้อมูลที่นำเข้าจาก Excel และใบที่ผู้รับยาเป็น “ไม่ระบุ” ไม่มีชื่อ จึงไม่อยู่ในรายการ · ผู้ที่หยิบเองผ่าน QR โดยพิมพ์ชื่อเอง (ไม่ได้เลือกจากทะเบียนพนักงาน) อาจถูกนับแยกเป็นหลายคน</p>
    </div>
  );
}

function Tile({ icon, tone, label, value, unit, note }: { icon?: React.ReactNode; tone: string; label: string; value: number; unit: string; note: string }) {
  return (
    <div className="rounded-xl border border-gray-100 bg-white px-4 py-3 shadow-sm print:border-gray-300 print:shadow-none">
      <div className="flex items-center gap-2 text-xs text-gray-600">{icon && <span className="inline-flex h-7 w-7 items-center justify-center rounded-full" style={{ background: `${tone}1F`, color: tone }}>{icon}</span>}{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums" style={{ color: value ? (tone === VIZ.lightText ? VIZ.text : tone) : VIZ.muted }}>{fmtInt(value)} <span className="text-xs font-normal text-gray-500">{unit}</span></div>
      <div className="text-xs text-gray-600">{note}</div>
    </div>
  );
}

function PersonRow({ p, today, open, toggle }: { p: WatchPerson; today: string; open: boolean; toggle: () => void }) {
  const tone = p.level === 'watch' ? VIZ.secondary : VIZ.primary;
  const end = dayNumber(today); const repeat = p.groups[0] && p.groups[0].visits >= 3 ? p.groups[0] : null;
  return (
    <li className="print:break-inside-avoid">
      <button type="button" onClick={toggle} aria-expanded={open} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 text-left hover:bg-gray-50/70 lg:grid-cols-[minmax(0,240px)_auto_minmax(0,1fr)_minmax(0,200px)_auto]" style={{ boxShadow: `inset 3px 0 0 ${tone}` }}>
        <span className="min-w-0"><b className="block truncate text-gray-900">{p.name || '—'}</b><span className="block truncate text-xs text-gray-500">{[p.code, p.department].filter(Boolean).join(' · ') || 'ไม่ระบุแผนก'}</span></span>
        <span className="flex items-center gap-3 whitespace-nowrap">{WATCH_RULES.map((r, i) => { const met = p.counts[i] >= r.visits; return (
          <span key={r.days} className="text-center"><span className="block text-lg font-semibold leading-none tabular-nums" style={{ color: met ? '#9A5410' : VIZ.text }}>{fmtInt(p.counts[i])}</span><span className="block text-[11px] text-gray-500">ใน {r.days} วัน</span></span>); })}</span>
        <span className="col-span-2 flex min-w-0 flex-wrap gap-1 lg:col-span-1">{p.groups.slice(0, 3).map(g => <span key={g.id} className="rounded-full px-2 py-0.5 text-xs" style={{ background: repeat?.id === g.id ? `${VIZ.secondary}22` : '#F3F4F6', color: repeat?.id === g.id ? '#9A5410' : VIZ.text }}>{g.label} <b className="tabular-nums">{fmtInt(g.visits)}</b></span>)}</span>
        {/* The long window as a line: one dot per visit, today at the right. */}
        <span className="relative col-span-2 block h-5 lg:col-span-1" aria-hidden="true"><span className="absolute inset-x-0 top-1/2 h-px bg-gray-200" /><span className="absolute top-0 h-full w-px bg-gray-300" style={{ left: `${(1 - WATCH_RULES[0].days / WATCH_DAYS) * 100}%` }} />
          {p.visits.map(v => <span key={v.date} className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white" style={{ left: `${Math.max(0, Math.min(100, (1 - (end - dayNumber(v.date)) / (WATCH_DAYS - 1)) * 100))}%`, background: tone }} />)}</span>
        <span className="col-start-2 row-start-1 flex items-center gap-2 justify-self-end whitespace-nowrap text-xs text-gray-600 lg:col-start-auto lg:row-start-auto"><span className="hidden sm:inline">ล่าสุด {thaiDate(p.lastVisit, { short: true })}</span><ChevronDown size={16} className={`text-gray-400 transition print:hidden ${open ? 'rotate-180' : ''}`} /></span>
      </button>
      {open && (
        <div className="border-t border-gray-100 bg-gray-50/60 px-4 py-3 text-sm">
          {repeat && <p className="mb-2 text-xs" style={{ color: '#9A5410' }}>อาการ “{repeat.label}” ซ้ำ {fmtInt(repeat.visits)} ครั้งใน {WATCH_DAYS} วัน — ควรถามว่าเป็นต่อเนื่องหรือไม่ และแนะนำให้พบแพทย์</p>}
          <table className="w-full text-sm"><thead><tr className="text-xs text-gray-500"><th className="py-1 pr-3 text-left font-medium">วันที่</th><th className="py-1 pr-3 text-left font-medium">อาการ</th><th className="py-1 text-left font-medium">ยาที่เบิก</th></tr></thead>
            <tbody>{p.visits.map(v => <tr key={v.date} className="border-t border-gray-100 align-top"><td className="py-1 pr-3 whitespace-nowrap text-gray-700">{thaiDate(v.date, { short: true })}</td><td className="py-1 pr-3 text-gray-900">{v.groups.map(g => g.label).join(', ')}</td><td className="py-1 text-gray-600">{v.items.join(', ')}</td></tr>)}</tbody></table>
          {p.items.length > 0 && <p className="mt-2 text-xs text-gray-600">ยาที่เบิกบ่อย: {p.items.map(i => `${i.name} ${fmtInt(i.visits)} ครั้ง`).join(' · ')}</p>}
        </div>)}
    </li>
  );
}
