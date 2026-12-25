"use client";
import { useMemo, useState } from "react";
import { CODE_LABELS, CODE_RANK, codeOf, PERMIT_CODES, overlaps, returned, turnOf, waited, type PermitCode, type PermitTurn } from "@/lib/permit/board";
import { GENERAL_CODE, riskNames } from "@/lib/permit/form-meta";
import { accountLabel, samePerson } from "@/lib/permit/people";
import { addDays, bkkDay, bkkTime, DAY, dayName, dayStart, HOUR, isDay, lasting, longDay, MINUTE, span } from "@/lib/permit/time";
import type { PermitRow } from "@/lib/permit/types";
import { Icon, PATHS, usePermitTools } from "./ui";

export type TodoItem =
  | { kind: "turn"; row: PermitRow; turn: PermitTurn }
  | { kind: "draft"; row: PermitRow }
  | { kind: "ending"; row: PermitRow }
  | { kind: "local"; title: string; area: string; missing: number };
const tone = (c: PermitCode) => `wp-k-${c === "cancel" || c === "lapsed" ? "done" : c}`;
const kinds = (p: PermitRow) => riskNames(p.forms.map(f => f.code), Object.fromEntries(p.forms.map(f => [f.code, f.name])));
const risky = (p: PermitRow) => p.forms.some(f => f.code !== GENERAL_CODE);

