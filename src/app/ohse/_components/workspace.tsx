'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FetchError, Spinner, getJson, postJson, useCompany } from '@/app/inspect/_components/ui';
import { todayInBangkok } from '@/lib/ohse/dates';
import { buildModel, isMonitoringTop, sectionLink, type DocView, type SectionNode } from '@/lib/ohse/model';
import type { OhseWorkspace } from '@/lib/ohse/types';
import { AddDialog } from './add-dialog';
import { OhseContext, type DialogState, type OhseContextValue } from './context';
import { cx } from './bits';
import { Header, PhoneHeader } from './header';
import { Home, PhoneHome } from './home';
import { PhoneSection } from './phone';
import { PlanDialog } from './plan-dialog';
import { SectionPage } from './section';
import { CodeDialog, NewSectionDialog, OrderDialog, SectionDialog } from './section-dialogs';
import { Empty } from './tables';
import { usePlace } from './use-place';
import { OVERVIEW, useIsPhone, useNotice, useRecent, useView, viewHref } from './view';
import css from '../ohse.module.css';

const STALE_MS = 5 * 60 * 1000;

/** Loads the register of one company and keeps it fresh when the tab is opened again. */
export function Workspace({ company }: { company: string }) {
  const [data, setData] = useState<OhseWorkspace | null>(null), [today, setToday] = useState(todayInBangkok), [error, setError] = useState<{ text: string; retry: boolean } | null>(null);
  const loadedAt = useRef(0);
  const request = useCallback(() => getJson<{ data: OhseWorkspace }>(`/api/ohse/workspace?company=${company}`), [company]);
  const accept = useCallback((r: { data: OhseWorkspace }) => { loadedAt.current = Date.now(); setToday(todayInBangkok()); setData(r.data); setError(null); }, []);
  const refuse = useCallback((e: unknown) => setError({ text: e instanceof Error ? e.message : 'โหลดข้อมูลไม่สำเร็จ', retry: !(e instanceof FetchError && (e.status === 401 || e.status === 403)) }), []);
  const reload = useCallback(async () => accept(await request()), [accept, request]);
  useEffect(() => {
    let live = true;
    request().then(r => { if (live) accept(r); }, e => { if (live) refuse(e); });
    const back = () => { if (document.visibilityState === 'visible' && loadedAt.current && Date.now() - loadedAt.current > STALE_MS) request().then(r => { if (live) accept(r); }, () => { /* the page still shows what it has */ }); };
    document.addEventListener('visibilitychange', back);
    return () => { live = false; document.removeEventListener('visibilitychange', back); };
  }, [request, accept, refuse]);
  const phone = useIsPhone();
  if (!data) return (
    <div className={cx(css.root, css.page)}>
      {error ? <div className={css.home} style={{ maxWidth: 560, paddingTop: 80 }}><Empty title={error.text} action={error.retry ? <button type="button" className={css.btn} onClick={() => { setError(null); request().then(accept, refuse); }}>ลองอีกครั้ง</button> : <Link href="/" className={css.btn}>กลับหน้าหลัก</Link>} /></div> : <div style={{ paddingTop: 120 }}><Spinner label="กำลังโหลดเอกสาร…" /></div>}
    </div>
  );
  return <Loaded company={company} data={data} today={today} phone={phone} setData={setData} reload={reload} />;
}

