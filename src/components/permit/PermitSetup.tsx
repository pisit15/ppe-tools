"use client";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { activeTemplates } from "@/lib/permit/draft";
import { GENERAL_CODE, RISK_TYPES, workName } from "@/lib/permit/form-meta";
import { accountLabel, labelPeople, samePerson } from "@/lib/permit/people";
import { bkkDay, shortDay } from "@/lib/permit/time";
import type { PermitMemberRole, PermitTemplate } from "@/lib/permit/types";
import { errorText, permitApi } from "./api";
import TemplateManager from "./TemplateManager";
import { Choice, Picker, usePermitTools } from "./ui";

type Staff = { key: string; name: string; username: string };
type Account = { id: string; username: string; display_name: string; contractor_name: string; requester_type: "employee" | "contractor"; department: string; starts_at: string; expires_at: string; active: boolean };
type StepId = "sign" | "area" | "form" | "account";

export default function PermitSetup({ suggested, companyName, onRefresh }: { suggested: string[]; companyName: string; onRefresh: () => Promise<void> }) {
  const { company, directory, locations, templates, now, toast } = usePermitTools();
  const [staff, setStaff] = useState<Staff[]>([]), [accounts, setAccounts] = useState<Account[]>([]), [open, setOpen] = useState<StepId | "none" | "">(""), [busy, setBusy] = useState("");
  const loadAccounts = useCallback(async () => setAccounts((await permitApi<{ data: Account[] }>("contractors", company)).data), [company]);
  useEffect(() => {
    let live = true;
    Promise.all([permitApi<{ data: Staff[] }>("members", company), permitApi<{ data: Account[] }>("contractors", company)])
      .then(([s, a]) => { if (live) { setStaff(s.data); setAccounts(a.data); } }).catch(e => { if (live) toast(errorText(e), "error"); });
    return () => { live = false; };
  }, [company, toast]);
  /** Runs one change, reloads what the other screens use, and reports in one line. */
  const run = useCallback(async (key: string, work: () => Promise<string | void>) => {
    setBusy(key);
    try { const msg = await work(); await onRefresh(); if (msg) toast(msg); return true; }
    catch (e) { toast(errorText(e), "error"); return false; }
    finally { setBusy(""); }
  }, [onRefresh, toast]);

  const people = (role: PermitMemberRole) => labelPeople(directory.filter(m => m.role === role).map(m => ({ key: m.actor_key, name: m.display_name }))).map(p => ({ ...p, value: p.key }));
  const owners = people("area_owner"), shes = people("safety"), isOwner = new Set(owners.map(o => o.value)), isShe = new Set(shes.map(s => s.value));
  const pair = owners.some(o => shes.some(s => !samePerson(o, s)));
  const staffed = locations.filter(l => l.active && isOwner.has(l.area_owner) && isShe.has(l.safety)).length, total = locations.filter(l => l.active).length + suggested.length;
  const active = activeTemplates(templates), formReady = company === "amt" ? active.has(GENERAL_CODE) : active.size > 0;
  const usable = accounts.filter(a => a.active && Date.parse(a.expires_at) > now);
  const steps: { id: StepId; title: string; ok: boolean; state: string }[] = [
    { id: "sign", title: "ผู้ลงนาม", ok: pair, state: !owners.length && !shes.length ? "ยังไม่มี" : !shes.length ? "ยังไม่มี จป." : !owners.length ? "ยังไม่มีเจ้าของพื้นที่" : !pair ? "ต้องเป็นคนละคนกัน" : `เจ้าของพื้นที่ ${owners.length} คน จป. ${shes.length} คน` },
    { id: "area", title: "พื้นที่และคนรับผิดชอบ", ok: staffed > 0, state: total ? `${staffed} จาก ${total} พื้นที่มีคนครบ` : "ยังไม่มี" },
    { id: "form", title: "แบบฟอร์ม", ok: formReady, state: company === "amt" ? `เปิดใช้ ${active.size} จาก ${RISK_TYPES.length + 1}` : active.size ? `เปิดใช้ ${active.size}` : "ยังไม่มี" },
    { id: "account", title: "บัญชีผู้ขอ", ok: usable.length > 0, state: accounts.length ? `ใช้งานได้ ${usable.length} จาก ${accounts.length} บัญชี` : "ยังไม่มี" },
  ];
  const done = steps.filter(s => s.ok).length, current = open || steps.find(s => !s.ok)?.id || "none", canSend = steps.slice(0, 3).every(s => s.ok);
  // A section stays open while somebody works in it, also after its step is complete: there may be more signers or areas to add.
  const act: Run = (key, work) => { if (!open) setOpen(current); return run(key, work); };
  const body: Record<StepId, ReactNode> = {
    sign: <Signers staff={staff} busy={busy} run={act} />,
    area: <Areas suggested={suggested} owners={owners} shes={shes} busy={busy} run={act} />,
    form: <Forms active={active} busy={busy} run={act} />,
    account: <Accounts accounts={accounts} busy={busy} run={async (k, w) => act(k, async () => { const msg = await w(); await loadAccounts(); return msg; })} companyName={companyName} />,
  };
  const left = steps.find(s => !s.ok);
  return <div className="wp-su">
    <header className="wp-hd"><h1>{done === 4 ? "ตั้งค่า" : `เตรียมระบบให้ ${companyName} เริ่มใช้`}</h1></header>
    <div className="wp-card" style={{ padding: "14px 18px" }}><p style={{ marginBottom: 8 }}><b style={{ fontWeight: 700 }}>พร้อมแล้ว {done} จาก 4 ขั้น</b> {done === 4 ? "เริ่มขอใบอนุญาตได้เลย" : canSend ? "ส่งคำขอได้แล้ว เหลือสร้างบัญชีให้ผู้ขอ" : "ยังไม่มีใครส่งคำขอได้จนกว่าจะครบ 3 ขั้นแรก"}</p><div className="wp-prog"><i style={{ width: `${done * 25}%` }} /></div></div>
    {steps.map((s, i) => <section className="wp-card" key={s.id}><button type="button" className="wp-su-h" aria-expanded={current === s.id} onClick={() => setOpen(current === s.id ? "none" : s.id)}><span className={`wp-su-n${s.ok ? " ok" : ""}`} aria-hidden="true">{s.ok ? "✓" : i + 1}</span><b>{s.title}</b><span className="r">{s.state}</span></button>
      {current === s.id && <div className="wp-su-b">{body[s.id]}{s.ok && left && <button type="button" className="wp-btn pri" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(left.id)}>ต่อไป {left.title}</button>}</div>}</section>)}
  </div>;
}
type Run = (key: string, work: () => Promise<string | void>) => Promise<boolean>;

