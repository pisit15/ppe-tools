'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { PPE_TYPES, UNIT_TYPES } from '@/lib/constants';
import { dayNumber, TO_ORDER, type StockItem, type StockModel } from '@/lib/ppe-stock';
import type { PPEProduct, PPETransaction } from '@/lib/types';
import BalanceChart from './BalanceChart';
import { button, input, PILE, press, primary, ProductPicture } from './look';
import SizeChips from './SizeChips';
import { dayText, itemText, movementText, numberText, type StockContext } from './text';

export type ProductChanges = Partial<Pick<PPEProduct, 'name' | 'type' | 'unit' | 'min_stock' | 'item_code' | 'unit_price' | 'image_url' | 'can_reorder' | 'is_active'>>;
const label = 'block text-[12.5px] text-[#39424E]';
const field = `${input} mt-[3px] block w-full`;

/** Fields shared by "add" and "edit". Only what the form shows is kept; the caller decides what to save. */
export type ProductDraft = { name: string; type: string; unit: string; min_stock: string; item_code: string; unit_price: string; image_url: string; can_reorder: boolean };
export const draftOf = (product?: PPEProduct): ProductDraft => ({
  name: product?.name ?? '', type: product?.type ?? 'gloves', unit: product?.unit ?? 'piece', min_stock: String(product ? product.min_stock || 0 : 10),
  item_code: product?.item_code ?? '', unit_price: product?.unit_price == null ? '' : String(product.unit_price), image_url: product?.image_url ?? '', can_reorder: product?.can_reorder !== false,
});
export const valuesOf = (draft: ProductDraft) => ({
  name: draft.name.trim(), type: draft.type, unit: draft.unit, min_stock: Math.max(0, Math.round(Number(draft.min_stock) || 0)),
  item_code: draft.item_code.trim() || null, unit_price: draft.unit_price.trim() === '' ? null : Math.max(0, Number(draft.unit_price) || 0),
  image_url: draft.image_url.trim() || null, can_reorder: draft.can_reorder,
});

export function ProductFields({ draft, onChange, adding = false }: { draft: ProductDraft; onChange: (draft: ProductDraft) => void; adding?: boolean }) {
  const set = (change: Partial<ProductDraft>) => onChange({ ...draft, ...change });
  const units = UNIT_TYPES.some(unit => unit.value === draft.unit) ? UNIT_TYPES : [{ value: draft.unit, label: draft.unit }, ...UNIT_TYPES];
  return (
    <>
      <label className={`col-span-full ${label}`}>ชื่อสินค้า<input required maxLength={300} value={draft.name} onChange={event => set({ name: event.target.value })} className={field} /></label>
      {adding && <label className={label}>ประเภท<select value={draft.type} onChange={event => set({ type: event.target.value })} className={field}>{PPE_TYPES.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}</select></label>}
      <label className={label}>หน่วย<select value={draft.unit} onChange={event => set({ unit: event.target.value })} className={field}>{units.map(unit => <option key={unit.value} value={unit.value}>{unit.label}</option>)}</select></label>
      <label className={label}>ขั้นต่ำ<input type="number" min="0" step="1" inputMode="numeric" value={draft.min_stock} onChange={event => set({ min_stock: event.target.value })} className={field} /></label>
      {!adding && <>
        <label className={label}>Item Code<input maxLength={100} placeholder="ยังไม่ใส่" value={draft.item_code} onChange={event => set({ item_code: event.target.value })} className={field} /></label>
        <label className={label}>ราคาต่อหน่วย (฿)<input type="number" min="0" step="0.01" inputMode="decimal" placeholder="ยังไม่ใส่" value={draft.unit_price} onChange={event => set({ unit_price: event.target.value })} className={field} /></label>
      </>}
      <div className="col-span-full flex items-end gap-2.5">
        <label className={`min-w-0 flex-1 ${label}`}>ลิงก์รูปภาพ<input type="url" placeholder="https://" value={draft.image_url} onChange={event => set({ image_url: event.target.value })} className={field} /></label>
        <ProductPicture image={draft.image_url.trim()} type={draft.type} size={40} />
      </div>
      <label className="col-span-full flex min-h-10 items-center gap-2.5 text-sm"><input type="checkbox" checked={draft.can_reorder} onChange={event => set({ can_reorder: event.target.checked })} className="size-[18px] accent-[#2F5B88]" />สั่งซื้อเพิ่มเมื่อใกล้หมด</label>
    </>
  );
}

