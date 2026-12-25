'use client';
import { memo, type MouseEvent } from 'react';
import Link from 'next/link';
import { FileText } from 'lucide-react';
import type { ChemRegisterRow } from '@/lib/types';
import { GAPS, matchReason, quantityText, sdsDateLabel, shortSupplier, type GapKey, type SortKey } from '@/lib/chemical/register';
import { ClassTag, GhsIcon, SignalTag } from './parts';
import { FillCell, type FillContext } from './FillCell';

/*
 * The table never scrolls sideways: columns give way as its own width shrinks (a narrow screen, or the detail panel
 * beside it). `list` is the normal view, `fill` the view that puts one input in every row.
 */
const COLUMNS = {
  list: {
    code: 'w-[152px] @max-[860px]:hidden', codeBelow: 'hidden @max-[860px]:block', supplier: '@max-[860px]:hidden',
    ghs: 'w-[178px] @max-[620px]:w-[114px]', cls: 'w-[216px] @max-[980px]:w-[64px]', clsName: '@max-[980px]:hidden', sds: 'w-[122px] @max-[980px]:w-[106px]',
  },
  fill: {
    code: 'w-[152px] @max-[1060px]:hidden', codeBelow: 'hidden @max-[1060px]:block', supplier: 'hidden',
    ghs: 'w-[178px] @max-[860px]:hidden', cls: 'w-[64px]', clsName: 'hidden', sds: 'w-[122px] @max-[980px]:w-[106px]',
  },
};
const SIGNAL_COLUMN = 'w-[88px] @max-[860px]:hidden';
const FILL_COLUMN = 'w-[316px] @max-[700px]:w-[250px]';
const cell = 'border-b border-gray-100 px-2 py-[7px] align-middle';
export const rowButtonId = (id: string) => `chemical-row-${id}`;

type RowProps = {
  row: ChemRegisterRow; twins: number; open: boolean; selected: boolean; selectable: boolean; showCompany: boolean; query: string;
  gap: GapKey | ''; done: boolean; canFill: boolean; fill: FillContext;
  onOpen: (id: string) => void; onSelect: (id: string, range: boolean) => void; onPeek: (row: ChemRegisterRow) => void;
};
const Row = memo(function Row({ row, twins, open, selected, selectable, showCompany, query, gap, done, canFill, fill, onOpen, onSelect, onPeek }: RowProps) {
  const col = COLUMNS[gap ? 'fill' : 'list'];
  const code = /^(.*\D)(\d+)$/.exec(row.document_code || '');
  const reason = matchReason(row, query);
  const date = sdsDateLabel(row.sds_revision_date);
  // The whole row opens the panel for a mouse; links, inputs and selecting text keep working as usual.
  const click = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('a,button,input,select,label') && !window.getSelection()?.toString()) onOpen(row.id); };
  return <tr data-row={row.id} onClick={click} onPointerEnter={() => onPeek(row)}
    className={`cursor-pointer scroll-mb-24 scroll-mt-28 [&>*]:transition-colors [&>*]:duration-75 ${open ? '[&>*]:bg-purple-100' : selected ? '[&>*]:bg-purple-50' : 'hover:[&>*]:bg-purple-50'}`}>
    {selectable && <td className="w-[46px] border-b border-gray-100 p-0">
      <label onMouseDown={e => { if (e.shiftKey) e.preventDefault(); }} className="flex h-12 cursor-pointer items-center justify-center"><input type="checkbox" aria-label={`เลือก ${row.name}`} checked={selected} onChange={() => {}} onClick={e => onSelect(row.id, e.shiftKey)} className="size-[17px] accent-purple-700" /></label>
    </td>}
    <td className={`${cell} ${col.code} ${selectable ? '' : 'pl-4'}`}>
      <span className="block truncate text-[13px]">{code ? <><span className="text-gray-500">{code[1]}</span><strong className="font-semibold text-gray-800">{code[2]}</strong></>
        : row.document_code ? <strong className="font-semibold text-gray-800">{row.document_code}</strong> : <span className="text-amber-800">ไม่มีรหัส</span>}</span>
      {(showCompany || twins > 1) && <span className="flex gap-2 truncate text-[12.5px] text-gray-600">{showCompany && <span>{row.company_id.toUpperCase()}</span>}{twins > 1 && <span className="text-amber-800">ซ้ำ {twins} รายการ</span>}</span>}
    </td>
    <th scope="row" className={`${cell} text-left font-normal`}>
      <button type="button" id={rowButtonId(row.id)} aria-expanded={open} aria-controls={open ? 'chemical-detail' : undefined} onClick={() => onOpen(row.id)}
        className="line-clamp-2 max-w-full rounded text-left font-semibold leading-[1.35] text-gray-900 wrap-anywhere focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-purple-700">{row.name}</button>
      {reason ? <span className="block truncate text-[12.5px] text-purple-800">{reason}</span>
        : <span className={`block truncate text-[12.5px] ${row.supplier ? 'text-gray-600' : 'text-amber-800'} ${col.supplier}`}>{shortSupplier(row.supplier) || 'ยังไม่มีผู้ผลิต'}</span>}
      <span className={`truncate text-[12.5px] text-gray-600 ${col.codeBelow}`}>{showCompany && <strong className="mr-1.5 font-semibold">{row.company_id.toUpperCase()}</strong>}{row.document_code || 'ไม่มีรหัส'}{twins > 1 && <span className="text-amber-800"> ซ้ำ {twins}</span>}</span>
    </th>
    <td className={`${cell} pr-0.5 ${col.ghs}`}>
      {row.ghs_pictograms.length ? <span className="flex flex-wrap gap-[3px]">{row.ghs_pictograms.map(g => <GhsIcon key={g} code={g} size={31} />)}</span> : <span className="text-[12.5px] text-gray-500">ไม่มีสัญลักษณ์</span>}
    </td>
    {!gap && <td className={`${cell} ${SIGNAL_COLUMN}`}><SignalTag word={row.signal_word} /></td>}
    <td className={`${cell} ${col.cls}`}>
      <ClassTag code={row.storage_class} name={`truncate text-[13px] text-gray-700 ${col.clsName}`} />
      {(row.area_name || row.quantity != null) && <span className={`mt-0.5 block truncate text-[12.5px] text-gray-600 ${col.clsName}`} title={[row.area_name, quantityText(row)].filter(Boolean).join(', ')}>{[row.area_name, quantityText(row)].filter(Boolean).join(', ')}</span>}
    </td>
    {gap && <td className={`${cell} ${FILL_COLUMN}`}>{canFill ? <FillCell gap={gap} label={GAPS.find(g => g.key === gap)!.label} row={row} done={done} context={fill} /> : <span className="text-[13px] text-amber-800">ยังขาด</span>}</td>}
    <td className={`${cell} ${col.sds}`}>
      {row.has_sds ? <>
        <a href={`/sds/${row.id}`} target="_blank" rel="noopener noreferrer" aria-label={`เปิด SDS ฉบับจริงของ ${row.name} (แท็บใหม่)`} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded text-[13px] font-semibold text-purple-800 hover:text-purple-950 hover:underline focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-purple-700"><FileText size={15} aria-hidden="true" />เปิด SDS</a>
        <span className={`block truncate text-[12.5px] ${date.problem ? 'text-amber-800' : 'text-gray-600'}`}>{date.text}</span>
      </> : <Link href={`/chemical/${row.id}/edit?company_id=${encodeURIComponent(row.company_id)}#sds`} className="text-[13px] font-semibold text-red-800 underline underline-offset-2">ไม่มี SDS</Link>}
    </td>
  </tr>;
});

