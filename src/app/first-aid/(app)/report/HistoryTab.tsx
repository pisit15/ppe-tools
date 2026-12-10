'use client';

import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { VOID_WINDOW_DAYS, type FaEvent } from '@/lib/first-aid/types';
import { KIND_LABEL, Spinner, VIZ, addDays, bangkokToday, fmtInt, personLabel, thaiDate, thaiPeriod, useFa } from '../../_components/fa';
import { VoidTicketModal } from '../../_components/actions';

const PAGE = 30;
type Filter = 'all' | FaEvent['kind'] | 'voided';
const TONE: Record<FaEvent['kind'], string> = { issue: VIZ.primary, receive: VIZ.positive, transfer: VIZ.lightText, dispose: VIZ.accent };
const INK: Record<FaEvent['kind'], string> = { issue: '#3B6088', receive: '#3C7A34', transfer: VIZ.lightText, dispose: '#B4353A' };

/** Every stock movement of the month, cancelled ones struck through. A wrong record can be cancelled here for a few days. */
export function HistoryTab({ events, period, onDone }: { events: FaEvent[] | null; period: string; onDone: (msg: string) => void }) {
  const { state } = useFa();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [voidDoc, setVoidDoc] = useState('');
  const all = useMemo(() => events || [], [events]);
  const itemOf = useMemo(() => { const m = new Map((state ? [...state.items, ...state.archivedItems] : []).map(i => [i.id, i])); return (id: string) => m.get(id); }, [state]);
  const pointOf = useMemo(() => { const m = new Map((state ? [...state.locations, ...state.archivedLocations] : []).map(l => [l.id, l.name])); return (id?: string) => (id ? m.get(id) || '' : ''); }, [state]);
  const rows = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return all.filter(e => (filter === 'all' ? true : filter === 'voided' ? !!e.voided : e.kind === filter && !e.voided)
      && (!q || [itemOf(e.itemId)?.name, personLabel(e.requester), e.note, e.recordedBy?.name, pointOf(e.locationId), ...e.allocations.map(a => a.code)].some(t => String(t || '').toLocaleLowerCase().includes(q))));
  }, [all, filter, query, itemOf, pointOf]);
  if (!state) return null;
  if (events === null) return <Spinner />;

  // A record made by mistake can be cancelled for a few days: a dispense ticket (stock returns) or a stock receipt (stock is taken back out).
  const cutoff = addDays(bangkokToday(), -VOID_WINDOW_DAYS);
  const voidable = (e: FaEvent) => !e.voided && e.recordingMode !== 'legacy' && e.date >= cutoff && (
    e.kind === 'issue' ? !all.some(x => x.documentId === e.documentId && x.usage === 'open')
      : e.kind === 'receive' && !e.note.startsWith('ตรวจนับ '));
  const live = all.filter(e => !e.voided);
  const kinds: FaEvent['kind'][] = ['issue', 'receive', 'transfer', 'dispose'];
  const chips = ([
    { id: 'all', label: 'ทั้งหมด', n: all.length, tone: VIZ.text },
    ...kinds.map(k => ({ id: k, label: KIND_LABEL[k], n: live.filter(e => e.kind === k).length, tone: INK[k] })),
    { id: 'voided', label: 'ยกเลิกแล้ว', n: all.length - live.length, tone: '#B4353A' },
  ] as { id: Filter; label: string; n: number; tone: string }[]).filter(c => c.id === 'all' || c.n > 0);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE)); const at = Math.min(page, pages - 1);
  const shown = rows.slice(at * PAGE, at * PAGE + PAGE);
  const th = 'text-left font-medium px-2 py-2';
  return (
    <div className="space-y-3">
      <section className="flex flex-wrap items-center gap-2 print:hidden">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="กรองตามประเภท">{chips.map(c => (
          <button key={c.id} type="button" aria-pressed={filter === c.id} onClick={() => { setFilter(c.id); setPage(0); }} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm ${filter === c.id ? 'border-gray-800 bg-gray-800 text-white' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'}`}>
            {c.id !== 'all' && <i className="h-2 w-2 rounded-full" style={{ background: filter === c.id ? '#fff' : c.tone }} />}{c.label}<span className={`tabular-nums text-xs ${filter === c.id ? 'text-white/80' : 'text-gray-500'}`}>{fmtInt(c.n)}</span>
          </button>))}</div>
        <div className="flex-1" />
        <label className="relative block w-full sm:w-72"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" /><input value={query} onChange={e => { setQuery(e.target.value); setPage(0); }} placeholder="ค้นหายา ผู้เบิก ล็อต หรือหมายเหตุ" aria-label="ค้นหาในประวัติ" className="w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-[#4E79A7] focus:outline-none" /></label>
      </section>

      <section className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-x-auto">
        {all.length === 0 ? <p className="px-4 py-12 text-center text-sm text-gray-500">ไม่มีรายการใน{thaiPeriod(period, true)}</p> : rows.length === 0 ? <p className="px-4 py-12 text-center text-sm text-gray-500">ไม่พบรายการที่ตรงกับตัวกรอง <button type="button" className="underline" onClick={() => { setFilter('all'); setQuery(''); }}>ล้างตัวกรอง</button></p> : (
          <table className="w-full text-sm"><thead><tr className="text-xs text-gray-600 bg-gray-50/80"><th className={`${th} pl-4`}>วันที่</th><th className={th}>ประเภท</th><th className={th}>ยา</th><th className="text-right font-medium px-2 py-2">จำนวน</th><th className={`${th} hidden md:table-cell`}>จุด</th><th className={`${th} hidden sm:table-cell`}>ผู้เบิกยา</th><th className={`${th} hidden lg:table-cell`}>ล็อต</th><th className={`${th} hidden md:table-cell`}>หมายเหตุ</th><th className={`${th} hidden md:table-cell`}>ผู้บันทึก</th><th className="hidden px-2 py-2 sm:table-cell print:hidden"><span className="sr-only">ยกเลิก</span></th></tr></thead>
            <tbody>{shown.map((e, index) => { const it = itemOf(e.itemId); const v = e.voided; const firstOfDoc = index === 0 || shown[index - 1].documentId !== e.documentId; const cut = v ? 'line-through text-gray-400' : '';
              const cancel = !v && firstOfDoc && voidable(e) && <button type="button" onClick={() => setVoidDoc(e.documentId)} className="inline-flex min-h-9 items-center rounded-lg border border-gray-300 bg-white px-2.5 text-xs font-medium text-gray-700 hover:bg-gray-50" aria-label={`ยกเลิกรายการ${KIND_LABEL[e.kind]} ${it?.name || ''}`}>ยกเลิก</button>;
              return (
                <tr key={e.id} className={`hover:bg-gray-50/60 ${firstOfDoc ? 'border-t border-gray-100' : ''}`}>
                  <td className={`pl-4 pr-2 py-1.5 whitespace-nowrap ${cut}`}>{firstOfDoc ? (e.datePrecision === 'month' ? thaiPeriod(e.date.slice(0, 7)) : thaiDate(e.date)) : ''}</td>
                  <td className="px-2 py-1.5">{firstOfDoc && <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${v ? 'line-through' : ''}`} style={{ background: v ? '#F3F4F6' : `${TONE[e.kind]}1F`, color: v ? '#9CA3AF' : INK[e.kind] }}>{KIND_LABEL[e.kind]}</span>}</td>
                  <td className="px-2 py-1.5"><span className={`${cut} ${v ? '' : 'text-gray-900'}`}>{it?.name || '?'}</span>{(cancel || v) && <span className="mt-1 block sm:hidden">{v ? <span className="text-xs" style={{ color: VIZ.accent }}>ยกเลิกแล้ว: {v.reason}</span> : cancel}</span>}</td>
                  <td className={`px-2 py-1.5 text-right tabular-nums whitespace-nowrap ${cut}`}>{e.usage === 'use' ? `ใช้ ${fmtInt(e.quantity)} ครั้ง` : <>{e.kind === 'issue' || e.kind === 'dispose' ? '−' : '+'}{fmtInt(e.quantity)} {it?.unit}{e.usage === 'open' && <span className="text-xs text-gray-500"> เปิดใหม่</span>}</>}</td>
                  <td className="px-2 py-1.5 text-gray-500 hidden md:table-cell whitespace-nowrap">{pointOf(e.locationId)}{e.destinationId ? ` → ${pointOf(e.destinationId)}` : ''}</td>
                  <td className="px-2 py-1.5 hidden sm:table-cell">{firstOfDoc ? personLabel(e.requester) || <span className="text-gray-400">—</span> : ''}</td>
                  <td className="px-2 py-1.5 text-xs text-gray-500 hidden lg:table-cell">{e.allocations.map(a => `${a.code}${a.expiry ? ` / ${thaiDate(a.expiry, { short: true })}` : ''} ×${a.quantity}`).join('; ')}</td>
                  <td className="px-2 py-1.5 text-gray-500 hidden md:table-cell max-w-[260px] truncate">{v ? <span style={{ color: VIZ.accent }} title={`${v.reason}${v.by ? ` · โดย ${v.by}` : ''}`}>ยกเลิก: {v.reason}{v.by ? ` · ${v.by}` : ''}</span> : firstOfDoc ? <span title={e.note}>{e.note}</span> : ''}</td>
                  <td className="px-2 py-1.5 text-gray-500 hidden md:table-cell whitespace-nowrap">{firstOfDoc ? (e.recordingMode === 'legacy' ? 'Excel' : e.recordingMode === 'self_service' ? 'หยิบเอง (QR)' : e.recordedBy.name) : ''}</td>
                  <td className="hidden px-2 py-1 text-right whitespace-nowrap sm:table-cell print:hidden">{v ? firstOfDoc && <span className="text-xs font-medium" style={{ color: VIZ.accent }}>ยกเลิกแล้ว</span> : cancel}</td>
                </tr>); })}</tbody></table>)}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-4 py-2 text-xs text-gray-600">
          <span>{rows.length === all.length ? `${fmtInt(live.length)} รายการใน${thaiPeriod(period, true)}` : `พบ ${fmtInt(rows.length)} จาก ${fmtInt(all.length)} รายการ`}{all.length > live.length && rows.length === all.length ? ` · ยกเลิกแล้ว ${fmtInt(all.length - live.length)} (ไม่นับในรายงาน)` : ''}</span>
          {pages > 1 && <span className="inline-flex items-center gap-1 print:hidden"><button type="button" aria-label="หน้าก่อน" disabled={at === 0} onClick={() => setPage(at - 1)} className="rounded-md border border-gray-300 p-1 disabled:opacity-30 hover:bg-gray-50"><ChevronLeft size={14} /></button><span className="px-1 tabular-nums">หน้า {fmtInt(at + 1)} / {fmtInt(pages)}</span><button type="button" aria-label="หน้าถัดไป" disabled={at >= pages - 1} onClick={() => setPage(at + 1)} className="rounded-md border border-gray-300 p-1 disabled:opacity-30 hover:bg-gray-50"><ChevronRight size={14} /></button></span>}
        </div>
      </section>
      <p className="text-xs text-gray-500 print:hidden">บันทึกรับเข้าหรือจ่ายผิด → กด “ยกเลิก” ท้ายรายการได้ภายใน {VOID_WINDOW_DAYS} วัน · เกินกว่านั้นแก้ยอดที่หน้า รับเข้า / ตรวจนับ · ยาหลายตัวในใบเดียวกันแสดงวันที่และผู้เบิกเพียงบรรทัดแรก</p>
      <VoidTicketModal events={voidDoc ? all.filter(e => e.documentId === voidDoc) : null} onClose={() => setVoidDoc('')} onDone={onDone} />
    </div>
  );
}