export default function PermitHome({ rows, loaded, day, onDay, todo, onOpen, onNew, onEdit, onNudge, onSetup }: {
  rows: PermitRow[]; loaded: boolean; day: string; onDay: (d: string) => void; todo: TodoItem[];
  onOpen: (id: string) => void; onNew: () => void; onEdit: (id?: string) => void; onNudge: (p: PermitRow) => void; onSetup: () => void;
}) {
  const { actor, now, today, nameOf, locations, directory, templates } = usePermitTools();
  const [filter, setFilter] = useState<PermitCode | "">(""), [allChase, setAllChase] = useState(false);
  const from = dayStart(day), to = from + DAY, shownToday = day === today;
  const onDayRows = useMemo(() => rows.filter(p => overlaps(p, from, to)), [rows, from, to]);
  const manager = actor.admin || actor.manager, she = manager || actor.roles.includes("safety");

  const chase = useMemo(() => rows.filter(p => {
    const turn = turnOf(p, now, nameOf), c = codeOf(p, now);
    if (!turn || turn.key === actor.key || (p.status === "draft" && (!returned(p) || Date.parse(p.endsAt) <= now))) return false;
    if (!(actor.contractor || she || Object.values(p.approvers).includes(actor.key))) return false;
    if (c === "ready" && now < Date.parse(p.startsAt)) return false;
    const wait = waited(p, now);
    // Work for a later day is chased once it has waited a day; today's work after half an hour.
    return c === "over" || wait >= (Date.parse(p.startsAt) < dayStart(addDays(today, 1)) ? 30 * MINUTE : DAY);
  }).sort((a, b) => CODE_RANK[codeOf(a, now)] - CODE_RANK[codeOf(b, now)] || waited(b, now) - waited(a, now)), [rows, now, today, nameOf, actor, she]);

  const cells = PERMIT_CODES.filter(c => !["draft", "lapsed", "cancel"].includes(c) || onDayRows.some(p => codeOf(p, now) === c));
  const shown = onDayRows.filter(p => !filter || codeOf(p, now) === filter);
  const areas = [...new Set(shown.map(p => p.location || "ยังไม่เลือกพื้นที่"))].map(name => {
    const list = shown.filter(p => (p.location || "ยังไม่เลือกพื้นที่") === name).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const open = list.filter(p => !["done", "cancel", "lapsed", "draft"].includes(codeOf(p, now)));
    const clash = open.some((a, i) => open.slice(i + 1).some(b => overlaps(a, Date.parse(b.startsAt), Date.parse(b.endsAt)) && (risky(a) || risky(b))));
    return { name, list, clash, rank: Math.min(...list.map(p => CODE_RANK[codeOf(p, now)])) };
  }).sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, "th"));

  // The time axis runs 07:00–19:00 and grows when that day has earlier or later work.
  const hour = (t: string) => Math.min(24, Math.max(0, (Date.parse(t) - from) / HOUR));
  const h0 = Math.min(7, ...onDayRows.map(p => Math.floor(hour(p.startsAt)))), h1 = Math.max(19, ...onDayRows.map(p => Math.ceil(hour(p.endsAt))));
  const x = (h: number) => Math.max(0, Math.min(100, (h - h0) / (h1 - h0) * 100)), nowHour = (now - from) / HOUR;
  const nowOn = shownToday && nowHour >= h0 && nowHour <= h1, step = h1 - h0 > 16 ? 6 : h1 - h0 > 12 ? 4 : 3;
  const hours = Array.from({ length: Math.ceil((h1 - h0) / step) }, (_, i) => h0 + i * step).filter(h => !nowOn || Math.abs(h - nowHour) > (h1 - h0) * 0.16);

  const ready = locations.some(l => l.active) && templates.some(t => t.active) && directory.some(m => m.role === "area_owner") && directory.some(m => m.role === "safety");
  // Signed in with the account that has no rights here, while the same person's other account has them.
  const twin = actor.contractor || directory.some(m => m.actor_key === actor.key) ? undefined : directory.find(m => samePerson({ key: m.actor_key, name: m.display_name }, actor));
  function holder(p: PermitRow): [string, string] {
    const c = codeOf(p, now), turn = turnOf(p, now, nameOf), w = lasting(waited(p, now));
    switch (c) {
      case "draft": return returned(p) ? [`รอ ${p.requester} แก้`, w] : ["ยังไม่ส่ง", ""];
      case "wait": return [`รอ ${turn?.name}`, w];
      case "ready": return now < Date.parse(p.startsAt) ? ["พร้อม", `เปิดได้ ${bkkTime(p.startsAt)}`] : [`รอ ${turn?.name} เปิดงาน`, w];
      case "work": return [`เหลือ ${lasting(Date.parse(p.endsAt) - now)}`, `ดูแลโดย ${p.requester}`];
      case "stop": return [`รอ ${turn?.name} ตรวจ`, w];
      case "over": return [`เกินมา ${lasting(now - Date.parse(p.endsAt))}`, `${p.requester} ต้องปิดงาน`];
      case "check": return [`รอ ${turn?.name} เซ็น`, w];
      case "done": return ["เรียบร้อย", p.last ? `ปิด ${bkkDay(p.last.at) === day ? "" : `${longDay(bkkDay(p.last.at), today)} `}${bkkTime(p.last.at)}` : ""];
      case "lapsed": return ["ไม่ได้เปิดงาน", ""];
      default: return ["", ""];
    }
  }
  function row(p: PermitRow) {
    const c = codeOf(p, now), [h, s] = holder(p), a = x(hour(p.startsAt)), b = x(hour(p.endsAt)), over = c === "over";
    const wide = b - a, end = over && shownToday ? Math.max(b, x(nowHour)) : b, size = wide < 21 ? " s" : wide < 45 ? " m" : "", label = span(p.startsAt, p.endsAt, today);
    return <button type="button" key={p.id} className="wp-rw wp-rowg" aria-label={`${p.title || "ยังไม่ตั้งชื่องาน"} ${p.location} ${CODE_LABELS[c]} ${label}`} onClick={() => (c === "draft" && p.created_by === actor.key && !returned(p) ? onEdit(p.id) : onOpen(p.id))}>
      <span className="wp-c1"><span className="wp-tt">{p.title || "ยังไม่ตั้งชื่องาน"}</span><span className="wp-sb">{[kinds(p), p.contractorName, p.workerCount ? `${p.workerCount}\u00a0คน` : ""].filter(Boolean).join(" · ")}</span></span>
      <span className="wp-c2 wp-track">
        <span className={`wp-bar ${tone(c)}${size}`} style={{ left: `${a}%`, width: `${wide}%` }}>{size === " s" ? "" : <span>{label}</span>}</span>
        {size && <span className={`wp-btxt${size}`} aria-hidden="true" style={end > 62 ? { left: "auto", right: `${100 - a}%` } : { left: `${end}%`, right: "auto" }}>{label}</span>}
        {over && shownToday && <span className="wp-ovr" style={{ left: `${b}%`, width: `${Math.max(0, x(nowHour) - b)}%` }} />}
        {nowOn && <span className="wp-nowl" style={{ left: `${x(nowHour)}%` }} />}
      </span>
      <span className="wp-c3"><span className={`wp-pill ${tone(c)}`}>{CODE_LABELS[c]}</span></span>
      <span className="wp-c4 wp-hold"><b>{h}</b><small>{s}</small></span>
    </button>;
  }
  function task(t: TodoItem, i: number) {
    if (t.kind === "local") return <Todo key="local" title={t.title || "คำขอที่ยังไม่ตั้งชื่อ"} meta={`${t.area || "ยังไม่เลือกพื้นที่"} · ร่าง`} why={t.missing ? `ขาดอีก ${t.missing} อย่าง` : "ครบแล้ว ยังไม่ส่ง"} button="กรอกต่อ" onClick={() => onEdit()} />;
    const p = t.row, title = p.title || "คำขอที่ยังไม่ตั้งชื่อ";
    if (t.kind === "draft") return <Todo key={p.id} title={title} meta={`${p.location || "ยังไม่เลือกพื้นที่"} · ร่าง`} why="ยังไม่ส่ง" button="กรอกต่อ" onClick={() => onEdit(p.id)} />;
    if (t.kind === "ending") return <Todo key={`${p.id}-${i}`} title={title} meta={`${p.location} · ถึง ${bkkTime(p.endsAt)}`} why={`เหลือ ${lasting(Date.parse(p.endsAt) - now)}`} button="ปิดหรือทำต่อ" onClick={() => onOpen(p.id)} />;
    const c = codeOf(p, now), w = lasting(waited(p, now)), start = Date.parse(p.startsAt), late = c === "wait" && now > start;
    const why = c === "over" ? `เลยเวลา ${lasting(now - Date.parse(p.endsAt))}` : c === "wait" ? `ขอเริ่ม ${bkkDay(p.startsAt) === today ? "" : `${dayName(bkkDay(p.startsAt), today)} `}${bkkTime(p.startsAt)} รอมา ${w}` : c === "stop" ? `พักมา ${w}` : p.status === "draft" ? p.last?.note || "ส่งกลับมาให้แก้" : `รอมา ${w}`;
    return <Todo key={p.id} title={title} meta={p.location} why={why} bad={c === "over" || c === "stop" || late} button={t.turn.todo === "อนุมัติ" ? "ตรวจแล้วอนุมัติ" : p.status === "draft" ? "แก้ไข" : t.turn.todo} onClick={() => onOpen(p.id)} />;
  }
  const visibleChase = allChase ? chase : chase.slice(0, 3), otherDay = day !== today && day !== addDays(today, 1);
  return <>
    <header className="wp-hd"><h1>{actor.contractor ? "ใบอนุญาตของคุณ" : "ใบอนุญาตทำงาน"}</h1>
      <div className="wp-seg" role="group" aria-label="วัน">{[today, addDays(today, 1)].map((d, i) => <button type="button" key={d} className={day === d ? "on" : ""} aria-pressed={day === d} onClick={() => { onDay(d); setFilter(""); }}>{i ? "พรุ่งนี้" : "วันนี้"} {longDay(d, today)}</button>)}
        <label className={`wp-date${otherDay ? " on" : ""}`}>{otherDay ? longDay(day, today) : "วันอื่น"}<input type="date" aria-label="เลือกวันอื่น" value={day} onChange={e => { if (isDay(e.target.value)) { onDay(e.target.value); setFilter(""); } }} /></label></div>
      <span className="wp-grow" /><button type="button" className="wp-btn pri" onClick={onNew}><Icon d={PATHS.plus} />ขอใบอนุญาต</button></header>
    {twin && <div className="wp-warn" role="status"><Icon d={PATHS.warn} size={20} /><div><b>สิทธิ์ลงนามของคุณอยู่ที่{accountLabel(twin.actor_key)}</b><div>ตอนนี้คุณเข้าด้วย{accountLabel(actor.key)} จึงยังเซ็นไม่ได้ ออกจากระบบแล้วเข้าใหม่ด้วยรหัสผ่านของ{accountLabel(twin.actor_key)} หรือให้ผู้ดูแล Work Permit ย้ายสิทธิ์มาบัญชีนี้</div></div></div>}
    {!ready && <div className="wp-warn" role="status"><Icon d={PATHS.warn} size={20} /><div><b>ระบบของบริษัทนี้ยังเตรียมไม่ครบ</b><div>{manager ? "ต้องมีผู้ลงนาม พื้นที่ และแบบฟอร์มที่เปิดใช้ก่อน จึงจะส่งคำขอได้" : "กรอกร่างไว้ก่อนได้ จะส่งได้เมื่อผู้ดูแล SHE ตั้งค่าเสร็จ"}</div>{manager && <button type="button" className="wp-lnk" onClick={onSetup}>ไปหน้าตั้งค่า</button>}</div></div>}
    <div className="wp-todo">
      <section className="wp-card" aria-labelledby="h-todo"><h2 id="h-todo">รอคุณ<span className="wp-cnt">{todo.length}</span></h2>
        {!todo.length && <p className="wp-quiet">{loaded || rows.length ? "ไม่มีอะไรรอคุณตอนนี้" : "กำลังโหลด"}</p>}
        {todo.map(task)}</section>
      {chase.length > 0 && <section className="wp-card" aria-labelledby="h-chase"><h2 id="h-chase">{she ? "ต้องตามคนอื่น" : "รอคนอื่นอยู่"}<span className="wp-cnt">{chase.length}</span></h2>
        {visibleChase.map(p => {
          const turn = turnOf(p, now, nameOf)!, over = codeOf(p, now) === "over";
          return <div className="wp-ti in1" key={p.id}><div><button type="button" className="wp-ttl" onClick={() => onOpen(p.id)}>{p.title}</button><p className={`wp-why${over ? " wp-bad" : ""}`}>{over ? `เลยเวลา ${lasting(now - Date.parse(p.endsAt))} ${turn.name} ยังไม่ปิดงาน` : `${turn.name} ยังไม่${turn.todo} ${lasting(waited(p, now))}`}</p></div><button type="button" className="wp-btn sm" aria-label={`ข้อความตาม ${turn.name} เรื่อง ${p.title}`} onClick={() => onNudge(p)}>ข้อความตาม</button></div>;
        })}
        {chase.length > visibleChase.length && <button type="button" className="wp-lnk" style={{ padding: "8px 16px 12px" }} onClick={() => setAllChase(true)}>ดูอีก {chase.length - visibleChase.length} ใบ</button>}</section>}
    </div>
    <div className="wp-card wp-strip" role="group" aria-label="กรองตามสถานะ">{cells.map(c => {
      const n = onDayRows.filter(p => codeOf(p, now) === c).length, on = filter === c;
      return <button type="button" key={c} className={`wp-cell ${tone(c)}${on ? " on" : ""}${n ? "" : " zero"}`} aria-pressed={on} onClick={() => setFilter(on ? "" : c)}><b>{n}</b>{CODE_LABELS[c]}</button>;
    })}</div>
    <section className="wp-card" aria-label="ใบอนุญาตตามพื้นที่และเวลา">
      {filter && <div className="wp-fil">แสดงเฉพาะ {CODE_LABELS[filter]}<button type="button" className="wp-lnk" onClick={() => setFilter("")}>แสดงทั้งหมด</button></div>}
      <div className="wp-bd-h" aria-hidden="true"><span>พื้นที่</span><div className="wp-rowg"><span>งาน</span><span className="wp-axis">{hours.map(h => <span key={h} style={{ left: `${x(h)}%` }}>{String(h).padStart(2, "0")}:00</span>)}{nowOn && <span className="wp-nowt" style={{ left: `${x(nowHour)}%` }}>{bkkTime(now)}</span>}</span><span>สถานะ</span><span>อยู่ที่ใคร</span></div></div>
      {!shown.length && <p className="wp-empty">{!loaded ? "กำลังโหลด" : filter ? "ไม่มีใบในสถานะนี้" : actor.contractor ? `ยังไม่มีใบของคุณใน${dayName(day, today)}` : `ยังไม่มีใบอนุญาตของ${dayName(day, today)}`}</p>}
      {areas.map(g => <div className="wp-grp" key={g.name}><div className="wp-ga">{g.name}{g.clash && <small>เวลาชนกับงานเสี่ยงสูง</small>}</div><div>{g.list.map(row)}</div></div>)}
    </section>
  </>;
}
function Todo({ title, meta, why, bad, button, onClick }: { title: string; meta: string; why: string; bad?: boolean; button: string; onClick: () => void }) {
  return <div className="wp-ti"><div><button type="button" className="wp-ttl" onClick={onClick}>{title}</button><p className="wp-meta">{meta} · <span className={`wp-why${bad ? " wp-bad" : ""}`}>{why}</span></p></div><button type="button" className="wp-btn pri sm" onClick={onClick}>{button}</button></div>;
}
