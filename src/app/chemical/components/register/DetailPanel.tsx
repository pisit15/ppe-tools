'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft, ChevronLeft, ChevronRight, Ellipsis, FileText, MapPin, Phone, TriangleAlert, X } from 'lucide-react';
import type { ChemRegisterRow, ChemSubstance } from '@/lib/types';
import { areaConflicts, bangkokDay, concentrationText, ghsName, hazardLines, labelBlock, quantityText, sdsDateLabel, storagePartners, thaiDate, vomitWarning, type ClassCount } from '@/lib/chemical/register';
import { CATEGORY_LABELS, LEGAL_CATEGORIES } from '@/lib/chemical/legal/types';
import { STORAGE_CONDITIONS } from '@/lib/chemical/storage-classes';
import { useDetail, useLegalCounts } from '@/lib/chemical/register-store';
import { SdsImportInfo } from '../SdsImportInfo';
import { btn, ClassTag, GhsIcon, SIGNAL_LOOK } from './parts';

type Props = {
  row: ChemRegisterRow; rows: ChemRegisterRow[]; index: number; total: number; phone: boolean;
  canWrite: boolean; isAdmin: boolean; className?: string;
  onStep: (by: 1 | -1) => void; onClose: () => void; onSetArea: () => void; onRemove: () => void; onDemo: () => void;
};
const INCIDENTS = [
  { label: 'เข้าตา', read: (d: ChemSubstance) => d.first_aid?.eye, source: 'first_aid' },
  { label: 'โดนผิวหนัง', read: (d: ChemSubstance) => d.first_aid?.skin, source: 'first_aid' },
  { label: 'สูดดม', read: (d: ChemSubstance) => d.first_aid?.inhalation, source: 'first_aid' },
  { label: 'กลืนกิน', read: (d: ChemSubstance) => d.first_aid?.ingestion, source: 'first_aid' },
  { label: 'หกรั่วไหล', read: (d: ChemSubstance) => d.spill_response, source: 'spill_response' },
  { label: 'ไฟไหม้', read: (d: ChemSubstance) => d.fire_fighting, source: 'fire_fighting' },
];
/** An empty field means nobody recorded it, not that the SDS is silent. */
const NOT_RECORDED = 'ทะเบียนยังไม่มีข้อมูลนี้ เปิดดูใน SDS';
const LANGUAGES: Record<string, string> = { th: 'ภาษาไทย', en: 'ภาษาอังกฤษ' };

export function DetailPanel(props: Props) {
  // Each substance starts at its own beginning: first tab, shortened hazard list, scrolled to the top.
  return props.phone ? <PhoneSheet {...props} /> : <SidePanel {...props} />;
}

function links(row: ChemRegisterRow) {
  const company = `company_id=${encodeURIComponent(row.company_id)}`;
  return { sds: `/sds/${row.id}`, label: `/chemical/${row.id}/label`, poster: `/chemical/${row.id}/poster`, edit: `/chemical/${row.id}/edit?${company}`, legal: `/chemical/legal?${company}&substance_id=${row.id}` };
}
const Steps = ({ index, total, onStep, size }: Pick<Props, 'index' | 'total' | 'onStep'> & { size: string }) => <>
  <button type="button" aria-label="รายการก่อนหน้า" disabled={index <= 0} onClick={() => onStep(-1)} className={`${btn.icon} ${size}`}><ChevronLeft size={21} aria-hidden="true" /></button>
  <button type="button" aria-label="รายการถัดไป" disabled={index < 0 || index >= total - 1} onClick={() => onStep(1)} className={`${btn.icon} ${size}`}><ChevronRight size={21} aria-hidden="true" /></button>
</>;
const position = (index: number, total: number) => index >= 0 ? `${index + 1} จาก ${total}` : '';

