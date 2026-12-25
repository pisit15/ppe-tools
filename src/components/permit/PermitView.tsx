"use client";
/* eslint-disable @next/next/no-img-element -- signature images are data URLs stored with the permit */
import { useState, type ReactNode } from "react";
import { CODE_LABELS, codeOf, EVENT_TEXT, nextApproval, permitRow, returned, ROLE_SHORT, rolesOf, stageText, turnOf, waited } from "@/lib/permit/board";
import { supportsOriginalPdf } from "@/lib/permit/catalog";
import { workName } from "@/lib/permit/form-meta";
import { workerLines } from "@/lib/permit/draft";
import { isNa, naReason } from "@/lib/permit/readiness";
import { bkkDay, bkkTime, dayName, lasting, stamp } from "@/lib/permit/time";
import type { Permit, PermitEvent, PermitRow } from "@/lib/permit/types";
import { permitApi } from "./api";
import PaperDrawer from "./PaperDrawer";
import PermitContent, { useClashes } from "./PermitContent";
import PermitPrint from "./PermitPrint";
import SignaturePad, { newSigning, signingHint } from "./SignaturePad";
import { Chip, Choice, Icon, PATHS, usePermitTools } from "./ui";

type Mode = "approve" | "return" | "start" | "resume" | "inspect" | "suspend" | "request_close" | "close" | "cancel";
type ActionDef = { title: string; button: string; ticks?: string[]; chips?: string[]; note?: string; need?: boolean; sign?: boolean; red?: boolean; back?: boolean; done: (p: PermitRow) => string };
const bare = (note: string) => note.replace(/^(ไม่ปลอดภัย — พักงาน|บันทึกตรวจ|ตรวจยืนยันกลับเข้าทำงาน): /, "");

