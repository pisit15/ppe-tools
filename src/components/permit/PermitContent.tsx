"use client";
import { useEffect, useState } from "react";
import { fieldShort, CHIP_GROUPS, GENERAL_CODE, GENERAL_ICON, hazardShort, helpFor, riskNames, riskOf, touchesFire, workName } from "@/lib/permit/form-meta";
import { controlsOf, hazardKey, isNa, isTickForm, naReason } from "@/lib/permit/readiness";
import { workerLines } from "@/lib/permit/draft";
import { bkkDay, dayName, lasting, longDay, span } from "@/lib/permit/time";
import type { PermitData, PermitForm, TemplateField } from "@/lib/permit/types";
import { permitApi, type Clash } from "./api";
import { HazardIcon, Icon, usePermitTools } from "./ui";

/** Other work in the same area at the same time. */
export function useClashes(location: string, startsAt: string, endsAt: string, exclude?: string) {
  const { company } = usePermitTools();
  const key = location && Date.parse(endsAt) > Date.parse(startsAt) ? `clashes?location=${encodeURIComponent(location)}&from=${encodeURIComponent(startsAt)}&to=${encodeURIComponent(endsAt)}${exclude ? `&exclude=${exclude}` : ""}` : "";
  const [found, setFound] = useState<{ key: string; list: Clash[] }>({ key: "", list: [] });
  useEffect(() => {
    if (!key) return;
    let live = true;
    const t = setTimeout(() => { permitApi<{ data: Clash[] }>(key, company).then(r => { if (live) setFound({ key, list: r.data }); }).catch(() => undefined); }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [key, company]);
  return found.key === key ? found.list : [];
}
export const clashText = (c: Clash) => [c.title || "งานของบริษัทอื่น", span(c.startsAt, c.endsAt), riskNames(c.codes) && `(${riskNames(c.codes)})`].filter(Boolean).join(" ");

/** Everything an approver has to read, shortest first: only what this job has, and what was left out. */
export default function PermitContent({ data, clashes, live, draft, title }: { data: PermitData; clashes: Clash[]; live: boolean; draft?: boolean; title?: string }) {
  const { today } = usePermitTools();
  const [allChecks, setAllChecks] = useState(false);
  const general = data.forms.find(f => isTickForm(f) && f.template.code === GENERAL_CODE);
  const hazards = general ? general.template.config.fields.filter(f => f.id.startsWith("hazard_")) : [];
  const present = hazards.filter(h => general?.answers[h.id] === "yes").map(h => {
    const items = controlsOf(general!, hazardKey(h.id)), label = (c: TemplateField) => general!.answers[`${c.id}_text`] || fieldShort(c);
    const optional = (c: TemplateField) => general!.template.config.fields.some(f => f.id === `${c.id}_text`);
    return { id: hazardKey(h.id), name: hazardShort(h), used: items.filter(c => general!.answers[c.id] === "yes").map(label), unused: items.filter(c => general!.answers[c.id] !== "yes" && !optional(c)).map(fieldShort) };
  });
  const open = hazards.filter(h => !general?.answers[h.id]).length, absent = hazards.length - present.length - open;
  const left = present.filter(h => h.used.length).flatMap(h => h.unused), day = bkkDay(data.startsAt);
  const alerts = [
    ...(clashes.length ? [{ t: `มีงานอื่นในพื้นที่เดียวกันช่วงนี้ ${clashes.length} งาน`, s: clashes.map(clashText).join(", ") }] : []),
    ...(touchesFire(data.fireImpact) ? [{ t: "กระทบระบบดับเพลิง", s: data.fireImpact }] : []),
    ...(live && left.length ? [{ t: `มาตรการที่ผู้ขอไม่ได้เลือก ${left.length} ข้อ`, s: left.join(", ") }] : []),
  ];
  const others = data.forms.filter(f => f !== general), workers = workerLines(data.workers), tools = data.forms.map(f => f.answers.equipment).find(Boolean) || "";
  const extra = general ? [general.answers.hazards, general.answers.additional].filter(x => x?.trim()) : [];
  const facts = [
    { k: "ที่ไหน", v: data.location || "ยังไม่ได้เลือกพื้นที่", s: data.spot || "" },
    { k: "เมื่อไร", v: `${dayName(day, today)} ${span(data.startsAt, data.endsAt, today)}`, s: `${longDay(day, today)} รวม ${lasting(Date.parse(data.endsAt) - Date.parse(data.startsAt))}` },
    { k: "ใครทำ", v: data.contractorName || "ยังไม่ได้ระบุบริษัท", s: `${data.workerCount || workers.length} คน โทร ${data.phone || "–"}` },
  ];
  return <div className="wp-cols">
    <section className="wp-card wp-box" aria-label="ข้อมูลงาน">
      {title && <h2 className="wp-sec">{title}</h2>}
      <dl className="wp-facts">{facts.map(f => <div key={f.k}><dt>{f.k}</dt><dd>{f.v}<small>{f.s}</small></dd></div>)}</dl>
      {data.detail && <p className="wp-pre">{data.detail}</p>}
      {data.project && <p className="wp-note">งานโครงการ ต้องให้ผู้จัดการโครงการอนุมัติด้วย</p>}
      {alerts.length > 0 && <div><h2 className="wp-lab">ดูตรงนี้ก่อน</h2><ul className="wp-al">{alerts.map(a => <li key={a.t}><b>{a.t}</b>{a.s}</li>)}</ul></div>}
    </section>
    {general && <section className="wp-card wp-box" aria-label="อันตรายและมาตรการ" style={{ gap: 6 }}><h2 className="wp-sec">อันตราย {present.length} ข้อ และวิธีป้องกัน</h2>
      <div>{present.map(h => <div className="wp-hr" key={h.id}><HazardIcon id={h.id} size={40} /><div><b>{h.name}</b><ul className="wp-us">
        {h.used.map(u => <li key={u}>{u}</li>)}
        {!h.used.length ? <li className="wp-un">ยังไม่ได้เลือกมาตรการ</li> : h.unused.length > 0 && <li className="wp-un">ไม่ได้เลือก: {h.unused.join(", ")}</li>}
      </ul></div></div>)}</div>
      {extra.map(x => <p className="wp-pre" key={x}>{x}</p>)}
      {open > 0 ? <p className="wp-note wp-un">ยังไม่ได้ยืนยันอีก {open} ข้อ</p> : absent > 0 && <p className="wp-note">อีก {absent} ข้อในแบบ {GENERAL_CODE} ไม่มีในงานนี้</p>}
    </section>}
    {others.map(f => <FormSection key={f.template.code} form={f} all={allChecks} general={Boolean(general)} />)}
    {others.some(f => f.template.config.fields.some(x => x.kind === "check")) && <button type="button" className="wp-lnk" style={{ alignSelf: "flex-start", minHeight: 40 }} onClick={() => setAllChecks(!allChecks)}>{allChecks ? "ซ่อนรายการตรวจ" : "ดูรายการตรวจทุกข้อ"}</button>}
    <section className="wp-card wp-box" aria-label="คนและเครื่องมือ"><div className="wp-g2">
      <div><h2 className="wp-lab">ผู้ปฏิบัติงาน</h2>{workers.length ? <ul>{workers.map((w, i) => <li key={`${w}-${i}`}>{w}</li>)}</ul> : <p className="wp-note">ยังไม่ได้ระบุ</p>}</div>
      <div><h2 className="wp-lab">เครื่องมือ</h2><p className="wp-pre">{tools || "ยังไม่ได้ระบุ"}</p><h2 className="wp-lab" style={{ marginTop: 14 }}>ไฟล์แนบ</h2>
        {data.attachments.length ? <ul>{data.attachments.map(a => <li key={a.id}>{a.data && !draft ? <a className="wp-lnk" href={a.data} download={a.name}>{a.name}</a> : a.name}</li>)}</ul> : <p className="wp-note">ไม่มี</p>}</div>
    </div></section>
  </div>;
}

function FormSection({ form, all, general }: { form: PermitForm; all: boolean; general: boolean }) {
  const t = form.template, a = form.answers, fields = t.config.fields, name = workName(t.code, t.name);
  const groups = isTickForm(form) ? CHIP_GROUPS.map(g => ({ ...g, items: fields.filter(f => f.kind === "choice" && f.id.startsWith(g.prefix)) })).filter(g => g.items.length) : [];
  const grouped = new Set(groups.flatMap(g => g.items.flatMap(f => [f.id, `${f.id}_text`])));
  const checks = fields.filter(f => f.kind === "check"), na = checks.filter(f => isNa(a[f.id])), no = checks.filter(f => a[f.id] === "no"), un = checks.filter(f => !a[f.id]).length;
  const rest = fields.filter(f => f.kind !== "check" && !grouped.has(f.id) && f.id !== "equipment"
    // Hazards on the other forms repeat the general form, which is already shown above.
    && !(general && f.id === "hazards") && (f.required || a[f.id]?.trim())).sort((x, y) => Number(y.required) - Number(x.required));
  const show = (f: TemplateField) => (f.kind === "choice" ? f.options?.find(o => o.value === a[f.id])?.label : a[f.id]) || "";
  return <section className="wp-card wp-box" aria-label={name} style={{ gap: 8 }}>
    <h2 className="wp-sec" style={{ display: "flex", alignItems: "center", gap: 8 }}><Icon d={riskOf(t.code)?.icon || GENERAL_ICON} size={20} />{name}<span className="wp-note" style={{ fontWeight: 400 }}>{t.code}</span></h2>
    <dl>
      {rest.map(f => <div className="wp-rl" key={f.id}><dt>{helpFor(t.code, f.id).label || fieldShort(f)}</dt><dd className="wp-pre">{show(f) || <span className="wp-un">ยังไม่ได้กรอก</span>}</dd></div>)}
      {groups.map(g => {
        const used = g.items.filter(f => a[f.id] === "yes");
        return <div className="wp-rl" key={g.id}><dt>{g.title}</dt><dd><ul className="wp-us">{used.map(f => <li key={f.id}>{a[`${f.id}_text`] || fieldShort(f)}</li>)}{!used.length && <li className="wp-un">ยังไม่ได้เลือก</li>}</ul></dd></div>;
      })}
      {checks.length > 0 && <div className="wp-rl"><dt>รายการตรวจ {checks.length} ข้อ</dt><dd>ผู้ขอรับรอง {checks.length - na.length - no.length - un} ข้อ{un > 0 && <span className="wp-un"> ยังไม่ตอบ {un} ข้อ</span>}
        <ul>{no.map(f => <li key={f.id}><span className="wp-bad">ไม่ผ่าน:</span> {f.label}</li>)}{na.map(f => <li key={f.id}><span className="wp-un">ไม่เกี่ยว: {naReason(a[f.id]) || "ยังไม่ได้บอกเหตุผล"}</span> <span className="wp-note">{f.label}</span></li>)}</ul>
        {all && <ol className="wp-qs" style={{ marginTop: 8 }}>{checks.map(f => <li key={f.id}><span className="wp-q">{f.label}</span><b style={{ fontWeight: 600 }}>{a[f.id] === "yes" ? "ใช่" : a[f.id] === "no" ? "ไม่ผ่าน" : isNa(a[f.id]) ? "ไม่เกี่ยว" : "–"}</b></li>)}</ol>}</dd></div>}
    </dl>
  </section>;
}
