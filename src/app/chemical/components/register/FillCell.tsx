'use client';
import { useState, type ChangeEvent, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { Check, LoaderCircle, Paperclip } from 'lucide-react';
import type { ChemRegisterRow, ChemStorageArea, CreateChemSubstanceInput, SignalWord, StorageClassCode } from '@/lib/types';
import { parseThaiDate } from '@/lib/first-aid/thai-date';
import { hText, UNIT_OPTIONS } from '@/lib/chemical/ghs';
import { signalProblem } from '@/lib/chemical/label';
import { defaultUnit, fromBuddhistYear, parseHazardCodes, sameName, sdsDateProblem, thaiDate, type GapKey } from '@/lib/chemical/register';
import { STORAGE_CLASSES } from '@/lib/chemical/storage-classes';
import SearchableDropdown from '@/components/ui/SearchableDropdown';
import { btn, ClassTag, field, SIGNAL_LOOK } from './parts';

export type FillContext = {
  areas: ChemStorageArea[];
  nextCode: string;
  /** Who already uses a document code in this company, if anyone else does. */
  codeOwner: (code: string, exceptId: string) => string | undefined;
  createArea: (name: string) => Promise<ChemStorageArea>;
  save: (row: ChemRegisterRow, patch: Partial<CreateChemSubstanceInput>) => Promise<unknown>;
};
type Props = { gap: GapKey; label: string; row: ChemRegisterRow; done: boolean; context: FillContext };

const box = `h-[38px] min-w-0 px-2.5 text-sm ${field}`;
/** ISO → 21/11/2559, the way the date is typed here. */
const typedDate = (iso: string | null) => iso && !sdsDateProblem(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${Number(iso.slice(0, 4)) + 543}` : '';

/** Enter saves and goes on to the same field of the next row. */
function nextField(from: HTMLElement) {
  const all = [...(from.closest('table')?.querySelectorAll<HTMLElement>('[data-fill]') || [])];
  const next = all[all.indexOf(from) + 1];
  if (next) { next.focus(); if (next instanceof HTMLInputElement) next.select(); }
}

function useSave(row: ChemRegisterRow, save: FillContext['save']) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (patch: Partial<CreateChemSubstanceInput> | (() => Promise<Partial<CreateChemSubstanceInput>>)) => {
    setBusy(true); setError('');
    try { await save(row, typeof patch === 'function' ? await patch() : patch); return true; }
    catch (e) { setError(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ'); return false; }
    finally { setBusy(false); }
  };
  return { busy, error, setError, run };
}
function State({ busy, done }: { busy: boolean; done: boolean }) {
  if (busy) return <LoaderCircle size={18} role="img" aria-label="กำลังบันทึก" className="shrink-0 animate-spin text-gray-600" />;
  return done ? <Check size={20} role="img" aria-label="บันทึกแล้ว" className="shrink-0 text-green-800" /> : null;
}
const Note = ({ id, tone, children }: { id?: string; tone: 'error' | 'hint'; children: React.ReactNode }) =>
  <p id={id} role={tone === 'error' ? 'alert' : undefined} className={`mt-1 text-[12.5px] leading-snug ${tone === 'error' ? 'text-red-800' : 'text-gray-600'}`}>{children}</p>;

/** The one missing value of a row, filled in without leaving the list. */
export function FillCell(props: Props) {
  if (props.gap === 'qty') return <Quantity {...props} />;
  if (props.gap === 'sig') return <Signal {...props} />;
  if (props.gap === 'cls') return <StorageClass {...props} />;
  if (props.gap === 'sds') return <Link href={`/chemical/${props.row.id}/edit?company_id=${encodeURIComponent(props.row.company_id)}#sds`} className={`${btn.plain} h-[38px] px-3 text-[13px]`}><Paperclip size={15} aria-hidden="true" />แนบไฟล์หรือลิงก์</Link>;
  return <TextValue {...props} gap={props.gap} />;
}

const PLACEHOLDER = { area: 'ชื่อพื้นที่เก็บ', h: 'เช่น H225, H319', date: 'วว/ดด/25xx', code: '', sup: 'ชื่อผู้ผลิตหรือผู้จำหน่าย' };
function TextValue({ gap, label, row, done, context }: Props & { gap: keyof typeof PLACEHOLDER }) {
  const stored = gap === 'area' ? row.area_name || '' : gap === 'h' ? row.h_codes.join(', ') : gap === 'date' ? typedDate(row.sds_revision_date) : gap === 'sup' ? row.supplier || '' : done ? row.document_code || '' : '';
  const [draft, setDraft] = useState<string | null>(null);
  const { busy, error, setError, run } = useSave(row, context.save);
  const text = draft ?? stored;
  const area = gap === 'area' && text.trim() ? context.areas.find(a => sameName(a.name, text)) : undefined;
  const isNewArea = gap === 'area' && !!text.trim() && !area;
  const noteId = `fill-note-${row.id}`;

  /** What the typed text means, or why it cannot be saved. */
  const read = (value: string): { patch: Partial<CreateChemSubstanceInput> } | { problem: string } => {
    if (gap === 'h') { const codes = parseHazardCodes(value); return codes ? { patch: { h_codes: codes } } : { problem: 'พิมพ์เป็นรหัส เช่น H225, H319' }; }
    if (gap === 'date') {
      const date = parseThaiDate(value);
      if (!date) return { problem: 'พิมพ์เป็น วัน/เดือน/ปี เช่น 21/11/2559' };
      return sdsDateProblem(date.iso) ? { problem: `ปี ${date.iso.slice(0, 4)} ไม่ถูกต้อง` } : { patch: { sds_revision_date: date.iso } };
    }
    if (gap === 'code') { const owner = context.codeOwner(value, row.id); return owner ? { problem: `${value.trim()} ใช้กับ ${owner} อยู่แล้ว` } : { patch: { document_code: value.trim() } }; }
    return { patch: { supplier: value.trim() } };
  };
  const commit = async (value: string, create = false): Promise<boolean> => {
    if (value.trim() === stored) { setDraft(null); return !!stored; }
    if (busy || !value.trim()) return false;
    if (gap === 'area') {
      const known = context.areas.find(a => sameName(a.name, value));
      if (known && known.id === row.storage_area_id) { setDraft(null); return true; }
      if (!known && !create) return false; // a new area is made only when asked for, so a typing slip does not become one
      const ok = await run(known ? { storage_area_id: known.id } : async () => ({ storage_area_id: (await context.createArea(value.replace(/\s+/g, ' ').trim())).id }));
      if (ok) setDraft(null);
      return ok;
    }
    const meaning = read(value);
    if ('problem' in meaning) { setError(meaning.problem); return false; }
    if (Object.entries(meaning.patch).every(([key, next]) => JSON.stringify(row[key as keyof ChemRegisterRow]) === JSON.stringify(next))) { setDraft(null); return true; }
    const ok = await run(meaning.patch);
    if (ok) setDraft(null);
    return ok;
  };
  const change = (e: ChangeEvent<HTMLInputElement>) => {
    setDraft(e.target.value); if (error) setError('');
    // Picking a suggestion replaces the text in one step: save it straight away.
    const how = (e.nativeEvent as InputEvent).inputType;
    if ((!how || how === 'insertReplacementText') && gap === 'area') void commit(e.target.value);
  };
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); const input = e.currentTarget; void commit(input.value, true).then(ok => { if (ok) nextField(input); }); }
    if (e.key === 'Escape' && draft !== null) { e.stopPropagation(); setDraft(null); setError(''); }
  };
  // A Buddhist year stored as a Christian one can be put right with one press.
  const meant = gap === 'date' ? fromBuddhistYear(row.sds_revision_date) : '';
  const unknown = gap === 'h' && draft === null ? row.h_codes.filter(c => /^H/.test(c) && !hText(c)) : [];
  return <div>
    <div className="flex items-center gap-2">
      <input data-fill type="text" aria-label={`${label} ของ ${row.name}`} aria-invalid={!!error} aria-describedby={error ? noteId : undefined} autoComplete="off"
        list={gap === 'area' ? 'register-areas' : gap === 'sup' ? 'register-suppliers' : gap === 'code' && context.nextCode ? 'register-next-code' : undefined}
        placeholder={gap === 'code' ? context.nextCode ? `ว่างถัดไป ${context.nextCode}` : 'รหัสเอกสาร' : PLACEHOLDER[gap]}
        value={text} onChange={change} onBlur={e => { void commit(e.target.value); }} onKeyDown={keys} className={`${box} flex-1 ${error ? 'border-red-700' : ''}`} />
      {isNewArea && !busy && <button type="button" onClick={() => { void commit(text, true); }} className={`${btn.plain} h-[38px] shrink-0 px-2.5 text-[13px]`}>สร้างพื้นที่</button>}
      <State busy={busy} done={done && draft === null} />
    </div>
    {error ? <Note id={noteId} tone="error">{error}</Note>
      : unknown.length ? <Note tone="hint">{unknown.join(', ')} ไม่มีในบัญชี GHS ตรวจกับ SDS อีกครั้ง</Note>
      : meant && draft === null ? <button type="button" disabled={busy} onClick={() => { void run({ sds_revision_date: meant }); }} className={`${btn.link} mt-1 min-h-7 text-[13px]`}>ใช้ {thaiDate(meant, true)}</button> : null}
  </div>;
}

