'use client';

import { useMemo } from 'react';
import { ChevronDown, ChevronLeft, MoreHorizontal, X } from 'lucide-react';
import { MONTHS_LONG, MONTHS_SHORT } from '@/lib/ohse/dates';
import { resultDocs, sortDocs } from '@/lib/ohse/listing';
import { isInside, isMonitoringTop, monitorRows, sectionAlert, sectionLink, type OhseModel, type SectionNode } from '@/lib/ohse/model';
import type { OhseWorkspace } from '@/lib/ohse/types';
import { useOhse } from './context';
import { BAR, Popover, SectionButton, cx } from './bits';
import { MonitorGrid } from './monitoring';
import { DocPanel, RoundPanel, type Steps } from './panel';
import { DocTable, Empty, LicenceTable, Pager } from './tables';
import { useListing, type Place } from './use-place';
import { OVERVIEW } from './view';
import css from '../ohse.module.css';

export const countIn = (m: OhseModel, s: SectionNode) => m.docs.filter(d => isInside(d.section, s.id)).length;
/** Earlier plan years that still have rounds without a result. */
export function useYearFlags(model: OhseModel) {
  return useMemo(() => new Set(model.years.filter(y => y !== model.planYear && model.plan.some(p => p.plan_year === y) && monitorRows(model, y).some(r => r.due.length))), [model]);
}

function Nav({ place }: { place: Place }) {
  const { model, view, go, openSection } = useOhse(), { found, top } = place;
  return (
    <nav className={css.nav} aria-label="หมวดเอกสาร">
      <button type="button" className={cx(css.navItem, css.navBack)} onClick={() => go(OVERVIEW)}><ChevronLeft size={16} aria-hidden="true" />{found ? 'ปิดการค้นหา' : 'ทุกหมวด'}</button>
      {model.tops.map(s => {
        const link = found ? null : sectionLink(model, s), count = found ? found.docs.filter(d => isInside(d.section, s.id)).length : countIn(model, s);
        const current = found ? view.facet === s.code : top?.id === s.id, alert = found || link ? null : sectionAlert(model, s);
        return (
          <SectionButton key={s.id} link={link} current={current} className={cx(css.navItem, !!found && !count && css.navEmpty)} onOpen={() => (found ? go({ facet: current ? '' : s.code, doc: '', round: false }, { replace: true }) : openSection(s))}>
            <span>{s.code === 'H' ? '' : s.code}</span><span className={css.navName}>{s.name}</span>
            {alert && <i role="img" aria-label={alert.text} title={alert.text} className={css.dot} style={{ background: current ? '#FFFFFF' : BAR[alert.tone] }} />}
            <span>{link ? '↗' : count || (found ? '' : '–')}</span>
          </SectionButton>
        );
      })}
    </nav>
  );
}