export default function PermitView({ permit: p, onChanged, onFailed, onBack, onEdit, onAgain, onNudge }: {
  permit: Permit; onChanged: (p: Permit, msg: string) => void; onFailed: (e: unknown) => Promise<void>; onBack: () => void; onEdit: () => void; onAgain: () => void; onNudge: (p: PermitRow) => void;
}) {
  const { actor, now, today, nameOf } = usePermitTools();
  const [paper, setPaper] = useState(false), [mode, setMode] = useState<Mode | "">(""), [sheet, setSheet] = useState(false);
  const row = permitRow(p), code = codeOf(row, now), turn = turnOf(row, now, nameOf), d = p.data;
  const clashes = useClashes(["done", "cancel", "lapsed"].includes(code) ? "" : d.location, d.startsAt, d.endsAt, p.id);
  const holds = (role: "area_owner" | "safety" | "project_manager") => d.approvers[role] === actor.key && (actor.admin || actor.roles.includes(role));
  const own = holds("area_owner"), assigned = own || holds("safety") || holds("project_manager"), by = p.created_by === actor.key;
  const early = now < Date.parse(d.startsAt), over = code === "over", people = d.workerCount || workerLines(d.workers).length, until = bkkTime(d.endsAt);
  const hot = d.forms.some(f => f.template.code === "AHS-005"), waiting = lasting(waited(row, now));
  const original = supportsOriginalPdf(p), print = () => (original ? setPaper(true) : window.print()), printLabel = original ? "แบบฟอร์มจริง / พิมพ์" : "พิมพ์";

  // The one thing this person has to do now is open already; everything else is one tap away.
  const standing: Mode | "" = code === "wait" && turn?.key === actor.key && assigned && !by ? "approve" : code === "ready" && own && !early ? "start" : code === "check" && turn?.key === actor.key && assigned ? "close" : code === "stop" && own ? "resume" : "";
  const current = mode || standing;
  const next = (r: PermitRow, last: string) => { const t = turnOf(r, now, nameOf); return t ? `${last} ส่งต่อให้ ${t.name}` : last; };
  const DEFS: Record<Exclude<Mode, "inspect">, ActionDef> = {
    approve: { title: "", button: "ลงนามอนุมัติ", sign: true, done: r => (r.status === "approved" ? `อนุมัติครบแล้ว รอ ${nameOf(d.approvers.area_owner)} เปิดงาน` : next(r, "อนุมัติแล้ว")) },
    return: { title: `ส่งกลับให้ ${row.requester} แก้`, button: "ส่งกลับ", chips: ["ข้อมูลงานไม่ครบ", "มาตรการไม่พอ", "เวลาชนกับงานอื่น", "ขอเอกสารเพิ่ม"], note: "สิ่งที่ต้องแก้", need: true, back: true, done: () => `ส่งกลับให้ ${row.requester} แล้ว` },
    start: { title: "ตรวจหน้างานแล้วเปิดงาน", button: "เปิดงาน", ticks: [`คนครบตามรายชื่อ ${people} คน`, "มาตรการที่ระบุไว้พร้อมที่หน้างาน", "PPE ครบทุกคน"], sign: true, done: () => `เปิดงานแล้ว ทำได้ถึง ${until}` },
    resume: { title: "ให้กลับมาทำงาน", button: "ให้กลับมาทำงาน", ticks: ["แก้เรื่องที่ทำให้พักงานแล้ว", "ตรวจหน้างานแล้ว ปลอดภัย"], sign: true, done: () => `กลับมาทำงานแล้ว ทำได้ถึง ${until}` },
    suspend: { title: "พักงาน", button: "พักงานทันที", chips: ["พบสภาพไม่ปลอดภัย", "ฝนหรือลมแรง", "มีเหตุในพื้นที่", "ชนกับงานอื่น"], note: "รายละเอียด", need: true, red: true, back: true, done: () => `พักงานแล้ว รอ ${nameOf(d.approvers.area_owner)} ตรวจก่อนกลับมาทำ` },
    request_close: { title: "ขอปิดงาน", button: "ลงนามขอปิดงาน", ticks: ["เก็บของและทำความสะอาดแล้ว", `คนออกจากพื้นที่ครบ ${people} คน`, ...(hot ? ["เฝ้าระวังไฟหลังเสร็จงานครบ 30 นาที ไม่มีไฟลุกติด"] : [])], sign: true, back: true, done: r => `ขอปิดงานแล้ว รอ ${turnOf(r, now, nameOf)?.name || ""} ตรวจพื้นที่` },
    close: { title: "", button: "เซ็นปิดงาน", ticks: ["ตรวจพื้นที่แล้ว เรียบร้อย"], sign: true, done: r => (r.status === "closed" ? "ปิดงานเรียบร้อย" : next(r, "เซ็นแล้ว")) },
    cancel: { title: "ยกเลิกใบนี้", button: "ยกเลิกใบนี้", chips: ["เลื่อนงาน", "กรอกซ้ำ", "ไม่ทำแล้ว"], note: "เหตุผล", need: true, red: true, back: true, done: () => "ยกเลิกใบนี้แล้ว" },
  };
  async function send(action: Mode, body: Record<string, unknown>, done: (r: PermitRow) => string) {
    try {
      const r = await permitApi<{ data: Permit }>(`permits/${p.id}`, p.company_id, "POST", { action, version: p.version, ...body });
      setMode(""); setSheet(false);
      window.scrollTo(0, 0);
      onChanged(r.data, done(permitRow(r.data)));
    } catch (e) { await onFailed(e); }
  }
  const pick = (m: Mode) => () => { setMode(m); setSheet(true); };
  const choices: { label: string; go: () => void; cls: string }[] = [];
  if (!mode) {
    if (p.status === "active") {
      if (by) choices.push({ label: "ขอปิดงาน", go: pick("request_close"), cls: "pri" }, { label: "ขอทำต่อ", go: onAgain, cls: "" });
      if (assigned || actor.admin) choices.push({ label: "บันทึกการตรวจ", go: pick("inspect"), cls: by ? "" : "pri" });
      if (by || assigned || actor.admin) choices.push({ label: "พักงาน", go: pick("suspend"), cls: "redline" });
    }
    if (p.status === "suspended") {
      if (by) choices.push({ label: "ขอปิดงาน", go: pick("request_close"), cls: "" });
      if (by && over) choices.push({ label: "ขอทำต่อ", go: onAgain, cls: "" });
      if (assigned || actor.admin) choices.push({ label: "บันทึกการตรวจ", go: pick("inspect"), cls: "" });
    }
    if (p.status === "submitted" && assigned) choices.push({ label: "ส่งกลับแก้ไข", go: pick("return"), cls: "" });
    if (p.status === "draft" && by) choices.push({ label: returned(row) ? "แก้แล้วส่งใหม่" : "กรอกต่อ", go: onEdit, cls: "pri" });
    if (["done", "lapsed", "cancel"].includes(code) && by) choices.push({ label: "ขอใบใหม่จากใบนี้", go: onAgain, cls: code === "lapsed" ? "pri" : "" });
  }
  const last = row.last, lastNote = last ? bare(last.note) : "";
  const [head, sub] = ((): [string, string] => {
    const mine = turn?.key === actor.key;
    switch (code) {
      case "over": return [`เลยเวลามา ${lasting(now - Date.parse(d.endsAt))}`, `${row.requester} ต้องปิดงาน หรือขอทำต่อ`];
      case "wait": return [mine ? "รอคุณอนุมัติ" : `รอ ${turn?.name} อนุมัติ`, `ส่งมาแล้ว ${waiting}`];
      case "ready": return [early ? "อนุมัติครบแล้ว" : own ? "รอคุณเปิดงาน" : `รอ ${turn?.name} เปิดงาน`, early ? `เปิดงานได้ตั้งแต่ ${dayName(bkkDay(d.startsAt), today)} ${bkkTime(d.startsAt)}` : `รอมาแล้ว ${waiting}`];
      case "work": return ["กำลังทำงาน", `เหลือ ${lasting(Date.parse(d.endsAt) - now)} ถึง ${bkkDay(d.endsAt) === today ? "" : `${dayName(bkkDay(d.endsAt), today)} `}${until}`];
      case "stop": return ["พักงานอยู่ ห้ามทำต่อ", lastNote];
      case "check": return [mine ? "รอคุณเซ็นปิดงาน" : `รอ ${turn?.name} เซ็นปิดงาน`, `ขอปิดมาแล้ว ${waiting}`];
      case "done": return ["ปิดงานแล้ว", last ? `ครบทุกลายเซ็น ${stamp(last.at, today)}` : ""];
      case "lapsed": return ["หมดเวลาแล้ว", "ไม่ได้เปิดงานในช่วงที่ขอ ถ้ายังต้องทำให้ขอใบใหม่"];
      case "draft": return [returned(row) ? (by ? "รอคุณแก้แล้วส่งใหม่" : `รอ ${row.requester} แก้`) : "ร่าง ยังไม่ได้ส่ง", returned(row) ? lastNote : ""];
      default: return ["ยกเลิกแล้ว", lastNote];
    }
  })();
  const canNudge = Boolean(turn && turn.key !== actor.key && !(code === "ready" && early) && !mode);
  const canCancel = !mode && !["closed", "cancelled", "closing"].includes(p.status) && (by || assigned || actor.admin);
  const label = current === "start" ? "ตรวจแล้วเปิดงาน" : current && current !== "inspect" ? DEFS[current].button : "บันทึกผลตรวจ";
  return <>
    <header className="wp-hd"><button type="button" className="wp-btn sm wp-ibtn" aria-label="กลับไปหน้าวันนี้" onClick={onBack}><Icon d={PATHS.back} size={16} /><span className="wp-lbl">วันนี้</span></button><h1>{d.title || "ยังไม่ตั้งชื่องาน"}</h1><span className={`wp-pill wp-k-${code === "cancel" || code === "lapsed" ? "done" : code}`}>{CODE_LABELS[code]}</span><span className="wp-grow" /><button type="button" className="wp-btn sm wp-dt" onClick={print}>{printLabel}</button></header>
    <div className="wp-pv">
      <div className="wp-cols"><PermitContent data={d} clashes={clashes} live={p.status === "submitted" || p.status === "draft"} /><Evidence permit={p} /></div>
      <div className="wp-side">
        <section className={`wp-k-box wp-k-${code === "cancel" || code === "lapsed" ? "done" : code}${sheet ? " open" : ""}`} aria-label="ขั้นต่อไป">
          <div className="wp-kh"><h2>{head}</h2>{sub && <p>{sub}</p>}</div>
          <div className={`wp-bd${current || choices.length || canNudge ? "" : " nil"}`}>
            {current && <><div className="wp-bar1"><button type="button" className="wp-btn pri wide" onClick={() => setSheet(true)}>{label}</button></div>
              <div className="wp-fm">{current === "inspect"
                ? <InspectForm permit={p} onSend={send} onBack={() => { setMode(""); setSheet(false); }} />
                // A signature is for what was on screen: when the permit changes, the confirmation starts again.
                : <ActionForm key={DEFS[current].sign ? `${current}:${p.version}` : current} def={DEFS[current]} onSend={(body, done) => send(current, body, done)} onBack={() => { setMode(""); setSheet(false); }} />}</div></>}
            {choices.map(c => <button type="button" key={c.label} className={`wp-btn wide ${c.cls}`} onClick={c.go}>{c.label}</button>)}
            {canNudge && <button type="button" className="wp-btn wide" onClick={() => onNudge(row)}>ข้อความตามงาน</button>}
          </div>
        </section>
        <Track row={row} /><section className="wp-card" aria-labelledby="h-log" style={{ padding: "14px 16px" }}><h2 id="h-log" className="wp-lab">ประวัติ</h2>
          <ul className="wp-lg">{d.events.filter(e => e.action !== "edit" || e.note).map(e => <Event key={e.id} e={e} today={today} />)}</ul>
          <p className="wp-note" style={{ marginTop: 10 }}>{p.permit_no || `รหัส ${p.id.slice(0, 8).toUpperCase()}`}{d.sourcePermitId ? " · ทำต่อจากใบเดิม" : ""}<br />ผู้ขอ {row.requester}</p>
          <button type="button" className="wp-lnk wp-mob" style={{ minHeight: 44 }} onClick={print}>{printLabel}</button>
          {canCancel && <button type="button" className="wp-lnk" style={{ minHeight: 40, color: "#A3242A" }} onClick={pick("cancel")}>ยกเลิกใบนี้</button>}
        </section>
      </div>
    </div>
    {paper && <PaperDrawer permitId={p.id} data={d} onClose={() => setPaper(false)} />}
    <PermitPrint permit={p} />
  </>;
}

