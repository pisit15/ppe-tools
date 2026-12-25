'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { SOON_DAYS, type StockTodo } from '@/lib/first-aid/stock-todo';
import { VOID_WINDOW_DAYS, type FaEvent, type FaItem, type FaLot, type FaState } from '@/lib/first-aid/types';
import { BulkExpiryModal } from '../../_components/BulkExpiry';
import { ConfirmButton, FA_GREEN, ItemImage, Modal, Spinner, VIZ, addDays, bangkokToday, btnPrimary, btnSecondary, errMsg, expiryDays, fmtInt, manage, openedUseLabel, postTransaction, shiftPeriod, thaiDate, thaiPeriod, useFa } from '../../_components/fa';
import { LotExpiryModal } from '../../_components/actions';
import { Cells, LeftCard, MoreButton, Nothing, Switch, TONE, card, columns, fine, labelled, plainButton, rule, type Cell } from './look';
import { dayMonth, gridOf, lotLabel, monthName } from './matrix';

export type StockList = 'todo' | 'opened' | 'moves';
type Todo = 'expired' | 'undated' | 'soon' | 'refill' | 'count';
type MoveKind = 'receive' | 'dispose' | 'transfer' | 'open';
const MOVE_LABEL: Record<MoveKind, string> = { receive: 'รับเข้า', dispose: 'ตัดทิ้ง', transfer: 'โอน', open: 'เปิดขวดใหม่' };
const kindOf = (e: FaEvent): MoveKind => (e.kind === 'issue' ? 'open' : e.kind);
const LIST = 8; const ROWS = 9;
const AGE = { gone: { fill: '#F6C9CA', ink: '#8E1F25', mark: '#B4282F' }, soon: { fill: '#FBD9B5', ink: '#7A420C', mark: '#DB7411' }, later: { fill: '#C9D7E6', ink: TONE.ink, mark: VIZ.primary } };
type Line = { key: string; title: string; sub: string; right?: string; right2?: string; tone?: string; action?: ReactNode };