function SidePanel({ row, rows, index, total, canWrite, isAdmin, className = '', onStep, onClose, onSetArea, onRemove, onDemo }: Props) {
  const to = links(row), blocked = labelBlock(row);
  return <aside id="chemical-detail" aria-label={row.name} className={`flex w-[468px] shrink-0 flex-col border-l border-gray-300 bg-white text-sm text-gray-900 ${className}`}>
    <div className="shrink-0 border-b border-gray-200 pb-3.5 pl-5 pr-3.5 pt-2.5">
      <div className="flex items-center gap-0.5">
        <span className="min-w-0 flex-1 truncate text-[13px] text-gray-600">{row.document_code || 'ไม่มีรหัสเอกสาร'}</span>
        <span className="mr-1 whitespace-nowrap text-[13px] text-gray-600">{position(index, total)}</span>
        <Steps index={index} total={total} onStep={onStep} size="size-[38px]" />
        <button type="button" aria-label="ปิดรายละเอียด" onClick={onClose} className={`${btn.icon} size-[38px]`}><X size={20} aria-hidden="true" /></button>
      </div>
      <h2 className="mt-1 pr-1.5 text-xl font-bold leading-[1.3] wrap-anywhere">{row.name}</h2>
      <Identity row={row} className="mt-1 text-[13px]" />
      <div className="flex gap-2 pr-1.5 pt-3">
        {row.has_sds ? <a href={to.sds} target="_blank" rel="noopener noreferrer" className={`${btn.primary} h-[42px] flex-1`}><FileText size={17} aria-hidden="true" />เปิด SDS</a>
          : <Link href={`${to.edit}#sds`} className={`${btn.primary} h-[42px] flex-1`}>แนบ SDS</Link>}
        <Link href={to.label} aria-label={`ฉลากของ ${row.name}`} className={`${btn.plain} h-[42px]`}>ฉลาก</Link>
        <Link href={to.poster} aria-label={`โปสเตอร์ของ ${row.name}`} className={`${btn.plain} h-[42px]`}>โปสเตอร์</Link>
        <Link href={to.edit} aria-label={`แก้ไข ${row.name}`} className={`${btn.plain} h-[42px]`}>แก้ไข</Link>
        <MoreMenu row={row} legal={to.legal} canWrite={canWrite} isAdmin={isAdmin} onRemove={onRemove} onDemo={onDemo} />
      </div>
      {blocked && <p className="mt-2 text-[13px] text-amber-800">{blocked}</p>}
    </div>
    <Body key={row.id} row={row} rows={rows} phone={false} canWrite={canWrite} onSetArea={onSetArea} />
  </aside>;
}

