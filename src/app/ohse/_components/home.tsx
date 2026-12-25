'use client';

import { useMemo, useState } from 'react';
import { ExternalLink, Plus, Settings2 } from 'lucide-react';
import { thaiDate } from '@/lib/ohse/dates';
import { isInside, isMonitoringTop, sectionAlert, sectionLink, todos, type OhseModel, type SectionNode, type Todo } from '@/lib/ohse/model';
import { useOhse } from './context';
import { BAR, SectionButton, Thumb, cx, toneClass, useCoverSheet } from './bits';
import { PhoneHeader } from './header';
import { OVERVIEW } from './view';
import css from '../ohse.module.css';

/** Where each reminder leads. */
function useTodoAction() {
  const { model, go, openDoc, openDialog } = useOhse();
  return (t: Todo) => {
    const results = model.tops.find(isMonitoringTop), licences = model.tops.find(s => s.kind === 'licenses');
    if (t.id === 'code') openDialog({ kind: 'code' });
    else if (t.id === 'missing' && results) go({ ...OVERVIEW, section: results.code });
    else if (t.id === 'failed' && results) go({ ...OVERVIEW, section: results.code, mode: 'failed' });
    else if ((t.id === 'licence' || t.id === 'expiry') && licences) go({ ...OVERVIEW, section: licences.code });
    else if (t.id === 'file' && model.noFile[0]) openDoc(model.noFile[0], { ...OVERVIEW, section: model.noFile[0].section.code });
  };
}

function summary(model: OhseModel, s: SectionNode) {
  const link = sectionLink(model, s);
  if (link) return { link, count: 0, text: link.system, alert: null };
  const docs = model.docs.filter(d => isInside(d.section, s.id)), last = docs.reduce((best, d) => (d.date > best ? d.date : best), ''), alert = sectionAlert(model, s);
  return { link, count: docs.length, text: docs.length ? `${docs.length} รายการ${last && !alert ? ` · ล่าสุด ${thaiDate(last, true)}` : ''}` : s.kind === 'link' ? 'ยังไม่ได้ใส่ลิงก์' : 'ยังไม่มีเอกสาร', alert };
}

export function Home() {
  const { model, openSection, openDialog } = useOhse(), act = useTodoAction();
  const list = useMemo(() => todos(model), [model]), cards = useMemo(() => model.tops.map(s => ({ s, ...summary(model, s) })), [model]);
  const sheet = useCoverSheet(model.tops.some(s => s.company_id === 'amt'));
  return (
    <main className={css.home}>
      {list.length > 0 && <section className={css.todos} aria-label="เรื่องที่ต้องจัดการ">
        {list.map(t => (
          <button key={t.id} type="button" className={css.todo} style={{ borderLeftColor: BAR[t.tone] }} onClick={() => act(t)}>
            <span><b className={toneClass(t.tone)}>{t.count}</b> <span className={cx(css.mute, css.small)}>{t.unit}</span></span>
            <span className={css.strong}>{t.title}</span>
            <span className={css.todoDetail}>{t.detail}</span>
          </button>
        ))}
      </section>}
      <div className={css.titleRow}>
        <h1>หมวดเอกสาร</h1><span className={css.mute}>{model.tops.length} หมวด · {model.docs.length} รายการ</span><div className={css.spacer} />
        <button type="button" className={css.btn} onClick={() => openDialog({ kind: 'order', parent: null })}><Settings2 size={15} aria-hidden="true" />จัดการหมวด</button>
        <button type="button" className={css.btn} onClick={() => openDialog({ kind: 'newSection', parent: null })}><Plus size={15} aria-hidden="true" />เพิ่มหมวด</button>
      </div>
      <div className={css.cards}>
        {cards.map(({ s, link, text, alert }) => (
          <SectionButton key={s.id} link={link} onOpen={() => openSection(s)} className={css.card}>
            <Thumb section={s} sheetUrl={sheet} size={58} />
            <span className={css.cardText}>
              <span className={css.cardName}>{s.code !== 'H' && <><span className={css.code}>{s.code}</span>{' '}</>}{s.name}</span>
              <span className={cx(css.mute, css.small)}>{text}{alert && <> · <span className={cx(css.strong, toneClass(alert.tone))}>{alert.text}</span></>}</span>
            </span>
            {link && <ExternalLink size={16} color="#666666" aria-label="เปิดระบบอื่น" style={{ flex: 'none' }} />}
          </SectionButton>
        ))}
      </div>
    </main>
  );
}

export function PhoneHome() {
  const { model, openSection, openDialog } = useOhse(), act = useTodoAction();
  const [all, setAll] = useState(false);
  const list = useMemo(() => todos(model), [model]), cards = useMemo(() => model.tops.map(s => ({ s, ...summary(model, s) })), [model]);
  const sheet = useCoverSheet(model.tops.some(s => s.company_id === 'amt')), shown = all || list.length <= 3 ? list : list.slice(0, 2);
  return (
    <>
      <PhoneHeader />
      <main className={css.phoneMain}>
        {list.length > 0 && <section className={css.box} aria-label="เรื่องที่ต้องจัดการ">
          {shown.map(t => (
            <button key={t.id} type="button" className={css.phoneRow} onClick={() => act(t)}>
              <strong className={toneClass(t.tone)} style={{ flex: 'none', width: 34, fontSize: 24, fontWeight: 600, textAlign: 'center' }}>{t.count}</strong>
              <span className={css.phoneText}><span className={css.strong}>{t.title}</span><span className={css.mute}>{t.detail}</span></span>
            </button>
          ))}
          {shown.length < list.length && <button type="button" className={css.phoneRow} style={{ minHeight: 44, justifyContent: 'center', color: '#35587D', fontWeight: 600 }} onClick={() => setAll(true)}>ดูอีก {list.length - shown.length} เรื่อง</button>}
        </section>}
        <section className={css.box} aria-label="หมวดเอกสาร">
          {cards.map(({ s, link, count, alert }) => (
            <SectionButton key={s.id} link={link} onOpen={() => openSection(s)} className={css.phoneRow}>
              <Thumb section={s} sheetUrl={sheet} size={46} />
              <span className={css.phoneText}><span className={css.strong}>{s.code !== 'H' && <><span className={css.code}>{s.code}</span>{' '}</>}{s.name}</span>{alert && <span className={cx(css.strong, toneClass(alert.tone))}>{alert.text}</span>}</span>
              {link ? <ExternalLink size={16} color="#666666" aria-label="เปิดระบบอื่น" /> : <span className={css.mute}>{count || '–'}</span>}
            </SectionButton>
          ))}
        </section>
        <button type="button" className={css.btn} onClick={() => openDialog({ kind: 'order', parent: null })}><Settings2 size={15} aria-hidden="true" />จัดการหมวด</button>
      </main>
    </>
  );
}
