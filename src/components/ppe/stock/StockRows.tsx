'use client';

import { Fragment, type ReactNode } from 'react';
import PPECompanyTag from '@/components/PPECompanyTag';
import { sumByUnit, TO_ORDER, type StockRow } from '@/lib/ppe-stock';
import { PILE, press, ProductPicture } from './look';
import SizeChips from './SizeChips';
import { monthText, numberText, quantityText, rowText, unitText, type StockContext } from './text';

export type SortKey = 'name' | 'stock' | 'days' | 'need';
export type Sort = { key: SortKey; descending: boolean };
export const needOf = (row: StockRow) => row.hits.reduce((sum, item) => sum + (TO_ORDER.includes(item.pile) ? item.need : 0), 0);
export const stockOf = (row: StockRow) => row.model.items.reduce((sum, item) => sum + item.stock, 0);

type RowsProps = {
  rows: StockRow[];
  context: StockContext;
  openId: string;
  onOpen: (id: string) => void;
  /** Detail of the open product, when there is no room for it beside the list. */
  detail: ReactNode;
};

/** How long the stock lasts on a 90-day scale; the black line is the day new stock would arrive. */
function DaysBar({ row, leadDays }: { row: StockRow; leadDays: number }) {
  const { days, pile, stock } = row.worst;
  if (days === null) return null;
  return (
    <span aria-hidden="true" className="relative block h-[7px] rounded-xs bg-[#E9ECF0]">
      <i className="absolute inset-y-0 left-0 rounded-xs" style={{ width: stock <= 0 ? 4 : `${Math.min(100, days / 90 * 100)}%`, background: PILE[pile].color }} />
      {leadDays > 0 && leadDays <= 90 && <i className="absolute -inset-y-[3px] w-0.5 bg-[#1D1D1F]" style={{ left: `${leadDays / 90 * 100}%` }} />}
    </span>
  );
}

const coverInk = (row: StockRow) => ['out', 'soon', 'rop', 'wait'].includes(row.worst.pile) ? PILE[row.worst.pile].ink : '#39424E';
const isOpen = (row: StockRow, openId: string) => row.model.items.some(item => item.id === openId);

function Amount({ row }: { row: StockRow }) {
  const never = row.model.items.every(item => item.pile === 'never');
  const totals = sumByUnit(row.model.items, item => item.stock);
  const red = ['out', 'wait'].includes(row.worst.pile) && stockOf(row) <= 0;
  const reserved = row.model.items.reduce((sum, item) => sum + item.reserved, 0);
  return (
    <>
      {never ? <span className="text-[#5B6470]">–</span> : totals.map(total => (
        <span key={total.unit} className="block"><strong className={`text-base font-semibold tabular-nums md:text-[15px] ${red ? 'text-[#B3282D]' : ''}`}>{numberText(total.quantity)}</strong> <span className="text-[13px] text-[#5B6470] md:text-[12.5px]">{unitText(total.unit)}</span></span>
      ))}
      {reserved > 0 && <span className="block text-xs text-[#2F5B88]">จองไว้ {numberText(reserved)}</span>}
    </>
  );
}

function SortHeader({ name, note, sortKey, sort, onSort, right = false, className }: { name: string; note?: string; sortKey: SortKey; sort: Sort | null; onSort: (key: SortKey) => void; right?: boolean; className: string }) {
  const active = sort?.key === sortKey;
  return (
    <th scope="col" aria-sort={active ? (sort.descending ? 'descending' : 'ascending') : undefined} className={`py-[7px] font-medium ${right ? 'text-right' : 'text-left'} ${className}`}>
      <button type="button" onClick={() => onSort(sortKey)} className={`rounded px-3 ${right ? 'text-right' : 'text-left'} hover:text-[#1D1D1F] ${active ? 'font-semibold text-[#1D1D1F]' : ''} ${press}`}>{name}{active && <span aria-hidden="true"> {sort.descending ? '↓' : '↑'}</span>}{note && <span className="block font-normal">{note}</span>}</button>
    </th>
  );
}

