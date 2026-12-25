'use client';
import { memo } from 'react';
import type { ChemRegisterRow } from '@/lib/types';
import { matchReason } from '@/lib/chemical/register';
import { ClassTag, GhsIcon, SignalTag } from './parts';
import { rowButtonId } from './RegisterTable';

const Item = memo(function Item({ row, query, showCompany, onOpen }: { row: ChemRegisterRow; query: string; showCompany: boolean; onOpen: (id: string) => void }) {
  const reason = matchReason(row, query);
  return <li>
    <button type="button" id={rowButtonId(row.id)} onClick={() => onOpen(row.id)}
      className="flex min-h-20 w-full flex-col justify-center gap-1.5 border-b border-gray-200 bg-white px-4 py-2.5 text-left focus-visible:outline-3 focus-visible:-outline-offset-2 focus-visible:outline-purple-700 active:bg-purple-100">
      <span className="flex w-full items-start gap-2.5"><strong className="line-clamp-2 min-w-0 flex-1 text-base font-semibold leading-[1.35] wrap-anywhere">{row.name}</strong><SignalTag word={row.signal_word} className="px-2 py-0.5 text-[13px]" /></span>
      {reason && <span className="text-[13.5px] text-purple-800">{reason}</span>}
      <span className="flex min-h-[26px] w-full items-center gap-[3px]">
        <span className="flex min-w-0 flex-1 items-center gap-2 text-sm text-gray-700">{showCompany && <span className="shrink-0 font-semibold text-gray-600">{row.company_id.toUpperCase()}</span>}<ClassTag code={row.storage_class} name="truncate" /></span>
        {row.ghs_pictograms.map(g => <GhsIcon key={g} code={g} size={30} />)}
      </span>
    </button>
  </li>;
});
export function PhoneList({ rows, query, showCompany, onOpen }: { rows: ChemRegisterRow[]; query: string; showCompany: boolean; onOpen: (id: string) => void }) {
  return <ul aria-label="สารเคมี">{rows.map(row => <Item key={row.id} row={row} query={query} showCompany={showCompany} onOpen={onOpen} />)}</ul>;
}