function ActionForm({ def, onSend, onBack }: { def: ActionDef; onSend: (body: Record<string, unknown>, done: ActionDef["done"]) => Promise<void>; onBack: () => void }) {
  const { actor } = usePermitTools();
  const [ticks, setTicks] = useState<boolean[]>([]), [chips, setChips] = useState<string[]>([]), [note, setNote] = useState(""), [remark, setRemark] = useState(false);
  const [signing, setSigning] = useState(() => newSigning(actor.key)), [busy, setBusy] = useState(false);
  const words = [...(def.ticks || []), ...chips, note.trim()].filter(Boolean).join(" · ");
  const hint = def.ticks?.some((_, i) => !ticks[i]) ? "ติ๊กให้ครบก่อน" : def.need && !words ? "เลือกหรือพิมพ์เหตุผลก่อน" : def.sign ? signingHint(signing) : "";
  async function run() {
    setBusy(true);
    await onSend({ note: words, ...(def.sign ? { signature: signing.image, confirm: signing.confirmed } : {}) }, def.done);
    setBusy(false);
  }
  return <>
    {def.title && <h3 className="wp-fmt">{def.title}</h3>}
    {def.ticks && <div>{def.ticks.map((t, i) => <label className="wp-ck" key={t}><input type="checkbox" checked={Boolean(ticks[i])} onChange={() => setTicks(def.ticks!.map((_, j) => (j === i ? !ticks[j] : Boolean(ticks[j]))))} />{t}</label>)}</div>}
    {def.chips && <div className="wp-chips">{def.chips.map(c => <Chip key={c} on={chips.includes(c)} onChange={() => setChips(chips.includes(c) ? chips.filter(x => x !== c) : [...chips, c])}>{c}</Chip>)}</div>}
    {def.note || remark ? <div><label className="wp-lab" htmlFor="a-note">{def.note || "หมายเหตุ"}</label><textarea className="wp-in" id="a-note" rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} /></div> : <button type="button" className="wp-lnk" onClick={() => setRemark(true)}>เพิ่มหมายเหตุ</button>}
    {def.sign && <SignaturePad actor={actor.key} name={actor.name} value={signing} onChange={setSigning} />}
    <button type="button" className={`wp-btn ${def.red ? "red" : "pri"} wide`} disabled={busy || Boolean(hint)} onClick={() => void run()}>{busy ? "กำลังบันทึก" : def.button}</button>
    {hint && <p className="wp-note" style={{ textAlign: "center" }}>{hint}</p>}
    {def.back ? <button type="button" className="wp-btn wide" onClick={onBack}>ย้อนกลับ</button> : <button type="button" className="wp-btn wide wp-mob" onClick={onBack}>กลับไปอ่านก่อน</button>}
  </>;
}