function PhoneSheet({ row, rows, index, total, canWrite, isAdmin, onStep, onClose, onSetArea, onRemove, onDemo }: Props) {
  const to = links(row), blocked = labelBlock(row);
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The list stays where it is underneath, and Back or "ทะเบียน" returns to the same place.
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    sheet.current?.querySelector('button')?.focus({ preventScroll: true });
    return () => { document.body.style.overflow = overflow; };
  }, []);
  return <div ref={sheet} id="chemical-detail" role="dialog" aria-modal="true" aria-label={row.name} className="fixed inset-0 z-40 flex h-dvh flex-col bg-white text-[15px] text-gray-900">
    <div className="flex shrink-0 items-center border-b border-gray-200 px-1.5 py-1">
      <button type="button" onClick={onClose} className={`${btn.icon} h-12 gap-1.5 px-2.5 font-semibold`}><ArrowLeft size={20} aria-hidden="true" />ทะเบียน</button>
      <span className="flex-1 text-right text-[13.5px] text-gray-600">{position(index, total)}</span>
      <Steps index={index} total={total} onStep={onStep} size="size-[46px]" />
    </div>
    <Body key={row.id} row={row} rows={rows} phone canWrite={canWrite} onSetArea={onSetArea} head={<>
      <div className="flex items-start gap-2.5"><h2 className="flex-1 text-[22px] font-bold leading-[1.3] wrap-anywhere">{row.name}</h2><Signal row={row} className="px-[11px] py-[5px] font-bold" /></div>
      <Identity row={row} withCode className="mt-1 text-[13.5px]" />
    </>} foot={<div className="flex flex-col items-start border-t border-gray-200 pt-2">
      {blocked && <p className="py-1 text-[13.5px] text-amber-800">{blocked}</p>}
      <Link href={to.poster} aria-label={`โปสเตอร์ของ ${row.name}`} className={`${btn.link} inline-flex min-h-11 items-center`}>โปสเตอร์สรุป SDS</Link>
      {isAdmin && canWrite && <button type="button" onClick={onDemo} className={`${btn.link} min-h-11`}>{row.is_demo ? 'นำกลับทะเบียนจริง' : 'ย้ายไปข้อมูลสาธิต'}</button>}
      {canWrite && <button type="button" onClick={onRemove} className="min-h-11 rounded text-red-800 underline underline-offset-2 focus-visible:outline-3 focus-visible:outline-purple-700">นำออกจากทะเบียน</button>}
    </div>} />
    <div className="flex shrink-0 gap-2.5 border-t border-gray-200 bg-white px-4 pt-2.5 pb-[max(1rem,env(safe-area-inset-bottom))]">
      {row.has_sds ? <a href={to.sds} target="_blank" rel="noopener noreferrer" aria-label={`เปิด SDS ฉบับจริงของ ${row.name} (แท็บใหม่)`} className={`${btn.primary} h-[50px] flex-1 rounded-[10px] text-base`}><FileText size={19} aria-hidden="true" />เปิด SDS</a>
        : <Link href={`${to.edit}#sds`} className={`${btn.primary} h-[50px] flex-1 rounded-[10px] text-base`}>แนบ SDS</Link>}
      <Link href={to.label} aria-label={`ฉลากของ ${row.name}`} className={`${btn.plain} h-[50px] rounded-[10px] px-[18px]`}>ฉลาก</Link>
      <Link href={to.edit} aria-label={`แก้ไข ${row.name}`} className={`${btn.plain} h-[50px] rounded-[10px] px-[18px]`}>แก้ไข</Link>
    </div>
  </div>;
}

function Identity({ row, withCode = false, className }: { row: ChemRegisterRow; withCode?: boolean; className: string }) {
  const parts = [withCode && (row.document_code || 'ไม่มีรหัสเอกสาร'), row.chemical_name !== row.name && row.chemical_name, row.supplier, row.un_no && `UN ${row.un_no.replace(/^un\s*/i, '')}`, row.cas_no && `CAS ${row.cas_no}`, row.usage_purpose].filter(Boolean) as string[];
  return <div className={`flex flex-wrap gap-x-3.5 text-gray-600 ${className}`}>{parts.map(p => <span key={p} className="min-w-0 wrap-anywhere">{p}</span>)}</div>;
}
const Signal = ({ row, className }: { row: ChemRegisterRow; className: string }) => {
  if (!row.signal_word || row.signal_word === 'None') return null;
  const look = SIGNAL_LOOK[row.signal_word];
  return <span className={`shrink-0 rounded-md ${className}`} style={{ background: look.bg, color: look.ink }}>{look.label}</span>;
};

