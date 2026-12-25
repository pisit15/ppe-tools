'use client';

import { useMemo, useState, type FormEvent } from 'react';
import DateInput from '@/components/DateInput';
import SearchableDropdown from '@/components/ui/SearchableDropdown';
import { ConfirmButton, getJson, postJson } from '@/app/inspect/_components/ui';
import { thaiDate } from '@/lib/ohse/dates';
import { NO_EXPIRY_NOTE, type DocView, type OhseModel, type SectionNode } from '@/lib/ohse/model';
import { useOhse } from './context';
import { cx } from './bits';
import css from '../ohse.module.css';

export const takesDocuments = (s: SectionNode) => s.kind !== 'folder' && s.kind !== 'link';
export const sectionOptions = (m: OhseModel) => m.sections.filter(takesDocuments).map(s => ({ value: s.id, label: `${s.code} ${s.name}`, hint: s.english }));

const NO_EXPIRY_PART = /^ไม่มีวัน(สิ้นอายุ|หมดอายุ)$/;
const partsOf = (note: string) => note.split(' · ').map(x => x.trim()).filter(Boolean);

/** Edits the register row while its file stays in view below. */
export function EditForm({ doc, onDone }: { doc: DocView; onDone: () => void }) {
  const { company, model, reload, say, fail, closePanel } = useOhse(), { row } = doc;
  const measuredRow = doc.section.kind === 'monitoring';
  const [f, setF] = useState(() => ({
    section_id: row.section_id, doc_no: row.doc_no || '', title: row.title, revision: doc.revision, doc_date: doc.date.length === 10 ? doc.date : '',
    signed_by: row.signed_by || '', agency: row.agency || '', expires_on: row.expires_on || '', no_expiry: partsOf(row.note || '').some(x => NO_EXPIRY_PART.test(x)), result: doc.result,
    // the date an imported result carries in its note moves to the date field on saving
    note: partsOf(row.note || '').filter(x => !NO_EXPIRY_PART.test(x) && !(measuredRow && /^Date: \d{2}\/\d{2}\/\d{4}$/.test(x))).join(' · '),
    link_url: row.link_url || '', employee_visible: row.employee_visible,
  }));
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF(old => ({ ...old, ...patch }));
  const section = model.byId.get(f.section_id) || doc.section, kind = section.kind, options = useMemo(() => sectionOptions(model), [model]);
  const read = [doc.dateFrom === 'note' || doc.dateFrom === 'file' ? (doc.date.length === 10 ? 'วันที่' : '') : '', doc.revisionFromFile ? 'Rev.' : ''].filter(Boolean).join(' และ ');

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!f.title.trim()) return;
    setBusy(true);
    try {
      const { no_expiry, ...fields } = f;
      await postJson(`/api/ohse/documents/${doc.id}`, {
        company_id: company, ...fields, doc_date: f.doc_date || null, result: kind === 'monitoring' ? f.result || null : null,
        expires_on: kind === 'licenses' && !no_expiry ? f.expires_on || null : null, link_url: f.link_url.trim() || null,
        note: [kind === 'licenses' && no_expiry ? NO_EXPIRY_NOTE : '', f.note.trim()].filter(Boolean).join(' · ') || null,
      }, 'PATCH');
      await reload(); onDone(); say('บันทึกแล้ว');
    } catch (error) { fail(error); setBusy(false); }
  };
  const remove = async () => {
    setBusy(true);
    const before = model.old.some(d => d.row.superseded_by === doc.id);
    try { await getJson(`/api/ohse/documents/${doc.id}?company=${company}`, { method: 'DELETE' }); closePanel(); await reload(); say(before ? 'ลบแล้ว ฉบับก่อนหน้ากลับมาเป็นฉบับปัจจุบัน' : 'ลบแล้ว'); } catch (error) { fail(error); setBusy(false); }
  };

  const text = (key: 'doc_no' | 'title' | 'revision' | 'signed_by' | 'agency' | 'link_url', label: string, wide = false, placeholder = '') => (
    <label className={css.label} style={wide ? { gridColumn: '1 / -1' } : undefined}><span>{label}</span><input className={css.field} value={f[key]} placeholder={placeholder} onChange={e => set({ [key]: e.target.value })} /></label>
  );
  const date = (key: 'doc_date' | 'expires_on', label: string) => (
    <div className={css.label}><span>{label}{f[key] && <button type="button" className={cx(css.link, css.small)} style={{ marginLeft: 8, fontWeight: 400 }} onClick={() => set({ [key]: '' })}>ล้าง</button>}</span>
      <DateInput value={f[key]} onChange={v => set({ [key]: v })} ariaLabel={label} disabled={key === 'expires_on' && f.no_expiry} /></div>
  );
  return (
    <form onSubmit={save} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 12, padding: '0 16px 16px' }}>
      {read && <p className={css.small} style={{ gridColumn: '1 / -1', margin: 0, color: '#8F4B00' }}>{read} อ่านจาก{doc.dateFrom === 'note' ? 'หมายเหตุเดิม' : 'ชื่อไฟล์'} ยังไม่ได้อยู่ในทะเบียน กดบันทึกแล้วจะเก็บไว้</p>}
      {doc.date.length === 7 && <p className={css.small} style={{ gridColumn: '1 / -1', margin: 0, color: '#8F4B00' }}>ชื่อไฟล์บอกแค่เดือน {thaiDate(doc.date)}</p>}
      <div className={css.label} style={{ gridColumn: '1 / -1' }}><span>หมวด</span><SearchableDropdown value={f.section_id} options={options} onChange={v => set({ section_id: v })} ariaLabel="หมวด" /></div>
      {text('title', kind === 'monitoring' ? 'ชื่อไฟล์ผลตรวจ' : kind === 'licenses' ? 'ชื่อใบอนุญาต' : 'ชื่อเอกสาร', true)}
      {kind !== 'monitoring' && text('doc_no', kind === 'licenses' ? 'เลขที่ใบอนุญาต' : 'เลขที่เอกสาร', false, kind === 'licenses' ? '' : 'เช่น ALP-HSE-001')}
      {kind === 'documents' && text('revision', 'Rev.', false, 'เช่น C')}
      {date('doc_date', kind === 'monitoring' ? 'วันที่ตรวจ' : kind === 'licenses' ? 'วันที่ออก' : 'วันที่มีผล')}
      {kind === 'monitoring' && <div className={css.label}><span>ผล</span><div className={css.pair}>
        <button type="button" className={css.yes} aria-pressed={f.result === 'pass'} onClick={() => set({ result: f.result === 'pass' ? '' : 'pass' })}>ผ่าน</button>
        <button type="button" className={css.no} aria-pressed={f.result === 'not_pass'} onClick={() => set({ result: f.result === 'not_pass' ? '' : 'not_pass' })}>ไม่ผ่าน</button>
      </div></div>}
      {kind === 'licenses' && date('expires_on', 'วันหมดอายุ')}
      {kind === 'licenses' && <label style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 20 }}><input type="checkbox" checked={f.no_expiry} onChange={e => set({ no_expiry: e.target.checked })} />ไม่มีวันหมดอายุ</label>}
      {kind === 'licenses' && text('agency', 'หน่วยงานที่ออก', true, 'เช่น กรมโรงงานอุตสาหกรรม')}
      {kind === 'documents' && text('signed_by', 'ผู้ลงนาม')}
      {text('link_url', 'ลิงก์ (ถ้าไม่มีไฟล์)', true, 'https://')}
      <label className={css.label} style={{ gridColumn: '1 / -1' }}><span>หมายเหตุ</span><textarea className={css.field} rows={2} value={f.note} onChange={e => set({ note: e.target.value })} /></label>
      <div className={css.label} style={{ gridColumn: '1 / -1' }}><span>พนักงานเห็นรายการนี้ใน LINE</span><div className={css.chips}>
        {([[null, `ตามหมวด (${section.employee_visible ? 'เห็น' : 'ไม่เห็น'})`], [true, 'เห็น'], [false, 'ซ่อน']] as const).map(([v, t]) => <button key={t} type="button" className={css.chip} aria-pressed={f.employee_visible === v} onClick={() => set({ employee_visible: v })}>{t}</button>)}
      </div></div>
      <div className={css.actions} style={{ gridColumn: '1 / -1' }}>
        <button type="submit" className={cx(css.btn, css.primary)} disabled={busy || !f.title.trim()}>{busy ? 'กำลังบันทึก…' : 'บันทึก'}</button>
        <button type="button" className={css.btn} disabled={busy} onClick={onDone}>ยกเลิก</button>
        <div className={css.spacer} />
        <ConfirmButton label="ลบ" confirmLabel="ยืนยันลบไฟล์ถาวร" danger disabled={busy} className={css.btn} onConfirm={() => void remove()} />
      </div>
    </form>
  );
}