function Quantity({ label, row, done, context }: Props) {
  const stored = row.quantity == null ? '' : row.quantity.toLocaleString('en-US', { maximumFractionDigits: 6 });
  const [draft, setDraft] = useState<string | null>(null);
  const [unitDraft, setUnit] = useState<string | null>(null);
  const { busy, error, setError, run } = useSave(row, context.save);
  const unit = unitDraft ?? defaultUnit(row);
  const commit = async (value: string, nextUnit: string): Promise<boolean> => {
    const clean = value.replace(/[,\s]/g, '');
    if (!clean) return false;
    const number = Number(clean);
    if (!Number.isFinite(number) || number < 0) { setError('พิมพ์เป็นตัวเลข เช่น 200 หรือ 0.5'); return false; }
    if (number === row.quantity && nextUnit === row.unit) { setDraft(null); return true; }
    const ok = await run({ quantity: number, unit: nextUnit });
    if (ok) { setDraft(null); setUnit(null); }
    return ok;
  };
  return <div>
    <div className="flex items-center gap-2">
      <input data-fill type="text" inputMode="decimal" aria-label={`${label} ของ ${row.name}`} aria-invalid={!!error} placeholder="0" autoComplete="off" value={draft ?? stored}
        onChange={e => { setDraft(e.target.value); if (error) setError(''); }} onBlur={e => { void commit(e.target.value, unit); }}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); const input = e.currentTarget; void commit(input.value, unit).then(ok => { if (ok) nextField(input); }); } }}
        className={`${box} flex-1 text-right ${error ? 'border-red-700' : ''}`} />
      <select aria-label={`หน่วยของ ${row.name}`} value={unit} onChange={e => { setUnit(e.target.value); void commit(draft ?? stored, e.target.value); }} className={`${box} shrink-0 px-1.5`}>
        {[...new Set([unit, ...UNIT_OPTIONS])].map(u => <option key={u}>{u}</option>)}
      </select>
      <State busy={busy} done={done && draft === null} />
    </div>
    {error && <Note tone="error">{error}</Note>}
  </div>;
}