function MoreMenu({ row, legal, canWrite, isAdmin, onRemove, onDemo }: { row: ChemRegisterRow; legal: string } & Pick<Props, 'canWrite' | 'isAdmin' | 'onRemove' | 'onDemo'>) {
  const [openFor, setOpenFor] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const open = openFor === row.id; // stepping to another substance closes it
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpenFor(''); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpenFor(''); box.current?.querySelector('button')?.focus(); } };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', escape, true);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', escape, true); };
  }, [open]);
  const item = 'flex min-h-10 w-full items-center rounded-md px-2.5 text-left hover:bg-gray-100 focus-visible:outline-3 focus-visible:outline-purple-700';
  return <div ref={box} className="relative">
    <button type="button" aria-label="คำสั่งอื่น" aria-expanded={open} onClick={() => setOpenFor(open ? '' : row.id)} className={`${btn.plain} size-[42px] px-0`}><Ellipsis size={18} aria-hidden="true" /></button>
    {open && <div className="absolute right-0 top-[46px] z-10 w-[220px] rounded-[10px] border border-gray-300 bg-white p-1.5 shadow-xl">
      <Link href={legal} className={item}>ดูข้อกฎหมาย</Link>
      {isAdmin && canWrite && <button type="button" onClick={() => { setOpenFor(''); onDemo(); }} className={item}>{row.is_demo ? 'นำกลับทะเบียนจริง' : 'ย้ายไปข้อมูลสาธิต'}</button>}
      {canWrite && <button type="button" onClick={() => { setOpenFor(''); onRemove(); }} className={`${item} text-red-800`}>นำออกจากทะเบียน</button>}
    </div>}
  </div>;
}

type BodyProps = Pick<Props, 'row' | 'rows' | 'phone' | 'canWrite' | 'onSetArea'> & { head?: ReactNode; foot?: ReactNode };
function Body({ row, rows, phone, canWrite, onSetArea, head, foot }: BodyProps) {
  const { detail, error, retry } = useDetail(row);
  const heading = phone ? 'text-base font-bold' : 'text-sm font-bold';
  const state = error && !detail ? <p className="mt-2" role="alert">โหลดรายละเอียดไม่ได้: {error} <button type="button" onClick={retry} className={btn.link}>ลองอีกครั้ง</button></p>
    : !detail ? <p className="mt-2 text-gray-600" role="status">กำลังโหลดรายละเอียด</p> : null;
  const hazards = <Hazards row={row} detail={detail} phone={phone} heading={heading} state={state} />;
  const incident = detail && <Incident row={row} detail={detail} phone={phone} heading={heading} />;
  const equipment = detail && <section className="border-b border-gray-200 py-3.5">
    <h3 className={`mb-2 ${heading}`}>อุปกรณ์ป้องกัน</h3>
    <div className="flex flex-wrap gap-1.5">{detail.ppe_required?.length ? detail.ppe_required.map(p => <span key={p} className={`rounded-md bg-gray-100 px-2.5 py-1 ${phone ? 'text-sm' : 'text-[13px]'}`}>{p}</span>) : <span className="text-amber-800">{NOT_RECORDED}</span>}</div>
  </section>;
  return <div tabIndex={-1} className={`min-h-0 flex-1 overflow-y-auto overscroll-contain pb-6 ${phone ? 'px-4 pt-3.5' : 'px-5'}`}>
    {head}
    {phone ? <><Pictograms row={row} phone />{state}{incident}{equipment}{hazards}</> : <>{hazards}{incident}{equipment}</>}
    <Storage row={row} rows={rows} detail={detail} heading={heading} phone={phone} canWrite={canWrite} onSetArea={onSetArea} />
    {detail && <Composition detail={detail} heading={heading} />}
    <Documents row={row} detail={detail} heading={heading} phone={phone} />
    {foot}
  </div>;
}

function Pictograms({ row, phone }: { row: ChemRegisterRow; phone: boolean }) {
  if (!row.ghs_pictograms.length && phone) return null;
  return <div className={`flex flex-wrap items-start gap-x-1 gap-y-1.5 ${phone ? 'border-b border-gray-200 pb-3.5 pt-3' : ''}`}>
    {row.ghs_pictograms.map(code => <span key={code} className="flex w-20 flex-col items-center gap-[3px] text-center text-xs leading-tight"><GhsIcon code={code} size={phone ? 54 : 52} alt="" />{ghsName(code)}</span>)}
    {!phone && <Signal row={row} className="ml-auto px-3 py-[5px] text-[15px] font-bold" />}
  </div>;
}

