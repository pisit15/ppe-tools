"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ROLE_SHORT } from "@/lib/permit/board";
import { draftApprovers, draftData, draftIssues, draftTemplates, hasContent, isRequester, OTHER_AREA, signersFor, workerLines, type Draft, type DraftContext, type DraftFile } from "@/lib/permit/draft";
import { fieldShort as controlName, GENERAL_CODE, GENERAL_ICON, hazardShort, riskOf, RISK_TYPES, workName } from "@/lib/permit/form-meta";
import { labelPeople } from "@/lib/permit/people";
import { controlsOf, formStep, hazardKey, isTickForm, type PermitIssue } from "@/lib/permit/readiness";
import { addDays, bkkTime, DAY, dayStart, isClock, isDay, longDay } from "@/lib/permit/time";
import { requiredRoles, ROLE_LABELS, type Permit, type PermitForm, type PermitRow, type PermitTemplate, type PermitVisit } from "@/lib/permit/types";
import { errorText, permitApi } from "./api";
import FormStep from "./FormStep";
import PaperDrawer from "./PaperDrawer";
import PermitContent, { clashText, useClashes } from "./PermitContent";
import SignaturePad, { newSigning, signingHint } from "./SignaturePad";
import { Choice, HazardIcon, Icon, PATHS, Picker, usePermitTools } from "./ui";
import type { DraftStore } from "./useDraft";

const clock = (v: string) => { const n = v.replace(/\D/g, "").slice(0, 4); return n.length > 2 ? `${n.slice(0, 2)}:${n.slice(2)}` : n; };
/** "ขาด พื้นที่", but labels that already are a sentence stand alone. */
const lacking = (label: string) => (/^(เลือก|ยืนยัน|ข้อ )|ต้อง|ไม่ครบ|ไม่ได้$/.test(label) ? label : `ขาด ${label}`);
const SPANS: [string, string, string][] = [["08:00", "17:00", "ทั้งวัน"], ["08:00", "12:00", "เช้า"], ["13:00", "17:00", "บ่าย"]];
const HAZARDS = formStep(GENERAL_CODE);

