'use client';

import { useMemo, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { monthRanges, thaiDate, thaiMonth } from '@/lib/ohse/dates';
import { docName, frequencyText, isInside, resultText, type DocView, type SectionNode } from '@/lib/ohse/model';
import type { OhseWorkspace } from '@/lib/ohse/types';
import { useOhse } from './context';
import { Popover, cx } from './bits';
import { PhoneHeader } from './header';
import { MonitorStrips } from './monitoring';
import { DocPanel, RoundPanel, type Steps } from './panel';
import { SectionEmpty, searchNote, useYearFlags } from './section';
import { Empty, Marked, expiryState, fileKind } from './tables';
import { useListing, type Place } from './use-place';
import { OVERVIEW } from './view';
import css from '../ohse.module.css';

/** One line of a phone list. */
function Row({ d, named, words }: { d: DocView; /** false inside one monitoring item, where the date says it all */ named: boolean; words: string[] }) {
  const { model, openDoc } = useOhse(), measured = d.section.kind === 'monitoring', licence = d.section.kind === 'licenses', s = licence ? expiryState(d, model.today) : null;
  const title = measured && !named ? thaiDate(d.date) || 'ไม่มีวันที่' : docName(model, d);
  const detail = measured ? [named ? thaiDate(d.date) : '', d.remark || (named ? '' : d.row.title)].filter(Boolean).join(' · ')
    : licence && s ? [d.expires ? `${s.left.startsWith('หมด') ? 'หมดอายุ' : 'ถึง'} ${s.date}` : s.date === 'ยังไม่ได้ใส่' ? 'ยังไม่ได้ใส่วันหมดอายุ' : s.date, d.row.agency].filter(Boolean).join(' · ')
      : [d.number, d.revision && `Rev. ${d.revision}`, d.date && thaiDate(d.date, true)].filter(Boolean).join(' · ') || fileKind(d);
  const tag = measured ? resultText(d) : s?.warn && d.expires ? (s.tone === css.red ? 'หมดอายุ' : 'ใกล้หมด') : !d.hasFile && !d.row.link_url ? 'ไม่มีไฟล์' : '';
  return (
    <button type="button" className={css.phoneRow} onClick={() => openDoc(d)}>
      <span className={css.phoneText}><span className={css.strong}><Marked text={title} words={words} /></span><span className={css.mute}>{detail}</span></span>
      {tag && <span className={cx(css.strong, tag === 'ผ่าน' ? css.green : tag === 'ไม่มีไฟล์' || tag === 'ใกล้หมด' ? css.amber : css.red)} style={{ fontSize: 14 }}>{tag}</span>}
    </button>
  );
}

/** Rounds of this item without a result, each opening its own screen. */
function Late() {
  const { model, view, go } = useOhse(), row = model.rows.find(r => r.item.key === view.item), [all, setAll] = useState(false);
  if (!row?.due.length) return null;
  const months = [...new Set(row.due.map(d => d.slice(0, 7)))];
  return (
    <section className={css.late}>
      <strong className={cx(css.strong, css.amber)}>ยังไม่มีผล {monthRanges(row.due)}</strong><br /><span className={cx(css.mute, css.small)}>แผน {frequencyText(row.item.frequency, row.item.months)}</span>
      {all ? <div className={css.chips} style={{ marginTop: 8 }}>{months.map(m => <button key={m} type="button" className={css.chip} onClick={() => go({ year: Number(m.slice(0, 4)), month: Number(m.slice(5)), round: true, doc: '' }, { mark: 'panel' })}>{thaiMonth(m)}</button>)}</div>
        : <div style={{ marginTop: 8 }}><button type="button" className={css.btn} onClick={() => setAll(true)}>เพิ่มผล หรือบันทึกว่าไม่ตรวจ</button></div>}
    </section>
  );
}

const STEP = 30;

export function PhoneSection({ place, onChange }: { place: Place; onChange: (apply: (w: OhseWorkspace) => OhseWorkspace) => void }) {
  const { model, view, go, leave, openDoc, openDialog, setVisible } = useOhse(), { found, section, top, results, rows, year, doc, round } = place;
  const flags = useYearFlags(model), latestFailed = view.mode === 'failed', strips = results && !view.item && !latestFailed;
  const list = useListing(model, view, place, 4);
  const licences = useMemo(() => (place.licences && section ? model.sections.filter(s => isInside(s, section.id)).flatMap(s => model.licences.all.filter(d => d.section === s).sort((a, b) => ((a.expires || '9') < (b.expires || '9') ? -1 : 1))) : []), [place.licences, section, model]);
  // on a phone an item opens as one list of every year, so the month and year filters of the desktop table do not apply
  const itemRow = results && view.item ? rows.find(r => r.item.key === view.item) || null : null;
  const docs = place.licences ? licences : latestFailed ? rows.flatMap(r => r.failed) : itemRow ? itemRow.docs : list.listing.docs;
  const key = [place.kind, section?.id, view.mode, view.query, view.facet, view.item].join('|');
  const [more, setMore] = useState({ key, count: STEP }), count = more.key === key ? more.count : STEP;
  const paged = !found || !!view.facet || found.tops.length === 1, shown = paged ? docs.slice(0, count) : docs, words = found?.words || [];

  const groups: { key: string; section: SectionNode | null; total: number; docs: DocView[]; hidden: number }[] = [];
  if (found && !paged) groups.push(...list.listing.groups);
  else for (const d of shown) {
    const s = results ? null : found ? model.byId.get(d.section.path[0])! : d.section, last = groups[groups.length - 1], id = s?.id || 'all';
    if (last?.key === id) last.docs.push(d); else groups.push({ key: id, section: s, total: docs.filter(x => !s || isInside(x.section, s.id)).length, docs: [d], hidden: 0 });
  }
  const index = doc ? docs.findIndex(d => d.id === doc.id) : -1;
  const steps: Steps = { at: index, total: docs.length, prev: index > 0 ? () => openDoc(docs[index - 1]) : undefined, next: index >= 0 && index < docs.length - 1 ? () => openDoc(docs[index + 1]) : undefined };

  const sub = section && section.path.length > 1 ? model.byId.get(section.path[1])! : null, inside = (s: SectionNode) => model.docs.filter(d => isInside(d.section, s.id)).length;
  const chip = (id: string, text: string, n: number, on: boolean, act: () => void) => <button key={id} type="button" className={css.chip} aria-pressed={on} onClick={act}>{text} <span>{n}</span></button>;
  const to = (s: SectionNode, mode: '' | 'plan' = '') => go({ ...OVERVIEW, section: s.code, mode, year: view.year }, { replace: true });
  const direct = top ? model.docs.filter(d => d.section.id === top.id).length : 0, hasResults = !!top && (results || view.mode === 'plan');
  const back = () => leave('any', itemRow || latestFailed ? { item: '', mode: '', month: 0 } : OVERVIEW);
  return (
    <>
      {found ? <PhoneHeader /> : (
        <PhoneHeader title={itemRow ? itemRow.item.title : latestFailed ? 'ผลครั้งล่าสุดไม่ผ่าน' : view.mode === 'old' ? `ฉบับเก่า ${top?.name}` : top?.name} code={itemRow || latestFailed || top?.code === 'H' ? '' : top?.code} count={itemRow || latestFailed ? docs.length : top ? inside(top) : 0} onBack={back}>
          {!itemRow && !latestFailed && section && top && (
            <div className={css.swipe} role="group" aria-label="หมวดย่อย">
              {top.children.length > 0 && chip('all', 'ทั้งหมด', inside(top), !sub && view.mode !== 'plan', () => to(top))}
              {top.children.map(s => chip(s.id, s.name, inside(s), sub?.id === s.id, () => to(s)))}
              {hasResults && direct > 0 && chip('plan', 'แผนและ Master list', direct, view.mode === 'plan', () => to(top, 'plan'))}
            </div>
          )}
        </PhoneHeader>
      )}
      <main className={css.phoneMain}>
        {found && <span className={cx(css.mute, css.small)}>{found.docs.length} รายการ · {searchNote(place)}</span>}
        {section && !found && !itemRow && !latestFailed && (
          <div className={css.chips} style={{ justifyContent: 'space-between' }}>
            <span className={cx(css.mute, css.small)}><i className={css.dot} style={{ marginRight: 6, background: section.employee_visible ? '#59A14F' : '#BAB0AC' }} />{section.employee_visible ? 'พนักงานเห็น' : 'เฉพาะทีม SHE'}</span>
            <Popover label="จัดการหมวด" right width={270} className={cx(css.icon, css.boxed)} trigger={<MoreHorizontal size={18} />}>
              {close => {
                const item = (text: string, act: () => void) => <button key={text} type="button" className={css.menuItem} onClick={() => { close(); act(); }}>{text}</button>;
                return (
                  <>
                    {section.kind !== 'folder' && section.kind !== 'link' && item('เพิ่มเอกสารในหมวดนี้', () => openDialog({ kind: 'add', start: { section } }))}
                    {item(section.employee_visible ? 'ให้เห็นเฉพาะทีม SHE' : 'ให้พนักงานเห็น', () => setVisible(section, !section.employee_visible))}
                    {item(model.hasAccessCode ? 'เปลี่ยนรหัสเข้าดูใน LINE' : 'ตั้งรหัสเข้าดูใน LINE', () => openDialog({ kind: 'code' }))}
                    <div className={css.menuLine} />
                    {hasResults && item('แผนรอบตรวจ', () => openDialog({ kind: 'plan', year: Number(model.today.slice(0, 4)) }))}
                    {item('แก้ชื่อและคำอธิบาย', () => openDialog({ kind: 'section', section }))}
                    {item('เพิ่มหมวดย่อย', () => openDialog({ kind: 'newSection', parent: section }))}
                    {section.children.length > 1 && item('เรียงลำดับหมวดย่อย', () => openDialog({ kind: 'order', parent: section }))}
                    {item(view.mode === 'old' ? 'กลับไปฉบับปัจจุบัน' : 'ดูฉบับเก่า', () => go({ mode: view.mode === 'old' ? '' : 'old', doc: '', round: false }))}
                  </>
                );
              }}
            </Popover>
          </div>
        )}
        {section?.description && !found && !itemRow && <p className={cx(css.mute, css.small)} style={{ margin: 0, whiteSpace: 'pre-line' }}>{section.description}</p>}
        {strips ? <MonitorStrips rows={rows} year={year} flags={flags} /> : (
          <>
            {itemRow && <Late key={view.item} />}
            {groups.map(g => (
              <section key={g.key} className={css.box} aria-label={g.section?.name || 'รายการ'}>
                {g.section && (found || top?.children.length || groups.length > 1) ? <h2 className={cx(css.boxTitle, css.mute)} style={{ fontSize: 14 }}>{g.section.code} {g.section.name} <span style={{ fontWeight: 400 }}>{g.total}</span></h2> : null}
                {g.docs.map(d => <Row key={d.id} d={d} named={!itemRow} words={words} />)}
                {g.hidden > 0 && g.section && <button type="button" className={css.phoneRow} style={{ minHeight: 46, justifyContent: 'center', color: '#35587D', fontWeight: 600 }} onClick={() => go({ facet: g.section!.code })}>ดูทั้งหมด {g.total}</button>}
              </section>
            ))}
            {paged && docs.length > shown.length && <button type="button" className={css.btn} onClick={() => setMore({ key, count: count + STEP })}>แสดงเพิ่มอีก {Math.min(STEP, docs.length - shown.length)}</button>}
            {!docs.length && (found ? <Empty title={`ไม่พบ “${view.query.trim()}”`}>ลองใช้คำสั้นลง หรือเลขที่เอกสาร เช่น AHS-005</Empty> : itemRow ? <Empty title="ยังไม่มีผลตรวจในระบบ" /> : section && <SectionEmpty place={place} />)}
          </>
        )}
      </main>
      {doc ? <DocPanel doc={doc} steps={steps} /> : round && <RoundPanel key={`${view.item}-${year}-${view.month}`} row={round} year={year} month={view.month} onChange={onChange} />}
    </>
  );
}
