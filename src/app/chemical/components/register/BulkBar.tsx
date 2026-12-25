'use client';
import { useState } from 'react';
import { Tag, TriangleAlert } from 'lucide-react';
import type { ChemRegisterRow, ChemStorageArea } from '@/lib/types';
import { findClashes, ownRules, sameName, sharedConditions } from '@/lib/chemical/register';
import { STORAGE_CLASS_SHORT } from '@/lib/chemical/storage-classes';
import { btn, ClassTag, field } from './parts';

type Props = {
  picked: ChemRegisterRow[]; all: ChemRegisterRow[]; hidden: number; areas: ChemStorageArea[]; busy: boolean;
  onAssign: (areaName: string) => Promise<boolean>; onPrint: () => void; onDrop: (ids: string[]) => void; onClear: () => void;
};
/** Actions for the ticked rows. Says which classes must not share the area before they are put there, and offers to take them out. */
export function BulkBar({ picked, all, hidden, areas, busy, onAssign, onPrint, onDrop, onClear }: Props) {
  const [area, setArea] = useState('');
  const known = areas.find(a => sameName(a.name, area));
  const mine = new Set(picked.map(r => r.id));
  // Whatever already stands in the chosen area counts too.
  const group = known ? [...picked, ...all.filter(r => r.storage_area_id === known.id && !mine.has(r.id))] : picked;
  const clashes = findClashes(group), shared = sharedConditions(group), own = ownRules(group), unknown = group.filter(r => !r.storage_class).length;
  const ready = picked.filter(r => r.label_ready).length;
  const assign = async () => { if (area.trim() && !busy && await onAssign(area)) setArea(''); };
  return <section aria-label="รายการที่เลือก" className="sticky bottom-0 z-[6] px-6 pb-4">
    <div className="overflow-hidden rounded-xl border border-gray-400 bg-white text-sm shadow-[0_10px_30px_rgba(16,24,40,.2)]">
      {clashes.length > 0 && <div className="flex flex-col gap-1.5 bg-red-50 py-2 pl-4 pr-3">
        {clashes.slice(0, 3).map(c => {
          const drop = c.rows.filter(r => mine.has(r.id)).map(r => r.id);
          return <div key={c.code} className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <TriangleAlert size={18} aria-hidden="true" className="text-red-700" />
            <ClassTag code={c.code} name><span>{c.rows.length} รายการ</span></ClassTag>
            <strong className="text-red-800">ห้ามเก็บรวมกับ</strong>
            {c.against.map(o => <ClassTag key={o.code} code={o.code} name="mr-0.5"><span className="mr-1">{o.rows.length}</span></ClassTag>)}
            {drop.length > 0 && <button type="button" onClick={() => onDrop(drop)} className="ml-auto h-[34px] rounded-[7px] border border-red-700 bg-white px-3 text-[13px] font-semibold text-red-800 hover:bg-red-100 focus-visible:outline-3 focus-visible:outline-purple-700">เอา {c.code} ออก {drop.length} รายการ</button>}
          </div>;
        })}
        {clashes.length > 3 && <span className="text-[13px]">และอีก {clashes.length - 3} ประเภท ({clashes.slice(3).map(c => `${c.code} ${STORAGE_CLASS_SHORT[c.code]}`).join(', ')})</span>}
      </div>}
      {!clashes.length && shared.pairs > 0 && <p className="bg-amber-50 px-4 py-2 text-[13px] text-amber-900">มี {shared.pairs} คู่ประเภทที่เก็บรวมได้แบบมีเงื่อนไข ดูเงื่อนไขได้ที่ ตารางเก็บร่วม/แยก</p>}
      {!clashes.length && !shared.pairs && !unknown && picked.length > 1 && <p className="bg-green-50 px-4 py-2 text-[13px] text-green-800">ประเภทในกลุ่มนี้เก็บรวมกันได้{own.length > 0 && ` โดยทำตามข้อกำหนดเฉพาะของประเภท ${own.join(', ')}`}</p>}
      {unknown > 0 && <p className="bg-gray-100 px-4 py-2 text-[13px]">{unknown} รายการยังไม่ระบุประเภท จึงยังไม่ได้ตรวจ</p>}
      <div className="flex flex-wrap items-center gap-2.5 px-4 py-[11px]">
        <strong className="whitespace-nowrap">เลือก {picked.length} รายการ{hidden > 0 && <span className="font-normal text-gray-600"> (ไม่อยู่ในตัวกรองนี้ {hidden})</span>}</strong>
        <div className="flex min-w-0 flex-[1_1_300px] gap-2">
          <input type="text" list="register-areas" aria-label="พื้นที่เก็บของรายการที่เลือก" placeholder="พื้นที่เก็บ เช่น ห้องเก็บสารเคมี A" autoComplete="off" value={area} onChange={e => setArea(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void assign(); } }} className={`h-10 min-w-0 flex-1 px-3 ${field}`} />
          <button type="button" disabled={!area.trim() || busy} onClick={() => { void assign(); }} className={`${btn.primary} h-10 shrink-0`}>{busy ? 'กำลังบันทึก' : area.trim() && !known ? 'สร้างพื้นที่นี้แล้วใส่' : 'ใส่พื้นที่เก็บ'}</button>
        </div>
        <button type="button" disabled={!ready} onClick={onPrint} className={`${btn.plain} h-10 px-3`}><Tag size={16} aria-hidden="true" />พิมพ์ฉลาก {ready}{ready < picked.length && ` จาก ${picked.length}`}</button>
        <button type="button" onClick={onClear} className={`${btn.icon} h-10 px-3 text-gray-700`}>เลิกเลือก</button>
      </div>
    </div>
  </section>;
}