function SectionHead({ place }: { place: Place }) {
  const { model, view, go, openDialog, setVisible } = useOhse(), section = place.section!, top = place.top!;
  const docs = useMemo(() => model.docs.filter(d => isInside(d.section, top.id)), [model, top]), old = model.old.filter(d => isInside(d.section, section.id)).length;
  const measured = docs.filter(d => d.section.kind === 'monitoring'), count = (r: string) => measured.filter(d => d.result === r).length;
  const summary = measured.length ? `${measured.length} ผลตรวจ · ผ่าน ${count('pass')} · ไม่ผ่าน ${count('not_pass')} · ไม่ได้ระบุผล ${count('')}`
    : top.kind === 'licenses' ? `${docs.length} รายการ${model.licences.expired.length ? ` · หมดอายุ ${model.licences.expired.length}` : ''}${model.licences.unknown.length ? ` · ยังไม่มีวันหมดอายุ ${model.licences.unknown.length}` : ''}` : `${docs.length} รายการ`;
  const sub = section.path.length > 1 ? model.byId.get(section.path[1])! : null, results = isMonitoringTop(top), direct = docs.filter(d => d.section.id === top.id).length;
  const to = (s: SectionNode, mode: '' | 'plan' = '') => go({ ...OVERVIEW, section: s.code, mode, year: view.year });
  return (
    <>
      <div className={css.sectionHead}>
        <div style={{ flex: '1 1 260px', minWidth: 0 }}>
          <h1>{top.code !== 'H' && <><span className={css.code} style={{ fontWeight: 600, marginRight: 4 }}>{top.code}</span>{' '}</>}{top.name}</h1>
          <span className={cx(css.mute, css.small)}>{summary}</span>
          {section.description && <p className={cx(css.mute, css.small)} style={{ margin: 0, whiteSpace: 'pre-line' }}>{section.description}</p>}
        </div>
        <Popover label={`ใครเห็นหมวด ${section.code}`} right width={310} className={css.btn} trigger={<><i className={css.dot} style={{ background: section.employee_visible ? '#59A14F' : '#BAB0AC' }} /><span style={{ fontWeight: 400 }}>{section.employee_visible ? 'พนักงานเห็น' : 'เฉพาะทีม SHE'}</span><ChevronDown size={14} aria-hidden="true" /></>}>
          {close => (
            <>
              <p className={cx(css.mute, css.small)} style={{ margin: 0, padding: '5px 10px' }}>ใครเห็นหมวด {section.code} {section.name}</p>
              {([[true, 'พนักงานเห็น', model.hasAccessCode ? 'เปิดอ่านได้ใน LINE EA SHE' : 'ตอนนี้ยังเปิดไม่ได้ เพราะยังไม่ตั้งรหัส'], [false, 'เฉพาะทีม SHE', 'พนักงานไม่เห็นใน LINE']] as const).map(([v, t, note]) => (
                <button key={t} type="button" className={css.menuItem} aria-pressed={section.employee_visible === v} onClick={() => { close(); if (section.employee_visible !== v) setVisible(section, v); }}><span className={css.strong}>{t}</span><span className={cx(css.mute, css.small)}>{note}</span></button>
              ))}
              <div className={css.menuLine} />
              <button type="button" className={css.menuItem} onClick={() => { close(); openDialog({ kind: 'code' }); }}>{model.hasAccessCode ? 'เปลี่ยนรหัสเข้าดูใน LINE' : 'ตั้งรหัสเข้าดูใน LINE'}</button>
            </>
          )}
        </Popover>
        <Popover label="จัดการหมวด" right width={230} className={cx(css.icon, css.boxed)} trigger={<MoreHorizontal size={18} />}>
          {close => {
            const item = (text: string, act: () => void) => <button key={text} type="button" className={css.menuItem} onClick={() => { close(); act(); }}>{text}</button>;
            return (
              <>
                {results && item('แผนรอบตรวจ', () => openDialog({ kind: 'plan', year: Number(model.today.slice(0, 4)) }))}
                {item('แก้ชื่อและคำอธิบาย', () => openDialog({ kind: 'section', section }))}
                {item('เพิ่มหมวดย่อย', () => openDialog({ kind: 'newSection', parent: section }))}
                {section.children.length > 1 && item('เรียงลำดับหมวดย่อย', () => openDialog({ kind: 'order', parent: section }))}
                {item(view.mode === 'old' ? 'กลับไปฉบับปัจจุบัน' : `ดูฉบับเก่า${old ? ` (${old})` : ''}`, () => go({ mode: view.mode === 'old' ? '' : 'old', doc: '', round: false, item: '', month: 0 }))}
              </>
            );
          }}
        </Popover>
      </div>
      {(top.children.length > 0 || view.mode === 'old') && (
        <div className={css.chips} role="group" aria-label="หมวดย่อย">
          {view.mode === 'old' && <button type="button" className={css.chip} aria-pressed onClick={() => go({ mode: '', doc: '' })}>ฉบับเก่า ✕</button>}
          <button type="button" className={css.chip} aria-pressed={!sub && view.mode !== 'plan'} onClick={() => to(top)}>ทั้งหมด <span>{docs.length}</span></button>
          {top.children.map(s => <button key={s.id} type="button" className={css.chip} aria-pressed={sub?.id === s.id} onClick={() => to(sub?.id === s.id ? top : s)}>{s.name} <span>{docs.filter(d => isInside(d.section, s.id)).length}</span></button>)}
          {results && direct > 0 && <button type="button" className={css.chip} aria-pressed={view.mode === 'plan'} onClick={() => (view.mode === 'plan' ? to(top) : to(top, 'plan'))}>แผนและ Master list <span>{direct}</span></button>}
          {sub && sub.children.length > 0 && !results && (
            <select aria-label="กลุ่มในหมวดย่อย" className={css.field} style={{ width: 'auto', maxWidth: '100%', minHeight: 36, fontWeight: 600 }} value={section.id === sub.id ? '' : section.code} onChange={e => to(model.byCode.get(e.target.value) || sub)}>
              <option value="">ทุกกลุ่ม {docs.filter(d => isInside(d.section, sub.id)).length}</option>
              {sub.children.map(s => <option key={s.id} value={s.code}>{s.name} {docs.filter(d => isInside(d.section, s.id)).length}</option>)}
            </select>
          )}
        </div>
      )}
    </>
  );
}