export default function PermitEditor({ store, ctx, step, onStep, onLeave, onSent, onCopy }: {
  store: DraftStore; ctx: DraftContext; step: string; onStep: (step: string, replace?: boolean) => void; onLeave: (msg?: string) => void; onSent: (p: Permit) => void; onCopy: (id: string) => void;
}) {
  const { now, toast } = usePermitTools();
  const { change, store: save } = store, d = store.draft!;
  const [paper, setPaper] = useState(false), [discard, setDiscard] = useState(false);
  const issues = useMemo(() => draftIssues(d, ctx, now), [d, ctx, now]), data = useMemo(() => draftData(d, ctx), [d, ctx]);
  const templates = draftTemplates(d, ctx), general = data.forms.find(f => f.template.code === GENERAL_CODE && isTickForm(f));
  const steps = [{ key: "work", label: "งาน" }, { key: "crew", label: "คนและเครื่องมือ" }, ...templates.map(t => ({ key: formStep(t.code), label: t.code === GENERAL_CODE && general ? "อันตราย" : workName(t.code, t.name) })), { key: "send", label: "ตรวจทานและส่ง" }];
  const index = Math.max(0, steps.findIndex(s => s.key === step)), here = steps[index], missing = issues.filter(i => i.step === here.key), sending = here.key === "send";
  const clashes = useClashes(data.location, data.startsAt, data.endsAt, d.id);

  const target = useRef("");
  function toStep(key: string, id = "") {
    target.current = id;
    // Moving on is when the server gets its copy. Without a connection the draft is still safe on this device.
    if (store.current()?.dirty && hasContent(store.current()!)) save().catch(() => undefined);
    if (key !== here.key) onStep(key);
    else if (id) focusField(id);
  }
  useEffect(() => { if (target.current) { focusField(target.current); target.current = ""; } }, [here.key]);
  useEffect(() => { if (!discard) return; const t = setTimeout(() => setDiscard(false), 4000); return () => clearTimeout(t); }, [discard]);
  const answer = useCallback((code: string, patch: Record<string, string>) => change(x => ({ answers: { ...x.answers, [code]: { ...(x.answers[code] || {}), ...patch } } })), [change]);

  async function leave() {
    if (!hasContent(d)) { store.put(null); onLeave(); return; }
    if (!d.dirty) { onLeave(); return; }
    try { await save(); onLeave("เก็บเป็นร่างไว้แล้ว กลับมากรอกต่อได้"); }
    catch (e) { onLeave(); toast(`เก็บร่างไว้ในเครื่องนี้แล้ว แต่ยังขึ้นระบบไม่ได้: ${errorText(e)}`, "error"); }
  }
  async function drop() {
    if (!discard) { setDiscard(true); return; }
    try {
      if (d.id) { const saved = store.current()!; await permitApi(`permits/${d.id}`, ctx.company, "POST", { action: "cancel", version: saved.version, note: "ทิ้งร่าง" }); }
      store.put(null); onLeave("ทิ้งร่างแล้ว");
    } catch (e) { toast(errorText(e), "error"); }
  }
  const status = store.saving ? "กำลังบันทึกร่าง" : store.failed ? "ยังขึ้นระบบไม่ได้ เก็บไว้ในเครื่องนี้แล้ว" : d.dirty || !d.savedAt ? "เก็บไว้ในเครื่องนี้แล้ว" : `บันทึกร่างแล้ว ${bkkTime(d.savedAt)}`;
  const reopened = d.returned !== undefined;
  const discardLink = !reopened && hasContent(d) && <button type="button" className="wp-lnk wp-drop" onClick={() => void drop()}>{discard ? "แตะอีกครั้งเพื่อทิ้งร่าง" : "ทิ้งร่าง"}</button>;
  return <>
    <header className="wp-hd"><button type="button" className="wp-btn sm wp-ibtn" aria-label="เก็บร่าง แล้วออก" onClick={() => void leave()}><Icon d={PATHS.back} size={16} /><span className="wp-lbl">เก็บร่าง แล้วออก</span></button><h1 className="short">{reopened ? "แก้คำขอ" : "ขอใบอนุญาตทำงาน"}</h1>
      {d.from?.label && <span className="wp-pill wp-k-ready">{d.from.label}</span>}<span className="wp-grow" />
      {ctx.company === "amt" && templates.length > 0 && <button type="button" className="wp-btn sm wp-ibtn" aria-label="ดูแบบฟอร์มจริง" onClick={() => setPaper(true)}><Icon d={PATHS.paper} size={16} /><span className="wp-lbl">ดูแบบฟอร์มจริง</span></button>}</header>
    {reopened && <div className="wp-warn" role="status"><Icon d={PATHS.warn} size={20} /><div><b>ส่งกลับมาให้แก้</b><div>{d.returned}</div></div></div>}
    <nav aria-label="ขั้นตอนคำขอ"><p className="wp-mob wp-note" style={{ marginBottom: 6, fontWeight: 600 }}>ขั้น {index + 1} จาก {steps.length} {here.label}</p>
      <div className="wp-sps">{steps.map((s, i) => {
        const n = issues.filter(x => x.step === s.key).length, last = s.key === "send", ok = !n && !last;
        return <button type="button" key={s.key} className={`wp-sp${i === index ? " on" : ""}${ok ? " ok" : ""}`} aria-current={i === index ? "step" : undefined} aria-label={s.label} onClick={() => toStep(s.key)}><i aria-hidden="true">{ok ? "✓" : i + 1}</i><span>{s.label}<small>{last ? (issues.length ? `ขาดอีก ${issues.length}` : "พร้อมส่ง") : n ? `ขาด ${n}` : "ครบ"}</small></span></button>;
      })}</div></nav>

    {here.key === "work" && <WorkStep d={d} ctx={ctx} change={change} clashes={clashes.map(clashText)} roles={requiredRoles(data)} onCopy={onCopy} />}
    {here.key === "crew" && <CrewStep d={d} ctx={ctx} change={change} save={save} />}
    {here.key === HAZARDS && general && <HazardStep form={general} raw={d.answers[GENERAL_CODE] || {}} onAnswer={x => answer(GENERAL_CODE, x)} />}
    {templates.filter(t => formStep(t.code) === here.key && !(t.code === GENERAL_CODE && general)).map(t => <FormStep key={t.id} template={t} raw={d.answers[t.code] || {}} filled={data.forms.find(f => f.template.code === t.code)!.answers} fromGeneral={Boolean(general) && !isTickForm({ template: t, answers: {} })} onAnswer={x => answer(t.code, x)} />)}

    {sending ? <div className="wp-pv">
      <PermitContent data={data} clashes={clashes} live draft title={d.title.trim() || "ยังไม่ได้ตั้งชื่องาน"} />
      <div className="wp-side"><SendPanel issues={issues} data={data} onFix={i => toStep(i.step, i.id)} onSend={async image => {
        const saved = await save();
        const r = await permitApi<{ data: Permit }>(`permits/${saved.id}`, ctx.company, "POST", { action: "submit", version: saved.version, signature: image, confirm: true, note: "" });
        onSent(r.data);
      }} /></div>
    </div>
      : <footer className="wp-foot"><div className="wp-mob wp-m1"><span>{missing.length ? <button type="button" className="wp-lnk" onClick={() => focusField(missing[0].id)}>{`${lacking(missing[0].label)}${missing.length > 1 ? ` และอีก ${missing.length - 1}` : ""}`}</button> : "ขั้นนี้ครบแล้ว"}</span>{discardLink}</div>
        <div className="wp-miss">{missing.length ? <><span style={{ fontWeight: 600 }}>ขั้นนี้ยังขาด</span>{missing.slice(0, 3).map(m => <button type="button" key={`${m.id}${m.label}`} className="wp-lnk" onClick={() => focusField(m.id)}>{m.label}</button>)}{missing.length > 3 && <span className="wp-note">และอีก {missing.length - 3}</span>}</> : <span style={{ color: "#2C5C25", fontWeight: 600 }}>ขั้นนี้ครบแล้ว</span>}
          <span className="wp-note wp-sv" role="status">{status}</span>{discardLink}</div>
        {index > 0 && <button type="button" className="wp-btn" onClick={() => toStep(steps[index - 1].key)}>ย้อนกลับ</button>}
        <button type="button" className="wp-btn pri" style={{ minWidth: 128 }} onClick={() => toStep(steps[index + 1].key)}>{index === steps.length - 2 ? "ไปตรวจทาน" : "ถัดไป"}</button></footer>}
    {paper && <PaperDrawer data={data} onClose={() => setPaper(false)} />}
  </>;
}
function focusField(id: string) {
  requestAnimationFrame(() => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    el.focus({ preventScroll: true });
  });
}
type Change = DraftStore["change"];

