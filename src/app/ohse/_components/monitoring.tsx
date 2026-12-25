'use client';

import { MONTHS_LONG, MONTHS_SHORT, monthText, thaiDate } from '@/lib/ohse/dates';
import { frequencyText, resultText, roundUnit, type MonitorRow } from '@/lib/ohse/model';
import { useOhse } from './context';
import { Square, cx, type SquareKind } from './bits';
import css from '../ohse.module.css';

export const missingText = (r: MonitorRow | undefined) => (r?.due.length ? `ขาด ${r.due.length} ${roundUnit(r.item.frequency)}` : '');
const lastText = (r: MonitorRow) => (r.last ? `${thaiDate(r.last, true)} ${resultText(r.failed[0] || r.lastDocs.find(d => d.result) || r.lastDocs[0])}`.trim() : 'ยังไม่มีในระบบ');

export function YearTabs({ year, flags, onPick }: { year: number; /** Past years whose plan still has rounds without a result */ flags: Set<number>; onPick: (y: number) => void }) {
  const { model } = useOhse();
  return (
    <div className={css.years} role="group" aria-label="ปี">
      {model.years.map(y => <button key={y} type="button" aria-pressed={y === year} aria-label={`ปี ${y + 543}${flags.has(y) ? ' ยังมีรอบที่ไม่มีผล' : ''}`} onClick={() => onPick(y)}>{y + 543}{flags.has(y) && <i className={css.dot} style={{ background: '#F28E2B' }} />}</button>)}
    </div>
  );
}

function Legend({ rows }: { rows: MonitorRow[] }) {
  const parts: [SquareKind, string][] = [['pass', 'ผ่าน'], ['not_pass', 'ไม่ผ่าน'], ['none', 'ไม่ได้ระบุผล']];
  if (rows.some(r => r.due.length)) parts.push(['due', 'ถึงรอบแล้วยังไม่มีผล']);
  if (rows.some(r => r.planned.length)) parts.push(['planned', 'ตามแผน ยังไม่ครบกำหนด']);
  if (rows.some(r => r.skips.length)) parts.push(['skipped', 'ไม่ตรวจ']);
  return <div className={css.legend}>{parts.map(([kind, text]) => <span key={kind}><Square kind={kind} />{text}</span>)}</div>;
}

/** Everything of one month of one item. */
function monthOf(r: MonitorRow, year: number, month: number) {
  const period = monthText(year, month), inMonth = (d: string) => d.startsWith(period);
  const docs = r.docs.filter(d => inMonth(d.date)), due = r.due.filter(inMonth).length, planned = r.planned.filter(inMonth).length, skipped = r.skips.some(s => s.period === period);
  const squares: SquareKind[] = [...docs.map((d): SquareKind => d.result || 'none').reverse(), ...Array<SquareKind>(due).fill('due'), ...Array<SquareKind>(planned).fill('planned'), ...(skipped ? ['skipped' as const] : [])];
  return { period, docs, due, planned, skipped, squares };
}