/** Empty categories point to where the documents are. */
export function SectionEmpty({ place }: { place: Place }) {
  const { model, view, go, openDoc, openDialog } = useOhse(), section = place.section!;
  if (view.mode === 'old') return <Empty title="ยังไม่มีฉบับเก่า">เมื่อออก Rev. ใหม่ ฉบับเดิมจะมาอยู่ที่นี่</Empty>;
  if (section.kind === 'link') return <Empty title={section.link_url ? 'หมวดนี้เปิดระบบอื่น' : 'ยังไม่ได้ใส่ลิงก์'} action={<button type="button" className={css.btn} onClick={() => openDialog({ kind: 'section', section })}>ใส่ลิงก์</button>} />;
  if (section.company_id === 'amt' && section.code === 'H') {
    const book = model.docs.find(d => d.number === 'ASP-HSE-002');
    if (book) return <Empty title="ยังไม่มีเอกสารในหมวดนี้" action={<button type="button" className={css.btn} onClick={() => openDoc(book, { ...OVERVIEW, section: book.section.code })}>เปิด {book.number}</button>}>ไฟล์คู่มือ OHSE อยู่ที่ {book.section.code} {book.section.name} เลขที่ {book.number}</Empty>;
  }
  if (section.company_id === 'amt' && section.code === '14') {
    const forms = model.byCode.get('7.4.2');
    if (forms) return <Empty title="ยังไม่มีเอกสารในหมวดนี้" action={<button type="button" className={css.btn} onClick={() => go({ ...OVERVIEW, section: forms.code })}>ไปที่ {forms.code}</button>}>แบบฟอร์มที่ผู้รับเหมาใช้อยู่ที่ {forms.code} {forms.name} {countIn(model, forms)} รายการ</Empty>;
  }
  return <Empty title="ยังไม่มีเอกสารในหมวดนี้" action={<button type="button" className={css.btn} onClick={() => openDialog({ kind: 'add', start: { section } })}>เพิ่มเอกสาร</button>}>วางไฟล์บนหน้านี้เพื่อเพิ่มเอกสารแรก</Empty>;
}

export function searchNote(place: Place) {
  const q = place.found!.query, parts: string[] = [];
  if (q.month) parts.push(q.month[0] === '-' ? `เฉพาะเดือน${MONTHS_LONG[Number(q.month.slice(1)) - 1]}` : `เฉพาะ ${MONTHS_LONG[Number(q.month.slice(5)) - 1]} ${Number(q.month.slice(0, 4)) + 543}`);
  parts.push(q.added.length ? `รวมคำว่า ${q.added.slice(0, 5).join(', ')} ให้ด้วย` : 'ค้นจากเลขที่ ชื่อ ชื่อไฟล์ หมวด หมายเหตุ และวันที่');
  return parts.join(' · ');
}

