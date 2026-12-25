import { useState } from 'react';
import { button, input, press, ProductPicture } from '@/components/ppe/stock/look';
import { numberText, sumText } from '@/components/ppe/stock/text';
import type { StockItem, StockModel } from '@/lib/ppe-stock';

export type Tab = { key: string; label: string };
/** What can still be handed out: reserved pieces belong to approved requests. */
export const availableOf = (item: StockItem) => item.stock - item.reserved;

const chip = (on: boolean, off: boolean) => on ? 'border-[#2F5B88] bg-[#2F5B88] text-white' : off ? 'border-[#DDE1E6] bg-[#F6F8FA] text-[#5B6470]' : 'border-[#D5DAE0] bg-white hover:bg-[#F6F8FA]';

/** The products to put on the slip. Sizes of one model share a row, and each size is a button. */
export default function ProductPicker({ out, models, tabs, tab, onTab, query, onQuery, inSlip, onToggle, lastLabel, lastOf, empty, first }: {
  out: boolean; models: StockModel[]; tabs: Tab[]; tab: string; onTab: (tab: string) => void; query: string; onQuery: (query: string) => void;
  inSlip: ReadonlySet<string>; onToggle: (item: StockItem) => void; lastLabel: string; lastOf: (item: StockItem) => number; empty: string; first: number;
}) {
  const [more, setMore] = useState('');
  const view = `${tab}|${query}`;
  const shown = more === view ? models : models.slice(0, first);
  return (
    <section aria-label="เลือกสินค้า" className="min-w-0 space-y-2.5">
      <div className="flex flex-wrap gap-2">
        <div role="group" aria-label="รายการสินค้า" className="flex gap-[3px] rounded-[9px] bg-[#EEF1F4] p-[3px] max-md:w-full">
          {tabs.map(item => <button key={item.key} type="button" aria-pressed={!query && tab === item.key} onClick={() => onTab(item.key)} className={`min-h-[42px] rounded-[7px] px-3.5 font-semibold max-md:flex-1 md:min-h-[34px] ${press} ${!query && tab === item.key ? 'bg-white shadow-sm' : 'hover:bg-[#E3E7EC]'}`}>{item.label}</button>)}
        </div>
        <input type="search" aria-label="ค้นหาสินค้า" placeholder="ค้นหาสินค้า" value={query} onChange={event => onQuery(event.target.value)} className={`${input} flex-1 max-md:basis-full`} />
      </div>
      <div className="overflow-hidden rounded-[10px] border border-[#DDE1E6]">
        <div aria-hidden="true" className="flex gap-3 border-b border-[#DDE1E6] px-3 py-2 text-[12.5px] text-[#5B6470] max-md:hidden"><span className="flex-1">สินค้า</span><span className="w-24 text-right">{out ? 'พร้อมเบิก' : 'เหลือ'}</span><span className="w-16 text-right">{lastLabel}</span><span className="w-[84px]" /></div>
        {!shown.length && <p className="px-4 py-9 text-center text-[#5B6470]">{empty}</p>}
        <ul>
          {shown.map(model => {
            const several = model.items.length > 1;
            const [only] = model.items;
            const left = (item: StockItem) => out ? availableOf(item) : item.stock;
            const off = (item: StockItem) => out && availableOf(item) <= 0;
            const total = model.items.reduce((sum, item) => sum + left(item), 0);
            const last = several ? 0 : lastOf(only);
            return (
              <li key={model.key} data-testid="slip-product" className="flex items-center gap-3 border-b border-[#E6E9ED] px-3 py-2 last:border-b-0">
                <span className="self-start"><ProductPicture image={model.image} type={model.type} /></span>
                <div className="min-w-0 flex-1">
                  <span className="break-words font-semibold leading-snug">{model.name}</span>
                  <span className="block text-[13px] text-[#5B6470] md:hidden">{out ? 'พร้อมเบิก' : 'เหลือ'} <span className={total <= 0 ? 'text-[#B3282D]' : ''}>{sumText(model.items, left)}</span>{last > 0 && ` ${lastLabel} ${numberText(last)}`}</span>
                  {several && <div role="group" aria-label={`ไซซ์ ${model.name}`} className="mt-1.5 flex flex-wrap gap-1">
                    {model.items.map(item => { const on = inSlip.has(item.id); return (
                      <button key={item.id} type="button" aria-pressed={on} disabled={off(item) && !on} aria-label={`ไซซ์ ${item.size || 'ไม่ระบุ'} ${off(item) ? 'หมด' : `เหลือ ${numberText(left(item))}`}`} onClick={() => onToggle(item)}
                        className={`min-h-11 min-w-[46px] rounded-md border px-1.5 text-center leading-tight md:min-h-[40px] ${press} ${chip(on, off(item))}`}>
                        <strong className="block font-semibold">{item.size || '–'}</strong><span className="block text-xs tabular-nums">{numberText(left(item))}</span>
                      </button>
                    ); })}
                  </div>}
                </div>
                <span className={`w-24 text-right max-md:hidden ${total <= 0 ? 'text-[#B3282D]' : ''}`}><strong className="font-semibold tabular-nums">{sumText(model.items, left)}</strong></span>
                <span className="w-16 text-right tabular-nums text-[#39424E] max-md:hidden">{last > 0 ? numberText(last) : ''}</span>
                <span className={`flex justify-end md:w-[84px] ${several ? 'max-md:hidden' : ''}`}>
                  {!several && <button type="button" aria-pressed={inSlip.has(only.id)} disabled={off(only) && !inSlip.has(only.id)} aria-label={`${inSlip.has(only.id) ? 'เอาออกจากใบ' : off(only) ? 'หมด' : 'ใส่ในใบ'} ${only.name}`} onClick={() => onToggle(only)}
                    className={`min-h-11 whitespace-nowrap rounded-[7px] border px-3 font-semibold md:min-h-9 ${press} ${chip(inSlip.has(only.id), off(only))}`}>{inSlip.has(only.id) ? 'อยู่ในใบ' : off(only) ? 'หมด' : 'ใส่ในใบ'}</button>}
                </span>
              </li>
            );
          })}
        </ul>
        {models.length > shown.length && <div className="border-t border-[#E6E9ED] p-2.5 text-center"><button type="button" onClick={() => setMore(view)} className={button}>ดูอีก {numberText(models.length - shown.length)} รุ่น</button></div>}
      </div>
    </section>
  );
}
