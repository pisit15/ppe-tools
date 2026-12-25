'use client';

import { useEffect, useMemo, useState } from 'react';
import { WRITE_OFF_REASONS, type FaEvent, type FaItem, type FaLot, type TransactionLine } from '@/lib/first-aid/types';
import { ConfirmButton, FA_GREEN, ItemImage, itemSub, Modal, Stepper, VIZ, balance, bangkokToday, btnPrimary, btnSecondary, errMsg, fmtInt, inputClass, labelClass, manage, openedContainers, personLabel, physicalQty, postTransaction, thaiDate, useFa } from './fa';
import { ThaiDateInput } from './ThaiDateInput';
import { ItemNotes } from './PickBoard';
import { WhoField } from './WhoField';

const REASONS = ['ปวดหัว / ไข้', 'ปวดท้อง / ท้องเสีย', 'คลื่นไส้', 'แพ้ / คัน', 'ปวดเมื่อย', 'บาดแผล', 'อื่น ๆ'];
const WHO_KEY = 'fa.lastWho';

/** Quick dispense of one item (used from the item table and the phone layout). */
export function DispenseModal({ item, onClose, onDone, defaultLocation }: { item: FaItem | null; onClose: () => void; onDone: (msg: string) => void; defaultLocation?: string }) {
  const { state, company, scope, refresh } = useFa();
  const locations = useMemo(() => (state?.locations || []).filter(l => !l.isRegister), [state]);
  const [locationId, setLocationId] = useState('');
  const names = useMemo(() => ({ employees: state?.employees || [] }), [state]);
  const [qty, setQty] = useState(1); const [who, setWho] = useState(''); const [whoId, setWhoId] = useState(''); const [dept, setDept] = useState(''); const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  // Shared bottles (Betadine scrub 500 ml…): a dispense is normally a use from the opened bottle, which leaves stock alone.
  // 'open' takes a new bottle out of stock and records the first use; 'stock' hands over whole sealed bottles.
  const [mode, setMode] = useState<'' | 'use' | 'open' | 'stock'>('');
  const [acked, setAcked] = useState<string[]>([]);
  useEffect(() => {
    if (!item) return;
    setQty(1); setNote(''); setErr(''); setMode(''); setAcked([]);
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem(WHO_KEY) : null;
    if (saved) { try { const v = JSON.parse(saved) as { who: string; dept: string }; setWho(v.who || ''); setWhoId(''); setDept(v.dept || ''); } catch { /* ignore */ } }
    const preferred = defaultLocation || (scope !== 'all' ? scope : '');
    const withStock = locations.filter(l => state && balance(state, item.id, l.id) > 0);
    setLocationId(preferred && withStock.some(l => l.id === preferred) ? preferred : withStock[0]?.id || preferred || locations[0]?.id || '');
  }, [item, locations, scope, state, defaultLocation]);
  if (!item || !state) return null;
  const avail = balance(state, item.id, locationId);
  const shared = item.dispenseMode === 'shared';
  const op = shared ? openedContainers(state, item.id, locationId)[0] || null : null;
  const inUse = !!op && !op.expired;
  const how = !shared ? 'stock' : mode || (inUse ? 'use' : 'open');
  const takes = how === 'use' ? 0 : how === 'open' ? 1 : qty; // bottles leaving stock
  const lines: TransactionLine[] = how === 'use' ? [{ itemId: item.id, quantity: qty, usage: 'use' }]
    : how === 'open' ? [{ itemId: item.id, quantity: 1, usage: 'open' }, { itemId: item.id, quantity: qty, usage: 'use' }]
    : [{ itemId: item.id, quantity: qty }];
  const blocked = how === 'use' ? !inUse : avail < takes || avail === 0;
  async function finishBottle() {
    if (!item) return;
    setBusy(true); setErr('');
    try { await manage(company, { action: 'close-opened', itemId: item.id, locationId }); await refresh(); setMode(''); onDone(`บันทึกว่า${item.name} ขวดที่เปิดหมดแล้ว${avail > 0 ? ' · เลือก “เปิดขวดใหม่” เมื่อใช้ครั้งต่อไป' : ' · ไม่มีขวดสำรอง ต้องรับเข้าก่อน'}`); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  const summary = how === 'use' ? `ใช้ ${fmtInt(qty)} ครั้ง` : how === 'open' ? `เปิดขวดใหม่ · ใช้ ${fmtInt(qty)} ครั้ง` : `จ่าย ${fmtInt(qty)} ${item.unit}`;
  async function save() {
    if (!item) return;
    if (takes > avail) { setErr(`คงเหลือที่จุดนี้ ${fmtInt(avail)} ${item.unit}`); return; }
    if (how === 'use' && !inUse) { setErr('ยังไม่มีขวดที่เปิดอยู่ — เลือก “เปิดขวดใหม่”'); return; }
    if (item.warningNote && !acked.includes(item.id)) { setErr('กรุณาอ่านคำเตือนและติ๊ก “รับทราบ” ก่อนบันทึก'); return; }
    if (locations.find(l => l.id === locationId)?.requireRequester && !who.trim()) { setErr('จุดนี้ต้องระบุชื่อผู้เบิกยา'); return; }
    setBusy(true); setErr('');
    try {
      await postTransaction(company, { idempotencyKey: crypto.randomUUID(), kind: 'issue', locationId, date: bangkokToday(), lines, acknowledged: acked, note: note.trim(), ...(whoId ? { requesterId: whoId, requesterPerson: { department: dept.trim() } } : who.trim() || dept.trim() ? { requesterId: 'manual', requesterPerson: { name: who.trim(), department: dept.trim() } } : {}) });
      window.localStorage.setItem(WHO_KEY, JSON.stringify({ who: '', dept: dept.trim() }));
      await refresh(); onDone(`${item.name}: ${summary} แล้ว`); onClose();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  const after = avail - takes; const min = state.thresholds.find(t => t.itemId === item.id && t.locationId === locationId)?.min ?? item.min;
  return (
    <Modal open={!!item} onClose={onClose} title="จ่ายยา" size="sm" footer={<div className="flex gap-2"><button type="button" className={btnSecondary} onClick={onClose}>ยกเลิก</button><button type="button" className={`${btnPrimary} flex-1`} style={{ background: FA_GREEN }} disabled={busy || blocked || (!!item.warningNote && !acked.includes(item.id))} onClick={() => void save()}>{busy ? 'กำลังบันทึก…' : `บันทึก · ${summary}`}</button></div>}>
      <div className="flex items-center gap-3 mb-4"><ItemImage item={item} size={56} rounded={12} /><div className="min-w-0"><div className="font-semibold text-lg text-gray-900 leading-tight">{item.name}</div><div className="text-sm text-gray-500">{itemSub(item)}</div></div></div>
      {locations.length > 1 && (
        <div className="mb-3"><label className={labelClass} htmlFor="dm-loc">จ่ายจากจุด</label>
          <select id="dm-loc" className={inputClass} value={locationId} onChange={e => setLocationId(e.target.value)}>{locations.map(l => <option key={l.id} value={l.id}>{l.name} · คงเหลือ {fmtInt(balance(state, item.id, l.id))}</option>)}</select></div>
      )}
      {shared && (
        <div className="mb-3" role="radiogroup" aria-label="วิธีใช้">
          <div className="grid grid-cols-3 gap-1.5">{([['use', 'ใช้จากขวดที่เปิด', !inUse], ['open', 'เปิดขวดใหม่', avail === 0], ['stock', 'ให้ไปทั้งขวด', avail === 0]] as const).map(([k, label, off]) => (
            <button key={k} type="button" role="radio" aria-checked={how === k} disabled={off} onClick={() => { setMode(k); setQty(1); }} className={`min-h-11 rounded-lg border px-2 text-sm font-medium disabled:opacity-40 ${how === k ? 'text-white border-transparent' : 'bg-white border-gray-300 text-gray-700'}`} style={how === k ? { background: FA_GREEN } : undefined}>{label}</button>))}</div>
          {inUse && <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg bg-gray-50 px-2.5 py-1.5 text-xs text-gray-700"><span>ขวดที่เปิดอยู่หมดแล้วหรือทิ้งแล้ว?</span><ConfirmButton label="ขวดนี้หมดแล้ว" confirmLabel="ยืนยัน?" disabled={busy} onConfirm={() => void finishBottle()} /></div>}
          <p className="mt-1.5 text-xs text-gray-600">{how === 'use' ? `ไม่ตัดสต็อก · นับจำนวนครั้งที่ใช้${op?.until ? ` · ขวดที่เปิดใช้ได้ถึง ${thaiDate(op.until)}` : ''}` : how === 'open' ? `ตัดสต็อก 1 ${item.unit} เป็นขวดที่เปิดใช้ แล้วนับการใช้ครั้งนี้${op?.expired ? ' · ขวดเดิมเกินกำหนดแล้ว' : inUse ? ' · ขวดเดิมจะถือว่าหมด' : ''}` : `ตัดสต็อกตามจำนวน${item.unit} — ใช้เมื่อให้ทั้งขวดที่ยังไม่เปิดไปเลย`}</p>
        </div>)}
      <div className="flex items-center justify-between mb-3">
        <span className="text-sm text-gray-600">{how === 'stock' ? 'จำนวน' : 'จำนวนครั้งที่ใช้'}</span>
        <div className="flex items-center gap-2"><Stepper value={qty} onChange={setQty} max={how === 'stock' ? Math.max(1, avail) : 99} size={44} /><span className="text-sm text-gray-500">{how === 'stock' ? item.unit : 'ครั้ง'}</span></div>
      </div>
      <div className="flex flex-wrap gap-1.5 mb-3">{[1, 2, 4, 6, 10].map(n => <button key={n} type="button" onClick={() => setQty(how === 'stock' ? Math.min(n, Math.max(1, avail)) : n)} className={`rounded-full border px-3 py-1 text-sm ${qty === n ? 'text-white border-transparent' : 'bg-white border-gray-300 text-gray-700'}`} style={qty === n ? { background: FA_GREEN } : undefined}>{n}</button>)}</div>
      <div className="mb-3">
        <WhoField id="dm-who" source={names} who={who} whoId={whoId} onWho={(name, id) => { setErr(''); setWho(name); setWhoId(id); if (id && id !== whoId) setDept(''); }} placeholder="พิมพ์ชื่อ นามสกุล หรือรหัสพนักงาน"
          label={<>ผู้เบิกยา {locations.find(l => l.id === locationId)?.requireRequester ? <span style={{ color: VIZ.accent }}>*</span> : <span className="font-normal text-gray-500">(ไม่บังคับ)</span>}</>}>
          <div className="mt-2"><label className={labelClass} htmlFor="dm-dept">แผนก</label><input id="dm-dept" list="fa-depts" className={inputClass} value={dept} onChange={e => setDept(e.target.value)} placeholder="เช่น ผลิต" /><datalist id="fa-depts">{state.departments.map(d => <option key={d} value={d} />)}</datalist></div>
        </WhoField>
      </div>
      <div className="flex flex-wrap gap-1.5 mb-3">{REASONS.map(r => <button key={r} type="button" onClick={() => setNote(n => (n === r ? '' : r))} className={`rounded-full border px-3 py-1 text-sm ${note === r ? 'text-white border-transparent' : 'bg-white border-gray-300 text-gray-700'}`} style={note === r ? { background: FA_GREEN } : undefined}>{r}</button>)}</div>
      <input className={inputClass} value={note} onChange={e => setNote(e.target.value)} placeholder="อาการ / หมายเหตุ (ไม่บังคับ)" aria-label="หมายเหตุ" />
      <p className="mt-3 text-xs" style={{ color: after < min ? VIZ.secondary : VIZ.lightText }}>{how === 'use' ? (inUse ? `สต็อกยังเหลือ ${fmtInt(avail)} ${item.unit} (ไม่รวมขวดที่เปิดอยู่)` : 'ยังไม่มีขวดที่เปิดอยู่ที่จุดนี้') : avail === 0 ? 'จุดนี้ไม่มีของพร้อมจ่าย' : `หลังบันทึกเหลือ ${fmtInt(after)} ${item.unit}${after < min ? ` · ต่ำกว่าขั้นต่ำ ${fmtInt(min)}` : ''}`}</p>
      <div className="mt-3"><ItemNotes items={[item]} acked={acked} setAcked={setAcked} /></div>
      {err && <p className="mt-2 text-sm" style={{ color: VIZ.accent }}>{err}</p>}
    </Modal>
  );
}

/** Confirm the expiry date of a lot imported without one. */
export function LotExpiryModal({ lot, item, onClose, onDone }: { lot: FaLot | null; item: FaItem | null; onClose: () => void; onDone: (msg: string) => void }) {
  const { company, refresh, state } = useFa();
  const [expiry, setExpiry] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { setExpiry(lot?.expiry || ''); setErr(''); }, [lot]);
  if (!lot || !item) return null;
  const location = state?.locations.find(l => l.id === lot.locationId);
  async function save(value: string | null) {
    setBusy(true); setErr('');
    try { await manage(company, { action: 'lot-expiry', lotId: lot!.id, expiry: value }); await refresh(); onDone(value ? `บันทึก${item!.dispenseMode === 'fixed' ? 'วันครบกำหนด' : 'วันหมดอายุ'} ${thaiDate(value)} แล้ว` : 'ลบวันหมดอายุแล้ว'); onClose(); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <Modal open={!!lot} onClose={onClose} title={item.dispenseMode === 'fixed' ? 'ระบุวันครบกำหนดตรวจ / เปลี่ยน' : 'ระบุวันหมดอายุ'} size="sm" footer={<div className="flex gap-2 justify-end"><button type="button" className={btnSecondary} onClick={onClose}>ยกเลิก</button><button type="button" className={btnPrimary} style={{ background: FA_GREEN }} disabled={busy || !expiry} onClick={() => void save(expiry)}>บันทึก</button></div>}>
      <div className="flex items-center gap-3 mb-3"><ItemImage item={item} size={44} /><div><div className="font-semibold text-gray-900">{item.name}</div><div className="text-xs text-gray-500">{location?.name} · ล็อต {lot.code} · {fmtInt(lot.quantity)} {item.unit}</div></div></div>
      <label className={labelClass} htmlFor="le-date">{item.dispenseMode === 'fixed' ? 'วันครบกำหนด (เช่น วันหมดอายุแผ่น AED / แบตเตอรี่ / วันสอบเทียบครั้งถัดไป)' : 'วันหมดอายุตามบรรจุภัณฑ์'}</label>
      <ThaiDateInput id="le-date" value={expiry} onChange={setExpiry} monthOnly />
      <p className="mt-2 text-xs text-gray-500">{item.dispenseMode === 'fixed' ? 'เมื่อถึงวันนี้ระบบจะขึ้น “เกินกำหนด” ให้ตรวจหรือเปลี่ยน แล้วกลับมาใส่วันครบกำหนดรอบใหม่' : 'ของที่ยังไม่มีวันหมดอายุจะจ่ายไม่ได้ จนกว่าจะยืนยัน · ถ้าเป็นอุปกรณ์ที่ไม่มีวันหมดอายุ ให้ปิด “ติดตามวันหมดอายุ” ในหน้าแก้ไขรายการ'}</p>
      {err && <p className="mt-2 text-sm" style={{ color: VIZ.accent }}>{err}</p>}
    </Modal>
  );
}

/** Take stock off the books with a reason (damaged / lost / expired): the only "out" movement for fixed equipment. */
export function WriteOffModal({ item, onClose, onDone }: { item: FaItem | null; onClose: () => void; onDone: (msg: string) => void }) {
  const { state, company, scope, refresh } = useFa();
  const locations = useMemo(() => (state?.locations || []).filter(l => !l.isRegister), [state]);
  const [locationId, setLocationId] = useState('');
  const [qty, setQty] = useState(1); const [reason, setReason] = useState<string>(WRITE_OFF_REASONS[0]); const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => {
    if (!item || !state) return;
    setQty(1); setReason(WRITE_OFF_REASONS[0]); setDetail(''); setErr('');
    const withStock = locations.filter(l => physicalQty(state, item.id, l.id) > 0);
    setLocationId(scope !== 'all' && withStock.some(l => l.id === scope) ? scope : withStock[0]?.id || locations[0]?.id || '');
  }, [item, locations, scope, state]);
  if (!item || !state) return null;
  const have = physicalQty(state, item.id, locationId);
  const reasons = WRITE_OFF_REASONS.filter(r => r !== 'หมดอายุ' || item.trackExpiry);
  async function save() {
    if (!item) return;
    if (qty > have) { setErr(`ที่จุดนี้มี ${fmtInt(have)} ${item.unit}`); return; }
    if (reason === 'อื่น ๆ' && !detail.trim()) { setErr('ระบุรายละเอียดของเหตุผล'); return; }
    setBusy(true); setErr('');
    try {
      await postTransaction(company, { idempotencyKey: crypto.randomUUID(), kind: 'dispose', locationId, date: bangkokToday(), lines: [{ itemId: item.id, quantity: qty }], note: [reason, detail.trim()].filter(Boolean).join(' — ').slice(0, 500) });
      await refresh(); onDone(`ตัดออก ${item.name} ${fmtInt(qty)} ${item.unit} · ${reason}`); onClose();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <Modal open={!!item} onClose={onClose} title="ตัดออก · ชำรุด / สูญหาย" size="sm" footer={<div className="flex gap-2"><button type="button" className={btnSecondary} onClick={onClose}>ยกเลิก</button><button type="button" className={`${btnPrimary} flex-1`} style={{ background: VIZ.accent }} disabled={busy || have === 0} onClick={() => void save()}>{busy ? 'กำลังบันทึก…' : `ตัดออก ${fmtInt(qty)} ${item.unit}`}</button></div>}>
      <div className="flex items-center gap-3 mb-4"><ItemImage item={item} size={56} rounded={12} /><div className="min-w-0"><div className="font-semibold text-lg text-gray-900 leading-tight">{item.name}</div><div className="text-sm text-gray-500">{itemSub(item)}</div></div></div>
      {locations.length > 1 && (
        <div className="mb-3"><label className={labelClass} htmlFor="wo-loc">จุด</label>
          <select id="wo-loc" className={inputClass} value={locationId} onChange={e => { setLocationId(e.target.value); setQty(1); }}>{locations.map(l => <option key={l.id} value={l.id}>{l.name} · มี {fmtInt(physicalQty(state, item.id, l.id))}</option>)}</select></div>
      )}
      <div className="flex items-center justify-between mb-3"><span className="text-sm text-gray-600">จำนวนที่ตัดออก</span><div className="flex items-center gap-2"><Stepper value={qty} onChange={setQty} max={Math.max(1, have)} size={44} /><span className="text-sm text-gray-500">{item.unit}</span></div></div>
      <div className="mb-3"><span className={labelClass}>เหตุผล</span><div className="flex flex-wrap gap-1.5">{reasons.map(r => <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)} className={`rounded-full border px-3 py-1.5 text-sm ${reason === r ? 'text-white border-transparent' : 'bg-white border-gray-300 text-gray-700'}`} style={reason === r ? { background: VIZ.accent } : undefined}>{r}</button>)}</div></div>
      <input className={inputClass} value={detail} onChange={e => setDetail(e.target.value)} placeholder={reason === 'อื่น ๆ' ? 'ระบุเหตุผล' : 'รายละเอียด (ไม่บังคับ) เช่น จอแตก / หายจากตู้'} aria-label="รายละเอียด" />
      <p className="mt-3 text-xs" style={{ color: VIZ.lightText }}>{have === 0 ? 'จุดนี้ไม่มีรายการนี้อยู่แล้ว' : `หลังตัดออกเหลือ ${fmtInt(have - qty)} ${item.unit} · ของใหม่ที่ซื้อมาแทนให้บันทึกที่ “รับเข้า”`}</p>
      {err && <p className="mt-2 text-sm" style={{ color: VIZ.accent }}>{err}</p>}
    </Modal>
  );
}

const VOID_REASONS = ['บันทึกผิดรายการ', 'ผิดจำนวน', 'ผิดคน', 'บันทึกซ้ำ'];
const VOID_RECEIPT_REASONS = ['ผิดจำนวน', 'ผิดรายการ', 'ผิดล็อต / วันหมดอายุ', 'ผิดจุด', 'บันทึกซ้ำ'];
/**
 * Cancel a whole record made by mistake. `events` are the lines of one document.
 * A dispense ticket: its stock returns to the lots it came from. A stock receipt: its quantity is taken back out of the lot
 * it went into (refused by the database when part of it has been used since). Either way the record stays in the list, struck through.
 */
export function VoidTicketModal({ events, onClose, onDone }: { events: FaEvent[] | null; onClose: () => void; onDone: (msg: string) => void }) {
  const { state, company, refresh } = useFa();
  const [reason, setReason] = useState(''); const [more, setMore] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const documentId = events?.[0]?.documentId || '';
  useEffect(() => { setReason(''); setMore(''); setErr(''); }, [documentId]);
  if (!events || !events.length || !state) return null;
  const receipt = events[0].kind === 'receive';
  const text = [reason, more.trim()].filter(Boolean).join(' · ').slice(0, 300);
  async function save() {
    setBusy(true); setErr('');
    try { await manage(company, { action: receipt ? 'void-receive' : 'void-issue', documentId, reason: text }); await refresh(); onDone(receipt ? 'ยกเลิกรายการรับเข้าแล้ว · หักยอดออกจากสต๊อก' : 'ยกเลิกใบจ่ายยาแล้ว · คืนยอดเข้าสต๊อก'); onClose(); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  const who = personLabel(events[0].requester);
  return (
    <Modal open onClose={onClose} title={receipt ? 'ยกเลิกรายการรับเข้านี้' : 'ยกเลิกใบจ่ายยานี้'} size="sm" footer={<div className="flex gap-2 justify-end"><button type="button" className={btnSecondary} onClick={onClose}>ไม่ยกเลิก</button><button type="button" className={btnPrimary} style={{ background: VIZ.accent }} disabled={busy || !text} onClick={() => void save()}>{busy ? 'กำลังยกเลิก…' : 'ยืนยันยกเลิก'}</button></div>}>
      <ul className="mb-3 divide-y divide-gray-100 rounded-lg border border-gray-200">
        {events.map(e => { const it = state.items.find(i => i.id === e.itemId) || state.archivedItems.find(i => i.id === e.itemId); return <li key={e.id} className="flex items-center gap-2.5 px-3 py-2">{it && <ItemImage item={it} size={32} rounded={8} />}<span className="min-w-0 flex-1"><span className="block font-medium text-gray-900">{it?.name || '?'}</span>{receipt && e.allocations[0] && <span className="block break-all text-xs text-gray-500">ล็อต {e.allocations[0].code}{e.allocations[0].expiry ? ` · หมดอายุ ${thaiDate(e.allocations[0].expiry)}` : ''}</span>}</span><span className="shrink-0 tabular-nums text-gray-700">{e.usage === 'use' ? `ใช้ ${fmtInt(e.quantity)} ครั้ง` : `${receipt ? '+' : ''}${fmtInt(e.quantity)} ${it?.unit || ''}`}</span></li>; })}
      </ul>
      {receipt
        ? <div className="mb-3 space-y-1 text-sm text-gray-600"><p>รับเข้าวันที่ {thaiDate(events[0].date)} · ยอดนี้จะถูกหักออกจากล็อตเดิม รายการยังอยู่ในประวัติแบบขีดฆ่าพร้อมเหตุผล และไม่ถูกนับในรายงาน</p><p>ยกเลิกได้เมื่อของที่รับเข้ายังอยู่ครบ · จากนั้นลงรับเข้าใหม่ให้ถูกต้อง</p></div>
        : <p className="mb-3 text-sm text-gray-600">{who ? `ผู้เบิก ${who} · ` : ''}ยอดที่จ่ายไปจะกลับเข้าสต๊อกในล็อตเดิม ใบนี้ยังอยู่ในรายการของวัน โดยขีดฆ่าและบอกเหตุผล และจะไม่ถูกนับในรายงาน</p>}
      <span className={labelClass}>เหตุผล <span style={{ color: VIZ.accent }}>* จำเป็น</span></span>
      <div className="mb-2 flex flex-wrap gap-1.5">{(receipt ? VOID_RECEIPT_REASONS : VOID_REASONS).map(r => <button key={r} type="button" onClick={() => setReason(reason === r ? '' : r)} className={`inline-flex min-h-10 items-center rounded-full border px-3.5 text-sm ${reason === r ? 'border-gray-800 bg-gray-800 text-white' : 'border-gray-300 bg-white text-gray-700'}`}>{r}</button>)}</div>
      <input className={inputClass} value={more} onChange={e => setMore(e.target.value)} placeholder="รายละเอียดเพิ่มเติม (ถ้ามี)" aria-label="รายละเอียดเหตุผล" maxLength={200} />
      {err && <p className="mt-2 text-sm" style={{ color: VIZ.accent }}>{err}</p>}
    </Modal>
  );
}