function Signers({ staff, busy, run }: { staff: Staff[]; busy: string; run: Run }) {
  const { actor, company, directory, locations } = usePermitTools(), [term, setTerm] = useState(""), [all, setAll] = useState(false);
  // The tick moves at once and goes back if the change is refused.
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const roles: [PermitMemberRole, string][] = [["area_owner", "เจ้าของพื้นที่"], ["safety", "จป."], ["project_manager", "ผจก.โครงการ"], ...(actor.admin ? [["permit_admin", "ผู้ดูแล"] as [PermitMemberRole, string]] : [])];
  const has = (key: string, role: string) => directory.some(m => m.actor_key === key && m.role === role);
  const ticked = (key: string, role: string) => pending[`${key}:${role}`] ?? has(key, role);
  // Signers whose account was closed still need to be seen here so their rights can be removed.
  const gone = [...new Map(directory.filter(m => staff.length && !staff.some(s => s.key === m.actor_key)).map(m => [m.actor_key, { key: m.actor_key, name: m.display_name, username: "", closed: true }])).values()];
  const everyone = labelPeople([...staff.map(s => ({ ...s, closed: false })), ...gone]), twice = everyone.some(s => s.label !== s.name);
  const list = everyone.filter(s => `${s.name} ${s.username}`.toLowerCase().includes(term.trim().toLowerCase())).sort((a, b) => a.name.localeCompare(b.name, "th"));
  /** Whose account a row is: people with two accounts are told apart by it, and a shared login does not say who signed. */
  const origin = (s: Staff) => (s.username.toLowerCase() === company ? `${s.username} · บัญชีกลาง ใช้ร่วมกันหลายคน` : [s.username !== s.name && s.username, accountLabel(s.key)].filter(Boolean).join(" · "));
  async function toggle(s: { key: string; name: string }, role: PermitMemberRole, label: string) {
    const on = has(s.key, role), held = locations.filter(l => l.active && ((role === "area_owner" && l.area_owner === s.key) || (role === "safety" && l.safety === s.key))).length;
    const id = `${s.key}:${role}`;
    setPending(p => ({ ...p, [id]: !on }));
    await run(id, async () => {
      await permitApi("members", company, on ? "DELETE" : "POST", { actor_key: s.key, role });
      return on ? `${s.name} ไม่ได้เป็น ${label} แล้ว${held ? ` เหลือ ${held} พื้นที่ที่ต้องใส่คนใหม่` : ""}` : `${s.name} เป็น ${label} แล้ว`;
    });
    setPending(p => Object.fromEntries(Object.entries(p).filter(([k]) => k !== id)));
  }
  const shown = all ? list : list.slice(0, 30);
  return <><p className="wp-note">ติ๊กจากบัญชีที่บริษัทมีอยู่แล้ว ต้องมีเจ้าของพื้นที่และ จป. อย่างน้อยอย่างละคน และเป็นคนละคนกัน</p>
    {twice && <p className="wp-warn" role="note">บางคนมี 2 บัญชี ให้ติ๊กบัญชีที่เจ้าตัวใช้รหัสผ่านเข้าหน้านี้ ดูได้โดยให้เขาเข้าระบบแล้วกดชื่อตัวเอง</p>}
    {staff.length > 12 && <input className="wp-in text-gray-900 placeholder:text-gray-400" type="search" aria-label="ค้นหาบัญชี" placeholder="ค้นชื่อ" value={term} onChange={e => setTerm(e.target.value)} style={{ maxWidth: 320 }} />}
    <div className="wp-scr"><table className="wp-t tc"><thead><tr><th scope="col" style={{ width: "36%" }}>บัญชี</th>{roles.map(([r, label]) => <th scope="col" key={r}>{label}</th>)}</tr></thead>
      <tbody>{shown.map(s => <tr key={s.key}><th scope="row"><b style={{ fontWeight: 600 }}>{s.name}</b>{s.closed && <span className="wp-un"> บัญชีปิดแล้ว</span>}<small className="wp-note" style={{ display: "block", fontWeight: 400 }}>{origin(s)}</small></th>{roles.map(([r, label]) => <td key={r}><label className="wp-cbx"><input className="wp-cb" type="checkbox" aria-label={`${s.label} เป็น${label}`} checked={ticked(s.key, r)} disabled={busy !== "" || (s.closed && !has(s.key, r))} onChange={() => void toggle(s, r, label)} /><span className="wp-cbl" aria-hidden="true">{label}</span></label></td>)}</tr>)}</tbody></table></div>
    {list.length > shown.length && <button type="button" className="wp-lnk" onClick={() => setAll(true)}>ดูอีก {list.length - shown.length} บัญชี</button>}
    <p className="wp-note">ไม่เห็นชื่อที่ต้องการ ให้สร้างบัญชี EA SHE Tools ให้คนนั้นก่อน</p></>;
}

