'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronLeft, ChevronUp, X } from 'lucide-react';
import DateInput from '@/components/DateInput';
import { getJson, postJson } from '@/app/inspect/_components/ui';
import { OHSE_SKIP_LABEL } from '@/lib/ohse/constants';
import { MONTHS_SHORT, thaiDate, thaiMonth } from '@/lib/ohse/dates';
import { NO_EXPIRY_NOTE, docDetail, docName, frequencyText, resultText, roundUnit, type DocView, type MonitorRow } from '@/lib/ohse/model';
import type { OhseMonitorSkipRow, OhseSkipReason, OhseWorkspace } from '@/lib/ohse/types';
import { useOhse } from './context';
import { cx } from './bits';
import { ACCEPT, fileProblem, uploadFile } from './upload';
import { EditForm } from './edit-form';
import { Preview, fileHref, opensInBrowser } from './preview';
import { expiryState, fileText, resultClass } from './tables';
import { OVERVIEW } from './view';
import css from '../ohse.module.css';

export interface Steps { at: number; total: number; prev?: () => void; next?: () => void }

function StepButtons({ steps }: { steps: Steps }) {
  return (
    <>
      <button type="button" className={css.icon} aria-label="รายการก่อนหน้า" disabled={!steps.prev} onClick={steps.prev}><ChevronUp size={18} /></button>
      <button type="button" className={css.icon} aria-label="รายการถัดไป" disabled={!steps.next} onClick={steps.next}><ChevronDown size={18} /></button>
    </>
  );
}

/** Desktop: beside the list. Phone: over the whole screen. */
function Frame({ label, title, steps, foot, children }: { label: string; title?: ReactNode; steps?: Steps; foot?: ReactNode; children: ReactNode }) {
  const { phone, closePanel } = useOhse(), closer = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) closePanel(); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [closePanel]);
  useEffect(() => {
    if (!phone) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; closer.current?.focus();
    return () => { document.body.style.overflow = before; };
  }, [phone]);
  const where = steps && steps.at >= 0 && steps.total > 1 ? `${steps.at + 1} จาก ${steps.total}` : '';
  if (phone) return (
    <div className={css.sheet} role="region" aria-label={label}>
      <div className={css.sheetBar}><button ref={closer} type="button" className={css.icon} aria-label="กลับไปรายการ" onClick={closePanel}><ChevronLeft size={22} /></button><span className={cx(css.spacer, css.mute)}>{title || where}</span>{steps && <StepButtons steps={steps} />}</div>
      <div className={css.sheetBody}>{children}</div>
      {foot && <div className={css.sheetFoot}>{foot}</div>}
    </div>
  );
  return (
    <aside className={css.panel} aria-label={label}>
      <div className={css.panelBar}><span className={cx(css.spacer, css.mute)}>{title || where}</span>{steps && <StepButtons steps={steps} />}<button ref={closer} type="button" className={css.icon} aria-label="ปิด" onClick={closePanel}><X size={18} /></button></div>
      <div className={css.panelBody}>{children}</div>
    </aside>
  );
}

/** Licence without an expiry date: type it here while the file is in view. */
function ExpiryStrip({ doc }: { doc: DocView }) {
  const { company, reload, say, fail } = useOhse();
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (patch: { expires_on: string } | { note: string }) => {
    setBusy(true);
    try { await postJson(`/api/ohse/documents/${doc.id}`, { company_id: company, ...patch }, 'PATCH'); await reload(); say('บันทึกวันหมดอายุแล้ว'); } catch (e) { fail(e); setBusy(false); }
  };
  return (
    <div className={css.strip}>
      <strong style={{ flexBasis: '100%' }}>ยังไม่ได้ใส่วันหมดอายุ</strong>
      <span style={{ width: 160 }}><DateInput value={date} onChange={setDate} ariaLabel="วันหมดอายุ" disabled={busy} /></span>
      {date ? <button type="button" className={cx(css.btn, css.primary)} disabled={busy} onClick={() => void save({ expires_on: date })}>บันทึก</button>
        : <button type="button" className={css.btn} disabled={busy} onClick={() => void save({ note: [doc.row.note, NO_EXPIRY_NOTE].filter(Boolean).join(' · ') })}>ไม่มีวันหมดอายุ</button>}
    </div>
  );
}