function Signal({ label, row, done, context }: Props) {
  const { busy, error, run } = useSave(row, context.save);
  const problem = signalProblem(row.signal_word, row.h_codes.join(' '));
  return <div>
    <div role="group" aria-label={`${label} ของ ${row.name}`} className="flex items-center gap-2">
      {(['Danger', 'Warning', 'None'] as SignalWord[]).map(word => {
        const on = row.signal_word === word, look = SIGNAL_LOOK[word];
        return <button key={word} type="button" data-fill={word === 'Danger' ? '' : undefined} aria-pressed={on} disabled={busy} onClick={() => { if (!on) void run({ signal_word: word }); }}
          style={on ? { background: look.bg, color: look.ink, borderColor: look.ink } : undefined} className={`${btn.plain} h-[38px] flex-1 px-1.5 text-[13px]`}>{look.label}</button>;
      })}
      <State busy={busy} done={done} />
    </div>
    {error ? <Note tone="error">{error}</Note> : problem?.codes.length ? <Note tone="hint">{problem.codes.slice(0, 3).join(', ')} ต้องใช้คู่กับ {problem.kind === 'needed' ? 'ระวัง หรือ อันตราย' : 'อันตราย'}</Note> : null}
  </div>;
}

const CLASS_OPTIONS = STORAGE_CLASSES.map(c => ({ value: c.code, label: c.nameTh, keywords: `${c.code} ${c.nameEn} ${c.hint}`, tag: <ClassTag code={c.code} /> }));
function StorageClass({ label, row, done, context }: Props) {
  const { busy, error, run } = useSave(row, context.save);
  const suggested: StorageClassCode | null = row.storage_class ? null : row.suggested_class;
  return <div>
    <div className="flex items-center gap-2">
      {suggested && <button type="button" data-fill disabled={busy} onClick={() => { void run({ storage_class: suggested }); }} className={`${btn.plain} h-[38px] min-w-0 px-2.5 text-[13px]`}>ใช้ <ClassTag code={suggested} name="truncate font-normal" /></button>}
      <SearchableDropdown ariaLabel={`${label} ของ ${row.name}`} value={row.storage_class || ''} options={CLASS_OPTIONS} placeholder={suggested ? 'อื่น ๆ' : 'เลือกประเภท'} disabled={busy}
        onChange={code => { void run({ storage_class: code as StorageClassCode }); }} className={`${box} !min-h-[38px] flex-1 [&>span]:truncate`} />
      <State busy={busy} done={done} />
    </div>
    {error && <Note tone="error">{error}</Note>}
  </div>;
}
