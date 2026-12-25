'use client';

import { useMemo, useRef, useState, type DragEvent } from 'react';
import { X } from 'lucide-react';
import DateInput from '@/components/DateInput';
import SearchableDropdown from '@/components/ui/SearchableDropdown';
import { postJson } from '@/app/inspect/_components/ui';
import { thaiDate } from '@/lib/ohse/dates';
import { guessSection, readFileName, replaceChoices, type FiledName } from '@/lib/ohse/file-name';
import { NO_EXPIRY_NOTE, type DocView, type OhseModel, type SectionNode } from '@/lib/ohse/model';
import type { OhseDocumentRow } from '@/lib/ohse/types';
import { useOhse, type AddStart } from './context';
import { Dialog, cx } from './bits';
import { sectionOptions, takesDocuments } from './edit-form';
import { ACCEPT, fileProblem, uploadFile, type UploadedFile } from './upload';
import css from '../ohse.module.css';

interface Item {
  id: number; file: File; problem: string;
  sectionId: string; number: string; title: string; revision: string; date: string;
  result: '' | 'pass' | 'not_pass'; expires: string; noExpiry: boolean;
  /** Document this file replaces; '' = a new one */
  replaces: string; choices: string[];
  naming: boolean; uploaded: UploadedFile | null; failed: boolean;
}

const MAX = 50;
let nextId = 1;
const baseName = (name: string) => name.normalize('NFC').replace(/\.[A-Za-z0-9]{2,5}$/, '');
const titleOf = (d: DocView) => (d.english && d.english !== d.name ? `${d.name} (${d.english})` : d.name);

/** Section, and what follows from it: which documents this file could replace and the name it gets. */
function place(m: OhseModel, item: Item, sectionId: string): Item {
  const section = m.byId.get(sectionId), kind = section?.kind || '';
  const { choices, best } = section ? replaceChoices(item.file.name, kind, m.docs.filter(d => d.section.id === sectionId).map(d => ({ id: d.id, number: d.number, fileName: d.row.file_name || d.row.title }))) : { choices: [], best: '' };
  return replacing(m, { ...item, sectionId, choices }, best);
}
function replacing(m: OhseModel, item: Item, id: string): Item {
  const old = id ? m.docs.find(d => d.id === id) : undefined, read = readFileName(item.file.name), kind = m.byId.get(item.sectionId)?.kind;
  if (kind === 'monitoring') return { ...item, replaces: id, number: '', title: baseName(item.file.name), date: read.date || (old?.date.length === 10 ? old.date : ''), result: old ? old.result : item.result };
  return { ...item, replaces: id, number: old?.number || (kind === 'licenses' ? '' : read.number), title: old ? titleOf(old) : read.title };
}
function newItem(m: OhseModel, file: File, start: AddStart, filed: FiledName[], fallback: SectionNode | null): Item {
  const read = readFileName(file.name);
  const item: Item = { id: nextId++, file, problem: fileProblem(file), sectionId: '', number: read.number, title: read.title, revision: read.revision, date: read.date, result: '', expires: '', noExpiry: false, replaces: '', choices: [], naming: false, uploaded: null, failed: false };
  if (start.replaces) return replacing(m, { ...item, sectionId: start.replaces.section.id, choices: [start.replaces.id] }, start.replaces.id);
  return place(m, item, start.section && takesDocuments(start.section) ? start.section.id : guessSection(file.name, filed) || (fallback && takesDocuments(fallback) && !fallback.children.length ? fallback.id : ''));
}

