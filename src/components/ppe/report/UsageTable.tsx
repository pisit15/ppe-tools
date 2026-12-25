import { Fragment, type ReactNode } from 'react';
import PPECompanyTag from '@/components/PPECompanyTag';
import { press } from '@/components/ppe/stock/look';
import { monthText, numberText } from '@/components/ppe/stock/text';
import type { UsageCell, UsageTableRow, UsageView } from '@/lib/ppe-usage';
import { monthYear } from './MonthRange';

/** Light to dark blue (VIZ primary): the darkest is the busiest month. */
const HEAT = [['#F1F5F9', '#1D1D1F'], ['#DCE6EF', '#1D1D1F'], ['#BFD1E3', '#1D1D1F'], ['#94B1CD', '#1D1D1F'], ['#4E79A7', '#FFFFFF']];
export const HEAD: Record<UsageView, string> = { dept: 'ฝ่าย', product: 'สินค้า', emp: 'คนเบิก' };
/** Month -1 is the whole period. */
export type Picked = { key: string; month: number };
/** The heading already says "ฝ่าย", so the word is not repeated in front of every name. */
export const rowName = (row: UsageTableRow, view: UsageView) => view === 'dept' ? row.name.replace(/^ฝ่าย\s+/, '') : row.name;

type TableProps = {
  rows: UsageTableRow[]; months: string[]; view: UsageView; current: string; picked: Picked | null; onPick: (picked: Picked) => void;
  companyName?: (companyId: string) => string; detail: ReactNode; totals: number[];
};
const valueOf = (cell: UsageCell, view: UsageView) => view === 'product' ? cell.quantity : cell.count;
const noteOf = (row: UsageTableRow, view: UsageView) => view === 'dept' ? `เบิกบ่อย ${row.often.slice(0, 2).join(', ')}` : row.subtitle;
/** Counts can be compared between rows; quantities of different products cannot, so each product has its own scale. */
const scaleOf = (rows: UsageTableRow[], view: UsageView) => {
  const top = (row: UsageTableRow) => Math.max(...row.cells.map(cell => valueOf(cell, view)));
  const all = Math.max(...rows.map(top));
  return (row: UsageTableRow) => view === 'product' ? top(row) : all;
};

function MonthCell({ row, index, month, view, most, on, onPick }: { row: UsageTableRow; index: number; month: string; view: UsageView; most: number; on: boolean; onPick: () => void }) {
  const value = valueOf(row.cells[index], view);
  if (!value) return <span className="block min-h-11 md:min-h-[34px]" />;
  const [background, color] = HEAT[Math.min(4, Math.floor(value / most * 4.999))];
  return (
    <button type="button" aria-pressed={on} aria-label={`${row.name} ${monthYear(month)} ${numberText(value)} ${row.unit || 'รายการ'}`} onClick={onPick}
      className={`block min-h-11 w-full rounded-md px-0.5 font-semibold tabular-nums hover:brightness-95 md:min-h-[34px] ${press} ${on ? 'shadow-[0_0_0_2px_#1F2A37]' : ''}`} style={{ background, color }}>{numberText(value)}</button>
  );
}

function RowTotal({ row, view, on, onPick }: { row: UsageTableRow; view: UsageView; on: boolean; onPick: () => void }) {
  return (
    <button type="button" aria-pressed={on} aria-label={`${row.name} ทั้งช่วง ${numberText(valueOf(row.total, view))} ${row.unit || 'รายการ'}`} onClick={onPick}
      className={`min-h-11 whitespace-nowrap rounded-md px-2 text-right hover:bg-[#F1F4F7] md:min-h-[34px] ${press} ${on ? 'shadow-[0_0_0_2px_#1F2A37]' : ''}`}>
      <strong className="font-semibold tabular-nums">{numberText(valueOf(row.total, view))}</strong>{row.unit && <span className="text-[12.5px] text-[#5B6470]"> {row.unit}</span>}
    </button>
  );
}

