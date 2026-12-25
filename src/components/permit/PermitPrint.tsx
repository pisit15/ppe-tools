"use client";
/* eslint-disable @next/next/no-img-element -- signatures and the QR code are data URLs */
import { useEffect, useState } from "react";
import { CODE_LABELS, codeOf, EVENT_TEXT, permitRow, stageText, type PermitCode } from "@/lib/permit/board";
import { hazardOfControl, isNa, naReason } from "@/lib/permit/readiness";
import { fullStamp } from "@/lib/permit/time";
import { ROLE_LABELS, type Permit, type PermitForm, type PermitRole, type TemplateField } from "@/lib/permit/types";
import { usePermitTools } from "./ui";

/** Printed in a box at the top whenever the paper must not be taken for permission to work. */
const WARNING: Partial<Record<PermitCode, string>> = {
  draft: "ฉบับร่าง ยังไม่ใช่การอนุญาตให้เริ่มงาน", wait: "ยังอนุมัติไม่ครบ ห้ามเริ่มงาน", ready: "อนุมัติครบแล้ว แต่ยังไม่ได้เปิดงาน ห้ามเริ่มงาน", stop: "พักงานอยู่ ห้ามทำต่อ",
  over: "พ้นเวลาที่อนุญาตแล้ว ห้ามทำต่อ", lapsed: "หมดเวลาโดยไม่ได้เปิดงาน ใช้ไม่ได้", cancel: "ยกเลิกแล้ว ใช้ไม่ได้",
};
const blank = "ยังไม่ระบุ";
const result = (v: string) => (v === "yes" ? "ผ่าน" : v === "no" ? "ไม่ผ่าน" : isNa(v) ? `ไม่เกี่ยว: ${naReason(v)}` : v || blank);
const answer = (f: TemplateField, v: string) => (f.kind === "choice" ? f.options?.find(o => o.value === v)?.label || blank : f.kind === "check" ? (v === "yes" ? "ผู้ขอรับรองว่าจัดให้มี" : result(v)) : v || blank);
/** Everything answered, plus what should have been. Controls of a hazard this job does not have are not a gap. */
const printed = (f: PermitForm) => f.template.config.fields.filter(x => {
  if (f.answers[x.id]?.trim()) return true;
  const hazard = hazardOfControl(f, x.id);
  return x.required && (!hazard || f.answers[hazard.id] === "yes");
});

function Rows({ rows }: { rows: [string, string][] }) {
  return <table><tbody>{rows.map(([label, value], i) => <tr key={`${label}-${i}`}><th scope="row">{label}</th><td className="wp-pre">{value}</td></tr>)}</tbody></table>;
}

/**
 * The whole permit on paper, for companies whose forms have no original to print on. It has to stand on its own at the
 * work site: full dates, every answer, every signature, and a QR code that leads to the current status.
 */
export default function PermitPrint({ permit: p }: { permit: Permit }) {
  const { now, nameOf } = usePermitTools(), [qr, setQr] = useState("");
  useEffect(() => {
    let live = true;
    const url = `${window.location.origin}/permit?company_id=${encodeURIComponent(p.company_id)}&id=${p.id}`;
    import("qrcode").then(q => q.toDataURL(url, { width: 240, margin: 1 })).then(v => { if (live) setQr(v); }).catch(() => undefined);
    return () => { live = false; };
  }, [p.company_id, p.id]);
  const d = p.data, code = codeOf(permitRow(p), now), saves = d.events.filter(e => e.action === "edit" && !e.note).length;
  return <article className="wp-print" aria-hidden="true">
    <header><div><p>{p.company_id.toUpperCase()} ใบอนุญาตทำงาน (Work Permit)</p><h1>{d.title || blank}</h1><p><b>{p.permit_no || `รหัส ${p.id.slice(0, 8).toUpperCase()}`}</b> สถานะขณะพิมพ์ {CODE_LABELS[code]}</p></div>
      {qr && <div className="qr"><img src={qr} alt="" /><small>สแกนดูสถานะล่าสุด<br />ต้องเข้าสู่ระบบ</small></div>}</header>
    {WARNING[code] && <p className="stop">{WARNING[code]}</p>}
    <Rows rows={[
      ["พื้นที่", [d.location || blank, d.spot].filter(Boolean).join(" ")], ["เริ่มงาน", fullStamp(d.startsAt)], ["เลิกงาน", fullStamp(d.endsAt)],
      ["บริษัทหรือแผนกที่ทำงาน", d.contractorName || blank], ["เบอร์ติดต่อหัวหน้างาน", d.phone || blank], ["จะทำอะไรบ้าง", d.detail || blank], ["ผู้ปฏิบัติงาน", d.workers || blank],
      ["ระบบดับเพลิง", d.fireImpact || blank], ["งานโครงการ", d.project ? "ใช่" : "ไม่ใช่"],
      ...(["area_owner", "safety", "project_manager"] as PermitRole[]).filter(r => d.approvers[r]).map((r): [string, string] => [ROLE_LABELS[r], nameOf(d.approvers[r])]),
    ]} />
    {d.forms.map(f => <section key={f.template.id}><h2>{f.template.code} {f.template.name} Rev.{f.template.revision}</h2>
      <Rows rows={printed(f).map((x): [string, string] => [x.label, answer(x, f.answers[x.id] || "")])} /></section>)}
    <section><h2>ลายเซ็น {d.signatures.length} รายการ</h2>
      <ul className="signs">{d.signatures.map((s, i) => <li key={`${s.at}-${i}`}><img src={s.image} alt="" /><b>{s.name}</b><span>{stageText(s)} · {s.role === "requester" ? "ผู้ขอ" : ROLE_LABELS[s.role as PermitRole] || s.role}</span><span>{fullStamp(s.at)}</span><small>SHA-256 {s.hash}</small></li>)}</ul></section>
    {(d.inspections || []).map(c => <section key={c.id}><h2>ผลตรวจหน้างาน {fullStamp(c.at)} โดย {c.name}</h2>
      <Rows rows={[...Object.entries(c.answers).map(([id, v]): [string, string] => [d.forms.find(f => f.template.code === c.formCode)?.template.config.fields.find(x => x.id === id)?.label || id, result(v)]), ["บันทึก", c.note || "-"]]} /></section>)}
    {d.attachments.length > 0 && <section><h2>ไฟล์แนบ</h2><p>{d.attachments.map(a => a.name).join(", ")}</p></section>}
    <section><h2>ประวัติ</h2><Rows rows={d.events.filter(e => e.action !== "edit" || e.note).map((e): [string, string] => [fullStamp(e.at), `${e.name} ${EVENT_TEXT[e.action] || e.action}${e.note ? `: ${e.note}` : ""}`])} />{saves > 0 && <p>บันทึกร่าง {saves} ครั้ง</p>}</section>
    <footer>พิมพ์เมื่อ {fullStamp(now)} กระดาษไม่เปลี่ยนตามสถานะในระบบ สแกน QR ดูสถานะล่าสุดก่อนเริ่มงาน</footer>
  </article>;
}
