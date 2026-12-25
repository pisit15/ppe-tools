'use client';

import type { ReactNode } from 'react';
import { OHSE_LICENCE_WARN_DAYS } from '@/lib/ohse/constants';
import { dayNumber, daysBetween, fileSizeText, spanText, thaiDate } from '@/lib/ohse/dates';
import { PAGE_SIZE, type Listing, type Sort, type SortKey } from '@/lib/ohse/listing';
import { docDetail, docName, resultText, type DocView, type SectionNode } from '@/lib/ohse/model';
import { markWords } from '@/lib/ohse/search';
import { useOhse } from './context';
import { cx } from './bits';
import css from '../ohse.module.css';

const KIND: Record<string, string> = { pdf: 'PDF', xls: 'Excel', xlsx: 'Excel', ppt: 'PowerPoint', pptx: 'PowerPoint', doc: 'Word', docx: 'Word', png: 'รูปภาพ', jpg: 'รูปภาพ', jpeg: 'รูปภาพ', webp: 'รูปภาพ' };
export const fileKind = (d: DocView) => KIND[d.ext] || d.ext.toUpperCase() || 'ไฟล์';
export const fileText = (d: DocView) => (d.hasFile ? `${fileKind(d)} ${fileSizeText(Number(d.row.file_size))}` : d.row.link_url ? 'ลิงก์' : 'ยังไม่มีไฟล์');
export const resultClass = (d: DocView) => (d.result === 'not_pass' ? css.red : d.result === 'pass' ? css.green : css.mute);

export function Marked({ text, words }: { text: string; words: string[] }) {
  return <>{markWords(text, words).map((p, i) => (p.hit ? <mark key={i} className={css.mark}>{p.text}</mark> : p.text))}</>;
}