const SHOWN = 6;
function Hazards({ row, detail, phone, heading, state }: { row: ChemRegisterRow; detail?: ChemSubstance; phone: boolean; heading: string; state: ReactNode }) {
  const [all, setAll] = useState(false);
  const lines = hazardLines(row, detail?.hazard_classes);
  const nothing = !lines.length && !row.ghs_pictograms.length;
  return <section className="border-b border-gray-200 py-3.5">
    {phone ? <h3 className={`mb-1.5 ${heading}`}>อันตราย</h3> : <Pictograms row={row} phone={false} />}
    {lines.length > 0 && <ul className={`flex flex-col gap-1 ${!phone && (row.ghs_pictograms.length || row.signal_word) ? 'mt-2.5' : ''}`}>
      {(all ? lines : lines.slice(0, SHOWN)).map(l => <li key={l.code + l.text} className="flex gap-3"><span className="min-w-0 flex-1">{l.text}</span>{l.code && <span className="shrink-0 text-[13px] text-gray-500">{l.code}</span>}</li>)}
    </ul>}
    {lines.length > SHOWN && !all && <button type="button" onClick={() => setAll(true)} className={`${btn.link} mt-1 text-[13px] ${phone ? 'min-h-11' : 'min-h-8'}`}>อีก {lines.length - SHOWN} ข้อ</button>}
    {/* "Not hazardous" is said only where the SDS said so; a record without hazard data is not the same thing. */}
    {nothing && row.signal_word === 'None' && <p className="text-gray-700">SDS ไม่จัดเป็นสารอันตรายตาม GHS</p>}
    {nothing && row.signal_word !== 'None' && detail && <p className="text-amber-800">ทะเบียนยังไม่มีข้อมูลอันตรายตาม GHS ของสารนี้ เปิด SDS ข้อ 2 ก่อนใช้งาน</p>}
    {!phone && state}
  </section>;
}