/** Year table: one line per monitoring item, one cell per month, results against the plan. */
export function MonitorGrid({ rows, year, flags, wide, onItem }: { rows: MonitorRow[]; year: number; flags: Set<number>; wide: boolean; onItem: (key: string) => void }) {
  const { model, view, go, openDoc } = useOhse(), nowMonth = Number(model.today.slice(0, 4)) === year ? Number(model.today.slice(5, 7)) : 0;
  const panelOpen = !!view.doc || view.round;
  return (
    <section className={css.box} aria-label="ผลตรวจรายเดือน">
      <div className={css.legendBar}>
        <YearTabs year={year} flags={flags} onPick={y => go({ year: y, month: 0, mode: '', doc: '', round: false }, { replace: true })} />
        <Legend rows={rows} />
      </div>
      <div className={css.scroll}>
        <table className={cx(css.table, css.grid)} style={{ minWidth: wide ? 760 : 610 }}>
          <thead><tr>
            <th scope="col" style={{ width: wide ? '24%' : '22%' }}>รายการตรวจ</th>
            {MONTHS_SHORT.map((t, k) => <th key={t} scope="col" style={{ width: wide ? '4.9%' : '4.7%' }}><span className={css.month} style={k + 1 === nowMonth ? { color: '#35587D', fontWeight: 700 } : undefined}>{t}</span></th>)}
            <th scope="col">ผลล่าสุด</th>
          </tr></thead>
          <tbody>
            {rows.map(r => {
              const { item } = r, on = view.item === item.key, status = model.rows.find(s => s.item.key === item.key) || r, latest = status.failed[0] || status.docs[0];
              return (
                <tr key={item.key} className={css.gridRow} data-on={on}>
                  <th scope="row"><button type="button" className={css.rowName} aria-pressed={on} onClick={() => onItem(item.key)}><span className={css.strong}>{item.title}</span><span className={cx(css.mute, css.small)}>{item.plan ? frequencyText(item.frequency, item.months) : `${item.section.code} ยังไม่มีแผน`}</span></button></th>
                  {MONTHS_SHORT.map((_, k) => {
                    const m = monthOf(r, year, k + 1), picked = on && view.month === k + 1;
                    if (!m.squares.length) return <td key={k} />;
                    const failed = m.docs.filter(d => d.result === 'not_pass').length;
                    const label = `${item.title} ${MONTHS_LONG[k]} ${year + 543}${m.docs.length ? ` ${m.docs.length} ไฟล์` : ''}${failed ? ` ไม่ผ่าน ${failed}` : ''}${m.due ? ` ยังไม่มีผล ${m.due} ${roundUnit(item.frequency)}` : ''}${m.planned ? ' ตามแผน ยังไม่ครบกำหนด' : ''}${m.skipped ? ' บันทึกว่าไม่ตรวจ' : ''}`;
                    const place = { mode: '' as const, item: item.key, month: k + 1, year };
                    return (
                      <td key={k}><button type="button" className={css.cell} aria-label={label} title={label} aria-pressed={picked} onClick={() => {
                        if (picked) go({ item: '', month: 0, doc: '', round: false }, { replace: true });
                        else if (m.docs.length) openDoc(m.docs[0], place);
                        else go({ ...place, doc: '', round: true }, panelOpen ? { replace: true } : { mark: 'panel' });
                      }}>{m.squares.map((s, i) => <Square key={i} kind={s} />)}</button></td>
                    );
                  })}
                  <td><span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: '19px' }}>
                    {latest ? <button type="button" className={css.link} style={{ whiteSpace: 'nowrap' }} onClick={() => openDoc(latest, { mode: '', item: item.key, year: Number(latest.date.slice(0, 4)), month: Number(latest.date.slice(5, 7)) })}>{lastText(status)}</button> : <span className={css.mute}>{lastText(status)}</span>}
                    {missingText(status) && <span className={cx(css.strong, css.amber)} style={{ fontSize: 12.5 }}>{missingText(status)}</span>}
                  </span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Phone: twelve small squares per item; the item opens its own list. */
export function MonitorStrips({ rows, year, flags }: { rows: MonitorRow[]; year: number; flags: Set<number> }) {
  const { model, go } = useOhse();
  return (
    <>
      <YearTabs year={year} flags={flags} onPick={y => go({ year: y }, { replace: true })} />
      <section className={css.box} aria-label="รายการตรวจ">
        {rows.map(r => {
          const status = model.rows.find(s => s.item.key === r.item.key) || r, missing = missingText(status);
          return (
            <button key={r.item.key} type="button" className={css.stripRow} onClick={() => go({ item: r.item.key, month: 0, year })}>
              <span className={css.stripTop}><strong>{r.item.title}{r.item.plan ? '' : ` (${r.item.section.code})`}</strong>{(missing || status.failed.length > 0) && <span className={cx(css.small, css.strong, missing ? css.amber : css.red)}>{missing || 'ไม่ผ่าน'}</span>}</span>
              <span className={css.cells} aria-hidden="true">{MONTHS_SHORT.map((_, k) => {
                const m = monthOf(r, year, k + 1), state = m.docs.some(d => d.result === 'not_pass') ? 'not_pass' : m.docs.some(d => d.result === 'pass') ? 'pass' : m.docs.length ? 'none' : m.due ? 'due' : '';
                return <span key={k} data-state={state}>{state === 'not_pass' ? '✕' : ''}</span>;
              })}</span>
              <span className={cx(css.mute, css.small)}>{status.last ? `ล่าสุด ${lastText(status)}` : lastText(status)}</span>
            </button>
          );
        })}
      </section>
      <p className={cx(css.mute, css.small)}>1 ช่อง = 1 เดือน เขียว ผ่าน · แดง ✕ ไม่ผ่าน · เทา ไม่ได้ระบุผล · เส้นประ ถึงรอบตามแผนแล้วยังไม่มีผล</p>
    </>
  );
}