/** Tablets and computers: one row for each model, all its sizes on it. */
export function StockTable({ rows, context, openId, onOpen, detail, picked, onPick, allPicked, onPickAll, sort, onSort }: RowsProps & {
  picked: ReadonlySet<string>; onPick: (key: string) => void; allPicked: boolean; onPickAll: () => void; sort: Sort | null; onSort: (key: SortKey) => void;
}) {
  const { monthly, leadDays, companyName } = context;
  const months = monthly.map(monthText);
  const running = monthly.length - 1;
  return (
    <table className="w-full min-w-[680px] table-fixed border-separate border-spacing-0 text-sm">
      <thead className="text-xs text-[#5B6470]">
        <tr className="[&>th]:border-b [&>th]:border-[#E6E9ED]">
          <th scope="col" className="w-10"><label className="flex cursor-pointer py-3 pl-3 pr-2"><input type="checkbox" aria-label="เลือกทั้งหมดในรายการ" checked={allPicked} onChange={onPickAll} className="size-[17px] accent-[#2F5B88]" /></label></th>
          <SortHeader name="สินค้า" sortKey="name" sort={sort} onSort={onSort} className="w-[38%] [&>button]:pl-0" />
          <th scope="col" className="w-[13%] px-3 py-[7px] text-left font-medium">เบิกต่อเดือน<span className="block font-normal">{months[0]} ถึง {months[running]}</span></th>
          <SortHeader name="เหลือ" sortKey="stock" sort={sort} onSort={onSort} right className="w-[12%]" />
          <SortHeader name="พอใช้" note="เส้นดำคือวันที่ของมา" sortKey="days" sort={sort} onSort={onSort} className="w-[21%]" />
          <SortHeader name="ต้องสั่ง" sortKey="need" sort={sort} onSort={onSort} right className="w-[12%]" />
        </tr>
      </thead>
      <tbody>
        {rows.map(row => {
          const { model, worst } = row;
          const { several, sizes, cover, until, note, minimum } = rowText(row, context);
          const open = isOpen(row, openId);
          const usage = monthly.map((_, index) => model.items.reduce((sum, item) => sum + item.monthly[index], 0));
          const top = Math.max(...usage, 1);
          const usageText = usage.map((quantity, index) => `${months[index]} ${numberText(quantity)}`).join(', ');
          const ordered = sumByUnit(row.hits, item => item.pile === 'wait' ? item.ordered : 0);
          return (
            <Fragment key={model.key}>
              <tr data-testid="stock-row" className={`[&>*]:border-b [&>*]:border-[#E6E9ED] last:[&>*]:border-b-0 ${open ? 'bg-[#EAF0F6]' : picked.has(model.key) ? 'bg-[#F4F7FA]' : 'hover:bg-[#F6F8FA]'}`}>
                <td className="align-top"><label className="flex cursor-pointer pb-3 pl-3 pr-2 pt-[19px]"><input type="checkbox" aria-label={`เลือก ${model.name}`} checked={picked.has(model.key)} onChange={() => onPick(model.key)} className="size-[17px] accent-[#2F5B88]" /></label></td>
                <th scope="row" className="py-[9px] pr-3 text-left font-normal">
                  <div className="flex items-start gap-2.5">
                    <ProductPicture image={model.image} type={model.type} />
                    <div className="min-w-0 flex-1">
                      <div className="flex min-h-9 flex-col justify-center">
                        <div>{companyName && <PPECompanyTag name={companyName(model.companyId)} />}<button type="button" aria-expanded={open} onClick={() => onOpen(open ? openId : worst.id)} className={`break-words rounded py-0.5 text-left font-semibold leading-[1.4] underline-offset-[3px] hover:underline ${press}`}>{model.name}</button></div>
                        {note && <span className="text-[12.5px] leading-[1.4] text-[#5B6470]">{note}</span>}
                      </div>
                      {several && <div className="pb-0.5 pt-[5px]"><SizeChips items={sizes} openId={openId} onOpen={onOpen} /></div>}
                    </div>
                  </div>
                </th>
                <td className="px-3"><div role="img" aria-label={`เบิกต่อเดือน ${usageText}`} title={usageText} className="flex h-[30px] items-end gap-[3px]">{usage.map((quantity, index) => <i key={index} className="block flex-[0_1_13px] rounded-t-[1.5px]" style={{ height: quantity ? `${Math.max(8, quantity / top * 100)}%` : 2, background: !quantity ? '#DDE1E6' : index === running ? '#A9C1D9' : '#4E79A7' }} />)}</div></td>
                <td className="px-3 text-right"><Amount row={row} />{minimum && <span className="block text-xs text-[#5B6470]">{minimum}</span>}</td>
                <td className="px-3"><span className="block leading-[1.35]"><strong className="font-semibold" style={{ color: coverInk(row) }}>{cover}</strong> <span className="text-[12.5px] text-[#5B6470]">{until}</span></span>{worst.days !== null && <div className="pt-[5px]"><DaysBar row={row} leadDays={leadDays} /></div>}</td>
                <td className="px-3 text-right tabular-nums">{needOf(row) > 0 ? sumByUnit(row.hits, item => TO_ORDER.includes(item.pile) ? item.need : 0).map(total => <span key={total.unit} className="block"><strong className="text-[15px] font-semibold">{numberText(total.quantity)}</strong> <span className="text-[12.5px] text-[#5B6470]">{unitText(total.unit)}</span></span>) : ordered[0].quantity > 0 && <span className="text-[12.5px] text-[#1F5F5A]">สั่งแล้ว {quantityText(ordered)}</span>}</td>
              </tr>
              {open && detail && <tr className="last:[&>td]:border-b-0"><td colSpan={6} className="border-b border-[#E6E9ED] bg-white px-4 py-4"><div className="max-w-md">{detail}</div></td></tr>}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

/** Phones: name, how long it lasts and what is left. The detail opens under the row. */
export function StockList({ rows, context, openId, onOpen, detail }: RowsProps) {
  const { leadDays, companyName } = context;
  return (
    <ul className="border-t border-[#E6E9ED]">
      {rows.map(row => {
        const { model, worst } = row;
        const { cover, until, note } = rowText(row, context);
        const open = isOpen(row, openId);
        return (
          <li key={model.key} data-testid="stock-row" className="border-b border-[#E6E9ED]">
            <button type="button" aria-expanded={open} onClick={() => onOpen(open ? openId : worst.id)} className={`flex w-full gap-3 py-2.5 text-left text-[15px] ${press}`}>
              <span className="min-w-0 flex-1">
                <span className="block break-words font-semibold leading-[1.35]">{companyName && <PPECompanyTag name={companyName(model.companyId)} />}{model.name}</span>
                <span className="block text-[13.5px] text-[#5B6470]"><strong className="font-semibold" style={{ color: coverInk(row) }}>{cover}</strong> {until}</span>
                {note && <span className="block text-[13px] text-[#5B6470]">{note}</span>}
                {worst.days !== null && <span className="block pt-1.5"><DaysBar row={row} leadDays={leadDays} /></span>}
              </span>
              <span className="min-w-[78px] shrink-0 text-right"><Amount row={row} /></span>
            </button>
            {open && detail && <div className="pb-4 pt-1">{detail}</div>}
          </li>
        );
      })}
    </ul>
  );
}