function Incident({ row, detail, phone, heading }: { row: ChemRegisterRow; detail: ChemSubstance; phone: boolean; heading: string }) {
  const [tab, setTab] = useState(0);
  const current = INCIDENTS[tab];
  const text = current.read(detail)?.trim();
  const person = tab < 4;
  return <section className="border-b border-gray-200 py-3.5">
    <h3 className={`mb-2 ${heading}`}>เมื่อเกิดเหตุ</h3>
    <div role="group" aria-label="เหตุที่เกิด" className={phone ? 'grid grid-cols-3 gap-1.5' : 'grid grid-cols-[repeat(6,auto)] gap-1'}>
      {INCIDENTS.map((i, n) => <button key={i.label} type="button" aria-pressed={n === tab} onClick={() => setTab(n)}
        className={`whitespace-nowrap rounded-[7px] focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-purple-700 ${phone ? 'h-[46px]' : 'h-9 px-1 text-[13px]'} ${n === tab ? 'bg-gray-800 text-white' : 'bg-gray-100 text-gray-800 hover:bg-gray-200'}`}>{i.label}</button>)}
    </div>
    <div aria-live="polite">
      {tab === 3 && vomitWarning(text, row) && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-red-800"><strong className="block">อย่าเพิ่งทำให้อาเจียน โทร 1367 ก่อน</strong>SDS ฉบับนี้เขียนให้ทำ แต่สารนี้ทำอันตรายคอหรือปอดซ้ำได้ตอนอาเจียน</p>}
      <p className={`mt-2.5 whitespace-pre-line leading-[1.6] ${phone ? 'text-[17px]' : 'text-[15px]'} ${text ? '' : 'text-amber-800'}`}>{text || NOT_RECORDED}</p>
    </div>
    {person && (phone ? <a href="tel:1367" className="mt-3 flex h-12 items-center justify-center gap-2 rounded-[10px] border border-red-700 font-semibold text-red-800"><Phone size={18} aria-hidden="true" />โทรศูนย์พิษวิทยา 1367</a>
      : <p className="mt-2 flex items-center gap-2"><Phone size={15} aria-hidden="true" />ศูนย์พิษวิทยา รพ.รามาธิบดี <strong>1367</strong></p>)}
    {detail.emergency_contact && <p className="mt-1 line-clamp-2 text-[13px] text-gray-600" title={detail.emergency_contact}>ผู้ผลิต {detail.emergency_contact}</p>}
    {text && detail.ai_filled_fields?.includes(current.source) && <p className="mt-1.5 text-[12.5px] text-gray-500">AI อ่านข้อความนี้จาก SDS ถ้าไม่ตรงกันให้ยึด SDS</p>}
  </section>;
}

const Partners = ({ list }: { list: ClassCount[] }) => <div className="flex flex-wrap gap-x-3.5 gap-y-1.5 text-[13px]">
  {list.map(c => <ClassTag key={c.code} code={c.code} name><span className="text-gray-600">{c.rows.length}</span></ClassTag>)}
</div>;
function Storage({ row, rows, detail, heading, phone, canWrite, onSetArea }: { detail?: ChemSubstance; heading: string } & Pick<Props, 'row' | 'rows' | 'phone' | 'canWrite' | 'onSetArea'>) {
  const others = rows.filter(r => r.company_id === row.company_id && r.id !== row.id);
  const { no, conditional } = storagePartners(row.storage_class, others);
  const here = areaConflicts(row, others);
  const conditions = [...new Set(conditional.map(c => c.condition))].sort((a, b) => a - b);
  return <section className="flex flex-col gap-2 border-b border-gray-200 py-3.5">
    <h3 className={heading}>การจัดเก็บ</h3>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <ClassTag code={row.storage_class} name />
      <span className="ml-auto inline-flex items-center gap-1.5 text-[13px]"><MapPin size={15} aria-hidden="true" />
        {row.area_name ? <span>{row.area_name}{row.storage_location && ` (${row.storage_location})`}</span>
          : canWrite && phone ? <Link href={`${links(row).edit}#storage`} className="inline-flex min-h-11 items-center text-amber-800 underline underline-offset-2">ยังไม่ระบุพื้นที่เก็บ</Link>
          : canWrite ? <button type="button" onClick={onSetArea} className="min-h-8 rounded text-amber-800 underline underline-offset-2 focus-visible:outline-3 focus-visible:outline-purple-700">ยังไม่ระบุพื้นที่เก็บ</button> : <span className="text-amber-800">ยังไม่ระบุพื้นที่เก็บ</span>}</span>
    </div>
    {row.quantity != null && <p className="text-[13px] text-gray-600">ปริมาณ {quantityText(row)}</p>}
    {here.length > 0 && <p className="flex gap-2 rounded-lg bg-red-50 px-3 py-2 text-red-800"><TriangleAlert size={17} aria-hidden="true" className="mt-0.5 shrink-0" /><span><strong>ในพื้นที่นี้มีสารที่ห้ามเก็บรวมกัน</strong> {here.slice(0, 4).map(h => `${h.name} (${h.storage_class})`).join(', ')}{here.length > 4 && ` และอีก ${here.length - 4} รายการ`}</span></p>}
    {no.length > 0 && <div className="flex flex-col gap-1.5"><strong className="text-[13px] text-red-800">ห้ามเก็บรวมกับ</strong><Partners list={no} /></div>}
    {conditional.length > 0 && <div className="flex flex-col gap-1.5"><strong className="text-[13px] text-amber-900">เก็บรวมได้แบบมีเงื่อนไขกับ</strong><Partners list={conditional} />
      <details className="text-[13px]"><summary className="w-fit cursor-pointer rounded text-purple-800 underline underline-offset-2 focus-visible:outline-3 focus-visible:outline-purple-700">ดูเงื่อนไข</summary>
        <ul className="mt-1.5 flex flex-col gap-1.5 text-gray-700">{conditions.map(n => <li key={n}><strong className="font-semibold">กับ {conditional.filter(c => c.condition === n).map(c => c.code).join(', ')}</strong> {STORAGE_CONDITIONS[n]}</li>)}</ul></details></div>}
    {detail?.storage_conditions && <p className="whitespace-pre-line">{detail.storage_conditions}</p>}
  </section>;
}

function Composition({ detail, heading }: { detail: ChemSubstance; heading: string }) {
  const parts = detail.components || [];
  return <section className="border-b border-gray-200 py-3.5">
    <h3 className={`mb-1.5 ${heading}`}>ส่วนประกอบ{parts.length > 0 && ` ${parts.length} รายการ`}</h3>
    {parts.length ? <ul className="flex flex-col gap-1.5">{parts.map((c, i) => <li key={i} className="flex gap-3">
      <span className="min-w-0 flex-1 wrap-anywhere">{c.name}</span>
      <span className="shrink-0 text-[13px] text-gray-600">{c.cas_no || (c.cas_status === 'confidential' ? 'ไม่เปิดเผย CAS' : 'ไม่ระบุ CAS')}</span>
      <span className="w-[86px] shrink-0 text-right wrap-anywhere">{concentrationText(c)}</span></li>)}</ul>
      : <p className="text-gray-600">ยังไม่มีข้อมูลส่วนประกอบจาก SDS ข้อ 3</p>}
  </section>;
}

function Documents({ row, detail, heading, phone }: { row: ChemRegisterRow; detail?: ChemSubstance; heading: string; phone: boolean }) {
  const { legal, failed } = useLegalCounts(row);
  const found = legal ? LEGAL_CATEGORIES.map(c => ({ c, n: legal.counts[c].verified + legal.counts[c].pending })).filter(x => x.n) : [];
  const date = sdsDateLabel(row.sds_revision_date, true), added = bangkokDay(row.created_at);
  return <section className="flex flex-col gap-1.5 py-3.5">
    <h3 className={heading}>กฎหมายและเอกสาร</h3>
    {found.length > 0 ? <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1"><span>พบส่วนประกอบในบัญชี</span>{found.map(f => <span key={f.c}><strong className="font-semibold">{CATEGORY_LABELS[f.c]}</strong> ({f.n})</span>)}</div>
      : <p>{legal ? 'ไม่พบในบัญชีกฎหมายที่ระบบมี ไม่ได้แปลว่าไม่ถูกควบคุม' : failed ? 'ตรวจบัญชีกฎหมายไม่ได้ในขณะนี้' : 'กำลังตรวจบัญชีกฎหมาย'}</p>}
    {!!legal?.missing_cas_count && <p className="text-[13px] text-amber-800">ยังตรวจไม่ได้ {legal.missing_cas_count} ส่วน เพราะไม่มีเลข CAS</p>}
    <Link href={links(row).legal} className={`${btn.link} w-fit ${phone ? 'inline-flex min-h-11 items-center' : ''}`}>ดูข้อกฎหมาย</Link>
    <div className="flex flex-wrap gap-x-3.5 text-[13px] text-gray-600">
      {row.has_sds ? <><span>SDS {detail ? LANGUAGES[detail.sds_language || ''] || 'ภาษาอื่น' : ''}</span><span className={date.problem ? 'text-amber-800' : ''}>{date.problem ? date.text : `ฉบับ ${date.text}`}</span></> : <span className="text-red-800">ยังไม่มีไฟล์ SDS</span>}
      {added && <span>เข้าทะเบียน {thaiDate(added, true)}</span>}
    </div>
    {detail && row.has_sds && <SdsImportInfo value={detail.sds_import} compact />}
    {detail?.notes?.trim() && <p className="whitespace-pre-line text-[13px]"><span className="text-gray-600">หมายเหตุ </span>{detail.notes}</p>}
  </section>;
}
