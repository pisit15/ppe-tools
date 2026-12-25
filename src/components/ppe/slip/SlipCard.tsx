import { X } from 'lucide-react';
import type { RefObject } from 'react';
import { input, press, primary } from '@/components/ppe/stock/look';
import { numberText, unitText } from '@/components/ppe/stock/text';
import type { StockItem } from '@/lib/ppe-stock';
import { availableOf } from './ProductPicker';

export type Line = { id: string; quantity: string };
export const lineState = (line: Line, item: StockItem, out: boolean) => {
  const quantity = Number(line.quantity);
  const good = Number.isInteger(quantity) && quantity > 0;
  return { quantity, good, over: out && good && quantity > availableOf(item) };
};

/** The slip itself: what will be saved, and what the stock will be after that. */
export default function SlipCard({ out, title, subtitle, lines, itemOf, onChange, onRemove, notes, onNotes, recorder, reason, saveLabel, saving, error, onSave, list }: {
  out: boolean; title: string; subtitle: string; lines: Line[]; itemOf: (id: string) => StockItem | undefined; onChange: (id: string, quantity: string) => void; onRemove: (id: string) => void;
  notes: string; onNotes: (notes: string) => void; recorder: string; reason: string; saveLabel: string; saving: boolean; error: string; onSave: () => void; list: RefObject<HTMLUListElement | null>;
}) {
  return (
    <section aria-label={title} className="flex min-h-0 flex-col overflow-hidden rounded-[10px] border border-[#C3CAD2] bg-white xl:sticky xl:top-6 xl:max-h-[calc(100dvh-48px)]">
      <header className="border-b border-[#DDE1E6] bg-[#F6F8FA] px-4 py-2.5"><h2 className="inline text-base font-bold">{title}</h2> <span className="text-[#39424E]">{subtitle}</span></header>
      {!lines.length && <p className="px-5 py-8 text-center text-[#5B6470]">ยังไม่มีสินค้าในใบ กด “ใส่ในใบ” ที่รายการสินค้า</p>}
      <ul ref={list} className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">
        {lines.map(line => {
          const item = itemOf(line.id);
          if (!item) return null;
          const { quantity, good, over } = lineState(line, item, out);
          const unit = unitText(item.product.unit);
          const have = out ? availableOf(item) : item.stock;
          return (
            <li key={line.id} data-testid="slip-line" className={`flex items-center gap-2.5 border-b border-[#E6E9ED] py-2 pl-4 pr-1.5 ${over ? 'bg-[#FDF3F2]' : ''}`}>
              <div className="min-w-0 flex-1 leading-snug">
                <span className="break-words font-semibold">{item.name}</span>
                <span className={`block text-[12.5px] ${over ? 'text-[#B3282D]' : 'text-[#5B6470]'}`}>
                  {over ? `มีแค่ ${numberText(have)} ${unit}` : !good ? `มี ${numberText(have)} ${unit}` : out ? `มี ${numberText(have)} จะเหลือ ${numberText(have - quantity)}` : `จาก ${numberText(have)} เป็น ${numberText(have + quantity)}`}
                  {out && item.reserved > 0 && ` (จองไว้ ${numberText(item.reserved)})`}
                  {over && have > 0 && <button type="button" onClick={() => onChange(line.id, String(have))} className={`ml-1 min-h-7 rounded px-1 font-semibold text-[#2F5B88] underline underline-offset-[3px] ${press}`}>ใส่ {numberText(have)}</button>}
                </span>
              </div>
              <input data-line={line.id} type="text" inputMode="numeric" autoComplete="off" aria-label={`จำนวน ${item.name}`} aria-invalid={over || undefined} value={line.quantity} onChange={event => onChange(line.id, event.target.value.replace(/\D/g, '').slice(0, 7))}
                className={`h-11 w-[74px] shrink-0 rounded-[7px] border bg-white px-2 text-right text-base font-semibold tabular-nums focus-visible:outline-3 focus-visible:outline-[#4E79A7] md:h-10 ${over ? 'border-[#B3282D]' : good ? 'border-[#C3CAD2]' : 'border-[#F28E2B]'}`} />
              <span className="w-9 shrink-0 text-[13px] text-[#39424E]">{unit}</span>
              <button type="button" aria-label={`เอา ${item.name} ออกจากใบ`} onClick={() => onRemove(line.id)} className={`flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-[#F1F4F7] md:size-9 ${press}`}><X size={16} aria-hidden="true" /></button>
            </li>
          );
        })}
      </ul>
      <div className="space-y-2.5 px-4 pb-3.5 pt-3">
        <input type="text" aria-label="หมายเหตุ" placeholder="หมายเหตุ (ไม่บังคับ)" maxLength={1000} value={notes} onChange={event => onNotes(event.target.value)} className={`${input} w-full`} />
        {error && <p role="alert" className="rounded-lg bg-[#FBE3E2] px-3 py-2.5 text-[#B3282D]">{error}</p>}
        <div className="max-md:fixed max-md:inset-x-0 max-md:bottom-[calc(56px+env(safe-area-inset-bottom))] max-md:z-20 max-md:border-t max-md:border-[#DDE1E6] max-md:bg-white max-md:px-3 max-md:py-2">
          <button type="button" data-testid="slip-save" disabled={Boolean(reason) || saving} onClick={onSave} className={`w-full !min-h-[46px] !text-[15px] ${primary}`}>{saving ? 'กำลังบันทึก…' : reason || saveLabel}</button>
        </div>
        <p className="text-[12.5px] text-[#5B6470]">ผู้บันทึก {recorder} (จากบัญชีที่เข้าใช้)</p>
      </div>
    </section>
  );
}