/** Column title that sorts: first click up, second click down. */
export function SortHead({ id, label, sort, natural, width, onSort }: { id: SortKey; label: string; sort: Sort; /** Order shown before anything is clicked */ natural?: 1 | -1; width?: string; onSort: (s: Sort) => void }) {
  const dir = sort.key ? (sort.key === id ? sort.dir : 0) : natural || 0;
  return (
    <th scope="col" style={{ width }} aria-sort={dir ? (dir > 0 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className={css.sort} onClick={() => onSort({ key: id, dir: dir ? (dir > 0 ? -1 : 1) : 1 })}>{label} <span aria-hidden="true">{dir ? (dir > 0 ? '↑' : '↓') : ''}</span></button>
    </th>
  );
}

const pct = (n: number) => `${n}%`;

/** mode: documents = one category, results = monitoring results, search = mixed categories */
export function DocTable({ listing, mode, words = [], sort, onSort, open, wide, onMore }: {
  listing: Listing; mode: 'documents' | 'results' | 'search'; words?: string[]; sort: Sort; onSort: (s: Sort) => void; open: string; wide: boolean; onMore?: (s: SectionNode) => void;
}) {
  const { model, openDoc } = useOhse(), results = mode === 'results', search = mode === 'search';
  const third = search || results || listing.docs.some(d => d.revision), fourth = wide && (search || results || listing.docs.some(d => d.date));
  const head = results ? ['วันที่ตรวจ', 'รายการ', 'ผล', 'หมายเหตุ'] : search ? ['เลขที่ / วันที่', 'ชื่อเอกสาร', 'Rev. / ผล', 'วันที่'] : ['เลขที่', 'ชื่อเอกสาร', 'Rev.', 'วันที่'];
  const width = wide
    ? [results ? 13 : 16, results ? 40 : (third ? 47 : 56) + (fourth ? 0 : 13), 9, results ? 23 : 13, 15] : [27, results || third ? 56 : 73, 17, 0, 0];
  const titles = listing.groups.length > 1 || search || (listing.pages > 1 && !results);
  return (
    <>
      {listing.groups.map((g, i) => (
        <section key={g.key} className={css.box} aria-label={g.section?.name || 'ผลตรวจ'}>
          {titles && g.section && <h2 className={css.boxTitle}><span className={css.code} style={{ fontWeight: 600 }}>{g.section.code}</span>{' '}{g.section.name} <span className={css.mute} style={{ fontWeight: 400 }}>{g.total}</span></h2>}
          <div className={css.scroll}>
            <table className={css.table} style={wide ? { minWidth: 700 } : undefined}>
              <thead className={i ? css.hidden : undefined}><tr>
                <SortHead id="first" label={head[0]} sort={sort} natural={results ? -1 : undefined} width={pct(width[0])} onSort={onSort} />
                <SortHead id="name" label={head[1]} sort={sort} width={pct(width[1])} onSort={onSort} />
                {third && <SortHead id="third" label={head[2]} sort={sort} width={pct(width[2])} onSort={onSort} />}
                {fourth && <SortHead id="fourth" label={head[3]} sort={sort} width={pct(width[3])} onSort={onSort} />}
                {wide && <SortHead id="file" label="ไฟล์" sort={sort} width={pct(width[4])} onSort={onSort} />}
              </tr></thead>
              <tbody>
                {g.docs.map(d => {
                  const measured = d.section.kind === 'monitoring', detail = [search ? `${d.section.code} ${d.section.name}` : '', docDetail(model, d)].filter(Boolean).join(' · ');
                  return (
                    <tr key={d.id} className={css.row} data-on={open === d.id} onClick={() => openDoc(d)}>
                      <td className={css.mute}>{measured ? thaiDate(d.date) || 'ไม่มีวันที่' : d.number || '–'}</td>
                      <th scope="row"><button type="button" className={css.rowName} aria-pressed={open === d.id}>
                        <span className={css.strong}><Marked text={docName(model, d)} words={words} /></span>{detail && <span className={cx(css.mute, css.small)}><Marked text={detail} words={words} /></span>}
                      </button></th>
                      {third && <td>{measured ? <span className={cx(resultClass(d), d.result && css.strong)}>{resultText(d) || '–'}</span> : d.revision || '–'}</td>}
                      {fourth && <td>{results ? d.remark : measured ? '' : thaiDate(d.date, true) || '–'}</td>}
                      {wide && <td className={d.hasFile || d.row.link_url ? css.mute : css.amber}>{fileText(d)}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {g.hidden > 0 && g.section && <button type="button" className={css.more} onClick={() => onMore?.(g.section!)}>ดูทั้งหมด {g.total} รายการ</button>}
        </section>
      ))}
    </>
  );
}

export function Pager({ page, pages, total, onPage }: { page: number; pages: number; total: number; onPage: (page: number) => void }) {
  if (pages < 2) return null;
  return (
    <div className={css.chips}>
      <span className={css.mute}>{page * PAGE_SIZE + 1}–{Math.min(total, (page + 1) * PAGE_SIZE)} จาก {total}</span><div className={css.spacer} />
      <button type="button" className={css.btn} disabled={page === 0} onClick={() => onPage(page - 1)}>ก่อนหน้า</button>
      <button type="button" className={css.btn} disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>ถัดไป</button>
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className={css.empty}><strong>{title}</strong>{children && <span>{children}</span>}{action}</div>;
}

/** Expiry in words, and how much it matters. */
export function expiryState(d: DocView, today: string) {
  if (!d.expires) return { date: d.noExpiry ? 'ไม่มีวันหมดอายุ' : 'ยังไม่ได้ใส่', left: d.noExpiry ? d.remark.replace(/ไม่มีวัน(สิ้นอายุ|หมดอายุ)/, '').trim() : '', tone: d.noExpiry ? css.mute : css.amber, fill: '', warn: !d.noExpiry };
  const left = daysBetween(today, d.expires), over = left < 0, near = !over && left <= OHSE_LICENCE_WARN_DAYS;
  return { date: thaiDate(d.expires), left: left === 0 ? 'หมดอายุวันนี้' : `${over ? 'หมดอายุแล้ว' : 'เหลือ'} ${spanText(left)}`, tone: over ? css.red : near ? css.amber : css.mute, fill: over ? '#E15759' : near ? '#F28E2B' : '#4E79A7', warn: over || near };
}

/** Licences on a time line, the one that runs out first on top. */
export function LicenceTable({ groups, sort, onSort, open, wide }: { groups: { section: SectionNode; docs: DocView[] }[]; sort: Sort; onSort: (s: Sort) => void; open: string; wide: boolean }) {
  const { model, openDoc } = useOhse(), dated = groups.flatMap(g => g.docs).filter(d => d.expires);
  const years = dated.flatMap(d => [Number(d.expires.slice(0, 4)), d.date ? Number(d.date.slice(0, 4)) : Number(model.today.slice(0, 4))]).concat(Number(model.today.slice(0, 4)));
  const from = Math.min(...years), to = Math.max(...years) + 1, start = dayNumber(`${from}-01-01`), length = dayNumber(`${to}-01-01`) - start;
  const x = (date: string) => ((dayNumber(date) - start) / length) * 100;
  const step = Math.max(1, Math.ceil((to - from) / 5)), ticks = Array.from({ length: to - from }, (_, i) => from + i).filter((_, i) => i % step === (step > 1 ? 1 : 0));
  const line = dated.length > 0, width = wide ? (line ? [37, 19, 24, 20] : [46, 30, 0, 24]) : line ? [42, 0, 29, 29] : [64, 0, 0, 36];
  return (
    <>
      {groups.map(g => (
        <section key={g.section.id} className={css.box} aria-label={g.section.name}>
          <h2 className={css.boxTitle}>{g.section.name} <span className={css.mute} style={{ fontWeight: 400 }}>{g.docs.length}</span></h2>
          <div className={css.scroll}>
            <table className={css.table} style={{ minWidth: wide ? 760 : line ? 520 : undefined }}>
              <thead><tr>
                <SortHead id="name" label="ใบอนุญาต" sort={sort} width={pct(width[0])} onSort={onSort} />
                {wide && <SortHead id="first" label="เลขที่" sort={sort} width={pct(width[1])} onSort={onSort} />}
                {line && <th scope="col" style={{ width: pct(width[2]) }}><span className={css.ticks}>{ticks.map(y => <span key={y} style={{ left: pct(x(`${y}-01-01`)) }}>{y + 543}</span>)}</span></th>}
                <SortHead id="expires" label="หมดอายุ" sort={sort} natural={1} width={pct(width[3])} onSort={onSort} />
              </tr></thead>
              <tbody>
                {g.docs.map(d => {
                  const s = expiryState(d, model.today), begin = d.date && d.date.length === 10 && d.date <= d.expires ? d.date : `${from}-01-01`;
                  return (
                    <tr key={d.id} className={css.row} data-on={open === d.id} onClick={() => openDoc(d)}>
                      <th scope="row"><button type="button" className={css.rowName} aria-pressed={open === d.id}><span className={css.strong}>{d.name}</span><span className={cx(css.mute, css.small)}>{d.row.agency || d.row.file_name}</span></button></th>
                      {wide && <td style={{ overflowWrap: 'anywhere' }}>{d.number || '–'}</td>}
                      {line && <td><span className={css.track}>{d.expires && <i style={{ left: pct(x(begin)), width: pct(Math.max(0.6, x(d.expires) - x(begin))), background: s.fill }} />}<b style={{ left: pct(x(model.today)) }} /></span></td>}
                      <td><span style={{ display: 'flex', flexDirection: 'column' }}><span className={d.expires ? undefined : s.tone}>{s.date}</span>{s.left && <span className={cx(css.small, s.tone, s.warn && css.strong)}>{s.left}</span>}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      {line && <p className={cx(css.mute, css.small)} style={{ margin: '-4px 2px 0' }}>เส้นดำคือวันนี้ {thaiDate(model.today)} · ใบที่เหลือไม่เกิน {OHSE_LICENCE_WARN_DAYS} วันจะขึ้นเตือนที่หน้ารวมหมวด</p>}
    </>
  );
}