export function AddDialog({ start, here }: { start: AddStart; here: SectionNode | null }) {
  const { company, model, phone, closeDialog, reload, say, fail } = useOhse();
  const filed = useMemo(() => model.docs.map(d => ({ sectionId: d.section.id, number: d.number, fileName: d.row.file_name || d.row.title })), [model]);
  const options = useMemo(() => sectionOptions(model), [model]), byId = useMemo(() => new Map(model.docs.map(d => [d.id, d])), [model]);
  const [items, setItems] = useState<Item[]>(() => (start.files || []).slice(0, MAX).map(f => newItem(model, f, start, filed, here)));
  const [sent, setSent] = useState<number | null>(null), [over, setOver] = useState(false), picker = useRef<HTMLInputElement>(null);
  const single = !!start.replaces, busy = sent !== null;

  const take = (files: File[]) => {
    if (!files.length || busy) return;
    if (!single && items.length + files.length > MAX) fail(new Error(`เพิ่มได้ครั้งละไม่เกิน ${MAX} ไฟล์`));
    const added = (single ? files.slice(0, 1) : files.slice(0, MAX - items.length)).map(f => newItem(model, f, start, filed, here));
    setItems(old => (single ? added : [...old, ...added]));
  };
  const change = (id: number, apply: Partial<Item> | ((i: Item) => Item)) => setItems(old => old.map(i => (i.id === id ? typeof apply === 'function' ? apply(i) : { ...i, ...apply } : i)));
  const kindOf = (i: Item) => model.byId.get(i.sectionId)?.kind || '';
  const lacks = (i: Item) => { const k = kindOf(i); return { section: !i.sectionId, date: k === 'monitoring' && !i.date, result: k === 'monitoring' && !i.result, expires: k === 'licenses' && !i.expires && !i.noExpiry, title: !i.title.trim() }; };
  const count = (key: keyof ReturnType<typeof lacks>) => items.filter(i => !i.problem && lacks(i)[key]).length, bad = items.filter(i => i.problem).length;
  const twice = new Set(items.map(i => i.replaces).filter((id, k, all) => id && all.indexOf(id) !== k));
  const need = [count('section') && `หมวด ${count('section')} ไฟล์`, count('title') && `ชื่อ ${count('title')} ไฟล์`, count('date') && `วันที่ตรวจ ${count('date')} ไฟล์`, count('result') && `ผลตรวจ ${count('result')} ไฟล์`, count('expires') && `วันหมดอายุ ${count('expires')} ใบ`].filter(Boolean);
  const undated = items.filter(i => kindOf(i) === 'documents' && !i.date).length;
  const status = bad ? `มี ${bad} ไฟล์ที่ใช้ไม่ได้ เอาออกก่อนบันทึก` : twice.size ? 'มี 2 ไฟล์ที่เลือกแทนฉบับเดียวกัน' : need.length ? `ยังขาด ${need.join(', ')}` : '';

  const save = async () => {
    setSent(0);
    let done = items.filter(i => i.uploaded).length;
    setSent(done);
    const queue = items.filter(i => !i.uploaded), uploaded = new Map(items.filter(i => i.uploaded).map(i => [i.id, i.uploaded!])), problems: unknown[] = [];
    await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => {
      for (let i = queue.shift(); i; i = queue.shift()) {
        const { id, file } = i;
        try { const u = await uploadFile(company, file); uploaded.set(id, u); change(id, { uploaded: u, failed: false }); setSent(++done); } catch (e) { problems.push(e); change(id, { failed: true }); }
      }
    }));
    if (problems.length) { fail(problems.length > 1 ? new Error(`อัปโหลดไม่สำเร็จ ${problems.length} ไฟล์ กดบันทึกอีกครั้งเพื่อลองใหม่`) : problems[0]); setSent(null); return; }
    try {
      const { data } = await postJson<{ data: OhseDocumentRow[] }>('/api/ohse/documents/batch', {
        company_id: company, items: items.map(i => {
          const kind = kindOf(i), old = byId.get(i.replaces);
          return {
            section_id: i.sectionId, doc_no: i.number.trim() || null, title: i.title.trim(), revision: kind === 'documents' ? i.revision.trim() || null : null, doc_date: i.date || null,
            result: kind === 'monitoring' ? i.result : null, expires_on: kind === 'licenses' && !i.noExpiry ? i.expires : null, note: kind === 'licenses' && i.noExpiry ? NO_EXPIRY_NOTE : null,
            agency: old?.row.agency || null, employee_visible: old?.row.employee_visible ?? null, ...uploaded.get(i.id)!, ...(i.replaces ? { replaces_id: i.replaces } : {}),
          };
        }),
      });
      await reload(); closeDialog();
      const ids = data.map(d => d.id);
      say(`บันทึก ${ids.length} ไฟล์แล้ว`, () => void (async () => {
        try { await postJson('/api/ohse/documents/undo', { company_id: company, ids }); await reload(); say('เลิกทำแล้ว'); } catch (e) { fail(e); }
      })());
    } catch (e) { fail(e); setSent(null); }
  };
  const drop = (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); setOver(false); take([...e.dataTransfer.files]); };

  const label = (id: string) => { const d = byId.get(id); return d ? `แทน ${[d.number, d.revision && `Rev. ${d.revision}`, d.expires ? `หมดอายุ ${thaiDate(d.expires, true)}` : d.date && thaiDate(d.date, true)].filter(Boolean).join(' ')} ${d.name}`.replace(/\s+/g, ' ').slice(0, 90) : 'แทนฉบับเดิม'; };
  const title = start.replaces ? `${start.replaces.section.kind === 'monitoring' ? 'เปลี่ยนไฟล์' : start.replaces.section.kind === 'licenses' ? 'ต่ออายุ' : 'ออก Rev. ใหม่'} ${start.replaces.number || start.replaces.name}` : 'เพิ่มเอกสาร';
  return (
    <Dialog title={title} onClose={() => { if (!busy) closeDialog(); }} footer={items.length > 0 && (
      <>
        <span className={status ? css.amber : css.green}>{busy ? `กำลังอัปโหลด ${Math.min(sent + 1, items.length)} จาก ${items.length}` : status || `ครบแล้ว พร้อมบันทึก${undated ? ` · ไม่ได้ใส่วันที่ ${undated} ไฟล์` : ''}`}</span>
        <button type="button" className={css.btn} disabled={busy} onClick={closeDialog}>ยกเลิก</button>
        <button type="button" className={cx(css.btn, css.primary)} disabled={busy || !!status} onClick={() => void save()}>{busy ? 'กำลังบันทึก…' : `บันทึก ${items.length} ไฟล์`}</button>
      </>
    )}>
      <label className={cx(css.drop, !items.length && css.dropBig)} data-over={over} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
        <input ref={picker} type="file" multiple={!single} accept={ACCEPT} disabled={busy} className={css.srOnly} onChange={e => { take([...(e.target.files || [])]); e.target.value = ''; }} />
        <strong>{single ? phone ? 'เลือกไฟล์ใหม่' : 'วางไฟล์ใหม่ที่นี่ หรือกดเพื่อเลือก' : phone ? 'เลือกไฟล์' : 'วางไฟล์ที่นี่ หรือกดเพื่อเลือก'}</strong>
        <span className={css.mute}>{single ? 'ฉบับเดิมเก็บไว้ในฉบับเก่า' : 'เลือกได้หลายไฟล์พร้อมกัน หมวด เลขที่ Rev. และวันที่ อ่านจากชื่อไฟล์ให้'}</span>
      </label>
      {items.length > 0 && (
        <div className={css.files}>
          <div className={cx(css.fileRow, css.fileHead)}><span>ไฟล์</span><span>หมวด</span><span>Rev.</span><span>วันที่</span><span>ผล / วันหมดอายุ</span><span /></div>
          {items.map(i => {
            const kind = kindOf(i), miss = lacks(i), known = byId.get(i.replaces);
            return (
              <div key={i.id} className={css.fileRow}>
                <div className={css.wide} style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                  <span className={css.strong} style={{ overflowWrap: 'anywhere' }}>{i.file.name}</span>
                  {i.problem ? <span className={cx(css.red, css.small)}>{i.problem}</span> : (
                    <>
                      {i.failed && <span className={cx(css.red, css.small)}>อัปโหลดไม่สำเร็จ</span>}
                      {(i.choices.length > 0 && !single) && (
                        <select className={css.field} style={{ minHeight: 34, fontSize: phone ? 16 : 13 }} aria-label={`${i.file.name} เป็นเอกสารใหม่หรือแทนฉบับเดิม`} disabled={busy} value={i.replaces} onChange={e => change(i.id, x => replacing(model, x, e.target.value))}>
                          <option value="">เอกสารใหม่</option>{i.choices.map(id => <option key={id} value={id}>{label(id)}</option>)}
                        </select>
                      )}
                      {twice.has(i.replaces) && <span className={cx(css.red, css.small)}>แทนฉบับเดียวกับอีกไฟล์</span>}
                      <span className={cx(css.mute, css.small)}>{known ? 'ฉบับเดิมเก็บไว้ในฉบับเก่า' : i.choices.length ? '' : 'เอกสารใหม่'}{(known || !i.choices.length) && ' · '}{[i.number, i.title].filter(Boolean).join(' ')} <button type="button" className={css.link} disabled={busy} onClick={() => change(i.id, { naming: !i.naming })}>{i.naming ? 'เสร็จ' : 'แก้ชื่อ'}</button></span>
                      {(i.naming || miss.title) && <span style={{ display: 'grid', gridTemplateColumns: kind === 'monitoring' ? '1fr' : '130px 1fr', gap: 6 }}>
                        {kind !== 'monitoring' && <input className={css.field} aria-label="เลขที่" placeholder="เลขที่" value={i.number} onChange={e => change(i.id, { number: e.target.value })} />}
                        <input className={cx(css.field, miss.title && css.need)} aria-label="ชื่อเอกสาร" placeholder="ชื่อเอกสาร" value={i.title} onChange={e => change(i.id, { title: e.target.value, naming: true })} />
                      </span>}
                    </>
                  )}
                </div>
                <div className={css.wide}>{single ? <span>{start.replaces!.section.code} {start.replaces!.section.name}</span> : <SearchableDropdown value={i.sectionId} options={options} invalid={miss.section} disabled={busy || !!i.problem} ariaLabel="หมวด" placeholder="เลือกหมวด" onChange={v => change(i.id, x => place(model, x, v))} />}</div>
                {(kind === 'documents' || !kind || !phone) && <div>{kind === 'documents' || !kind ? <input className={css.field} aria-label="Rev." placeholder={phone ? 'Rev.' : ''} value={i.revision} disabled={busy} maxLength={40} onChange={e => change(i.id, { revision: e.target.value })} /> : <span className={css.mute}>–</span>}</div>}
                <div className={kind === 'monitoring' || kind === 'licenses' ? css.wide : undefined} style={miss.date ? { borderRadius: 9, boxShadow: '0 0 0 1px #B25E00' } : undefined}>{phone && kind === 'licenses' && <span className={cx(css.mute, css.small)}>วันที่ออก</span>}<DateInput value={i.date} disabled={busy} ariaLabel={kind === 'licenses' ? 'วันที่ออก' : 'วันที่'} onChange={v => change(i.id, { date: v })} /></div>
                <div className={css.wide}>
                  {kind === 'monitoring' && <div className={css.pair} role="group" aria-label="ผลตรวจ">
                    <button type="button" className={cx(css.yes, miss.result && css.need)} aria-pressed={i.result === 'pass'} disabled={busy} onClick={() => change(i.id, { result: i.result === 'pass' ? '' : 'pass' })}>ผ่าน</button>
                    <button type="button" className={cx(css.no, miss.result && css.need)} aria-pressed={i.result === 'not_pass'} disabled={busy} onClick={() => change(i.id, { result: i.result === 'not_pass' ? '' : 'not_pass' })}>ไม่ผ่าน</button>
                  </div>}
                  {kind === 'licenses' && <>
                    {phone && <span className={cx(css.mute, css.small)}>วันหมดอายุ</span>}
                    <div style={miss.expires ? { borderRadius: 9, boxShadow: '0 0 0 1px #B25E00' } : undefined}><DateInput value={i.expires} disabled={busy || i.noExpiry} ariaLabel="วันหมดอายุ" onChange={v => change(i.id, { expires: v })} /></div>
                    <label className={css.small} style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}><input type="checkbox" checked={i.noExpiry} disabled={busy} onChange={e => change(i.id, { noExpiry: e.target.checked, expires: '' })} />ไม่มีวันหมดอายุ</label>
                  </>}
                </div>
                <div className={css.fileOut}><button type="button" className={css.icon} aria-label={`เอา ${i.file.name} ออก`} disabled={busy} onClick={() => setItems(old => old.filter(x => x.id !== i.id))}><X size={16} /></button></div>
              </div>
            );
          })}
        </div>
      )}
    </Dialog>
  );
}