function useAttach(doc: DocView) {
  const { company, reload, say, fail } = useOhse();
  const [busy, setBusy] = useState(false);
  const attach = async (file: File | undefined) => {
    if (!file) return;
    const problem = fileProblem(file);
    if (problem) { fail(new Error(problem)); return; }
    setBusy(true);
    try { await postJson(`/api/ohse/documents/${doc.id}`, { company_id: company, ...await uploadFile(company, file) }, 'PATCH'); await reload(); say('แนบไฟล์แล้ว'); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return { busy, attach };
}

export function DocPanel({ doc, steps }: { doc: DocView; steps: Steps }) {
  const { company, model, phone, openDialog, openDoc, copyLink, go } = useOhse(), { busy, attach } = useAttach(doc), file = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const measured = doc.section.kind === 'monitoring', licence = doc.section.kind === 'licenses', old = doc.row.status === 'superseded';
  const row = measured ? model.rows.find(r => r.item === model.itemOfDoc.get(doc.id)) : undefined, period = doc.date.slice(0, 7);
  const missing = row && doc.date ? row.due.filter(d => d.startsWith(period)).length : 0;
  const before = model.old.filter(d => d.row.superseded_by === doc.id), newer = old ? model.docs.find(d => d.id === doc.row.superseded_by) : undefined;
  const visible = doc.row.employee_visible ?? doc.section.employee_visible;

  const facts: [string, ReactNode][] = [['หมวด', `${doc.section.code} ${doc.section.name}`]];
  const from = doc.dateFrom === 'note' ? ' (จากหมายเหตุ)' : doc.dateFrom === 'file' ? ' (จากชื่อไฟล์)' : '';
  if (measured) {
    facts.push(['วันที่ตรวจ', doc.date ? `${thaiDate(doc.date)}${from}` : <span key="d" className={css.amber}>ยังไม่ได้ใส่</span>], ['ผล', <span key="r" className={cx(resultClass(doc), doc.result && css.strong)}>{resultText(doc) || 'ไม่ได้ระบุ'}</span>]);
  } else {
    if (doc.revision) facts.push(['Rev.', `${doc.revision}${doc.revisionFromFile ? ' (จากชื่อไฟล์)' : ''}`]);
    if (doc.date) facts.push([licence ? 'วันที่ออก' : 'วันที่มีผล', thaiDate(doc.date)]);
    if (licence) { const s = expiryState(doc, model.today); facts.push(['หมดอายุ', <span key="e" className={cx(s.tone !== css.mute && s.tone, s.warn && css.strong)}>{s.date}{doc.expires ? ` ${s.left}` : ''}</span>]); }
  }
  if (doc.row.signed_by) facts.push(['ลงนามโดย', doc.row.signed_by]);
  if (doc.row.agency) facts.push(['หน่วยงาน', doc.row.agency]);
  if (doc.remark) facts.push(['หมายเหตุ', doc.remark]);
  if (doc.hasFile && doc.row.link_url) facts.push(['ลิงก์', <a key="l" className={css.link} href={doc.row.link_url} target="_blank" rel="noopener noreferrer">{doc.row.link_url}</a>]);
  facts.push(['ไฟล์', <span key="f" className={doc.hasFile || doc.row.link_url ? undefined : css.amber}>{fileText(doc)}</span>], ['ใครเห็น', visible ? 'พนักงานและทีม SHE' : 'เฉพาะทีม SHE']);
  if (before.length) facts.push(['ฉบับก่อนหน้า', before.map(d => <button key={d.id} type="button" className={css.link} style={{ display: 'block' }} onClick={() => openDoc(d)}>{[d.revision && `Rev. ${d.revision}`, d.date && thaiDate(d.date)].filter(Boolean).join(' ') || d.row.file_name || d.name}</button>)]);
  if (old) facts.push(['สถานะ', <span key="s">ฉบับเก่า{newer && <> · <button type="button" className={css.link} onClick={() => openDoc(newer)}>เปิดฉบับปัจจุบัน</button></>}</span>]);

  const main = doc.hasFile ? opensInBrowser(doc) ? <a className={cx(css.btn, css.primary)} href={fileHref(company, doc)} target="_blank" rel="noopener">เปิดเต็มจอ</a> : <a className={cx(css.btn, css.primary)} href={fileHref(company, doc, true)}>ดาวน์โหลด</a>
    : doc.row.link_url ? <a className={cx(css.btn, css.primary)} href={doc.row.link_url} target="_blank" rel="noopener noreferrer">เปิดลิงก์</a>
      : <button type="button" className={cx(css.btn, css.primary)} disabled={busy} onClick={() => file.current?.click()}>{busy ? 'กำลังแนบ…' : 'แนบไฟล์'}</button>;
  const share = <button type="button" className={css.btn} onClick={() => copyLink(doc)}>{phone ? 'ส่งลิงก์' : 'คัดลอกลิงก์'}</button>;
  const manage = (
    <>
      {!old && (doc.hasFile || doc.row.link_url) && <button type="button" className={css.btn} onClick={() => openDialog({ kind: 'add', start: { replaces: doc } })}>{measured ? 'เปลี่ยนไฟล์' : licence ? 'ต่ออายุ' : 'ออก Rev. ใหม่'}</button>}
      <button type="button" className={css.btn} onClick={() => setEditing(true)}>แก้ไข</button>
    </>
  );
  const detail = docDetail(model, doc);
  return (
    <Frame label="เอกสารที่เปิดอยู่" steps={steps} foot={<>{main}{share}</>}>
      <div className={css.panelHead}>
        <div><span className={css.mute}>{doc.number || (measured ? thaiDate(doc.date) : '')}</span><h2>{docName(model, doc)}</h2>{detail && <span className={css.mute} style={{ overflowWrap: 'anywhere' }}>{detail}</span>}</div>
        {!phone && !editing && <div className={css.actions}>{main}{share}{manage}</div>}
      </div>
      {editing && <EditForm doc={doc} onDone={() => setEditing(false)} />}
      <input ref={file} type="file" hidden accept={ACCEPT} onChange={e => { void attach(e.target.files?.[0]); e.target.value = ''; }} />
      {licence && !old && !editing && !doc.expires && !doc.noExpiry && <ExpiryStrip key={doc.id} doc={doc} />}
      {missing > 0 && row && !editing && <div className={css.strip}><strong>เดือนนี้ยังไม่มีผลอีก {missing} {roundUnit(row.item.frequency)}</strong><button type="button" className={cx(css.btn, css.slim)} onClick={() => go({ item: row.item.key, month: Number(period.slice(5)), year: Number(period.slice(0, 4)), mode: '', doc: '', round: true }, { replace: true })}>จัดการ</button></div>}
      <div className={css.preview}><Preview doc={doc} company={company} phone={phone} /></div>
      {!editing && <div className={css.facts}>{facts.flatMap(([k, v]) => [<span key={k}>{k}</span>, <span key={`${k}=`}>{v}</span>])}</div>}
      {phone && !editing && <div className={css.actions} style={{ padding: '0 16px 20px' }}>{manage}</div>}
    </Frame>
  );
}

/** One planned round: add its result, or record that it was not measured. */
export function RoundPanel({ row, year, month, onChange }: { row: MonitorRow; year: number; month: number; onChange: (apply: (w: OhseWorkspace) => OhseWorkspace) => void }) {
  const { company, model, openDialog, openDoc, say, fail } = useOhse(), { item } = row, plan = item.plan;
  const period = `${year}-${String(month).padStart(2, '0')}`, skip = row.skips.find(s => s.period === period);
  const [other, setOther] = useState<string | null>(null);
  const due = row.due.filter(d => d.startsWith(period)), status = model.rows.find(r => r.item.key === item.key) || row, latest = status.failed[0] || status.docs[0];
  const planFile = model.docs.find(d => d.id === plan?.source_document_id), name = `${item.title} ${MONTHS_SHORT[month - 1]}`;

  const drop = (w: OhseWorkspace) => ({ ...w, skips: w.skips.filter(s => !(s.plan_id === plan?.id && s.period === period)) });
  const remove = async (was: OhseMonitorSkipRow) => {
    onChange(drop);
    try { await getJson(`/api/ohse/monitor/skips?company=${company}&plan_id=${was.plan_id}&period=${period}`, { method: 'DELETE' }); } catch (e) { onChange(w => ({ ...drop(w), skips: [...drop(w).skips, was] })); fail(e); }
  };
  const record = async (reason: OhseSkipReason, note: string | null) => {
    if (!plan) return;
    const draft: OhseMonitorSkipRow = { id: `draft-${period}`, company_id: company, plan_id: plan.id, period, reason, note, created_by: null, created_at: '' };
    onChange(w => ({ ...drop(w), skips: [...drop(w).skips, draft] })); setOther(null);
    try {
      const { data } = await postJson<{ data: OhseMonitorSkipRow }>('/api/ohse/monitor/skips', { company_id: company, plan_id: plan.id, period, reason, note });
      onChange(w => ({ ...drop(w), skips: [...drop(w).skips, data] }));
      say(`${name} บันทึกว่าไม่ตรวจแล้ว`, () => void remove(data));
    } catch (e) { onChange(drop); fail(e); }
  };
  const state = skip ? `บันทึกว่ารอบนี้ไม่ตรวจ: ${skip.reason === 'other' ? skip.note : OHSE_SKIP_LABEL[skip.reason]}` : due.length ? `ยังไม่มีผลในระบบ${item.frequency === 'weekly' ? ` ${due.length} สัปดาห์` : ''}` : row.planned.some(d => d.startsWith(period)) ? 'ตามแผน ยังไม่ครบกำหนด' : 'ไม่มีรอบที่ต้องตรวจ';
  return (
    <Frame label="รอบตรวจที่เลือก" title="รอบตรวจตามแผน">
      <div className={css.panelHead}><div><h2>{item.title}</h2><span style={{ fontSize: 15 }}>{thaiMonth(period)}</span><br /><span className={cx(css.strong, due.length ? css.amber : css.mute)}>{state}</span></div></div>
      <div className={css.facts} style={{ paddingTop: 0 }}>
        <span>รอบตามแผน</span><span>{frequencyText(item.frequency, item.months)}</span>
        {due.length > 0 && item.frequency === 'weekly' && <><span>สัปดาห์ที่ขาด</span><span>{due.map(d => thaiDate(d, true)).join(', ')}</span></>}
        <span>ผลล่าสุด</span><span>{status.last ? `${thaiDate(status.last)} ${latest ? resultText(latest) : ''}` : 'ยังไม่มีในระบบ'}</span>
        {skip?.created_by && <><span>บันทึกโดย</span><span>{skip.created_by}</span></>}
      </div>
      <div className={css.actions} style={{ padding: '0 16px 16px' }}>
        <button type="button" className={cx(css.btn, css.primary)} onClick={() => openDialog({ kind: 'add', start: { section: item.section } })}>เพิ่มไฟล์ผล</button>
        {latest && <button type="button" className={css.btn} onClick={() => openDoc(latest, { mode: '', item: item.key, year: Number(latest.date.slice(0, 4)), month: Number(latest.date.slice(5, 7)) })}>เปิดผลล่าสุด</button>}
        {planFile && <button type="button" className={css.btn} onClick={() => openDoc(planFile, { ...OVERVIEW, section: planFile.section.code, mode: 'plan' })}>เปิดแผนปี {year + 543}</button>}
      </div>
      {plan && !skip && (
        <div className={css.why}>
          <strong className={css.strong}>รอบนี้ไม่ได้ตรวจ</strong><span className={cx(css.mute, css.small)}>เลือกเหตุผล แล้วรอบนี้จะไม่นับว่าขาด</span>
          <div className={css.actions}>{(Object.keys(OHSE_SKIP_LABEL) as OhseSkipReason[]).map(r => <button key={r} type="button" className={css.btn} aria-expanded={r === 'other' ? other !== null : undefined} onClick={() => (r === 'other' ? setOther(o => (o === null ? '' : null)) : void record(r, null))}>{OHSE_SKIP_LABEL[r]}</button>)}</div>
          {other !== null && (
            <form className={css.actions} onSubmit={e => { e.preventDefault(); if (other.trim()) void record('other', other.trim()); }}>
              <input className={css.field} style={{ flex: '1 1 200px', width: 'auto' }} autoFocus maxLength={300} value={other} onChange={e => setOther(e.target.value)} aria-label="เหตุผลที่ไม่ได้ตรวจ" placeholder="ใส่เหตุผล" />
              <button type="submit" className={cx(css.btn, css.primary)} disabled={!other.trim()}>บันทึก</button>
            </form>
          )}
        </div>
      )}
      {skip && <div className={css.why}><div><button type="button" className={css.btn} onClick={() => void remove(skip)}>กลับเป็นรอบที่ต้องตรวจ</button></div></div>}
    </Frame>
  );
}