function Areas({ suggested, owners, shes, busy, run }: { suggested: string[]; owners: { value: string; label: string }[]; shes: { value: string; label: string }[]; busy: string; run: Run }) {
  const { company, locations, toast } = usePermitTools(), [picked, setPicked] = useState(""), [name, setName] = useState(""), [extra, setExtra] = useState<string[]>([]);
  // Areas typed here wait for an owner like the ones from the visitor list; nothing is stored without one.
  const known = new Set(locations.map(l => l.name)), waiting = [...new Set([...suggested, ...extra])].filter(n => !known.has(n));
  const same = new Set(locations.map(l => l.safety)), common = same.size === 1 && shes.some(s => s.value === locations[0].safety) ? locations[0].safety : "";
  const she = picked || common || (shes.length === 1 ? shes[0].value : "");
  const rows = [...locations.map(l => ({ id: l.id, name: l.name, owner: owners.some(o => o.value === l.area_owner) ? l.area_owner : "", safety: shes.some(s => s.value === l.safety) ? l.safety : "", active: l.active })), ...waiting.map(n => ({ id: "", name: n, owner: "", safety: she, active: true }))]
    .sort((a, b) => a.name.localeCompare(b.name, "th", { numeric: true }));
  const empty = rows.filter(r => !r.owner && r.active);
  const add = (names: string[], owner: string) => permitApi("locations", company, "POST", { names, area_owner: owner, safety: she });
  function needShe() { if (she) return false; toast("เลือก จป. ก่อน", "error"); return true; }
  function setOwner(r: (typeof rows)[number], owner: string) {
    if (!owner || (!r.id && needShe())) return;
    void run(`area:${r.name}`, async () => {
      if (r.id) await permitApi("locations", company, "PATCH", { id: r.id, area_owner: owner }); else await add([r.name], owner);
      return `${owners.find(o => o.value === owner)?.label} ดูแล ${r.name} แล้ว`;
    });
  }
  function fill(owner: string) {
    if (!owner || needShe()) return;
    const stored = empty.filter(r => r.id).map(r => r.id), fresh = empty.filter(r => !r.id).map(r => r.name);
    void run("area:all", async () => {
      if (fresh.length) await add(fresh, owner);
      if (stored.length) await permitApi("locations", company, "PATCH", { ids: stored, area_owner: owner });
      return `ใส่เจ้าของพื้นที่ให้ ${empty.length} แห่งแล้ว`;
    });
  }
  if (!owners.length || !shes.length) return <p className="wp-warn">ติ๊กผู้ลงนามในขั้นที่ 1 ก่อน แล้วชื่อจะขึ้นให้เลือกที่นี่</p>;
  return <>
    {suggested.length > 0 && <p className="wp-note">{suggested.length} พื้นที่ดึงมาจากระบบผู้มาติดต่อให้แล้ว เลือกเจ้าของพื้นที่เพื่อเริ่มใช้ แห่งที่ไม่ใช้ปล่อยว่างไว้ได้</p>}
    <div className="wp-g2" style={{ maxWidth: 660 }}>
      <div><label className="wp-lab" htmlFor="su-she">จป. ของทุกพื้นที่</label><Picker id="su-she" label="จป. ของทุกพื้นที่" value={she} placeholder={same.size > 1 ? "แต่ละพื้นที่ไม่เหมือนกัน" : "เลือก จป."} options={shes} onChange={v => { if (!v) return; setPicked(v); if (locations.length) void run("area:she", async () => { await permitApi("locations", company, "PATCH", { ids: locations.map(l => l.id), safety: v }); return "เปลี่ยน จป. ของทุกพื้นที่แล้ว"; }); }} /></div>
      {empty.length > 0 && <div><label className="wp-lab" htmlFor="su-all">เจ้าของพื้นที่ที่ยังว่างทั้งหมด</label><Picker id="su-all" label="เจ้าของพื้นที่ที่ยังว่างทั้งหมด" value="" placeholder="ใส่คนเดียวกันให้ทุกแห่ง" options={owners} onChange={fill} /></div>}
    </div>
    <div className="wp-scr"><table className="wp-t stack wp-areas"><thead><tr><th scope="col" style={{ width: shes.length > 1 ? "34%" : "46%" }}>พื้นที่</th><th scope="col">เจ้าของพื้นที่</th>{shes.length > 1 && <th scope="col">จป.</th>}<th scope="col" style={{ width: 90 }}><span className="wp-vh">เปิดหรือปิดใช้</span></th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.name} style={r.active ? undefined : { color: "#666666" }}><th scope="row" className="full">{r.name}{!r.active && <span className="wp-note"> ปิดใช้</span>}</th>
        <td><Picker label={`เจ้าของพื้นที่ ${r.name}`} value={r.owner} placeholder="เลือกคน" options={owners} disabled={busy !== ""} onChange={v => setOwner(r, v)} /></td>
        {shes.length > 1 && <td className="full"><Picker label={`จป. ${r.name}`} value={r.safety} placeholder="เลือก จป." options={shes} disabled={busy !== "" || !r.id} onChange={v => { if (v) void run(`she:${r.name}`, async () => { await permitApi("locations", company, "PATCH", { id: r.id, safety: v }); }); }} /></td>}
        <td>{r.id && <button type="button" className="wp-lnk" disabled={busy !== ""} onClick={() => void run(`on:${r.name}`, async () => { await permitApi("locations", company, "PATCH", { id: r.id, active: !r.active }); return r.active ? `ปิดใช้ ${r.name} แล้ว` : `เปิดใช้ ${r.name} แล้ว`; })}>{r.active ? "ปิดใช้" : "เปิดใช้"}</button>}</td></tr>)}</tbody></table></div>
    <form className="wp-when" onSubmit={e => { e.preventDefault(); const n = name.trim(); if (!n) return; if (known.has(n) || waiting.includes(n)) { toast("มีพื้นที่ชื่อนี้แล้ว", "error"); return; } setExtra([...extra, n]); setName(""); toast(`เลือกเจ้าของพื้นที่ให้ ${n} เพื่อเริ่มใช้`); }}>
      <input className="wp-in" aria-label="ชื่อพื้นที่ใหม่" placeholder="เพิ่มพื้นที่อื่น" maxLength={200} value={name} onChange={e => setName(e.target.value)} style={{ flex: "1 1 220px", width: "auto", maxWidth: 360 }} /><button className="wp-btn" disabled={!name.trim()}>เพิ่ม</button></form>
  </>;
}