function Loaded({ company, data, today, phone, setData, reload }: { company: string; data: OhseWorkspace; today: string; phone: boolean; setData: React.Dispatch<React.SetStateAction<OhseWorkspace | null>>; reload: () => Promise<void> }) {
  const { companyName } = useCompany();
  const model = useMemo(() => buildModel(data, today), [data, today]), nav = useView(), { view, go, leave } = nav, { notice, say, fail, clear } = useNotice(), recent = useRecent(company);
  const [dialog, setDialog] = useState<DialogState | null>(null), closeDialog = useCallback(() => setDialog(null), [setDialog]);
  const place = usePlace(model, view), change = useCallback((apply: (w: OhseWorkspace) => OhseWorkspace) => setData(w => w && apply(w)), [setData]);
  const panelOpen = !!view.doc || view.round, addRecent = recent.add;

  const openDoc = useCallback<OhseContextValue['openDoc']>((d: DocView, patch) => {
    addRecent(d.id);
    go({ ...patch, doc: d.id, round: false }, panelOpen && !patch?.section ? { replace: true } : { mark: 'panel' });
  }, [addRecent, go, panelOpen]);
  const closePanel = useCallback(() => leave('panel', { doc: '', round: false, ...(view.round ? { item: phone ? view.item : '', month: 0 } : {}), ...(view.section || view.query ? {} : { section: place.section?.code || '' }), ...(place.results ? { year: place.year } : {}) }), [leave, view, phone, place.section, place.results, place.year]);
  const openSection = useCallback((s: SectionNode) => {
    const link = sectionLink(model, s);
    if (link) window.open(link.href, '_blank', 'noopener'); else if (s.kind === 'link') setDialog({ kind: 'section', section: s }); else go({ ...OVERVIEW, section: s.code });
  }, [model, go, setDialog]);
  const setVisible = useCallback((s: SectionNode, visible: boolean) => {
    const put = async (v: boolean) => {
      const show = (x: boolean) => change(w => ({ ...w, sections: w.sections.map(r => (r.id === s.id ? { ...r, employee_visible: x } : r)) }));
      show(v);
      try { await postJson(`/api/ohse/sections/${s.id}`, { company_id: company, employee_visible: v }, 'PATCH'); return true; } catch (e) { show(!v); fail(e); return false; }
    };
    void put(visible).then(ok => { if (ok) say(`${s.code} ${s.name} ${visible ? 'ให้พนักงานเห็นแล้ว' : 'เห็นเฉพาะทีม SHE แล้ว'}`, () => void put(!visible)); });
  }, [change, company, fail, say]);
  const copyLink = useCallback(async (d: DocView) => {
    const top = model.byId.get(d.section.path[0])!, url = `${window.location.origin}${viewHref({ ...OVERVIEW, section: isMonitoringTop(top) && d.section.kind === 'monitoring' ? top.code : d.section.code, doc: d.id })}&c=${company}`;
    const name = d.number || d.name;
    if (phone && navigator.share) { try { await navigator.share({ title: `${name} ${d.number ? d.name : ''}`.trim(), url }); } catch { /* closed without sending */ } return; }
    try { await navigator.clipboard.writeText(url); say(`คัดลอกลิงก์ของ ${name} แล้ว`); } catch { fail(new Error(`คัดลอกไม่สำเร็จ ลิงก์คือ ${url}`)); }
  }, [model, company, phone, say, fail]);

  const value: OhseContextValue = { ...nav, company, model, phone, recent: recent.ids, openDialog: setDialog, closeDialog, openDoc, closePanel, openSection, say, fail, reload, setVisible, copyLink };
  // a file dropped anywhere opens the add dialog instead of leaving the page
  const [dragging, setDragging] = useState(false), canAdd = model.sections.length > 0 && !dialog, hasFiles = (e: React.DragEvent) => e.dataTransfer.types.includes('Files');
  return (
    <OhseContext.Provider value={value}>
      <div className={cx(css.root, css.page, phone && css.phone)}
        onDragOver={e => { if (hasFiles(e)) { e.preventDefault(); if (canAdd) setDragging(true); } }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
        onDrop={e => { if (!hasFiles(e)) return; e.preventDefault(); setDragging(false); if (canAdd) setDialog({ kind: 'add', start: { files: [...e.dataTransfer.files] } }); }}>
        {!phone && <Header />}
        {view.doc && !place.doc && <div className={css.strip}><strong>ไม่พบเอกสารตามลิงก์ อาจถูกลบไปแล้ว หรือเป็นของบริษัทอื่น</strong><button type="button" className={cx(css.btn, css.slim)} onClick={() => go({ doc: '' }, { replace: true })}>ปิด</button></div>}
        {!model.sections.length ? <>{phone && <PhoneHeader />}<div className={css.home} style={{ maxWidth: 640 }}><Empty title={`${companyName} ยังไม่มีหมวดเอกสาร`}>ติดต่อผู้ดูแลระบบเพื่อตั้งค่าโครงสร้างหมวดเอกสาร</Empty></div></>
          : place.kind === 'home' ? phone ? <PhoneHome /> : <Home /> : phone ? <PhoneSection place={place} onChange={change} /> : <SectionPage place={place} onChange={change} />}
        {dragging && <div className={css.veil} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}><div className={cx(css.drop, css.dropBig)} style={{ width: 460 }}><strong>วางไฟล์เพื่อเพิ่มเอกสาร</strong></div></div>}
        {dialog?.kind === 'add' && <AddDialog start={dialog.start} here={place.section} />}
        {dialog?.kind === 'section' && <SectionDialog section={dialog.section} />}
        {dialog?.kind === 'newSection' && <NewSectionDialog parent={dialog.parent} />}
        {dialog?.kind === 'order' && <OrderDialog parent={dialog.parent} />}
        {dialog?.kind === 'plan' && <PlanDialog start={dialog.year} />}
        {dialog?.kind === 'code' && <CodeDialog />}
        {notice && <div role={notice.tone === 'error' ? 'alert' : 'status'} className={css.toast} data-tone={notice.tone}><span>{notice.text}</span>{notice.undo && <button type="button" onClick={() => { const undo = notice.undo!; clear(); undo(); }}>เลิกทำ</button>}</div>}
      </div>
    </OhseContext.Provider>
  );
}