function WorkStep({ d, ctx, change, clashes, roles, onCopy }: { d: Draft; ctx: DraftContext; change: Change; clashes: string[]; roles: ReturnType<typeof requiredRoles>; onCopy: (id: string) => void }) {
  const { nameOf, today } = usePermitTools(), tomorrow = addDays(today, 1);
  const active = new Map(ctx.templates.filter(t => t.active).map(t => [t.code, t] as [string, PermitTemplate]));
  const types = ctx.company === "amt"
    ? RISK_TYPES.map(r => ({ ...r, ready: active.has(r.code) }))
    : [...active.values()].map(t => ({ code: t.code, name: workName(t.code, t.name), rule: t.code, icon: riskOf(t.code)?.icon || GENERAL_ICON, ready: true }));
  const { approvers, choose, area } = draftApprovers(d, roles.length ? roles : ["area_owner", "safety"], ctx);
  const line = (roles.length ? roles : (["area_owner", "safety"] as const)).filter(r => approvers[r]).map(r => `${nameOf(approvers[r])} (${ROLE_SHORT[r]})`);
  const other = d.day !== today && d.day !== tomorrow, sameDay = d.day === d.endDay, backwards = isClock(d.start) && isClock(d.end) && sameDay && d.end <= d.start;
  const setDay = (day: string) => change(x => ({ day, endDay: addDays(day, Math.max(0, Math.round((dayStart(x.endDay) - dayStart(x.day)) / DAY))) }));
  const areas = [...ctx.locations].sort((a, b) => a.name.localeCompare(b.name, "th", { numeric: true })).map(l => ({ value: l.id, label: l.name, hint: l.department }));
  return <div className="wp-two">
    <section className="wp-card wp-box" aria-label="งาน">
      <div className="wp-fld"><label className="wp-lab" htmlFor="f-title">ชื่องาน</label><input className="wp-in" id="f-title" maxLength={200} placeholder="เช่น ซ่อมรอยรั่วหลังคา" value={d.title} onChange={e => change({ title: e.target.value })} /></div>
      <fieldset id="f-types" tabIndex={-1}><legend className="wp-lab">{ctx.company === "amt" ? "มีงานเสี่ยงสูงไหม" : "ลักษณะงาน"} <small>เลือกได้หลายข้อ</small></legend>
        <div className="wp-tiles">{types.map(t => {
          const list = t.ready ? d.codes : d.paper, on = list.includes(t.code), next = on ? list.filter(x => x !== t.code) : [...list, t.code];
          return <label key={t.code} className={`wp-tile${t.ready ? "" : " pap"}${on ? " on" : ""}`}><input className="wp-vh" type="checkbox" checked={on} onChange={() => change(t.ready ? { codes: next } : { paper: next })} /><Icon d={t.icon} size={22} /><span><b>{t.name}</b><small>{t.rule}</small>{!t.ready && <span className="wp-pt">ใบกระดาษ</span>}</span></label>;
        })}</div>
        {!types.length && <p className="wp-note">บริษัทนี้ยังไม่มีแบบฟอร์มที่เปิดใช้ ติดต่อผู้ดูแล SHE</p>}
        {d.paper.length > 0 && <div className="wp-warn" style={{ marginTop: 10 }} role="status"><Icon d={PATHS.warn} size={20} /><div><b>{d.paper.map(c => `${workName(c)} ต้องใช้แบบ ${c}`).join(" และ ")}</b><div>แบบนี้ยังไม่เปิดใช้ในระบบ งานนี้ต้องใช้ชุดใบกระดาษไปก่อน</div></div></div>}
        {ctx.company === "amt" && !d.paper.length && <p className="wp-note" style={{ marginTop: 8 }}>{d.codes.length ? `แนบแบบ ${GENERAL_CODE} งานทั่วไปให้ด้วยเสมอ` : `ไม่เลือกข้อไหน = งานทั่วไป ใช้แบบ ${GENERAL_CODE}`}</p>}</fieldset>
      <div className="wp-g2">
        <div className="wp-fld"><label className="wp-lab" htmlFor="f-area">พื้นที่</label>
          <Picker id="f-area" label="พื้นที่" value={d.area} placeholder="เลือกพื้นที่" options={[...areas, { value: OTHER_AREA, label: areas.length ? "พื้นที่อื่น พิมพ์เอง" : "พิมพ์ชื่อพื้นที่เอง" }]} onChange={v => change({ area: v, approvers: {} })} />
          {d.area === OTHER_AREA && <input className="wp-in" style={{ marginTop: 8 }} aria-label="ชื่อพื้นที่" maxLength={200} placeholder="ชื่อพื้นที่" value={d.areaText} onChange={e => change({ areaText: e.target.value })} />}
          <p className="wp-note" style={{ marginTop: 6 }}>{line.length ? `ส่งถึง ${line.join(" แล้วต่อด้วย ")}` : "เลือกพื้นที่แล้ว ผู้อนุมัติจะขึ้นให้เอง"}</p></div>
        <div className="wp-fld"><label className="wp-lab" htmlFor="f-spot">จุดทำงาน <small>ถ้ามี</small></label><input className="wp-in" id="f-spot" maxLength={120} placeholder="เช่น หลังคา แนวเสา C4" value={d.spot} onChange={e => change({ spot: e.target.value })} /></div>
      </div>
      {choose.length > 0 && <div className="wp-g2">{choose.map(role => {
        const people = labelPeople(signersFor(ctx, role).map(m => ({ key: m.actor_key, name: m.display_name })));
        return <div className="wp-fld" key={role}><label className="wp-lab" htmlFor={`f-${role}`}>{ROLE_LABELS[role]}ที่จะอนุมัติ {area && role !== "project_manager" && <small>{isRequester(ctx, area[role]) ? "คุณเป็นผู้ขอ จึงต้องให้คนอื่นอนุมัติ" : "คนเดิมของพื้นที่นี้ถูกถอนสิทธิ์แล้ว"}</small>}</label>
          {people.length ? <Picker id={`f-${role}`} label={`${ROLE_LABELS[role]}ที่จะอนุมัติ`} value={d.approvers[role] || ""} placeholder="เลือกคน" options={people.map(p => ({ value: p.key, label: p.label }))} onChange={v => change(x => ({ approvers: { ...x.approvers, [role]: v } }))} /> : <p className="wp-un" id={`f-${role}`} tabIndex={-1}>ยังไม่มีใครได้รับสิทธิ์นี้ ติดต่อผู้ดูแล SHE</p>}</div>;
      })}</div>}
      <div className="wp-fld"><span className="wp-lab" id="l-when">วันและเวลา</span>
        <div className="wp-when">
          <div className="wp-seg" role="group" aria-labelledby="l-when">{[today, tomorrow].map((day, i) => <button type="button" key={day} className={d.day === day ? "on" : ""} aria-pressed={d.day === day} onClick={() => setDay(day)}>{i ? "พรุ่งนี้" : "วันนี้"}<small>{longDay(day, today)}</small></button>)}
            <label className={`wp-date${other ? " on" : ""}`}><span>วันอื่น<small>{other && isDay(d.day) ? longDay(d.day, today) : "เลือกวัน"}</small></span><input type="date" aria-label="เลือกวันอื่น" min={today} value={d.day} onChange={e => { if (isDay(e.target.value)) setDay(e.target.value); }} /></label></div>
          <div className="wp-clock"><input className="wp-in" inputMode="numeric" maxLength={5} aria-label="เวลาเริ่ม" id="f-from" value={d.start} onChange={e => change({ start: clock(e.target.value) })} />ถึง<input className="wp-in" inputMode="numeric" maxLength={5} aria-label="เวลาเลิก" id="f-to" value={d.end} onChange={e => change({ end: clock(e.target.value) })} /></div>
          <div className="wp-seg" role="group" aria-label="ช่วงเวลา">{SPANS.map(([a, b, label]) => { const on = d.start === a && d.end === b && sameDay; return <button type="button" key={label} className={on ? "on" : ""} aria-pressed={on} onClick={() => change(x => ({ start: a, end: b, endDay: x.day }))}>{label}</button>; })}</div>
        </div>
        {backwards && <div className="wp-warn" style={{ marginTop: 10 }} role="status"><div>เลิก {d.end} ก่อนเวลาเริ่ม {d.start} ถ้าเป็นงานข้ามคืน <button type="button" className="wp-lnk" onClick={() => change(x => ({ endDay: addDays(x.day, 1) }))}>ให้เลิก {d.end} ของวันถัดไป</button></div></div>}
        {!backwards && (sameDay ? <button type="button" className="wp-lnk" onClick={() => change(x => ({ endDay: addDays(x.day, 1) }))}>ข้ามคืนหรือหลายวัน</button>
          : <div className="wp-when" style={{ marginTop: 8 }}><label className="wp-lab" htmlFor="f-endday" style={{ margin: 0 }}>เลิกวันที่</label><input className="wp-in" id="f-endday" type="date" style={{ width: "auto" }} min={d.day} value={d.endDay} onChange={e => { if (isDay(e.target.value)) change({ endDay: e.target.value }); }} /><button type="button" className="wp-lnk" onClick={() => change(x => ({ endDay: x.day }))}>เลิกวันเดียวกัน</button></div>)}
        {clashes.length > 0 && <div className="wp-warn" style={{ marginTop: 10 }} role="status"><Icon d={PATHS.warn} size={20} /><div><b>มีงานอื่นในพื้นที่นี้ช่วงเดียวกัน</b>{clashes.map(c => <div key={c}>{c}</div>)}</div></div>}</div>
      <div className="wp-fld"><label className="wp-lab" htmlFor="f-detail">จะทำอะไรบ้าง</label><textarea className="wp-in" id="f-detail" rows={2} maxLength={5000} placeholder="สิ่งที่จะทำ วิธีทำ และขอบเขต" value={d.detail} onChange={e => change({ detail: e.target.value })} /></div>
      <fieldset id="f-fire" tabIndex={-1}><legend className="wp-lab">กระทบระบบดับเพลิงไหม <small>เช่น ต้องปิดตัวตรวจจับควัน หรือหัวฉีดน้ำ</small></legend>
        <Choice name="fire" value={d.fire} onChange={v => change({ fire: v as Draft["fire"] })} options={[{ value: "no", label: "ไม่กระทบ" }, { value: "yes", label: "กระทบ" }]} />
        {d.fire === "yes" && <div style={{ marginTop: 10 }}><label className="wp-lab" htmlFor="f-firetext">ระบบไหน ช่วงไหน</label><input className="wp-in" id="f-firetext" maxLength={1500} placeholder="เช่น ปิดตัวตรวจจับควัน โซน 3 ช่วง 13:00–16:30" value={d.fireText} onChange={e => change({ fireText: e.target.value })} /></div>}</fieldset>
    </section>
    {!d.from && !d.no && <FillIn d={d} ctx={ctx} change={change} onCopy={onCopy} />}
  </div>;
}

