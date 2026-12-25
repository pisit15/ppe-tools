'use client';

import { useState } from 'react';
import { postJson } from '@/app/inspect/_components/ui';
import { OHSE_FREQUENCY_LABEL } from '@/lib/ohse/constants';
import { MONTHS_LONG, MONTHS_SHORT } from '@/lib/ohse/dates';
import { monitorItems, type OhseModel } from '@/lib/ohse/model';
import type { OhseMonitorFrequency, OhseMonitorPlanInput } from '@/lib/ohse/types';
import { useOhse } from './context';
import { Dialog, cx } from './bits';
import css from '../ohse.module.css';

type Line = OhseMonitorPlanInput & { code: string };
const linesOf = (m: OhseModel, year: number): Line[] => monitorItems(m, year).map(i => ({ item_key: i.key, section_id: i.section.id, title: i.title, frequency: i.frequency, months: i.months, code: i.section.code }));

/** Rounds of one year: what the monitoring table counts results against. */
export function PlanDialog({ start }: { start: number }) {
  const { company, model, closeDialog, reload, say, fail } = useOhse();
  const [year, setYear] = useState(start), [lines, setLines] = useState(() => linesOf(model, start)), [busy, setBusy] = useState(false);
  const thisYear = Number(model.today.slice(0, 4)), has = (y: number) => model.plan.some(p => p.plan_year === y);
  const years = [...new Set([...model.plan.map(p => p.plan_year), thisYear, thisYear + 1])].sort((a, b) => a - b), from = years.filter(y => y < year && has(y)).pop();
  const change = (key: string, patch: Partial<Line>) => setLines(old => old.map(l => (l.item_key === key ? { ...l, ...patch } : l)));
  const empty = lines.filter(l => l.frequency === 'months' && !l.months.length).length;
  const save = async () => {
    setBusy(true);
    try {
      await postJson('/api/ohse/monitor/plan', { company_id: company, year, items: lines.map(({ item_key, section_id, title, frequency, months }) => ({ item_key, section_id, title, frequency, months: frequency === 'months' ? months : [] })) }, 'PUT');
      await reload(); closeDialog(); say(`บันทึกแผนปี ${year + 543} แล้ว`);
    } catch (e) { fail(e); setBusy(false); }
  };
  return (
    <Dialog title="แผนรอบตรวจ" size="medium" onClose={closeDialog} footer={<><span className={empty ? css.amber : css.mute}>{empty ? `ยังไม่ได้เลือกเดือน ${empty} รายการ` : 'หน้าผลตรวจจะเทียบกับรอบเหล่านี้'}</span><button type="button" className={css.btn} disabled={busy} onClick={closeDialog}>ยกเลิก</button><button type="button" className={cx(css.btn, css.primary)} disabled={busy || empty > 0} onClick={() => void save()}>{busy ? 'กำลังบันทึก…' : `บันทึกแผนปี ${year + 543}`}</button></>}>
      <div className={css.years} role="group" aria-label="ปีของแผน" style={{ alignSelf: 'flex-start' }}>{years.map(y => <button key={y} type="button" aria-pressed={y === year} disabled={busy} onClick={() => { setYear(y); setLines(linesOf(model, y)); }}>{y + 543}</button>)}</div>
      {!has(year) && <p style={{ margin: 0 }} className={css.amber}>ยังไม่มีแผนปี {year + 543} ในระบบ{from ? ` ด้านล่างคือรอบของปี ${from + 543} ตรวจกับแผนที่ลงนามแล้วก่อนบันทึก` : ''}</p>}
      <div>
        {lines.map((l, k) => (
          <div key={l.item_key} style={{ padding: '10px 0', borderTop: k ? '1px solid #E9EDF2' : 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 12px' }}>
              <span style={{ flex: '1 1 220px' }}><span className={css.code}>{l.code}</span>{' '}<span className={css.strong}>{l.title}</span></span>
              <select className={css.field} style={{ width: 170 }} aria-label={`รอบของ ${l.title}`} disabled={busy} value={l.frequency || ''} onChange={e => change(l.item_key, { frequency: (e.target.value || null) as OhseMonitorFrequency | null })}>
                <option value="">ไม่มีในแผน</option>{Object.entries(OHSE_FREQUENCY_LABEL).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            </div>
            {l.frequency === 'months' && <div className={css.months} role="group" aria-label={`เดือนที่ตรวจ ${l.title}`}>{MONTHS_SHORT.map((t, i) => { const on = l.months.includes(i + 1); return <button key={t} type="button" aria-pressed={on} aria-label={MONTHS_LONG[i]} disabled={busy} onClick={() => change(l.item_key, { months: on ? l.months.filter(m => m !== i + 1) : [...l.months, i + 1].sort((a, b) => a - b) })}>{t}</button>; })}</div>}
          </div>
        ))}
      </div>
    </Dialog>
  );
}