/** Checks on site use the same items the requester promised; anything not passed stops the work at once. */
function InspectForm({ permit: p, onSend, onBack }: { permit: Permit; onSend: (action: Mode, body: Record<string, unknown>, done: ActionDef["done"]) => Promise<void>; onBack: () => void }) {
  const { nameOf } = usePermitTools();
  const forms = p.data.forms.filter(f => f.template.config.fields.some(x => x.kind === "check"));
  const [code, setCode] = useState(forms[0]?.template.code || ""), [given, setGiven] = useState<Record<string, Record<string, string>>>({}), [note, setNote] = useState(""), [busy, setBusy] = useState(false);
  const answers = given[code] || {}, setAnswers = (next: Record<string, string>) => setGiven({ ...given, [code]: next });
  const form = forms.find(f => f.template.code === code), checks = form?.template.config.fields.filter(x => x.kind === "check") || [];
  const rows = form ? checks.filter(x => !isNa(form.answers[x.id])).map(x => ({ id: x.id, label: x.label })) : [{ id: "all", label: "สภาพหน้างานโดยรวม" }];
  const left = rows.filter(r => !answers[r.id]).length, bad = rows.filter(r => answers[r.id] === "no");
  const hint = left ? `เหลืออีก ${left} ข้อ` : bad.length && !note.trim() ? "บอกสิ่งที่พบก่อนบันทึก" : "";
  async function run() {
    setBusy(true);
    const all = Object.fromEntries(checks.map(x => [x.id, answers[x.id] || form!.answers[x.id] || ""]));
    await onSend("inspect", { note: note.trim() || "ผ่านทุกข้อ", unsafe: bad.length > 0, ...(form ? { inspection: { formCode: code, answers: all } } : {}) },
      () => (bad.length ? `บันทึกแล้ว งานพักอยู่ รอ ${nameOf(p.data.approvers.area_owner)} ตรวจ` : "บันทึกผลตรวจแล้ว"));
    setBusy(false);
  }
  return <>
    <h3 className="wp-fmt">บันทึกการตรวจ</h3>
    {forms.length > 1 && <div className="wp-seg" role="group" aria-label="แบบฟอร์มที่ตรวจ">{forms.map(f => <button type="button" key={f.template.code} className={f.template.code === code ? "on" : ""} aria-pressed={f.template.code === code} onClick={() => setCode(f.template.code)}>{workName(f.template.code, f.template.name)}</button>)}</div>}
    <ol className="wp-qs">{rows.map(r => <li key={r.id} style={{ gridTemplateColumns: "minmax(0, 1fr)" }}><span className="wp-q">{r.label}</span><Choice name={`in-${r.id}`} value={answers[r.id] || ""} onChange={v => setAnswers({ ...answers, [r.id]: v })} style={{ width: "100%" }} options={[{ value: "yes", label: "ผ่าน", tone: "gg" }, { value: "no", label: "ไม่ผ่าน", tone: "bb" }]} /></li>)}</ol>
    <div><label className="wp-lab" htmlFor="a-note">สิ่งที่พบ</label><textarea className="wp-in" id="a-note" rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} /></div>
    <button type="button" className={`wp-btn ${bad.length ? "red" : "pri"} wide`} disabled={busy || Boolean(hint)} onClick={() => void run()}>{busy ? "กำลังบันทึก" : bad.length && p.status === "active" ? "บันทึกและพักงาน" : "บันทึกผลตรวจ"}</button>
    {(hint || (bad.length > 0 && p.status === "active")) && <p className="wp-note" style={{ textAlign: "center" }}>{hint || "บันทึกแล้วงานจะพักทันที"}</p>}
    <button type="button" className="wp-btn wide" onClick={onBack}>ย้อนกลับ</button>
  </>;
}