/** What the system already knows: contractors cleared to enter, and the person's own earlier permits. */
function FillIn({ d, ctx, change, onCopy }: { d: Draft; ctx: DraftContext; change: Change; onCopy: (id: string) => void }) {
  const { company, today, toast } = usePermitTools();
  const [visits, setVisits] = useState<PermitVisit[]>([]), [old, setOld] = useState<PermitRow[]>([]), [all, setAll] = useState(false), [used, setUsed] = useState("");
  useEffect(() => {
    let live = true;
    permitApi<{ data: PermitVisit[] }>("visits", company).then(r => { if (live) setVisits(r.data); }).catch(() => undefined);
    permitApi<{ data: PermitRow[] }>("permits?sort=no&dir=desc", company).then(r => {
      if (!live) return;
      const seen = new Set<string>();
      setOld(r.data.filter(p => p.created_by === ctx.actor.key && p.permit_no && !seen.has(p.title) && seen.add(p.title)).slice(0, 3));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [company, ctx.actor.key]);
  async function use(v: PermitVisit) {
    try {
      const { workers = [] } = (await permitApi<{ data: PermitVisit }>(`visits/${v.id}`, company)).data;
      const area = v.areas.map(a => ctx.locations.find(l => l.name === a)?.id).find(Boolean);
      change(x => ({ company: v.company, day: v.day, endDay: v.day, start: v.from, end: v.to, workers: workers.join("\n"), spot: v.spot || x.spot, phone: x.phone || v.phone, ...(area ? { area, areaText: "", approvers: {} } : v.areas[0] ? { area: OTHER_AREA, areaText: v.areas.join(", ") } : {}) }));
      setUsed(v.id);
      toast(`เติมบริษัท ${v.areas.length ? "พื้นที่ " : ""}เวลา และรายชื่อ ${workers.length} คนให้แล้ว`);
    } catch (e) { toast(errorText(e), "error"); }
  }
  if (!visits.length && !old.length) return null;
  const list = all ? visits : visits.slice(0, 3);
  return <aside className="wp-card wp-src" aria-label="เติมข้อมูลให้"><h2>ไม่ต้องกรอกใหม่</h2>
    {visits.length > 0 && <p className="wp-note" style={{ paddingBottom: 8 }}>ผู้รับเหมาที่ได้อนุมัติให้เข้าพื้นที่แล้ว</p>}
    {list.map(v => <div className="wp-sr" key={v.id}><div><b style={{ fontWeight: 600 }}>{v.company}</b><div className="wp-note">{[v.areas.join(", ") || v.spot, `${v.day === today ? "วันนี้" : "พรุ่งนี้"} ${v.from}–${v.to}`, `${v.people}\u00a0คน`].filter(Boolean).join(" · ")}</div></div><button type="button" className="wp-btn sm" onClick={() => void use(v)}>{used === v.id && d.company === v.company ? "ใช้อยู่" : "ใช้"}</button></div>)}
    {visits.length > list.length && <button type="button" className="wp-lnk" onClick={() => setAll(true)}>ดูอีก {visits.length - list.length} รายการ</button>}
    {old.length > 0 && <p className="wp-note" style={{ padding: "12px 0 8px", ...(visits.length ? { borderTop: "1px solid var(--hair)" } : {}) }}>ใบเดิมของคุณ</p>}
    {old.map(p => <div className="wp-sr" key={p.id}><div><b style={{ fontWeight: 600 }}>{p.title}</b><div className="wp-note">{p.permit_no} · {p.location}</div></div><button type="button" className="wp-btn sm" onClick={() => onCopy(p.id)}>ใช้</button></div>)}
  </aside>;
}

const MAX_FILE = 350000;
/** Photos are made smaller here so a phone picture fits; other files must already be small enough. */
async function readFile(f: File): Promise<DraftFile> {
  let blob: Blob = f, type = f.type;
  if (type.startsWith("image/") && (f.size > MAX_FILE || !["image/png", "image/jpeg"].includes(type))) {
    const picture = await createImageBitmap(f, { imageOrientation: "from-image" }).catch(() => { throw new Error(`เปิดรูป ${f.name} ไม่ได้`); });
    type = "image/jpeg";
    for (const [side, quality] of [[1800, 0.8], [1400, 0.72], [1000, 0.65], [800, 0.5]]) {
      const fit = Math.min(1, side / Math.max(picture.width, picture.height)), c = document.createElement("canvas");
      c.width = Math.round(picture.width * fit); c.height = Math.round(picture.height * fit);
      c.getContext("2d")!.drawImage(picture, 0, 0, c.width, c.height);
      const out = await new Promise<Blob | null>(done => c.toBlob(done, type, quality));
      if (out) blob = out;
      if (blob.size <= MAX_FILE) break;
    }
  }
  if (!["application/pdf", "image/png", "image/jpeg"].includes(type)) throw new Error(`${f.name} ใช้ไม่ได้ แนบได้เฉพาะรูปและ PDF`);
  if (blob.size > MAX_FILE) throw new Error(`${f.name} ใหญ่เกิน 350 KB ย่อไฟล์ก่อน หรือถ่ายเป็นรูปแทน`);
  const data = await new Promise<string>((done, fail) => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.onerror = () => fail(new Error(`อ่าน ${f.name} ไม่สำเร็จ`)); r.readAsDataURL(new Blob([blob], { type })); });
  return { id: crypto.randomUUID(), name: type === f.type ? f.name : f.name.replace(/\.[^.]*$/, "") + ".jpg", type, data };
}
function CrewStep({ d, ctx, change, save }: { d: Draft; ctx: DraftContext; change: Change; save: DraftStore["store"] }) {
  const { toast } = usePermitTools(), [busy, setBusy] = useState(false), n = workerLines(d.workers).length;
  async function attach(list: FileList | null) {
    if (!list?.length) return;
    if (d.files.length + list.length > 8) { toast("แนบได้สูงสุด 8 ไฟล์", "error"); return; }
    setBusy(true);
    try {
      const files: DraftFile[] = [];
      for (const f of Array.from(list)) files.push(await readFile(f));
      change(x => ({ files: [...x.files, ...files] }));
      await save();
    } catch (e) { toast(errorText(e), "error"); }
    finally { setBusy(false); }
  }
  return <section className="wp-card wp-box" aria-label="คนและเครื่องมือ" style={{ maxWidth: 940 }}>
    <div className="wp-g2"><div className="wp-fld"><label className="wp-lab" htmlFor="f-co">บริษัทหรือแผนกที่ทำงาน</label><input className="wp-in" id="f-co" maxLength={200} value={d.company} placeholder="เช่น บริษัท หลังคาดี จำกัด" disabled={ctx.actor.requesterType === "contractor"} onChange={e => change({ company: e.target.value })} /></div>
      <div className="wp-fld"><label className="wp-lab" htmlFor="f-phone">เบอร์ติดต่อหัวหน้างาน</label><input className="wp-in" id="f-phone" type="tel" maxLength={80} value={d.phone} onChange={e => change({ phone: e.target.value })} /></div></div>
    <div className="wp-fld"><label className="wp-lab" htmlFor="f-names">ผู้ปฏิบัติงาน <small>{n ? `${n} คน` : "คนละบรรทัด"}</small></label><textarea className="wp-in" id="f-names" rows={Math.min(12, Math.max(4, n + 1))} maxLength={5000} placeholder={"สมชาย หัวหน้างาน\nสมศักดิ์ ช่าง"} value={d.workers} onChange={e => change({ workers: e.target.value })} /><p className="wp-note" style={{ marginTop: 6 }}>วางรายชื่อที่ผู้รับเหมาส่งมาทาง LINE ได้เลย</p></div>
    <div className="wp-fld"><label className="wp-lab" htmlFor="f-tools">เครื่องมือและอุปกรณ์ที่ใช้</label><input className="wp-in" id="f-tools" maxLength={2000} placeholder="เช่น สว่าน ไขควง ปืนยิงซิลิโคน" value={d.tools} onChange={e => change({ tools: e.target.value })} /></div>
    <div className="wp-fld" id="f-files" tabIndex={-1}><span className="wp-lab">เอกสารและรูป <small>JSA ใบอบรม รูปหน้างาน</small></span>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}><label className={`wp-btn${busy ? " off" : ""}`}>{busy ? "กำลังแนบ" : "แนบไฟล์หรือถ่ายรูป"}<input className="wp-vh" type="file" multiple accept="image/*,application/pdf" disabled={busy} onChange={e => { void attach(e.target.files); e.target.value = ""; }} /></label><span className="wp-note">รูปจากมือถือระบบย่อขนาดให้เอง PDF ไม่เกิน 350 KB</span></div>
      {d.files.length > 0 && <ul className="wp-fl" style={{ marginTop: 8 }}>{d.files.map(f => <li key={f.id}>{f.name}{f.data && !busy && <small className="wp-un">ยังไม่ขึ้นระบบ</small>}<button type="button" className="wp-x" aria-label={`เอา ${f.name} ออก`} onClick={() => change(x => ({ files: x.files.filter(y => y.id !== f.id) }))}><Icon d={PATHS.close} size={16} /></button></li>)}</ul>}</div>
    <label className="wp-ck"><input type="checkbox" checked={d.project} onChange={e => change({ project: e.target.checked })} />เป็นงานโครงการ ให้ผู้จัดการโครงการอนุมัติด้วย</label>
  </section>;
}

function HazardStep({ form, raw, onAnswer }: { form: PermitForm; raw: Record<string, string>; onAnswer: (patch: Record<string, string>) => void }) {
  const fields = form.template.config.fields, hazards = fields.filter(f => f.id.startsWith("hazard_")), code = form.template.code;
  const on = hazards.filter(h => raw[h.id] === "yes"), open = hazards.filter(h => !raw[h.id]);
  const extra = fields.filter(f => (f.id === "hazards" || f.id === "additional") && !f.required), [more, setMore] = useState(extra.some(f => raw[f.id]));
  function toggle(id: string) {
    // Once the rest has been confirmed absent, taking one away is a "no" as well.
    onAnswer({ [id]: raw[id] === "yes" ? (open.length ? "" : "no") : "yes" });
  }
  return <section className="wp-card wp-box" aria-label="อันตราย">
    <fieldset><legend className="wp-lab" style={{ fontSize: 17 }}>งานนี้มีอันตรายอะไรบ้าง <small>แบบ {code} หัวข้อ B</small></legend>
      <div className="wp-hzs">{hazards.map(h => { const yes = raw[h.id] === "yes", no = raw[h.id] === "no"; return <label key={h.id} className={`wp-hz${yes ? " on" : no ? " no" : ""}`}><input className="wp-vh" type="checkbox" checked={yes} onChange={() => toggle(h.id)} /><HazardIcon id={hazardKey(h.id)} size={44} />{hazardShort(h)}{(yes || no) && <span className="wp-tag">{yes ? "✓" : "ไม่มี"}</span>}</label>; })}</div></fieldset>
    {open.length > 0 ? <div className="wp-rest"><p>{on.length ? `เลือกแล้ว ${on.length} ข้อ ดูที่เหลือให้ครบแล้วกดยืนยัน` : "แตะข้อที่มีในงานนี้"}</p><button type="button" className="wp-btn" id={`${code}-rest`} onClick={() => onAnswer(Object.fromEntries(open.map(h => [h.id, "no"])))}>{on.length ? `ที่เหลืออีก ${open.length} ข้อ ไม่มี` : `ไม่มีอันตรายทั้ง ${hazards.length} ข้อ`}</button></div>
      : <div className="wp-rest ok"><p>ตอบครบ {hazards.length} ข้อ มี {on.length} ข้อ ไม่มี {hazards.length - on.length} ข้อ</p><button type="button" className="wp-lnk" onClick={() => onAnswer(Object.fromEntries(hazards.filter(h => raw[h.id] === "no").map(h => [h.id, ""])))}>ทบทวนใหม่</button></div>}
    {on.length > 0 && <div><h2 className="wp-sec">จะป้องกันอย่างไร</h2><p className="wp-note" style={{ marginBottom: 10 }}>ติ๊กข้อที่ใช้จริง ข้อที่ไม่ติ๊กจะบันทึกว่าไม่ใช้ และผู้อนุมัติเห็น</p>
      <div className="wp-ctls">{on.map(h => {
        const items = controlsOf(form, hazardKey(h.id)), none = !items.some(c => raw[c.id] === "yes");
        return <section className="wp-ctl" key={h.id} id={`${code}-${h.id}`} tabIndex={-1}><h3><HazardIcon id={hazardKey(h.id)} size={36} /><span>{hazardShort(h)}{none && <span className="wp-need"> เลือกอย่างน้อย 1 ข้อ</span>}</span></h3>
          {items.map(c => { const yes = raw[c.id] === "yes", text = fields.find(f => f.id === `${c.id}_text`); return <div key={c.id}><label className="wp-ck"><input type="checkbox" checked={yes} onChange={() => onAnswer({ [c.id]: yes ? "" : "yes" })} />{controlName(c)}</label>{yes && text && <input className="wp-in" id={`${code}-${text.id}`} aria-label={`ระบุ ${controlName(c)}`} placeholder="ระบุมาตรการ" maxLength={500} value={raw[text.id] || ""} onChange={e => onAnswer({ [text.id]: e.target.value })} />}</div>; })}</section>;
      })}</div></div>}
    {extra.length > 0 && (more ? <div className="wp-g2">{extra.map(f => <div className="wp-fld" key={f.id}><label className="wp-lab" htmlFor={`${code}-${f.id}`}>{f.label} <small>ถ้ามี</small></label><textarea className="wp-in" id={`${code}-${f.id}`} rows={2} maxLength={2000} value={raw[f.id] || ""} onChange={e => onAnswer({ [f.id]: e.target.value })} /></div>)}</div> : <button type="button" className="wp-lnk" style={{ alignSelf: "flex-start" }} onClick={() => setMore(true)}>มีอันตรายหรือมาตรการอื่นนอกจากนี้</button>)}
  </section>;
}

function SendPanel({ issues, data, onFix, onSend }: { issues: PermitIssue[]; data: ReturnType<typeof draftData>; onFix: (i: PermitIssue) => void; onSend: (image: string) => Promise<void> }) {
  const { actor, nameOf, toast } = usePermitTools();
  const [signing, setSigning] = useState(() => newSigning(actor.key)), [busy, setBusy] = useState(false), [sheet, setSheet] = useState(false);
  const hint = signingHint(signing), line = requiredRoles(data).map(r => `${nameOf(data.approvers[r])} ${ROLE_SHORT[r]}`);
  async function send() {
    setBusy(true);
    try { await onSend(signing.image); } catch (e) { toast(errorText(e), "error"); setBusy(false); }
  }
  return <section className={`wp-k-box ${issues.length ? "wp-k-wait" : "wp-k-work"}${sheet ? " open" : ""}`} aria-label="ขั้นต่อไป">
    <div className="wp-kh"><h2>{issues.length ? `ยังส่งไม่ได้ ขาดอีก ${issues.length} อย่าง` : "ครบแล้ว พร้อมส่ง"}</h2><p>{issues.length ? "กดเพื่อไปกรอก" : `ส่งถึง ${line.join(" แล้วต่อด้วย ")}`}</p></div>
    <div className="wp-bd">{issues.length ? <><ul>{issues.slice(0, 10).map(i => <li key={`${i.id}${i.label}`}><button type="button" className="wp-lnk" style={{ minHeight: 40 }} onClick={() => onFix(i)}>{i.label}</button></li>)}</ul>{issues.length > 10 && <p className="wp-note">และอีก {issues.length - 10} อย่าง</p>}</>
      : <><div className="wp-bar1"><button type="button" className="wp-btn pri wide" onClick={() => setSheet(true)}>ลงนามและส่ง</button></div>
        <div className="wp-fm"><SignaturePad actor={actor.key} name={actor.name} value={signing} onChange={setSigning} />
          <button type="button" className="wp-btn pri wide" disabled={busy || Boolean(hint)} onClick={() => void send()}>{busy ? "กำลังส่ง" : "ลงนามและส่งขออนุมัติ"}</button>{hint && <p className="wp-note" style={{ textAlign: "center" }}>{hint}</p>}
          <button type="button" className="wp-btn wide wp-mob" onClick={() => setSheet(false)}>กลับไปอ่านก่อน</button></div></>}</div>
  </section>;
}
