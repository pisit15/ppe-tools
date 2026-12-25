'use client';

/**
 * The month on one A4 page, for the file or for management: what was dispensed and why, which departments, where the
 * stock stands, and two lines to sign. Counts only — department is the finest detail, nobody is named.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { healthShort } from '@/lib/first-aid/health';
import { healthWatch } from '@/lib/first-aid/health-watch';
import type { StockTodo } from '@/lib/first-aid/stock-todo';
import type { FaEvent, FaState } from '@/lib/first-aid/types';
import { PILE_LABEL, peopleIn, type Visit } from '@/lib/first-aid/visits';
import { FA_GREEN, KIND_LABEL, balance, fmtInt, thaiDate, thaiPeriod } from '../../_components/fa';
import { PILE_MARK, Stripes, TimeChart, columnOf, dayColumns, gridOf, lastDayOf, matrixRows, monthName, monthOf, tint } from './matrix';

const WIDTH = 794; const HEIGHT = 1122; // A4 at 96 dpi
const SYMPTOMS = 8; const LABEL = 176;
const h2 = 'text-[15px] font-bold leading-[22px]';
const Th = ({ children, right, width }: { children: ReactNode; right?: boolean; width: string }) => <th scope="col" className={`border-b border-[#9AA2AE] pb-1 text-[12.5px] font-normal text-[#4B5563] ${right ? 'pl-2 text-right' : 'pr-2 text-left'}`} style={{ width }}>{children}</th>;
const Td = ({ children, right, strong }: { children: ReactNode; right?: boolean; strong?: boolean }) => <td className={`border-b border-[#DDE1E6] py-1 align-top ${right ? 'whitespace-nowrap pl-2 text-right' : 'pr-2'} ${strong ? 'font-bold' : ''}`}>{children}</td>;
const Name = ({ children }: { children: ReactNode }) => <th scope="row" className="border-b border-[#DDE1E6] py-1 pr-2 text-left align-top font-normal">{children}</th>;

/** Give it a `key` per month and point: the size that makes it fit is worked out afresh for each. */
export function MonthPaper({ state, visits, events, first, period, scope, todo, preview }: {
  state: FaState; /** every point */ visits: Visit[]; events: FaEvent[]; first: string; period: string; scope: string; /** with the stock takes of `period` */ todo: StockTodo;
  /** true = shown on screen as a sheet; false = only there when the page is printed */ preview: boolean;
}) {
  const today = state.asOf; const running = period === today.slice(0, 7); const end = running ? today : lastDayOf(period);
  const mine = useMemo(() => visits.filter(v => scope === 'all' || v.locationId === scope), [visits, scope]);
  const month = useMemo(() => monthOf(mine, period, today, first), [mine, period, today, first]); const list = month.visits;
  // As it stood at the end of the month on the page, not today.
  const watch = useMemo(() => healthWatch(mine, end), [mine, end]);
  const cols = dayColumns(period, today, first); const symptoms = matrixRows(list, 'symptom', columnOf.day); const rows = symptoms.slice(0, symptoms.length > SYMPTOMS + 1 ? SYMPTOMS : undefined); const rest = symptoms.slice(rows.length); const most = Math.max(1, ...rows.flatMap(r => [...r.cells.values()]));
  const allMedicines = matrixRows(list, 'item', columnOf.day); const medicines = allMedicines.slice(0, rows.length > 6 ? 6 : 8); const allDepartments = matrixRows(list, 'department', columnOf.day); const departments = allDepartments.slice(0, 5); const points = todo.points.slice(0, 5);
  const staff = new Map<string, number>(); for (const e of state.employees) { const d = e.department.replace(/\s+/g, ' ').trim(); staff.set(d, (staff.get(d) || 0) + 1); }
  const left = (name: string) => { const items = state.items.filter(i => i.name.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase()); return items.length ? `${fmtInt(items.reduce((s, i) => s + balance(state, i.id, scope), 0))} ${items[0].unit}` : '–'; };
  const checked = (id: string) => state.inspections.filter(i => i.locationId === id && i.date.startsWith(period)).map(i => i.date).sort().pop();
  const versus = (id: '' | Visit['pile']) => { if (!month.before) return ''; const old = id ? month.before.visits.filter(v => v.pile === id) : month.before.visits; const people = id ? 0 : peopleIn(old); return `${month.before.label} ${fmtInt(old.length)}${people ? ` ครั้ง ${fmtInt(people)} คน` : ''}`; };

  const people = peopleIn(list); const ill = list.filter(v => v.pile === 'ill'); const often = watch.people.filter(p => p.level === 'watch'); const topIll = symptoms.find(r => r.visits[0].pile === 'ill');
  const summary = [
    list.length ? `มาเบิก ${fmtInt(list.length)} ครั้ง${people ? ` ${fmtInt(people)} คน` : ''}${month.before ? ` (${versus('')})` : ''}${topIll ? ` เจ็บป่วย ${fmtInt(ill.length)} ครั้ง มากที่สุดคือ${topIll.label} ${fmtInt(topIll.total)} ครั้ง` : ''}` : 'ไม่มีการบันทึกในเดือนนี้ ไม่ได้แปลว่าไม่มีคนป่วย',
    ...watch.clusters.slice(0, 2).map(c => `${healthShort(c.group)} ${fmtInt(c.people)} คนในแผนก ${c.department} ภายใน 30 วัน ควรดูที่หน้างาน`),
    ...(often.length ? [`${fmtInt(often.length)} คนมาบ่อยเกินเกณฑ์ (มากที่สุด ${fmtInt(often[0].counts[0])} วันใน 30 วัน) ผู้ดูแลยาควรสอบถามอาการ`] : []),
    `${todo.expired.length ? `มีของหมดอายุในตู้ ${fmtInt(todo.expired.length)} ล็อต ต้องตัดทิ้ง` : 'ไม่มีของหมดอายุในตู้'} ${todo.uncounted.length ? `${running ? 'ยังไม่ตรวจนับ' : 'ไม่ได้ตรวจนับ'} ${fmtInt(todo.uncounted.length)} จาก ${fmtInt(todo.points.length)} จุด${todo.uncounted.length <= 2 ? ` (${todo.uncounted.map(p => p.name).join(', ')})` : ''}` : todo.points.length ? 'ตรวจนับครบทุกจุด' : ''}`,
  ];
  const inferred = list.filter(v => v.source === 'medicine' && v.pile !== 'supply').length; const imported = list.some(v => v.channel === 'legacy');
  const note = [`1 ครั้ง = 1 คนมา 1 รอบ${imported ? ' (ข้อมูลจาก Excel ไม่มีชื่อคน)' : ''}`, inferred && !imported ? `${fmtInt(inferred)} ครั้งไม่ได้บอกอาการ ดูจากยาแทน` : '', 'จำนวนคงเหลือและสต๊อกเป็นของวันที่ออกรายงาน', 'ไม่มีชื่อบุคคลในรายงานนี้', `ออกเมื่อ ${thaiDate(today)}`].filter(Boolean);

  const moves = (['receive', 'dispose', 'transfer'] as const).map(kind => ({ kind, n: events.filter(e => e.kind === kind && !e.voided && e.date.startsWith(period) && (scope === 'all' || e.locationId === scope || e.destinationId === scope)).length })).filter(m => m.n);

  // One page, always: a month with unusually long names is drawn smaller, 3% at a time until it fits, rather than spilling onto a second sheet.
  const box = useRef<HTMLDivElement>(null); const body = useRef<HTMLDivElement>(null); const [fit, setFit] = useState(1); const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const el = body.current; const outer = box.current; if (!el || !outer) return;
    const measure = () => { const tall = el.scrollHeight; setFit(f => (tall > HEIGHT / f + 1 ? Math.max(0.6, f * 0.97) : f)); setZoom(preview ? Math.min(1, outer.clientWidth / WIDTH) : 1); };
    const watcher = new ResizeObserver(measure); watcher.observe(outer); watcher.observe(el); return () => watcher.disconnect();
  }, [preview]);

  return (
    <div ref={box} aria-hidden={!preview} className={preview ? 'min-w-0' : 'invisible fixed -left-[9999px] top-0 print:visible print:static'}>
      <div className="fa-paper-box mx-auto" style={{ width: WIDTH * zoom, height: HEIGHT * zoom }}>
      <article aria-label="รายงานประจำเดือน" className="fa-paper origin-top-left overflow-hidden bg-white text-[#1F2937] shadow-[0_1px_3px_rgba(16,24,40,.12),0_8px_24px_rgba(16,24,40,.08)] print:shadow-none" style={{ width: WIDTH, height: HEIGHT, transform: zoom < 1 ? `scale(${zoom})` : undefined }}>
        <div ref={body} className="flex origin-top-left flex-col gap-[17px] px-[50px] pb-[36px] pt-[44px] text-sm leading-[1.5] tabular-nums" style={{ width: WIDTH / fit, minHeight: HEIGHT / fit, transform: fit < 1 ? `scale(${fit})` : undefined }}>
          <header className="border-b-[3px] pb-3" style={{ borderColor: FA_GREEN }}>
            <h1 className="text-[23px] font-bold leading-8">รายงาน First Aid เดือน{thaiPeriod(period, true)}</h1>
            <p className="mt-0.5 text-[#4B5563]">{state.company.name}{state.company.name === state.company.short ? '' : ` (${state.company.short})`} · {scope === 'all' ? 'ทุกจุด' : state.locations.find(l => l.id === scope)?.name} · ข้อมูลถึงวันที่ {thaiDate(end)}</p>
          </header>
          <section><h2 className={h2} style={{ color: FA_GREEN }}>สรุป</h2><ul className="mt-1 list-disc pl-[18px] text-[15px] leading-6">{summary.map(t => <li key={t}>{t}</li>)}</ul></section>
          <section className="-ml-3.5 grid grid-cols-[1.35fr_1fr_1fr_1fr]">{(['', 'ill', 'wound', 'supply'] as const).map(id => { const n = id ? list.filter(v => v.pile === id).length : list.length; return (
            <div key={id} className={`px-3.5 ${id ? 'border-l border-[#C9CFD7]' : ''}`}>
              <div className="flex items-center gap-1.5 text-[13px] text-[#4B5563]">{id && <i aria-hidden="true" className="h-2.5 w-2.5 rounded-sm border-[1.5px]" style={{ background: PILE_MARK[id].fill, borderColor: PILE_MARK[id].line }} />}{id ? PILE_LABEL[id] : 'มาเบิกทั้งหมด'}</div>
              <div className="whitespace-nowrap"><strong className="text-[26px] leading-8">{fmtInt(n)}</strong> <span className="text-[13px] text-[#4B5563]">{!id && people ? `ครั้ง · ${fmtInt(people)} คน` : 'ครั้ง'}</span></div>
              <div className="text-xs text-[#4B5563]">{versus(id)}</div>
            </div>); })}</section>
          <section>
            <h2 className={h2} style={{ color: FA_GREEN }}>อาการแต่ละวัน</h2>
            <div className="relative mt-0.5">
              <Stripes cols={cols} left={LABEL} />
              <div className="relative" style={{ marginLeft: LABEL }}><TimeChart cols={cols} visits={list} column={columnOf.day} height={list.length ? 80 : 40} /></div>
              {rows.map(r => (
                <div key={r.key} className="relative grid border-t border-[#DDE1E6]" style={{ gridTemplateColumns: `${LABEL}px minmax(0, 1fr)` }}>
                  <div className="flex justify-between gap-2 pr-3 leading-[25px]"><span className="truncate">{r.label}</span><strong>{fmtInt(r.total)}</strong></div>
                  <div className="grid py-0.5" style={gridOf(cols.length)}>{[...r.cells].map(([key, n]) => <span key={key} className="mx-px rounded text-center text-xs font-bold leading-[21px]" style={{ gridRow: 1, gridColumn: Number(key.slice(8, 10)), background: tint(n / most) }}>{fmtInt(n)}</span>)}</div>
                </div>))}
              {rest.length > 0 && <p className="relative border-t border-[#DDE1E6] pt-0.5 text-[12.5px] text-[#4B5563]">และอีก {fmtInt(rest.length)} อาการ รวม {fmtInt(rest.reduce((s, r) => s + r.total, 0))} ครั้ง: {rest.map(r => r.label).join(', ')}</p>}
            </div>
          </section>
          <section className="grid grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] gap-8">
            <div>
              <h2 className={h2} style={{ color: FA_GREEN }}>ยาและเวชภัณฑ์ที่จ่าย{allMedicines.length > medicines.length ? ` (${fmtInt(medicines.length)} จาก ${fmtInt(allMedicines.length)} รายการ)` : ''}</h2>
              {medicines.length ? <table className="mt-0.5 w-full border-separate border-spacing-0"><thead><tr><Th width="52%">รายการ</Th><Th right width="12%">ครั้ง</Th><Th right width="18%">จ่าย</Th><Th right width="18%">เหลือวันนี้</Th></tr></thead>
                <tbody>{medicines.map(r => <tr key={r.key}><Name>{r.label}</Name><Td right strong>{fmtInt(r.visits.length)}</Td><Td right>{fmtInt(r.total)} {r.unit}</Td><Td right>{left(r.label)}</Td></tr>)}</tbody></table> : <p className="mt-1 text-[#4B5563]">ไม่มีการจ่ายในเดือนนี้</p>}
            </div>
            <div>
              {departments.length > 0 && <><h2 className={h2} style={{ color: FA_GREEN }}>แผนก{allDepartments.length > departments.length ? ` (${fmtInt(departments.length)} จาก ${fmtInt(allDepartments.length)})` : ''}</h2>
                <table className="mb-3.5 mt-0.5 w-full border-separate border-spacing-0"><thead><tr><Th width="46%">แผนก</Th><Th right width="38%">คนที่มา</Th><Th right width="16%">ครั้ง</Th></tr></thead>
                  <tbody>{departments.map(r => { const n = peopleIn(r.visits); const team = staff.get(r.key) || 0; return <tr key={r.key}><Name>{r.label}</Name><Td right>{!n ? '–' : r.key && team >= n ? `${fmtInt(n)} จาก ${fmtInt(team)} คน` : `${fmtInt(n)} คน`}</Td><Td right strong>{fmtInt(r.total)}</Td></tr>; })}</tbody></table></>}
              <h2 className={h2} style={{ color: FA_GREEN }}>การตรวจนับ</h2>
              <table className="mt-0.5 w-full border-separate border-spacing-0"><thead><tr><Th width="58%">จุด</Th><Th right width="42%">{running ? 'ตรวจล่าสุด' : `ตรวจใน ${monthName(period)}`}</Th></tr></thead>
                <tbody>{points.map(p => { const at = checked(p.id) || (running ? p.lastChecked : null); return <tr key={p.id}><Name>{p.name}</Name><Td right strong={!at}>{at ? thaiDate(at) : running ? 'ยังไม่เคยตรวจ' : 'ไม่ได้ตรวจ'}</Td></tr>; })}</tbody></table>
              {todo.points.length > points.length && <p className="pt-0.5 text-[12.5px] text-[#4B5563]">และอีก {fmtInt(todo.points.length - points.length)} จุด</p>}
            </div>
          </section>
          <section>
            <h2 className={h2} style={{ color: FA_GREEN }}>สต๊อก ณ วันที่ {thaiDate(today)}</h2>
            <table className="mt-0.5 w-full border-separate border-spacing-0"><thead><tr><Th width="17%">หมดอายุในตู้</Th><Th width="17%">ไม่มีวันหมดอายุ</Th><Th width="17%">หมดใน 90 วัน</Th><Th width="19%">ต่ำกว่าขั้นต่ำ</Th><Th width="30%">ของเข้า–ออก{running ? 'เดือนนี้' : ` ${monthName(period)}`}</Th></tr></thead>
              <tbody><tr><Td strong={todo.expired.length > 0}>{fmtInt(todo.expired.length)} ล็อต</Td><Td strong={todo.undated.length > 0}>{fmtInt(todo.undated.length)} ล็อต</Td><Td strong={todo.soon.length > 0}>{fmtInt(todo.soon.length)} ล็อต</Td><Td strong={todo.refill.length > 0 || !todo.withMin}>{todo.withMin || todo.refill.length ? `${fmtInt(todo.refill.length)} รายการ` : 'ยังไม่ตั้งขั้นต่ำ'}</Td><Td>{moves.map(m => `${KIND_LABEL[m.kind]} ${fmtInt(m.n)}`).join(' · ') || 'ไม่มี'}</Td></tr></tbody></table>
          </section>
          <footer className="mt-auto flex flex-col gap-3.5">
            <div className="grid grid-cols-2 gap-12">{['ผู้จัดทำ (ผู้ดูแลยา) · วันที่', 'ผู้ตรวจสอบ (จป.) · วันที่'].map(t => <div key={t} className="flex flex-col gap-1"><span className="h-[30px] border-b border-[#6B7280]" /><span className="text-[13px] text-[#4B5563]">{t}</span></div>)}</div>
            <p className="text-xs leading-[18px] text-[#4B5563]">{note.map((t, i) => <span key={t} className="inline-block whitespace-pre">{t}{i < note.length - 1 ? ' · ' : ''}</span>)}</p>
          </footer>
        </div>
      </article>
      </div>
    </div>
  );
}