function Track({ row }: { row: PermitRow }) {
  const { nameOf, today } = usePermitTools();
  const at = (stage: string, role: string) => row.signatures.find(s => s.stage === stage && s.role === role)?.at || "";
  const signer = (role: "area_owner" | "safety" | "project_manager") => nameOf(row.approvers[role]);
  const steps = [
    { t: "ส่งคำขอ", n: row.requester, at: at("request", "requester") },
    ...rolesOf(row).map(r => ({ t: `${ROLE_SHORT[r]} อนุมัติ`, n: signer(r), at: at("approve", r) })),
    { t: "เปิดงาน", n: signer("area_owner"), at: at("start", "area_owner") },
    { t: "ขอปิดงาน", n: row.requester, at: at("close", "requester") },
    { t: "เจ้าของพื้นที่เซ็นปิด", n: signer("area_owner"), at: at("close", "area_owner") },
    { t: "จป. เซ็นปิด", n: signer("safety"), at: at("close", "safety") },
  ];
  const current = row.status === "cancelled" ? -1 : row.status === "submitted" ? steps.findIndex(s => s.t.startsWith(ROLE_SHORT[nextApproval(row) || "area_owner"])) : steps.findIndex(s => !s.at);
  return <section className="wp-card" aria-labelledby="h-flow" style={{ padding: "14px 16px" }}><h2 id="h-flow" className="wp-lab" style={{ marginBottom: 10 }}>เส้นทางของใบนี้</h2>
    <ol>{steps.map((s, i) => <li key={s.t} className={`wp-st${s.at ? " ok" : i === current ? " cur" : ""}`}><span><b>{s.t}</b><small>{s.n}</small></span><span className="wp-note">{s.at ? stamp(s.at, today) : ""}</span></li>)}</ol></section>;
}
function Event({ e, today }: { e: PermitEvent; today: string }) {
  const note = bare(e.note), text = EVENT_TEXT[e.action] || e.action;
  return <li><span className="wp-note">{stamp(e.at, today)}</span><span><b style={{ fontWeight: 600 }}>{e.name}</b> {text}{note ? `: ${note}` : ""}
    {e.document && <Fold label="ดูฉบับก่อนแก้">{() => <><p className="wp-pre">{[e.document!.title, e.document!.location, e.document!.detail].filter(Boolean).join("\n")}</p>{e.document!.forms.map(f => <p className="wp-pre wp-note" key={f.template.id}>{`${f.template.code} Rev.${f.template.revision}\n${Object.entries(f.answers).filter(([, v]) => v && v !== "no").map(([k, v]) => `${f.template.config.fields.find(x => x.id === k)?.label || k}: ${v === "yes" ? "ใช่" : isNa(v) ? `ไม่เกี่ยว ${naReason(v)}` : v}`).join("\n")}`}</p>)}</>}</Fold>}</span></li>;
}
/** Signatures with their fingerprints and every inspection: the evidence behind the short view above. */
function Evidence({ permit: p }: { permit: Permit }) {
  const { today } = usePermitTools(), signatures = p.data.signatures, checks = p.data.inspections || [];
  if (!signatures.length && !checks.length) return null;
  return <section className="wp-card wp-box" style={{ gap: 4 }}><Fold label={`ลายเซ็น ${signatures.length} รายการ${checks.length ? ` และผลตรวจ ${checks.length} ครั้ง` : ""}`}>{() => <>
    <ul className="wp-sigs">{signatures.map((s, i) => <li key={`${s.at}-${i}`}><img src={s.image} alt={`ลายเซ็น ${s.name}`} /><b>{s.name}</b><span className="wp-note">{stageText(s)} · {stamp(s.at, today)}</span><small className="wp-hash">SHA-256 {s.hash}</small></li>)}</ul>
    {checks.map(c => {
      const form = p.data.forms.find(f => f.template.code === c.formCode), failed = Object.entries(c.answers).filter(([, v]) => v === "no");
      return <p key={c.id} className="wp-pre"><b style={{ fontWeight: 600 }}>{c.name} ตรวจ {c.formCode} {stamp(c.at, today)}</b>{"\n"}{failed.length ? `ไม่ผ่าน ${failed.length} ข้อ: ${failed.map(([id]) => form?.template.config.fields.find(f => f.id === id)?.label || id).join(", ")}` : `ผ่าน ${Object.values(c.answers).filter(v => v === "yes").length} ข้อ`}{c.note ? `\n${c.note}` : ""}</p>;
    })}</>}</Fold></section>;
}
/** Content is built only when opened: old documents and signatures can be heavy. */
function Fold({ label, children }: { label: string; children: () => ReactNode }) {
  const [open, setOpen] = useState(false);
  return <><button type="button" className="wp-lnk" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? `ซ่อน${label.replace(/^ดู/, "")}` : label}</button>{open && <div className="wp-foldb">{children()}</div>}</>;
}