function Forms({ active, busy, run }: { active: Map<string, PermitTemplate>; busy: string; run: Run }) {
  const { company, templates } = usePermitTools(), [review, setReview] = useState(""), [read, setRead] = useState(false), [manage, setManage] = useState(company !== "amt");
  const codes = company === "amt" ? [GENERAL_CODE, ...RISK_TYPES.map(r => r.code)] : [];
  const newest = (code: string) => active.get(code) || templates.filter(t => t.code === code).sort((a, b) => b.version - a.version)[0];
  const pending = codes.filter(c => !active.has(c)).length;
  return <>
    {company === "amt" && !templates.length && <div><p>ระบบมีแบบฟอร์ม AHS ของ AMT เตรียมไว้แล้ว 9 แบบ นำเข้ามาตรวจทานก่อนเปิดใช้</p><button type="button" className="wp-btn pri" style={{ marginTop: 10 }} disabled={busy !== ""} onClick={() => void run("import", async () => { await permitApi("templates", company, "POST", { action: "import" }); await permitApi("templates", company, "POST", { action: "import_v2" }); return "นำเข้าแบบฟอร์มแล้ว"; })}>นำเข้า 9 แบบ</button></div>}
    {codes.length > 0 && templates.length > 0 && <>{pending > 0 && <p className="wp-note">งานอีก {pending} ชนิดยังใช้ใบกระดาษไปก่อน จนกว่าเจ้าของเอกสารจะตรวจทานแล้วเปิดใช้</p>}
      <div className="wp-scr"><table className="wp-t stack"><thead><tr><th scope="col" style={{ width: "20%" }}>แบบ</th><th scope="col" style={{ width: "30%" }}>งาน</th><th scope="col" style={{ width: "20%" }}>สถานะ</th><th scope="col" style={{ width: "30%" }}><span className="wp-vh">จัดการ</span></th></tr></thead>
        <tbody>{codes.map(code => {
          const t = newest(code), on = active.has(code);
          return <tr key={code}><th scope="row">{code} <span className="wp-note">{t ? `Rev.${t.revision}` : ""}</span></th><td>{workName(code)}</td><td><span className={`wp-pill ${on ? "wp-k-work" : "wp-k-draft"}`}>{on ? "เปิดใช้" : t ? "รอตรวจทาน" : "ยังไม่นำเข้า"}</span></td>
            <td className="full">{t?.source_code && <a className="wp-lnk" href={`/api/permit/sources/${t.source_code}?company_id=${company}`} target="_blank" rel="noreferrer">ดูต้นฉบับ</a>} {t && !on && review !== t.id && <button type="button" className="wp-lnk" style={{ marginLeft: 12 }} onClick={() => { setReview(t.id); setRead(false); }}>ตรวจทานแล้วเปิดใช้</button>}
              {t && !on && review === t.id && <div><label className="wp-ck"><input type="checkbox" checked={read} onChange={e => setRead(e.target.checked)} />ตรวจเนื้อหา Rev.{t.revision} และผู้ลงนามกับต้นฉบับแล้ว</label>{t.review_note && <p className="wp-note">{t.review_note}</p>}<button type="button" className="wp-btn sm pri" disabled={!read || busy !== ""} onClick={() => void run(`form:${code}`, async () => { await permitApi("templates", company, "PATCH", { id: t.id, active: true, confirm: true }); setReview(""); return `เปิดใช้ ${code} แล้ว`; })}>เปิดใช้ {code}</button></div>}</td></tr>;
        })}</tbody></table></div></>}
    <button type="button" className="wp-lnk" style={{ alignSelf: "flex-start" }} aria-expanded={manage} onClick={() => setManage(!manage)}>{manage ? "ซ่อนการจัดการแบบฟอร์ม" : "เพิ่มหรือแก้แบบฟอร์ม"}</button>
    {manage && <TemplateManager busy={busy} run={run} />}
  </>;
}