/** What the cabinets hold today, what has to be done about it, and what went in and out. */
export function StockTab({ state, todo, scope, events, openings, loadedFrom, failed, first, startList, onDone, onCancel }: {
  state: FaState; todo: StockTodo; scope: string; /** every record loaded, cancelled ones included */ events: FaEvent[]; /** tickets that only opened a bottle */ openings: FaEvent[];
  /** records are complete from this day on */ loadedFrom: string; /** the rest could not be loaded */ failed: boolean; first: string; startList: StockList; onDone: (msg: string, type?: 'success' | 'error') => void; onCancel: (events: FaEvent[]) => void;
}) {
  const { company, refresh } = useFa();
  const [chosen, setChosen] = useState<Todo | ''>(''); const [itemKey, setItemKey] = useState('');
  const [view, setView] = useState<StockList>(startList); const [all, setAll] = useState(false); const [allRows, setAllRows] = useState(false);
  const [writeOff, setWriteOff] = useState<FaLot | null>(null); const [dateLot, setDateLot] = useState<FaLot | null>(null); const [bulk, setBulk] = useState(false); const [busy, setBusy] = useState('');
  const today = state.asOf; const now = today.slice(0, 7);
  const item = new Map([...state.items, ...state.archivedItems].map(i => [i.id, i])); const point = new Map([...state.locations, ...state.archivedLocations].map(l => [l.id, l.name]));
  const name = (id: string) => item.get(id)?.name || '—'; const unit = (id: string) => item.get(id)?.unit || ''; const several = todo.points.length > 1; const where = (id: string) => (several ? ` · ${point.get(id) || '—'}` : '');
  const days = (l: FaLot) => expiryDays(l.expiry, today) ?? 0; const age = (l: FaLot) => AGE[days(l) < 0 ? 'gone' : days(l) <= SOON_DAYS ? 'soon' : 'later'];
  const show = (next: StockList) => { setView(next); setAll(false); };

  // ---- the five things to do ----
  const noMin = !todo.withMin && todo.items > 0; const gone = todo.refill.filter(r => r.st.key === 'out').length; const next = todo.lots.find(l => l.expiry && days(l) > SOON_DAYS);
  const jobs: { id: Todo; label: string; n: number; unit: string; sub: string; tone: string; due: boolean }[] = [
    { id: 'expired', label: 'หมดอายุแล้ว', n: todo.expired.length, unit: 'ล็อต', sub: todo.expired.length ? 'ยังอยู่ในตู้' : 'ไม่มีค้างในตู้', tone: TONE.danger, due: todo.expired.length > 0 },
    { id: 'undated', label: 'ไม่มีวันหมดอายุ', n: todo.undated.length, unit: 'ล็อต', sub: todo.undated.length ? 'จึงยังจ่ายไม่ได้' : 'ใส่วันครบแล้ว', tone: TONE.warn, due: todo.undated.length > 0 },
    { id: 'soon', label: `หมดใน ${SOON_DAYS} วัน`, n: todo.soon.length, unit: 'ล็อต', sub: todo.soon.length ? 'ใช้ก่อน หรือสั่งแทน' : next ? `ล็อตถัดไป ${thaiDate(next.expiry)}` : '', tone: TONE.warn, due: todo.soon.length > 0 },
    { id: 'refill', label: 'ต้องเติม', n: todo.refill.length, unit: 'รายการ', sub: noMin ? 'ยังไม่ตั้งขั้นต่ำเลย' : gone ? `หมดแล้ว ${fmtInt(gone)} รายการ` : `ตั้งขั้นต่ำ ${fmtInt(todo.withMin)} จาก ${fmtInt(todo.items)}`, tone: TONE.warn, due: todo.refill.length > 0 || noMin },
    { id: 'count', label: `ยังไม่ตรวจนับ ${monthName(now)}`, n: todo.uncounted.length, unit: 'จุด', sub: `จาก ${fmtInt(todo.points.length)} จุด`, tone: TONE.warn, due: todo.uncounted.length > 0 },
  ];
  const job: Todo | '' = chosen || jobs.find(j => j.due)?.id || ''; const picked = view === 'todo' && !itemKey ? job : '';
  const cells: Cell[] = jobs.map(j => { const unset = j.id === 'refill' && noMin && !j.n; return {
    key: j.id, label: j.label, value: unset ? '–' : fmtInt(j.n), unit: unset ? '' : j.unit, sub: j.sub, tone: j.due ? j.tone : TONE.faint, subTone: unset ? TONE.warn : undefined, on: picked === j.id, off: !j.due,
    onPick: () => { setChosen(j.id); setItemKey(''); show('todo'); },
  }; });
  const lotLine = (l: FaLot): Line => {
    const fixed = item.get(l.itemId)?.dispenseMode === 'fixed'; const d = l.expiry ? days(l) : null; const base = { key: l.id, title: name(l.itemId), sub: [`${fmtInt(l.quantity)} ${unit(l.itemId)}${where(l.locationId)}`, lotLabel({ code: l.code, expiry: null })].filter(Boolean).join(' · ') };
    if (d === null) return { ...base, action: <button type="button" className={plainButton} onClick={() => setDateLot(l)}>ใส่วันที่</button> };
    return { ...base, right: thaiDate(l.expiry), right2: d < 0 ? `${fixed ? 'เกินกำหนด' : 'หมดแล้ว'} ${fmtInt(-d)} วัน` : d === 0 ? 'วันนี้' : `อีก ${fmtInt(d)} วัน`, tone: d < 0 ? TONE.danger : d <= SOON_DAYS ? TONE.warn : TONE.muted,
      // Equipment past its check date is checked or fitted with a new part, not thrown away.
      action: d >= 0 ? undefined : fixed ? <button type="button" className={plainButton} onClick={() => setDateLot(l)}>ใส่วันใหม่</button> : <button type="button" className={plainButton} onClick={() => setWriteOff(l)}>ตัดทิ้ง</button> };
  };
  const keyOf = (id: string) => `${name(id).trim().toLocaleLowerCase()}|${unit(id)}`;
  const lines: Line[] = itemKey ? todo.lots.filter(l => l.expiry && keyOf(l.itemId) === itemKey).map(lotLine)
    : job === 'refill' ? todo.refill.map(r => ({ key: r.item.id, title: r.item.name, sub: r.st.key === 'out' ? `หมดแล้ว${r.st.min ? ` · ขั้นต่ำ ${fmtInt(r.st.min)} ${r.item.unit}` : ''}` : `เหลือ ${fmtInt(r.st.balance)} จากขั้นต่ำ ${fmtInt(r.st.min)} ${r.item.unit}`, action: <Link href={`/first-aid/count?mode=receive&item=${r.item.id}`} className={plainButton}>รับเข้า</Link> }))
      : job === 'count' ? todo.uncounted.map(p => ({ key: p.id, title: p.name, sub: `${p.lastChecked ? `ตรวจล่าสุด ${thaiDate(p.lastChecked)}` : 'ยังไม่เคยตรวจนับ'}${state.lots.some(l => l.locationId === p.id && l.quantity > 0) ? '' : ' · ยังไม่มีของในระบบ'}`, action: <Link href={`/first-aid/count?location=${p.id}`} className={plainButton}>ไปตรวจนับ</Link> }))
        : job ? todo[job].map(lotLine) : [];
  const unsetPoint = (scope !== 'all' ? scope : todo.points.find(p => state.lots.some(l => l.locationId === p.id && l.quantity > 0))?.id || todo.points[0]?.id) || '';
  const onlyMin = job === 'refill' && noMin && !todo.refill.length;
  const open = jobs.find(j => j.id === job);
  const title = itemKey ? name(todo.lots.find(l => keyOf(l.itemId) === itemKey)?.itemId || '') : !open ? 'ไม่มีเรื่องที่ต้องทำ' : onlyMin ? 'ยังไม่ตั้งขั้นต่ำ' : `${open.label} ${fmtInt(open.n)} ${open.unit}`;
  const hint = itemKey ? '' : !job ? 'ไม่มียาหมดอายุ และตรวจนับครบแล้ว' : { expired: 'นำออกจากตู้ แล้วตัดทิ้งในระบบ', undated: 'ใส่วันที่จากกล่องยา แล้วจะจ่ายได้ทันที', soon: 'ใช้ก่อน หรือเตรียมสั่งทดแทน', refill: noMin ? `ระบบจึงเตือนยาใกล้หมดไม่ได้ ทั้ง ${fmtInt(todo.items)} รายการ` : 'สั่งและรับเข้าให้ถึงขั้นต่ำ', count: 'ตรวจนับเดือนละครั้ง' }[job];
  const big = 'flex h-11 items-center justify-center rounded-[9px] font-semibold text-white hover:brightness-95';

  // ---- when things run out: what is already past, this month and the next twelve (a year from today) ----
  const months = Array.from({ length: 13 }, (_, i) => shiftPeriod(now, i)); const slots = ['past', ...months]; const slotOf = (l: FaLot) => (days(l) < 0 ? 'past' : l.expiry!.slice(0, 7));
  const ahead = todo.lots.filter(l => l.expiry && days(l) <= 365); const rows = new Map<string, { id: string; lots: FaLot[] }>();
  for (const l of ahead) { const k = keyOf(l.itemId); const r = rows.get(k); if (r) r.lots.push(l); else rows.set(k, { id: l.itemId, lots: [l] }); }
  const showRows = allRows || rows.size <= ROWS + 1; const sum = (lots: FaLot[]) => lots.reduce((s, l) => s + l.quantity, 0); const later = todo.lots.find(l => l.expiry);

  async function closeOpened(it: FaItem, locationId: string) {
    setBusy(`${it.id}:${locationId}`);
    try { await manage(company, { action: 'close-opened', itemId: it.id, locationId }); await refresh(); onDone('บันทึกว่าทิ้งขวดที่เปิดแล้ว'); } catch (e) { onDone(errMsg(e), 'error'); } finally { setBusy(''); }
  }

  return (<>
    <div className={columns}>
      {/* On a phone the list of jobs comes between the numbers and the calendar. */}
      <LeftCard label="ภาพรวมสต๊อก" className="max-sm:contents sm:min-w-0 sm:overflow-hidden sm:rounded-xl sm:border sm:border-[#E3E7EC] sm:bg-white">
        <div className="max-sm:order-1 max-sm:overflow-hidden max-sm:rounded-xl max-sm:border max-sm:border-[#E3E7EC] max-sm:bg-white max-sm:[&>div]:border-b-0"><Cells cells={cells} first="minmax(0, 1fr)" /></div>
        <div className="px-4 pb-3.5 pt-3 max-sm:order-3 max-sm:rounded-xl max-sm:border max-sm:border-[#E3E7EC] max-sm:bg-white">
          <h2 className="mb-1.5 text-[15px] font-bold">ล็อตที่หมดอายุแล้ว หรือจะหมดใน 12 เดือน</h2>
          {!rows.size ? <p className="pb-3.5 pt-5 text-center text-[#4B5563]">{later ? 'ไม่มีล็อตที่จะหมดอายุใน 12 เดือนข้างหน้า' : 'ยังไม่มีล็อตที่ใส่วันหมดอายุ'}{later && <span className="block text-[13px] text-[#5B6470]">ล็อตแรกที่จะหมดคือ {name(later.itemId)} วันที่ {thaiDate(later.expiry)}</span>}</p> : (<>
            <div className={`${labelled} max-sm:hidden`}><div /><div className="grid min-w-0" style={gridOf(slots.length)}>
              {slots.map(s => { const mine = ahead.filter(l => slotOf(l) === s); const fits = mine.length <= 5; return (
                <div key={s} className="flex h-[74px] min-w-0 flex-col items-center justify-end gap-0.5 border-b border-[#C9CFD7] pb-[3px]" title={mine.length ? `${s === 'past' ? 'หมดแล้ว' : thaiPeriod(s)} ${fmtInt(mine.length)} ล็อต` : undefined}>
                  {!fits && <span className="text-xs font-semibold leading-4">{fmtInt(mine.length)}</span>}{(fits ? mine : mine.slice(0, 4)).map(l => <span key={l.id} className="h-[11px] w-[min(26px,80%)] shrink-0 rounded-[3px]" style={{ background: age(l).mark }} />)}
                </div>); })}
              {slots.map((s, i) => <span key={s} className="fa-tick pt-[3px] text-center text-[11.5px] leading-[15px] text-[#4B5563]">{s === 'past' ? 'หมดแล้ว' : monthName(s)}<span className={`block text-[#5B6470] ${i === 1 && slots[2].endsWith('-01') ? 'fa-minor' : ''}`}>{i === 1 || s.endsWith('-01') ? s.slice(0, 4) : ''}</span></span>)}
            </div></div>
            {[...rows].slice(0, showRows ? undefined : ROWS).map(([key, r]) => { const on = view === 'todo' && itemKey === key; const cellsOf = new Map<string, FaLot[]>(); for (const l of r.lots) cellsOf.set(slotOf(l), [...(cellsOf.get(slotOf(l)) || []), l]); return (
              <div key={key} className={`border-t ${labelled} ${rule}`}>
                <button type="button" title={name(r.id)} aria-pressed={on} onClick={() => { setItemKey(on ? '' : key); show('todo'); }} className="flex h-[33px] min-w-0 items-center gap-2 rounded-md pl-2 pr-3 text-left hover:bg-[#F1F4F7] max-sm:h-auto max-sm:min-h-11 max-sm:px-0" style={{ background: on ? TONE.pickedStrong : undefined }}>
                  <span className="min-w-0 flex-1 truncate">{name(r.id)}</span><span className={`max-sm:hidden ${fine}`}>{unit(r.id)}</span>
                  <span className="shrink-0 text-right text-[13px] sm:hidden" style={{ color: age(r.lots[0]).ink }}>{thaiDate(r.lots[0].expiry)}<br />{fmtInt(sum(r.lots))} {unit(r.id)}</span>
                </button>
                <div className="grid min-w-0 py-1 max-sm:hidden" style={gridOf(slots.length)}>{[...cellsOf].map(([s, lots]) => <span key={s} title={`${name(r.id)} ${lots.map(l => `${thaiDate(l.expiry)} ${fmtInt(l.quantity)}`).join(', ')}`} className="fa-cell mx-px h-[25px] min-w-max rounded-[5px] text-center text-xs font-semibold leading-[25px]" style={{ gridRow: 1, gridColumn: slots.indexOf(s) + 1, background: age(lots[0]).fill, color: age(lots[0]).ink }}>{fmtInt(sum(lots))}</span>)}</div>
              </div>); })}
            {!showRows && <button type="button" onClick={() => setAllRows(true)} className="mt-1.5 h-[34px] rounded-lg px-2 font-semibold text-[#35597F] hover:bg-[#F1F4F7] max-sm:h-11">แสดงอีก {fmtInt(rows.size - ROWS)} รายการ</button>}
            <p className={`mt-2.5 ${fine}`}><span className="max-sm:hidden">1 ช่อง = 1 ล็อต · ตัวเลขในตาราง = จำนวนที่เหลือ · </span>แดง = หมดแล้ว ส้ม = ภายใน {SOON_DAYS} วัน</p>
          </>)}
        </div>
      </LeftCard>

      <section aria-label="รายการสต๊อก" className={`${card} max-sm:order-2`}>
        <div className={`flex flex-col gap-2.5 border-b px-4 py-3 ${rule}`}>
          <Switch grow label="รายการที่แสดง" value={view} onPick={show} options={[{ id: 'todo', label: 'ที่ต้องทำ' }, { id: 'opened', label: `เปิดใช้อยู่ ${fmtInt(todo.opened.length)}`, alert: todo.opened.some(o => o.info.expired) }, { id: 'moves', label: 'ของเข้า–ออก' }]} />
          {view === 'opened' && <span className="text-[13px] text-[#5B6470]">ใช้หมดหรือทิ้งแล้วให้กดปุ่ม ระบบจะเริ่มนับขวดใหม่</span>}
          {view === 'todo' && <div><h2 className="text-[17px] font-bold leading-[26px]">{title}</h2>{hint && <span className="text-[13px] text-[#5B6470]">{hint}</span>}</div>}
          {view === 'todo' && !itemKey && job === 'undated' && todo.undated.length > 1 && <button type="button" onClick={() => setBulk(true)} className={big} style={{ background: FA_GREEN }}>ใส่วันที่ทีเดียว {fmtInt(todo.undated.length)} ล็อต</button>}
          {view === 'todo' && !itemKey && job === 'refill' && noMin && <Link href={`/first-aid/settings${unsetPoint ? `?minimum=${unsetPoint}` : ''}`} className={big} style={{ background: FA_GREEN }}>ตั้งขั้นต่ำ</Link>}
        </div>
        {view === 'todo' && (<>
          {(all || lines.length <= LIST + 1 ? lines : lines.slice(0, LIST)).map((l, i) => (
            <div key={l.key} className={`mx-4 flex items-center gap-3 py-2.5 ${i ? 'border-t border-[#EEF0F3]' : ''}`}>
              <div className="flex min-w-0 flex-1 flex-col"><strong>{l.title}</strong><span className="text-[13px] text-[#5B6470] [overflow-wrap:anywhere]">{l.sub}</span></div>
              {l.right && <div className="flex shrink-0 flex-col text-right text-[13px]" style={{ color: l.tone }}><span>{l.right}</span><span>{l.right2}</span></div>}
              {l.action}
            </div>))}
          {!all && lines.length > LIST + 1 && <MoreButton onClick={() => setAll(true)}>แสดงอีก {fmtInt(lines.length - LIST)}</MoreButton>}
        </>)}
        {view === 'opened' && (todo.opened.length ? todo.opened.map(({ item: it, info }, i) => (
          <div key={`${it.id}:${info.locationId}`} className={`mx-4 flex items-center gap-3 py-2.5 ${i ? 'border-t border-[#EEF0F3]' : ''}`}>
            <div className="flex min-w-0 flex-1 flex-col"><strong>{it.name}</strong><span className="text-[13px] text-[#5B6470]">เปิดเมื่อ {thaiDate(info.openedAt)} · {point.get(info.locationId)}</span>
              <span className="text-[13px]" style={{ color: info.expired ? TONE.danger : info.days !== null && info.days <= 7 ? TONE.warn : TONE.muted }}>{info.until ? `ใช้ได้ถึง ${thaiDate(info.until)} (${info.expired ? `เกินกำหนด ${fmtInt(-(info.days ?? 0))} วัน ให้ทิ้ง` : `อีก ${fmtInt(info.days ?? 0)} วัน`})` : 'ไม่กำหนดวัน'}</span>
              {openedUseLabel(info) && <span className="text-[13px]" style={{ color: info.nearlyEmpty ? TONE.warn : TONE.muted }}>{openedUseLabel(info)}{info.nearlyEmpty ? ' · ใกล้หมด' : ''}</span>}</div>
            {state.permissions.canManage && <ConfirmButton label="ทิ้งแล้ว" className={plainButton} disabled={busy === `${it.id}:${info.locationId}`} onConfirm={() => void closeOpened(it, info.locationId)} />}
          </div>)) : <Nothing>ไม่มีขวดหรือหลอดที่เปิดใช้อยู่</Nothing>)}
        {view === 'moves' && <Moves state={state} scope={scope} events={events} openings={openings} loadedFrom={loadedFrom} failed={failed} first={first} name={name} unit={unit} point={id => point.get(id) || '—'} several={several} onCancel={onCancel} />}
      </section>
    </div>
    <WriteOffLot key={writeOff?.id} lot={writeOff} item={writeOff ? item.get(writeOff.itemId) || null : null} point={writeOff ? point.get(writeOff.locationId) || '' : ''} onClose={() => setWriteOff(null)} onDone={onDone} />
    <LotExpiryModal lot={dateLot} item={dateLot ? item.get(dateLot.itemId) || null : null} onClose={() => setDateLot(null)} onDone={onDone} />
    <BulkExpiryModal open={bulk} onClose={() => setBulk(false)} onDone={onDone} />
  </>);
}