export function UsageTable({ rows, months, view, current, picked, onPick, companyName, detail, totals }: TableProps) {
  const scale = scaleOf(rows, view);
  const years = months[0].slice(0, 4) !== months[months.length - 1].slice(0, 4);
  return (
    <table className="w-full table-fixed border-separate border-spacing-0 text-left text-sm" style={{ minWidth: 380 + months.length * 62 }}>
      <colgroup><col style={{ width: months.length > 7 ? 260 : '36%' }} />{months.map(month => <col key={month} />)}<col style={{ width: 120 }} /></colgroup>
      <thead className="text-[12.5px] text-[#5B6470]">
        <tr className="[&>th]:border-b [&>th]:border-[#DDE1E6] [&>th]:py-2 [&>th]:font-normal">
          <th scope="col" className="sticky left-0 z-10 bg-white px-3">{HEAD[view]}</th>
          {months.map(month => <th key={month} scope="col" className="px-[3px] text-center align-top">{years ? monthYear(month) : monthText(month)}{month === current && <span className="block text-[11.5px] leading-tight">ยังไม่จบ</span>}</th>)}
          <th scope="col" className="px-3 text-right align-top"><span className="px-2">รวม</span></th>
        </tr>
      </thead>
      <tbody>
        {rows.map(row => {
          const open = picked?.key === row.key;
          return (
            <Fragment key={row.key}>
              <tr data-testid="usage-row" className="[&>*]:border-b [&>*]:border-[#E6E9ED]">
                <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-2 font-normal">
                  {companyName && <PPECompanyTag name={companyName(row.company)} />}<span className="break-words font-semibold">{rowName(row, view)}</span>
                  {noteOf(row, view) && <span className="block text-[12.5px] leading-[1.45] text-[#5B6470]">{noteOf(row, view)}</span>}
                </th>
                {months.map((month, index) => <td key={month} className="px-[3px] py-[5px]"><MonthCell row={row} index={index} month={month} view={view} most={scale(row)} on={open && picked.month === index} onPick={() => onPick({ key: row.key, month: index })} /></td>)}
                <td className="px-3 py-[5px] text-right"><RowTotal row={row} view={view} on={open && picked.month === -1} onPick={() => onPick({ key: row.key, month: -1 })} /></td>
              </tr>
              {open && detail && <tr><td colSpan={months.length + 2} className="border-b border-[#E6E9ED] bg-[#F6F8FA] px-4 py-3"><div className="max-w-lg">{detail}</div></td></tr>}
            </Fragment>
          );
        })}
      </tbody>
      {view !== 'product' && rows.length > 1 && (
        <tfoot><tr className="tabular-nums [&>*]:py-2.5"><th scope="row" className="sticky left-0 z-10 bg-white px-3 font-semibold">รวม</th>{totals.map((total, index) => <td key={index} className="text-center">{total ? numberText(total) : ''}</td>)}<td className="px-5 text-right font-semibold">{numberText(totals.reduce((sum, total) => sum + total, 0))}</td></tr></tfoot>
      )}
    </table>
  );
}

/** Phones: each row is a small block with its months under the name, six side by side. Long periods leave out the empty months. */
export function UsageList({ rows, months, view, current, picked, onPick, companyName, detail }: TableProps) {
  const scale = scaleOf(rows, view);
  const years = months[0].slice(0, 4) !== months[months.length - 1].slice(0, 4);
  return (
    <ul className="border-t border-[#E6E9ED] text-[15px]">
      {rows.map(row => {
        const open = picked?.key === row.key;
        return (
          <li key={row.key} data-testid="usage-row" className="border-b border-[#E6E9ED] py-3">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">{companyName && <PPECompanyTag name={companyName(row.company)} />}<span className="break-words font-semibold leading-snug">{rowName(row, view)}</span>{noteOf(row, view) && <span className="block text-[13px] leading-[1.45] text-[#5B6470]">{noteOf(row, view)}</span>}</div>
              <span className="-mr-2 -mt-2.5"><RowTotal row={row} view={view} on={open && picked.month === -1} onPick={() => onPick({ key: row.key, month: -1 })} /></span>
            </div>
            <div className={`mt-1.5 grid gap-1 text-sm ${months.length < 4 ? 'grid-cols-3' : 'grid-cols-6'}`}>
              {months.map((month, index) => months.length > 6 && !row.cells[index].count ? null : (
                <div key={month} className="min-w-0">
                  <span aria-hidden="true" className="block pb-0.5 text-center text-[11.5px] leading-tight text-[#5B6470]">{years ? monthYear(month) : monthText(month)}{month === current ? '*' : ''}</span>
                  <MonthCell row={row} index={index} month={month} view={view} most={scale(row)} on={open && picked.month === index} onPick={() => onPick({ key: row.key, month: index })} />
                </div>
              ))}
            </div>
            {open && detail && <div className="mt-3 rounded-[10px] border border-[#C3CAD2] px-3.5 pb-3.5 pt-2">{detail}</div>}
          </li>
        );
      })}
    </ul>
  );
}