function EditForm({ item, onSave, onClose }: { item: StockItem; onSave: (changes: ProductChanges) => Promise<boolean>; onClose: () => void }) {
  const { product } = item;
  const [draft, setDraft] = useState(() => draftOf(product));
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { form.current?.scrollIntoView({ block: 'nearest' }); }, []);
  const save = async (changes: ProductChanges) => {
    if (!Object.keys(changes).length) { onClose(); return; }
    setBusy(true);
    const saved = await onSave(changes);
    setBusy(false);
    if (saved) onClose();
  };
  const submit = () => {
    const before = valuesOf(draftOf(product));
    const after = valuesOf(draft);
    void save(Object.fromEntries(Object.entries(after).filter(([key, value]) => value !== before[key as keyof typeof before])));
  };
  return (
    <form ref={form} aria-label="แก้ไขข้อมูล" onSubmit={event => { event.preventDefault(); submit(); }} className="grid scroll-mb-24 grid-cols-2 gap-2.5 rounded-lg bg-[#F6F8FA] p-3">
      <ProductFields draft={draft} onChange={setDraft} />
      {draft.unit !== product.unit && <p className="col-span-full text-[12.5px] text-[#934E08]">เปลี่ยนเฉพาะชื่อหน่วย จำนวนที่บันทึกไว้แล้วไม่ถูกแปลง</p>}
      <div className="col-span-full flex flex-wrap items-center gap-2">
        <button type="submit" disabled={busy} className={primary}>{busy ? 'กำลังบันทึก…' : 'บันทึก'}</button>
        <button type="button" disabled={busy} onClick={onClose} className={button}>ยกเลิก</button>
        <button type="button" disabled={busy} onClick={() => save({ is_active: item.pile === 'off' })} className={`ml-auto min-h-10 rounded-lg px-2 text-sm font-medium ${item.pile === 'off' ? 'text-[#2F5B88]' : 'text-[#B3282D]'} ${press}`}>{item.pile === 'off' ? 'เปิดใช้งานอีกครั้ง' : 'ปิดใช้งาน'}</button>
      </div>
    </form>
  );
}

/** Last five movements of the product. Starts with those already on the page; older ones are read when needed. */
function useLatest(item: StockItem, movements: PPETransaction[]): PPETransaction[] {
  const [older, setOlder] = useState<{ id: string; rows: PPETransaction[] } | null>(null);
  const enough = movements.length >= 5;
  useEffect(() => {
    if (enough) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ company_id: item.companyId, product_id: item.id, limit: '5' });
    fetch(`/api/ppe/transactions?${query}`, { cache: 'no-store', signal: controller.signal })
      .then(async response => { if (response.ok) setOlder({ id: item.id, rows: (await response.json()).data || [] }); })
      .catch(() => {});
    return () => controller.abort();
  }, [item.companyId, item.id, enough]);
  return enough || older?.id !== item.id ? movements.slice(0, 5) : older.rows;
}

