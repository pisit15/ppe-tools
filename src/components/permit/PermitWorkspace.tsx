"use client";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { codeOf, CODE_RANK, returned, turnOf, waited } from "@/lib/permit/board";
import { blankDraft, draftFrom, draftIssues, hasContent, type DraftContext } from "@/lib/permit/draft";
import { accountLabel } from "@/lib/permit/people";
import { addDays, bkkDay, dayName, HOUR, lasting, span } from "@/lib/permit/time";
import { ROLE_LABELS, type Permit, type PermitRow } from "@/lib/permit/types";
import { errorText, permitApi, PermitError } from "./api";
import type { PermitMeta } from "./PermitApp";
import PermitHome, { type TodoItem } from "./PermitHome";
import { forgetSignature } from "./SignaturePad";
import { Icon, MessageDialog, PATHS, PermitToolsProvider, type PermitTools } from "./ui";
import { useDraft } from "./useDraft";

const Loading = () => <p className="wp-load" role="status">กำลังโหลด</p>;
const PermitList = dynamic(() => import("./PermitList"), { loading: Loading });
const PermitEditor = dynamic(() => import("./PermitEditor"), { loading: Loading });
const PermitView = dynamic(() => import("./PermitView"), { loading: Loading });
const PermitSetup = dynamic(() => import("./PermitSetup"), { loading: Loading });

export type Route = { view: "home" | "all" | "setup" } | { view: "new"; step: string } | { view: "permit"; id: string };
function readRoute(): Route {
  const q = new URLSearchParams(window.location.search), id = q.get("id"), view = q.get("view");
  if (id) return { view: "permit", id };
  if (view === "new") return { view: "new", step: q.get("step") || "work" };
  return { view: view === "all" || view === "setup" ? view : "home" };
}
const routeUrl = (company: string, r: Route) => `${window.location.pathname}?company_id=${encodeURIComponent(company)}${r.view === "permit" ? `&id=${r.id}` : r.view === "home" ? "" : `&view=${r.view}${r.view === "new" ? `&step=${encodeURIComponent(r.step)}` : ""}`}`;