type Props = {
  rows: ChemRegisterRow[]; twins: (row: ChemRegisterRow) => number; openId: string; query: string; showCompany: boolean;
  selectable: boolean; selected: Set<string>; allSelected: boolean; onSelectAll: () => void;
  sort: SortKey; desc: boolean; onSort: (key: SortKey) => void;
  gap: GapKey | ''; done: (row: ChemRegisterRow) => boolean; canFill: boolean; fill: FillContext;
  onOpen: (id: string) => void; onSelect: (id: string, range: boolean) => void; onPeek: (row: ChemRegisterRow) => void;
};
export function RegisterTable({ rows, twins, openId, query, showCompany, selectable, selected, allSelected, onSelectAll, sort, desc, onSort, gap, done, canFill, fill, onOpen, onSelect, onPeek }: Props) {
  const col = COLUMNS[gap ? 'fill' : 'list'];
  const head = 'sticky top-16 z-[3] border-b border-gray-200 bg-gray-100 px-2 py-[3px] text-left text-[12.5px] font-semibold text-gray-600';
  const sortable = (key: SortKey, label: string, className = '', short?: string) => <th scope="col" aria-sort={sort === key ? desc ? 'descending' : 'ascending' : undefined} className={`${head} ${className}`}>
    <button type="button" aria-label={label} onClick={() => onSort(key)} className="flex h-[30px] items-center gap-1 whitespace-nowrap rounded font-semibold hover:text-gray-900 focus-visible:outline-3 focus-visible:outline-purple-700">
      {short ? <><span className={col.clsName}>{label}</span><span className={gap ? '' : 'hidden @max-[980px]:inline'}>{short}</span></> : label}
      {sort === key && <span aria-hidden="true" className="text-[10px]">{desc ? '▼' : '▲'}</span>}
    </button>
  </th>;
  return <table className="w-full table-fixed border-separate border-spacing-0 overflow-clip rounded-xl border border-gray-200 bg-white text-sm text-gray-900 [&>tbody>tr:last-child>*]:border-b-0">
    <thead><tr>
      {selectable && <th scope="col" className={`${head} w-[46px] !p-0`}><label className="flex h-[34px] cursor-pointer items-center justify-center"><input type="checkbox" aria-label="เลือกทุกรายการในตาราง" checked={allSelected} onChange={onSelectAll} className="size-[17px] accent-purple-700" /></label></th>}
      {sortable('code', 'รหัสเอกสาร', `${col.code} ${selectable ? '' : 'pl-4'}`)}
      {sortable('name', 'สารเคมี')}
      <th scope="col" className={`${head} ${col.ghs}`}>GHS</th>
      {!gap && <th scope="col" className={`${head} ${SIGNAL_COLUMN}`}>คำสัญญาณ</th>}
      {sortable('class', 'ประเภทจัดเก็บ', col.cls, 'ประเภท')}
      {gap && <th scope="col" className={`${head} ${FILL_COLUMN}`}><strong className="text-amber-900">{GAPS.find(g => g.key === gap)!.label}</strong></th>}
      {sortable('date', 'SDS', col.sds)}
    </tr></thead>
    <tbody>{rows.map(row => <Row key={row.id} row={row} twins={twins(row)} open={row.id === openId} selected={selected.has(row.id)} selectable={selectable} showCompany={showCompany} query={query}
      gap={gap} done={done(row)} canFill={canFill} fill={fill} onOpen={onOpen} onSelect={onSelect} onPeek={onPeek} />)}</tbody>
  </table>;
}