/** Received, written off, moved and opened, by month or for twelve. A wrong receipt is cancelled here. */
function Moves({ state, scope, events, openings, loadedFrom, failed, first, name, unit, point, several, onCancel }: { state: FaState; scope: string; events: FaEvent[]; openings: FaEvent[]; loadedFrom: string; failed: boolean; first: string; name: (id: string) => string; unit: (id: string) => string; point: (id: string) => string; several: boolean; onCancel: (events: FaEvent[]) => void }) {
  const now = state.asOf.slice(0, 7); const oldest = shiftPeriod(now, -11);
  const [year, setYear] = useState(false); const [period, setPeriod] = useState(now); const [kind, setKind] = useState<MoveKind | ''>(''); const [query, setQuery] = useState(''); const [all, setAll] = useState(false); const [cancelled, setCancelled] = useState(false);
  const from = `${year ? oldest : period}-01`; const here = (e: FaEvent) => scope === 'all' || e.locationId === scope || e.destinationId === scope;
  const records = [...events.filter(e => e.kind !== 'issue'), ...openings].filter(e => here(e) && (year ? e.date >= from : e.date.startsWith(period))).sort((a, b) => b.date.localeCompare(a.date) || (b.recordedAt || '').localeCompare(a.recordedAt || ''));
  const live = records.filter(e => !e.voided); const undone = records.filter(e => e.voided);
  const kinds = (Object.keys(MOVE_LABEL) as MoveKind[]).filter(k => live.some(e => kindOf(e) === k)); const chosen = kind && kinds.includes(kind) ? kind : '';
  const lots = (e: FaEvent) => e.allocations.map(lotLabel).filter(Boolean).join(', ');
  const place = (e: FaEvent) => (e.kind === 'transfer' ? `${point(e.locationId)} → ${point(e.destinationId || '')}` : several ? point(e.locationId) : '');
  const by = (e: FaEvent) => (e.recordingMode === 'legacy' ? 'นำเข้าจาก Excel' : e.recordingMode === 'self_service' ? 'หยิบเอง สแกน QR' : e.recordedBy.name ? `โดย ${e.recordedBy.name}` : '');
  const text = (e: FaEvent) => [e.recordingMode === 'legacy' ? '' : e.note, e.kind === 'receive' || e.kind === 'transfer' ? lots(e) : '', place(e), by(e)].filter(Boolean).join(' · ');
  const q = query.trim().toLocaleLowerCase(); const list = live.filter(e => (!chosen || kindOf(e) === chosen) && (!q || `${name(e.itemId)} ${e.note} ${e.allocations.map(a => a.code).join(' ')} ${text(e)}`.toLocaleLowerCase().includes(q)));
  const cutoff = addDays(state.asOf, -VOID_WINDOW_DAYS); const ticket = (e: FaEvent) => events.filter(x => x.documentId === e.documentId);
  // Only receipts can be taken back; a correction made by a stock take is corrected by the next stock take.
  const voidable = (e: FaEvent) => e.kind === 'receive' && e.recordingMode !== 'legacy' && e.date >= cutoff && !e.note.startsWith('ตรวจนับ ');
  const step = 'grid h-9 w-9 place-items-center rounded-lg border border-[#D5DAE0] bg-white hover:bg-[#F1F4F7] disabled:opacity-30 max-sm:h-11 max-sm:w-11'; const shown = all || list.length <= LIST + 1 ? list : list.slice(0, LIST);
  const amount = (e: FaEvent) => `${e.kind === 'receive' ? '+' : e.kind === 'transfer' ? '' : '−'}${fmtInt(e.quantity)} ${unit(e.itemId)}`;
  return (<>
    <div className={`flex flex-col gap-2.5 border-b px-4 py-3 ${rule}`}>
      <div className="flex items-center gap-1">
        {!year && <><button type="button" aria-label="เดือนก่อนหน้า" disabled={period <= oldest || !first || period <= first.slice(0, 7)} onClick={() => { setPeriod(shiftPeriod(period, -1)); setAll(false); }} className={step}><ChevronLeft size={16} /></button><strong className="min-w-[92px] text-center">{thaiPeriod(period)}</strong><button type="button" aria-label="เดือนถัดไป" disabled={period >= now} onClick={() => { setPeriod(shiftPeriod(period, 1)); setAll(false); }} className={step}><ChevronRight size={16} /></button></>}
        <div className="ml-auto"><Switch small label="ช่วงเวลาของเข้า–ออก" value={year ? 'year' : 'month'} onPick={id => { setYear(id === 'year'); setAll(false); }} options={[{ id: 'month', label: '1 เดือน' }, { id: 'year', label: '12 เดือน' }]} /></div>
      </div>
      {live.length > 0 && <div role="group" aria-label="กรองตามประเภท" className="flex flex-wrap gap-1.5">{(['', ...kinds] as const).map(k => { const on = chosen === k; return <button key={k || 'all'} type="button" aria-pressed={on} onClick={() => { setKind(k); setAll(false); }} className={`h-8 whitespace-nowrap rounded-full border px-3 max-sm:h-11 ${on ? 'border-[#9DB4CC] bg-[#DCE6F0]' : 'border-[#D5DAE0] bg-white hover:bg-[#F1F4F7]'}`}>{k ? MOVE_LABEL[k] : 'ทั้งหมด'} <strong>{fmtInt(k ? live.filter(e => kindOf(e) === k).length : live.length)}</strong></button>; })}</div>}
      {(live.length > LIST + 1 || q) && <label className="relative block"><Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#5B6470]" /><input value={query} onChange={e => { setQuery(e.target.value); setAll(false); }} placeholder="ค้นหาชื่อยา ล็อต หรือหมายเหตุ" aria-label="ค้นหาในของเข้า–ออก" className="h-10 w-full rounded-[9px] border border-[#D5DAE0] bg-white pl-[34px] pr-3 text-gray-900 placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-[#4E79A7] max-sm:h-11 max-sm:text-base" /></label>}
    </div>
    {from < loadedFrom ? (failed ? <Nothing>โหลดรายการไม่สำเร็จ กด “ลองใหม่” ด้านบน</Nothing> : <Spinner label={year ? 'กำลังโหลดประวัติ 12 เดือน…' : undefined} />) : (<>
      {shown.map((e, i) => { const newTicket = !i || shown[i - 1].documentId !== e.documentId; const extra = text(e); return (
        <div key={e.id} className={`mx-4 grid grid-cols-[54px_minmax(0,1fr)_auto] items-start gap-x-2.5 py-[9px] ${i ? 'border-t border-[#EEF0F3]' : ''}`}>
          <strong className="text-[13.5px]">{!i || shown[i - 1].date !== e.date ? dayMonth(e.date) : ''}</strong>
          <span className="flex min-w-0 flex-col"><span><strong>{MOVE_LABEL[kindOf(e)]}</strong> · {name(e.itemId)}</span>{extra && <span className="text-[13px] text-[#5B6470] [overflow-wrap:anywhere]">{extra}</span>}
            {newTicket && voidable(e) && <button type="button" onClick={() => onCancel(ticket(e))} className={`mt-1.5 self-start ${plainButton}`}>ยกเลิกรายการนี้</button>}</span>
          <span className="whitespace-nowrap">{amount(e)}</span>
        </div>); })}
      {!list.length && <Nothing>{q ? 'ไม่พบรายการที่ค้นหา' : 'ไม่มีของเข้า–ออกในช่วงนี้'}</Nothing>}
      {cancelled && undone.map(e => <div key={e.id} className="mx-4 grid grid-cols-[54px_minmax(0,1fr)_auto] gap-x-2.5 border-t border-[#EEF0F3] py-[9px] text-[#5B6470]"><s className="text-[13.5px]">{dayMonth(e.date)}</s><span className="flex min-w-0 flex-col"><s>{MOVE_LABEL[kindOf(e)]} · {name(e.itemId)}</s><span className="text-[13px]">ยกเลิกแล้ว: {e.voided?.reason}{e.voided?.by ? ` · โดย ${e.voided.by}` : ''}</span></span><s className="whitespace-nowrap">{amount(e)}</s></div>)}
      {undone.length > 0 && <MoreButton quiet pressed={cancelled} onClick={() => setCancelled(c => !c)}>{cancelled ? 'ซ่อนรายการที่ยกเลิก' : 'ดูรายการที่ยกเลิก'} {fmtInt(undone.length)}</MoreButton>}
      {shown.length < list.length && <MoreButton onClick={() => setAll(true)}>แสดงอีก {fmtInt(list.length - shown.length)}</MoreButton>}
    </>)}
  </>);
}

/** Takes one expired lot off the books, all of it. There is no undo for a write-off, so it asks first and says so. */
function WriteOffLot({ lot, item, point, onClose, onDone }: { lot: FaLot | null; item: FaItem | null; point: string; onClose: () => void; onDone: (msg: string) => void }) {
  const { company, refresh } = useFa(); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  if (!lot || !item) return null;
  async function save(l: FaLot, it: FaItem) {
    setBusy(true); setErr('');
    try {
      await postTransaction(company, { idempotencyKey: crypto.randomUUID(), kind: 'dispose', locationId: l.locationId, date: bangkokToday(), lines: [{ itemId: it.id, quantity: l.quantity, lotId: l.id }], note: `หมดอายุ — ล็อต ${l.code} หมดอายุ ${thaiDate(l.expiry)}`.slice(0, 500) });
      await refresh(); onDone(`ตัดทิ้ง ${it.name} ${fmtInt(l.quantity)} ${it.unit} แล้ว`); onClose();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title="ตัดทิ้งของหมดอายุ" size="sm" footer={<div className="flex justify-end gap-2"><button type="button" className={btnSecondary} onClick={onClose}>ไม่ตัดทิ้ง</button><button type="button" className={btnPrimary} style={{ background: VIZ.accent }} disabled={busy} onClick={() => void save(lot, item)}>{busy ? 'กำลังบันทึก…' : `ตัดทิ้ง ${fmtInt(lot.quantity)} ${item.unit}`}</button></div>}>
      <div className="mb-3 flex items-center gap-3"><ItemImage item={item} size={48} rounded={10} /><div className="min-w-0"><div className="font-semibold text-gray-900">{item.name}</div><div className="text-sm text-gray-600">{[point, lotLabel(lot)].filter(Boolean).join(' · ')}</div></div></div>
      <p className="text-sm text-gray-700">นำของออกจากตู้ก่อน แล้วกดตัดทิ้ง ระบบจะหักยอด {fmtInt(lot.quantity)} {item.unit} ออกทั้งล็อต และเก็บประวัติไว้ใน “ของเข้า–ออก” ตัดทิ้งแล้วยกเลิกไม่ได้</p>
      {err && <p className="mt-2 text-sm" style={{ color: VIZ.accent }}>{err}</p>}
    </Modal>
  );
}