/** Desktop: categories on the left, the list in the middle, the open document on the right. */
export function SectionPage({ place, onChange }: { place: Place; onChange: (apply: (w: OhseWorkspace) => OhseWorkspace) => void }) {
  const { model, view, go, openDoc } = useOhse(), { found, section, results, rows, year, doc, round } = place;
  const list = useListing(model, view, place), { listing, at } = list, flags = useYearFlags(model);
  const licences = useMemo(() => {
    if (!place.licences || !section) return [];
    const groups = new Map<string, { section: SectionNode; docs: typeof model.docs }>();
    for (const d of model.licences.all) if (isInside(d.section, section.id)) { const g = groups.get(d.section.id) || { section: d.section, docs: [] }; g.docs.push(d); groups.set(d.section.id, g); }
    return [...groups.values()].map(g => ({ ...g, docs: sortDocs(model, g.docs, list.sort.key ? list.sort : { key: 'expires', dir: 1 }) }));
  }, [place.licences, section, model, list.sort]);
  const order = place.licences ? licences.flatMap(g => g.docs) : listing.docs, index = place.licences ? order.findIndex(d => d.id === doc?.id) : at;
  const steps: Steps = { at: index, total: order.length, prev: index > 0 ? () => openDoc(order[index - 1]) : undefined, next: index >= 0 && index < order.length - 1 ? () => openDoc(order[index + 1]) : undefined };
  const wide = !doc && !round, item = rows.find(r => r.item.key === view.item)?.item, latestFailed = view.mode === 'failed';
  const inYear = results && !latestFailed ? resultDocs(rows, { year, item: view.item, month: view.month, failedOnly: false, latestFailed: false }) : [];
  const clear = () => go({ item: '', month: 0, mode: '', doc: '', round: false }, { replace: true });
  const pickItem = (key: string) => {
    const again = view.item === key && !view.month;
    go({ item: again ? '' : key, month: 0, mode: '', doc: '', round: false }, { replace: true });
    if (!again) setTimeout(() => document.getElementById('ohse-results')?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 60);
  };
  return (
    <div className={css.work} data-open={!wide}>
      <Nav place={place} />
      <main className={css.main}>
        {found ? <div className={css.findHead}><h1>“{view.query.trim()}” <span className={css.mute} style={{ fontWeight: 600 }}>{found.docs.length} รายการ</span></h1><span className={cx(css.mute, css.small)}>{searchNote(place)}</span></div> : section && <SectionHead place={place} />}
        {results && (
          <>
            {!latestFailed && <MonitorGrid rows={rows} year={year} flags={flags} wide={wide} onItem={pickItem} />}
            <div id="ohse-results" className={css.listBar}>
              <h2>{latestFailed ? 'ผลครั้งล่าสุดไม่ผ่าน' : `ผลตรวจปี ${year + 543}`}</h2>
              {latestFailed ? <button type="button" className={cx(css.btn, css.slim)} onClick={clear}>ดูทุกรายการตรวจ</button> : (
                <>
                  <button type="button" className={css.chip} style={{ minHeight: 34 }} aria-pressed={!list.failedOnly} onClick={() => list.setFailedOnly(false)}>ทั้งหมด <span>{inYear.length}</span></button>
                  <button type="button" className={css.chip} style={{ minHeight: 34 }} aria-pressed={list.failedOnly} onClick={() => list.setFailedOnly(true)}>ไม่ผ่าน <span>{inYear.filter(d => d.result === 'not_pass').length}</span></button>
                  {item && <button type="button" className={css.chip} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 34 }} onClick={clear}>{item.title}{view.month ? ` ${MONTHS_SHORT[view.month - 1]} ${year + 543}` : ''}<X size={14} aria-label="เลิกกรอง" /></button>}
                </>
              )}
            </div>
          </>
        )}
        {place.licences ? licences.length ? <LicenceTable groups={licences} sort={list.sort} onSort={list.setSort} open={view.doc} wide={wide} /> : <SectionEmpty place={place} />
          : listing.docs.length ? (
            <>
              <DocTable listing={listing} mode={found ? 'search' : results ? 'results' : 'documents'} words={found?.words} sort={list.sort} onSort={list.setSort} open={view.doc} wide={wide} onMore={s => go({ facet: s.code, doc: '' })} />
              <Pager page={list.page} pages={listing.pages} total={listing.docs.length} onPage={p => { list.setPage(p); if (doc) go({ doc: '', round: false }, { replace: true }); }} />
            </>
          ) : found ? <Empty title={`ไม่พบ “${view.query.trim()}”`}>ลองใช้คำสั้นลง หรือเลขที่เอกสาร เช่น AHS-005</Empty>
            : results ? <Empty title="ไม่มีผลตรวจตามที่กรอง">ลองเลือกเดือนหรือปีอื่น</Empty> : <SectionEmpty place={place} />}
      </main>
      {doc ? <DocPanel doc={doc} steps={steps} /> : round && <RoundPanel key={`${view.item}-${year}-${view.month}`} row={round} year={year} month={view.month} onChange={onChange} />}
    </div>
  );
}