function Accounts({ accounts, busy, run, companyName }: { accounts: Account[]; busy: string; run: Run; companyName: string }) {
  const { company, now, today, message } = usePermitTools();
  const [kind, setKind] = useState("employee"), [name, setName] = useState(""), [org, setOrg] = useState(""), [days, setDays] = useState("30");
  // Passwords exist on this screen only until it is closed; the server keeps no readable copy.
  const [passwords, setPasswords] = useState<Record<string, string>>({}), [all, setAll] = useState(false);
  const send = (a: Account, password?: string) => message(a.display_name, [`บัญชีขอใบอนุญาตทำงาน ${companyName}`, `เข้าที่ ${window.location.origin}/permit?company_id=${company}`, "เลือก \"ผู้ขออนุญาตทำงาน\"", `ชื่อผู้ใช้: ${a.username}`, password ? `รหัสผ่าน: ${password}` : "รหัสผ่าน: ตามที่ส่งให้ครั้งก่อน", `ใช้ได้ถึง ${shortDay(bkkDay(a.expires_at), today)}`].join("\n"));
  async function create(e: React.FormEvent) {
    e.preventDefault();
    let made: { data: Account; password?: string } | null = null;
    const ok = await run("account", async () => {
      made = await permitApi<{ data: Account; password?: string }>("contractors", company, "POST", { requester_type: kind, display_name: name.trim(), ...(kind === "employee" ? { department: org.trim() } : { contractor_name: org.trim() }), starts_at: new Date(Date.now() - 60000).toISOString(), expires_at: new Date(Date.now() + Number(days) * 86400000).toISOString() });
    });
    if (!ok || !made) return;
    const { data, password } = made as { data: Account; password?: string };
    if (password) setPasswords(p => ({ ...p, [data.id]: password }));
    setName(""); send(data, password);
  }
  const change = (a: Account, body: Record<string, unknown>, msg: string) => run(`acc:${a.id}`, async () => {
    const r = await permitApi<{ data: Account; password?: string }>("contractors", company, "PATCH", { id: a.id, ...body });
    if (r.password) { setPasswords(p => ({ ...p, [a.id]: r.password! })); send(r.data, r.password); }
    return msg;
  });
  const shown = all ? accounts : accounts.slice(0, 30);
  return <><p className="wp-note">ระบบตั้งชื่อผู้ใช้และรหัสผ่านให้ คัดลอกข้อความไปส่งได้เลย ผู้ขอเห็นเฉพาะใบของตัวเองและอนุมัติไม่ได้</p>
    <form onSubmit={e => void create(e)} style={{ display: "contents" }}>
      <div style={{ alignSelf: "flex-start" }}><Choice name="account-kind" value={kind} onChange={setKind} options={[{ value: "employee", label: `พนักงาน ${companyName}` }, { value: "contractor", label: "ผู้รับเหมา" }]} /></div>
      <div className="wp-g2 wp-acc"><div><label className="wp-lab" htmlFor="ac-n">ชื่อ</label><input className="wp-in" id="ac-n" required maxLength={150} value={name} onChange={e => setName(e.target.value)} /></div>
        <div><label className="wp-lab" htmlFor="ac-o">{kind === "employee" ? "แผนก" : "บริษัท"}</label><input className="wp-in" id="ac-o" required maxLength={200} value={org} onChange={e => setOrg(e.target.value)} /></div>
        <div><label className="wp-lab" htmlFor="ac-d">ใช้ได้นาน</label><select className="wp-in" id="ac-d" value={days} onChange={e => setDays(e.target.value)}><option value="7">7 วัน</option><option value="30">30 วัน</option><option value="365">1 ปี</option></select></div>
        <button className="wp-btn pri" disabled={!name.trim() || !org.trim() || busy !== ""}>สร้างบัญชี</button></div></form>
    {shown.length > 0 && <ul>{shown.map(a => {
      const expired = Date.parse(a.expires_at) <= now;
      return <li className="wp-sr acc" key={a.id}><div><b style={{ fontWeight: 600 }}>{a.display_name}</b> <span className="wp-note">{a.requester_type === "employee" ? a.department : a.contractor_name} · {a.username}</span><div className={expired || !a.active ? "wp-un" : "wp-note"}>{!a.active ? "ระงับอยู่" : expired ? "หมดอายุแล้ว" : `ใช้ได้ถึง ${shortDay(bkkDay(a.expires_at), today)}`}</div></div>
        <div className="wp-acts">{passwords[a.id] && <button type="button" className="wp-btn sm" onClick={() => send(a, passwords[a.id])}>ข้อความสำหรับส่งให้</button>}
          {(expired || Date.parse(a.expires_at) - now < 7 * 86400000) && <button type="button" className="wp-btn sm" disabled={busy !== ""} onClick={() => void change(a, { days: 30 }, "ต่ออายุ 30 วันแล้ว")}>ต่ออีก 30 วัน</button>}
          <button type="button" className="wp-btn sm" disabled={busy !== ""} onClick={() => void change(a, { reset: true }, "ตั้งรหัสใหม่แล้ว รหัสเดิมใช้ไม่ได้")}>ตั้งรหัสใหม่</button>
          <button type="button" className="wp-btn sm" disabled={busy !== ""} onClick={() => void change(a, { active: !a.active }, a.active ? "ระงับบัญชีแล้ว" : "เปิดบัญชีแล้ว")}>{a.active ? "ระงับ" : "เปิดใช้"}</button></div></li>;
    })}</ul>}
    {accounts.length > shown.length && <button type="button" className="wp-lnk" onClick={() => setAll(true)}>ดูอีก {accounts.length - shown.length} บัญชี</button>}</>;
}