/** Everything about one product: when it runs out, what to order, its latest movements, and its details to edit. */
export default function StockItemPanel({ item, model, movements, context, onOpen, onSave, onClose, inRow = false, withSizes = true }: {
  item: StockItem; model: StockModel; movements: PPETransaction[]; context: StockContext;
  onOpen: (id: string) => void; onSave: (item: StockItem, changes: ProductChanges) => Promise<boolean>; onClose: () => void;
  /** Shown inside the row it belongs to, which already has the name and a button to close it. */
  inRow?: boolean;
  /** Off when the row above it already lists the sizes. */
  withSizes?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const latest = useLatest(item, movements);
  const { today, companyName } = context;
  const { head, detail, advice } = itemText(item, context);
  const sizes = model.items.filter(other => !other.duplicate || other.id === item.id);
  const recent = movements.some(movement => today - dayNumber(movement.transaction_date) <= 90);
  const link = (path: string) => `${path}?${new URLSearchParams({ company_id: item.companyId, product_id: item.id })}`;
  const figures: [string, number][] = item.days === null ? [] : [['Stock on hand', item.stock], ['Re-order point', item.row.reorderPoint], ['AVG.', item.row.avgV]];
  return (
    <div className="flex flex-col gap-3 text-sm">
      {!inRow && <div className="flex items-start gap-2">
        <h2 className="mt-1 min-w-0 flex-1 break-words text-base font-bold leading-[1.4]">{companyName && `${companyName(item.companyId)} `}{item.name}</h2>
        <button type="button" aria-label="ปิดรายละเอียด" onClick={onClose} className={`flex size-8 shrink-0 items-center justify-center rounded-md text-[#5B6470] hover:bg-[#EEF1F4] ${press}`}><X size={18} aria-hidden="true" /></button>
      </div>}
      {withSizes && sizes.length > 1 && <SizeChips items={sizes} openId={item.id} onOpen={id => { setEditing(false); onOpen(id); }} />}
      <div>
        <p className="text-xl font-semibold leading-[1.35]" style={{ color: ['out', 'soon', 'rop', 'ok', 'wait'].includes(item.pile) ? PILE[item.pile].ink : undefined }}>{head}</p>
        <p className="mt-0.5 text-[#39424E]">{detail}</p>
        {item.reserved > 0 && <p className="text-[#39424E]">จองไว้ {numberText(item.reserved)} พร้อมเบิก {numberText(item.stock - item.reserved)}</p>}
      </div>
      {(item.days !== null || recent) && <BalanceChart item={item} movements={movements} context={context} summary={head} />}
      {advice && <p className="rounded-lg px-3 py-[9px]" style={{ background: TO_ORDER.includes(item.pile) ? PILE[item.pile].bg : '#F1F4F7' }}>{advice}</p>}
      {figures.length > 0 && <dl className="grid grid-cols-3 gap-x-2.5">{figures.map(([name, value]) => <div key={name}><dt className="text-xs text-[#5B6470]">{name}</dt><dd className="font-semibold tabular-nums">{numberText(value)}</dd></div>)}</dl>}
      <div className="flex gap-2">
        {item.pile !== 'off' && item.stock > 0 && <Link href={link('/ppe/stock-out')} className={`flex-1 ${button}`}>เบิกออก</Link>}
        {item.pile !== 'off' && <Link href={link('/ppe/stock-in')} className={`flex-1 ${button}`}>รับเข้า</Link>}
        <button type="button" aria-expanded={editing} onClick={() => setEditing(value => !value)} className={`flex-1 ${button}`}>แก้ไขข้อมูล</button>
      </div>
      {editing && <EditForm key={item.id} item={item} onSave={changes => onSave(item, changes)} onClose={() => setEditing(false)} />}
      {latest.length > 0 && <div>
        <h3 className="mb-0.5 text-[13px] font-semibold">รับและเบิกล่าสุด</h3>
        <ul>{latest.map(movement => {
          const { text, quantity, incoming } = movementText(movement);
          return <li key={movement.id} className="flex gap-2.5 border-t border-[#E6E9ED] py-[5px] text-[13px]"><span className="w-[68px] shrink-0 text-[#5B6470]">{dayText(movement.transaction_date, today)}</span><span className="min-w-0 flex-1 break-words">{text}</span><strong className={`font-semibold tabular-nums ${incoming ? 'text-[#2F5B88]' : ''}`}>{quantity}</strong></li>;
        })}</ul>
      </div>}
    </div>
  );
}