export default function PermitWorkspace({ company, meta, onRefreshMeta, onLogout, onCompany }: { company: string; meta: PermitMeta; onRefreshMeta: () => Promise<void>; onLogout: () => Promise<void>; onCompany: (id: string) => void }) {
  const { actor, templates, directory, locations } = meta;
  const [route, setRoute] = useState<Route>(readRoute);
  const [now, setNow] = useState(() => Date.now()), today = bkkDay(now);
  const [day, setDay] = useState(today);
  const [board, setBoard] = useState<{ day: string; rows: PermitRow[] } | null>(null);
  const [permit, setPermit] = useState<Permit | null>(null), [missing, setMissing] = useState({ id: "", text: "" });
  const [toast, setToast] = useState<{ type: "success" | "error"; msg: string } | null>(null);
  const [note, setNote] = useState<{ to: string; text: string } | null>(null);
  const [menu, setMenu] = useState(false);
  const boardRun = useRef(0), permitRun = useRef(0);
  const ctx = useMemo<DraftContext>(() => ({ company, templates, locations: locations.filter(l => l.active), directory, actor }), [company, templates, locations, directory, actor]);
  const store = useDraft(ctx), { sync } = store;
  useEffect(() => { sync(ctx); }, [sync, ctx]);

  const say = useCallback((msg: string, type: "success" | "error" = "success") => setToast({ type, msg }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.type === "error" ? 6000 : 3000);
    return () => clearTimeout(t);
  }, [toast]);
  const go = useCallback((r: Route, replace = false) => {
    window.history[replace ? "replaceState" : "pushState"](null, "", routeUrl(company, r));
    setRoute(r); setMenu(false);
    window.scrollTo(0, 0);
  }, [company]);
  useEffect(() => {
    const back = () => { setRoute(readRoute()); setMenu(false); };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  const loadBoard = useCallback(async () => {
    const run = ++boardRun.current;
    const r = await permitApi<{ data: PermitRow[] }>(`board?day=${day}`, company);
    if (run !== boardRun.current) return;
    setBoard({ day, rows: r.data }); setNow(Date.now());
    // The draft on this device was sent or discarded from somewhere else.
    const mine = store.current(), row = mine?.id ? r.data.find(p => p.id === mine.id) : undefined;
    if (mine?.id && (!row || row.status !== "draft" || (row.version > (mine.version || 0) && !mine.dirty)) && readRoute().view !== "new") store.put(null);
  }, [company, day, store]);
  const boardLoader = useRef(loadBoard);
  useEffect(() => { boardLoader.current = loadBoard; });
  useEffect(() => { void boardLoader.current().catch(e => say(errorText(e), "error")); }, [day, company, say]);
  useEffect(() => {
    const tick = () => { setNow(Date.now()); if (document.visibilityState === "visible") void boardLoader.current().catch(() => undefined); };
    const timer = setInterval(tick, 60000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, []);
  const openId = route.view === "permit" ? route.id : "";
  const listed = board?.rows.find(r => r.id === openId)?.version;
  const shownVersion = permit?.id === openId ? permit.version : 0;
  // Load the opened permit, and load it again when the board shows that somebody has acted on it.
  useEffect(() => {
    if (!openId || (shownVersion && !(listed && listed > shownVersion))) return;
    const run = ++permitRun.current;
    permitApi<{ data: Permit }>(`permits/${openId}`, company)
      .then(r => { if (run === permitRun.current) { setPermit(r.data); setMissing({ id: "", text: "" }); } })
      .catch(e => { if (run === permitRun.current) setMissing({ id: openId, text: errorText(e) }); });
  }, [openId, listed, shownVersion, company]);

  const names = useMemo(() => new Map(directory.map(d => [d.actor_key, d.display_name])), [directory]);
  const nameOf = useCallback((key?: string) => (key ? names.get(key) || (key === actor.key ? actor.name : "บัญชีถูกถอนสิทธิ์") : "ยังไม่กำหนด"), [names, actor]);
  const tools = useMemo<PermitTools>(() => ({ actor, company, now, today, templates, directory, locations, nameOf, toast: say, message: (to, text) => setNote({ to, text }) }), [actor, company, now, today, templates, directory, locations, nameOf, say]);

  /** Text to paste into LINE when a permit is waiting for somebody. */
  const nudge = useCallback((p: PermitRow) => {
    const turn = turnOf(p, now, nameOf), late = codeOf(p, now) === "over";
    setNote({ to: turn?.name || p.requester, text: [
      `${p.permit_no || "ใบอนุญาตทำงาน"} ${p.title}`,
      `${p.location} ${bkkDay(p.startsAt) === today ? "" : `${dayName(bkkDay(p.startsAt), today)} `}${span(p.startsAt, p.endsAt)}`,
      late ? `เลยเวลามา ${lasting(now - Date.parse(p.endsAt))} แล้ว รบกวนปิดงาน หรือขอทำต่อ` : turn ? `รอคุณ${turn.name} ${turn.todo} มาแล้ว ${lasting(waited(p, now))}` : "กำลังทำงานอยู่",
      `เปิดใบ: ${window.location.origin}${routeUrl(company, { view: "permit", id: p.id })}`,
    ].join("\n") });
  }, [company, nameOf, now, today]);

  /** Stores the request being written before another one takes its place, unless it is the one about to be opened. */
  async function keepOther(id?: string) {
    const d = store.current();
    if (d && !(id && d.id === id) && d.dirty && hasContent(d)) await store.store();
  }
  async function startNew() {
    try {
      const d = store.current();
      if (d && !d.id && hasContent(d)) say("เปิดร่างที่กรอกค้างไว้ให้แล้ว");
      else { await keepOther(); store.put(blankDraft(actor)); }
      go({ view: "new", step: "work" });
    } catch (e) { say(`ยังเก็บร่างเดิมไม่ได้: ${errorText(e)}`, "error"); }
  }
  async function editDraft(id: string) {
    try {
      const d = store.current();
      if (d?.id !== id) {
        await keepOther(id);
        store.put(draftFrom((await permitApi<{ data: Permit }>(`permits/${id}`, company)).data, ctx));
      }
      go({ view: "new", step: "work" });
    } catch (e) { say(errorText(e), "error"); }
  }
  /** A new request filled in from an older one. "again" continues the same job on the next day. */
  async function copyPermit(p: Permit | string, again: boolean) {
    try {
      // Filled in from inside the form, the same draft goes on; it is not left behind as a second one.
      const writing = route.view === "new" ? store.current() : null;
      if (!writing) await keepOther();
      const full = typeof p === "string" ? (await permitApi<{ data: Permit }>(`permits/${p}`, company)).data : p;
      const label = full.permit_no || full.data.title;
      const copy = draftFrom(full, ctx, { label: again ? `ต่อจาก ${label}` : `คัดลอกจาก ${label}`, day: addDays(today, 1) });
      store.put(writing?.id ? { ...copy, id: writing.id, version: writing.version } : copy);
      go({ view: "new", step: "work" });
      say(`คัดลอกจาก ${label} ให้แล้ว ดูวันเวลา แล้วยืนยันอันตรายอีกครั้ง`);
    } catch (e) { say(errorText(e), "error"); }
  }
  /** The next person on this device finds neither the signature nor the unfinished request. */
  async function signOut() {
    forgetSignature(actor.key);
    try { await keepOther(); store.put(null); } catch { /* not stored on the server yet: this device keeps the only copy */ }
    await onLogout();
  }
  function changed(p: Permit, msg: string) {
    ++permitRun.current;
    setPermit(p); setNow(Date.now()); say(msg);
    void loadBoard().catch(() => undefined);
  }
  async function reloadPermit(e: unknown) {
    say(errorText(e), "error");
    // Somebody else acted first: show what the permit looks like now.
    if (e instanceof PermitError && e.status === 409 && openId) await permitApi<{ data: Permit }>(`permits/${openId}`, company).then(r => { ++permitRun.current; setPermit(r.data); }).catch(() => undefined);
  }

  // What is waiting for this person, most urgent first. Shown on the first screen and counted in the menu.
  const rows = useMemo(() => board?.rows || [], [board]);
  const todo = useMemo<TodoItem[]>(() => {
    const urgent = (a: PermitRow, b: PermitRow) => CODE_RANK[codeOf(a, now)] - CODE_RANK[codeOf(b, now)] || waited(b, now) - waited(a, now);
    const out: TodoItem[] = rows.filter(p => {
      const turn = turnOf(p, now, nameOf);
      return turn?.key === actor.key && !(p.status === "approved" && now < Date.parse(p.startsAt)) && !(p.status === "draft" && !returned(p));
    }).sort(urgent).map(p => ({ kind: "turn", row: p, turn: turnOf(p, now, nameOf)! }));
    const d = store.draft;
    if (d && !d.id && hasContent(d)) out.push({ kind: "local", title: d.title, area: draftArea(d.area, d.areaText, ctx), missing: draftIssues(d, ctx, now).length });
    rows.filter(p => p.status === "draft" && !returned(p) && p.created_by === actor.key).forEach(p => out.push({ kind: "draft", row: p }));
    rows.filter(p => p.created_by === actor.key && p.status === "active" && codeOf(p, now) === "work" && Date.parse(p.endsAt) - now <= 2 * HOUR).forEach(p => out.push({ kind: "ending", row: p }));
    return out;
  }, [rows, now, nameOf, actor.key, store.draft, ctx]);

  const manager = actor.admin || Boolean(actor.manager), view = route.view;
  const nav: [Route["view"], string][] = [["home", "วันนี้"], ["all", "ทุกใบ"], ...(manager ? [["setup", "ตั้งค่า"] as [Route["view"], string]] : [])];
  const role = actor.admin ? "ผู้ดูแลส่วนกลาง" : actor.manager ? "ผู้ดูแล Work Permit" : actor.contractor ? `ผู้ขอ ${actor.contractorName || ""}` : actor.roles.map(r => ROLE_LABELS[r]).join(" / ") || "ผู้ใช้งาน";
  const companyName = meta.companies.find(c => c.company_id === company)?.company_name || company.toUpperCase();
  return <PermitToolsProvider value={tools}>
    <div className={`wp-app${view === "new" || view === "permit" ? " focus" : ""}`}>
      <nav className="wp-nav" aria-label="Work Permit"><div className="wp-nav-in">
        {actor.contractor ? <span className="wp-nav-back">Work Permit</span> : <Link className="wp-nav-back" href="/" aria-label="กลับหน้าเครื่องมือ SHE"><Icon d={PATHS.back} />Work Permit</Link>}
        {meta.companies.length > 1
          ? <select className="wp-co" aria-label="บริษัท" value={company} onChange={e => onCompany(e.target.value)}>{meta.companies.map(c => <option key={c.company_id} value={c.company_id}>{c.company_name}</option>)}</select>
          : <div className="wp-co">{companyName}</div>}
        {nav.map(([id, label]) => {
          const on = view === id || (id === "home" && (view === "new" || view === "permit"));
          return <button type="button" key={id} className={`wp-nv${on ? " on" : ""}`} aria-current={on ? "page" : undefined} onClick={() => go({ view: id } as Route)}>{label}{id === "home" && todo.length > 0 && <b>{todo.length}</b>}</button>;
        })}
        <button type="button" className="wp-me" aria-expanded={menu} aria-label="บัญชีของคุณ" onClick={() => setMenu(!menu)}><span className="wp-av" aria-hidden="true">{actor.name.trim().slice(0, 1).toUpperCase()}</span><span className="wp-mt">{actor.name}<small>{role}</small></span></button>
        {menu && <div className="wp-menu"><p>{actor.name} · {role}{!actor.contractor && !actor.admin && ` · ${accountLabel(actor.key)}`}</p>
          <button type="button" className="wp-who" onClick={() => { void signOut().catch(e => say(errorText(e), "error")); }}>ออกจากระบบ</button></div>}
      </div></nav>
      <main className="wp-main">
        {view === "home" && <PermitHome rows={rows} loaded={board?.day === day} day={day} onDay={setDay} todo={todo} onOpen={id => go({ view: "permit", id })} onNew={() => void startNew()} onEdit={id => void (id ? editDraft(id) : startNew())} onNudge={nudge} onSetup={() => go({ view: "setup" })} />}
        {view === "all" && <PermitList onOpen={id => go({ view: "permit", id })} onNew={() => void startNew()} />}
        {view === "new" && (store.draft ? <PermitEditor store={store} ctx={ctx} step={route.step} onStep={(step, replace) => go({ view: "new", step }, replace)} onCopy={id => void copyPermit(id, false)}
          onLeave={msg => { go({ view: "home" }); if (msg) say(msg); void loadBoard().catch(() => undefined); }}
          onSent={p => { setPermit(p); store.put(null); go({ view: "permit", id: p.id }, true); changed(p, `ส่งแล้ว รอ ${nameOf(p.data.approvers.area_owner)} อนุมัติ`); }} />
          : <div className="wp-card wp-box"><p>ไม่มีคำขอที่กรอกค้างไว้</p><button type="button" className="wp-btn pri" style={{ alignSelf: "flex-start" }} onClick={() => void startNew()}>ขอใบอนุญาต</button></div>)}
        {view === "permit" && (permit && permit.id === openId
          ? <PermitView key={permit.id} permit={permit} onChanged={changed} onFailed={reloadPermit} onBack={() => go({ view: "home" })} onEdit={() => void editDraft(permit.id)} onAgain={() => void copyPermit(permit, true)} onNudge={nudge} />
          : missing.id === openId ? <div className="wp-card wp-box"><p role="alert">{missing.text}</p><button type="button" className="wp-btn" style={{ alignSelf: "flex-start" }} onClick={() => go({ view: "home" })}>กลับไปหน้าวันนี้</button></div> : <Loading />)}
        {view === "setup" && manager && <PermitSetup suggested={meta.suggested} companyName={companyName} onRefresh={onRefreshMeta} />}
      </main>
      {note && <MessageDialog to={note.to} text={note.text} onClose={() => setNote(null)} />}
      {toast && <div className={`wp-toast${toast.type === "error" ? " red" : ""}`} role={toast.type === "error" ? "alert" : "status"}><span>{toast.msg}</span><button type="button" className="wp-x" aria-label="ปิดข้อความ" onClick={() => setToast(null)}><Icon d={PATHS.close} size={16} /></button></div>}
    </div>
  </PermitToolsProvider>;
}
function draftArea(area: string, text: string, ctx: DraftContext) { return ctx.locations.find(l => l.id === area)?.name || text || ""; }
