'use client';

import Link from 'next/link';
import { useState } from 'react';
import { healthShort, type HealthGroupId } from '@/lib/first-aid/health';
import { CLUSTER_PEOPLE, WATCH_DAYS, WATCH_RULES, daysOf, type HealthWatch } from '@/lib/first-aid/health-watch';
import type { Register } from '@/lib/first-aid/register';
import type { Visit } from '@/lib/first-aid/visits';
import { VIZ, addDays, fmtInt, thaiDate } from '../../_components/fa';
import { Cells, LeftCard, TONE, card, columns, fine, labelled, plainButton, rule } from './look';
import { dayMonth } from './matrix';

const RULE_TEXT = WATCH_RULES.map(r => `${r.visits} วันใน ${r.days} วัน`).join(' หรือ ');
const WARM = '#C2620C';
const PAIRS = 6;

/**
 * People who come for medicine often — the only part of the report that names anyone. For whoever looks after the
 * cabinet, so they can ask how the person is. Every point of the company is counted together, whichever point is
 * chosen above, and there is nothing to export or print here on purpose.
 */
export function WatchTab({ watch, register }: { watch: HealthWatch; register: Register }) {
  const [chosen, setChosen] = useState('');
  const often = watch.people.filter(p => p.level === 'watch'); const near = watch.people.filter(p => p.level === 'near');
  const people = [...often, ...near].map(p => ({ id: `p:${p.key}`, ...p }));
  const clusters = watch.clusters.map(c => ({ id: `c:${c.department}:${c.group}`, ...c }));
  const pairs = watch.similar.map(names => ({ id: `s:${names.map(n => n.key).join(':')}`, names }));
  const ids = [...people.map(p => p.id), ...clusters.map(c => c.id), ...pairs.map(p => p.id)];
  // What needs a look is opened by itself: the person who came most often, else the first department.
  const current = ids.includes(chosen) ? chosen : (often.length ? `p:${often[0].key}` : clusters[0]?.id) || '';
  const person = people.find(p => p.id === current); const cluster = clusters.find(c => c.id === current); const pair = pairs.find(p => p.id === current);
  const shown = person?.visits || cluster?.visits || pair?.names.flatMap(n => n.visits).sort((a, b) => a.date.localeCompare(b.date)) || [];

  const at = (date: string) => ((Date.parse(date) - Date.parse(watch.from)) / 86400000 + 0.5) / WATCH_DAYS * 100;
  const recent = (WATCH_RULES[0].days / WATCH_DAYS) * 100;
  const firsts = Array.from({ length: WATCH_DAYS }, (_, i) => addDays(watch.from, i)).filter(d => d.endsWith('-01'));
  const track = (visits: Visit[], fill: string) => (
    <span aria-hidden="true" className="relative block min-h-[34px] max-sm:mx-1.5 max-sm:mb-2">
      <span className="absolute inset-y-0 right-0 bg-[#4E79A7]/[.09]" style={{ width: `${recent}%` }} /><span className="absolute inset-x-0 top-1/2 h-px bg-[#D5DAE0]" />
      {daysOf(visits).map(d => <i key={d} title={thaiDate(d)} className="absolute top-1/2 h-[11px] w-[11px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-white" style={{ left: `${at(d)}%`, background: fill }} />)}
    </span>);
  const line = (id: string, label: string, sub: string, numbers: { n: number; width: string; warm: boolean }[], visits: Visit[], fill: string) => (
    <button key={id} type="button" aria-pressed={current === id} onClick={() => setChosen(id)} className={`${labelled} min-h-[54px] w-full border-t text-left hover:bg-[#F1F4F7] ${rule}`} style={{ background: current === id ? TONE.picked : undefined }}>
      <span className="flex min-w-0 items-center py-1.5 pl-2 pr-3"><span className="flex min-w-0 flex-1 flex-col"><strong className="truncate" title={label}>{label}</strong><span className={`truncate ${fine}`}>{sub}</span></span>
        {numbers.map((x, i) => <strong key={i} className="text-center text-lg" style={{ width: x.width, color: x.warm ? TONE.warn : TONE.soft }}>{fmtInt(x.n)}</strong>)}</span>
      {track(visits, fill)}
    </button>);
  const heading = (label: string, right: [string, string][], top = false) => (
    <div className={`${labelled} ${fine}`}><div className="flex items-end whitespace-nowrap pb-1 pl-2 pr-3"><span className="flex-1">{label}</span>{right.map(([t, width]) => <span key={t} className="text-center" style={{ width }}>{t}</span>)}</div>
      {top ? <div className="relative h-[22px] max-sm:hidden"><span className="absolute right-0 top-0 text-center" style={{ width: `${recent}%` }}>{WATCH_RULES[0].days} วันล่าสุด</span></div> : <div className="max-sm:hidden" />}</div>);
  const nobody = watch.unnamed > 0 && watch.named === 0;

  const tally = new Map<HealthGroupId, Set<string>>(); for (const v of shown) tally.set(v.group, (tally.get(v.group) || new Set()).add(v.date));
  const complaints = [...tally].map(([id, days]) => ({ id, days: days.size })).sort((a, b) => b.days - a.days); const repeated = person ? complaints.filter(c => c.days >= 3) : [];
  const advice = person ? (repeated.length ? `${repeated.map(c => healthShort(c.id)).join(' และ ')} ซ้ำหลายครั้ง ควรถามว่าเป็นต่อเนื่องหรือไม่ และแนะนำให้พบแพทย์` : 'ควรถามว่าอาการเป็นอย่างไร และแนะนำให้พบแพทย์ถ้ายังไม่ดีขึ้น')
    : cluster ? 'อาจมาจากลักษณะงานหรือสภาพแวดล้อม ควรดูที่หน้างาน ไม่ใช่ที่ตัวบุคคล'
      : 'ถ้าเป็นคนเดียวกัน ให้เพิ่มชื่อที่ถูกในทะเบียนพนักงาน (eashe.org) แล้วระบบจะนับรวมเป็นคนเดียวเอง ทั้งใบเก่าและใบใหม่';

  return (<>
    <p className="rounded-xl border border-[#C9D7E6] bg-[#F0F5FA] px-3.5 py-2.5 text-[#27466B]"><strong>หน้านี้มีชื่อคน</strong> ใช้สอบถามอาการและแนะนำให้พบแพทย์เท่านั้น ไม่ใช้ประเมินผลงานหรือการลา ไม่ส่งต่อ จึงไม่มีปุ่มส่งออก</p>
    <div className={shown.length ? columns : ''}>
      <LeftCard label={`ภาพรวม ${WATCH_DAYS} วัน`} sticky={shown.length > 0} className={`${card} [--lab:252px]`}>{/* names need the wide label column on every screen */}
        <Cells cells={[
          { key: 'often', label: 'มาบ่อยเกินเกณฑ์', value: fmtInt(often.length), unit: 'คน', sub: RULE_TEXT, tone: often.length ? TONE.warn : TONE.faint },
          { key: 'near', label: 'ใกล้ถึงเกณฑ์', value: fmtInt(near.length), unit: 'คน', sub: 'ขาดอีก 1–2 วัน', tone: near.length ? TONE.ink : TONE.faint },
          { key: 'same', label: 'ป่วยอาการเดียวกันในแผนก', value: fmtInt(clusters.length), unit: 'เรื่อง', sub: `${CLUSTER_PEOPLE} คนขึ้นไปใน ${WATCH_RULES[0].days} วัน`, tone: clusters.length ? TONE.warn : TONE.faint },
          { key: 'unnamed', label: 'ใบที่ไม่มีชื่อ', value: fmtInt(watch.unnamed), unit: 'ครั้ง', sub: watch.unnamed ? 'ติดตามรายคนไม่ได้' : 'ระบุชื่อครบทุกครั้ง', tone: watch.unnamed ? TONE.ink : TONE.faint },
        ]} first="minmax(0, 1fr)" />
        {!people.length && !clusters.length && (
          <div className="flex flex-col items-center gap-3 px-4 py-9 text-center text-[#4B5563]">
            <span>{nobody ? `ยังดูรายคนไม่ได้ เพราะ ${fmtInt(watch.unnamed)} ครั้งใน ${WATCH_DAYS} วันนี้ไม่มีชื่อผู้เบิก` : 'ไม่มีคนที่มาบ่อยเกินเกณฑ์ และไม่มีแผนกที่ป่วยพร้อมกันหลายคน'}</span>
            {nobody && <Link href="/first-aid/settings" className={plainButton}>ตั้งให้ต้องระบุชื่อผู้เบิก</Link>}
          </div>)}
        {([['มาบ่อยเกินเกณฑ์', often, WARM], ['ใกล้ถึงเกณฑ์', near, VIZ.primary]] as const).map(([label, list, fill], i) => list.length > 0 && (
          <div key={label} className="px-4 pb-2.5 pt-3.5">
            {heading(label, WATCH_RULES.map(r => [`${r.days} วัน`, '46px'] as [string, string]), i === 0 || !often.length)}
            {list.map(p => line(`p:${p.key}`, p.name, p.department || 'ไม่ระบุแผนก', p.counts.map(n => ({ n, width: '46px', warm: p.level === 'watch' })), p.visits, fill))}
          </div>))}
        {clusters.length > 0 && (
          <div className="px-4 pb-2.5 pt-1.5">
            {heading('อาการเดียวกันในแผนก', [['คน', '92px']], !people.length)}
            {clusters.map(c => line(c.id, healthShort(c.group), c.department, [{ n: c.people, width: '92px', warm: true }], c.visits, WARM))}
          </div>)}
        {people.length + clusters.length > 0 && <div className={`${labelled} px-4 pb-3`}><div className="max-sm:hidden" /><div aria-hidden="true" className="relative h-[18px] text-[11.5px] text-[#5B6470] max-sm:mx-1.5">{firsts.map(d => <span key={d} className="absolute whitespace-nowrap" style={{ left: `${at(d) - 50 / WATCH_DAYS}%` }}>{dayMonth(d)}</span>)}</div></div>}
        {pairs.length > 0 && (
          <div className={`border-t px-4 py-2.5 ${rule}`}>
            <p>ชื่อคล้ายกัน {fmtInt(pairs.length)} คู่ ต่างกัน 1 ตัวอักษร อาจเป็นคนเดียวกัน</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">{pairs.slice(0, PAIRS).map(p => <button key={p.id} type="button" aria-pressed={current === p.id} onClick={() => setChosen(p.id)} className={`${plainButton} h-auto! min-h-9 whitespace-normal! py-1.5 text-left max-sm:min-h-11`} style={{ background: current === p.id ? TONE.picked : undefined }}>{p.names.map(n => n.name).join(' กับ ')}</button>)}{pairs.length > PAIRS && <span className={`self-center ${fine}`}>และอีก {fmtInt(pairs.length - PAIRS)} คู่</span>}</div>
          </div>)}
        {watch.merged.length > 0 && (
          <div className={`border-t px-4 py-2.5 ${rule}`}>
            <p>พิมพ์ชื่อไม่ตรงทะเบียน {fmtInt(watch.merged.length)} แบบ นับเป็นคนในทะเบียนแล้ว</p>
            <ul className="mt-1 text-[13px] text-[#5B6470]">{watch.merged.slice(0, PAIRS).map(m => <li key={m.typed}>{m.typed} → <span className="text-[#1F2937]">{m.name}</span></li>)}{watch.merged.length > PAIRS && <li>และอีก {fmtInt(watch.merged.length - PAIRS)} แบบ</li>}</ul>
          </div>)}
        <p className={`border-t px-4 pb-3 pt-2.5 ${rule} ${fine}`}>1 จุด = 1 วันที่มาเบิกเพราะเจ็บป่วยหรือมีแผล · แถบสี = {WATCH_RULES[0].days} วันล่าสุด · คนเดียวกันนับครั้งเดียว แม้พิมพ์แผนก เว้นวรรค หรือคำนำหน้าต่างกัน หรือชื่อผิดจากทะเบียนไป 1 ตัวอักษร · นับรวมทุกจุดของบริษัท · เกณฑ์นี้ใช้เริ่มสอบถาม ไม่ใช่การวินิจฉัย</p>
      </LeftCard>

      {shown.length > 0 && (
        <section aria-label="รายละเอียด" className={card}>
          <div className={`flex flex-col gap-2 border-b px-4 pb-3.5 pt-3 ${rule}`}>
            <div><h2 className="text-[17px] font-bold leading-[26px]">{person ? person.name : cluster ? healthShort(cluster.group) : 'ชื่อคล้ายกัน'}</h2>
              <span className="text-[13px] text-[#5B6470]">{person ? [person.department, `มา ${fmtInt(person.counts[0])} วันใน ${WATCH_RULES[0].days} วัน`, `${fmtInt(person.counts[1])} วันใน ${WATCH_RULES[1].days} วัน`].filter(Boolean).join(' · ') : cluster ? `${cluster.department} · ${fmtInt(cluster.people)} คนใน ${WATCH_RULES[0].days} วัน` : 'ต่างกัน 1 ตัวอักษร'}</span></div>
            {pair ? <ul className="flex flex-col gap-1">{pair.names.map(n => <li key={n.key}><strong>{n.name}</strong> <span className="text-[13px] text-[#5B6470]">{[n.department, `${fmtInt(n.visits.length)} ครั้ง`, register.byKey.has(n.key) ? 'ตรงกับทะเบียนพนักงาน' : 'ไม่พบในทะเบียนพนักงาน'].filter(Boolean).join(' · ')}</span></li>)}</ul>
              : <div className="flex flex-wrap gap-1.5">{complaints.map(c => { const hot = repeated.includes(c); return <span key={c.id} className="rounded-full px-2.5 py-[3px] text-[13px]" style={{ background: hot ? '#FCE8D2' : '#EEF1F4', color: hot ? '#7A420C' : TONE.ink }}>{healthShort(c.id)} <strong>{fmtInt(c.days)}</strong> วัน</span>; })}</div>}
            <p>{advice}</p>
          </div>
          <ul className="px-4 pb-2 pt-1">{[...shown].reverse().map((v, i) => (
            <li key={v.id} className={`grid grid-cols-[54px_minmax(0,1fr)] gap-x-2.5 py-2 ${i ? 'border-t border-[#EEF0F3]' : ''}`}><strong className="text-[13.5px]">{dayMonth(v.date)}</strong>
              <span className="flex min-w-0 flex-col"><span>{healthShort(v.group)}{v.source === 'medicine' && v.pile !== 'supply' && <span className={fine}> (ดูจากยา)</span>}{!person && <span className="text-[#4B5563]"> · {v.name || 'ไม่ระบุชื่อ'}</span>}</span><span className="text-[13px] text-[#5B6470]">{v.lines.map(l => l.name).join(', ')}</span></span></li>))}</ul>
        </section>)}
    </div>
  </>);
}
