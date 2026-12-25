"use client";
import { useState } from "react";
import { PERMIT_SEEDS } from "@/lib/permit/catalog";
import type { PermitTemplate, TemplateField } from "@/lib/permit/types";
import { permitApi } from "./api";
import { usePermitTools } from "./ui";

type Draft = Partial<PermitTemplate>;
const KINDS: [TemplateField["kind"], string][] = [["textarea", "ข้อความหลายบรรทัด"], ["text", "ข้อความ"], ["choice", "ตัวเลือก"], ["check", "รายการตรวจ"]];
const YES_NO = [{ value: "yes", label: "ใช้ / เกี่ยวข้อง" }, { value: "no", label: "ไม่ใช้ / ไม่เกี่ยวข้อง" }];
const blank = (): Draft => ({ code: "", name: "", revision: "A", review_note: "", source_code: null, config: { roles: ["area_owner", "safety"], fields: [{ id: "controls", label: "อันตรายและมาตรการควบคุม", kind: "textarea", required: true }] } });

/** Every edition ever saved, and the editor for company forms. Saving always makes a new edition; old permits keep theirs. */
export default function TemplateManager({ busy, run }: { busy: string; run: (key: string, work: () => Promise<string | void>) => Promise<boolean> }) {
  const { company, templates } = usePermitTools(), [edit, setEdit] = useState<Draft | null>(null), [read, setRead] = useState("");
  const fields = edit?.config?.fields || [];
  const setFields = (next: TemplateField[]) => setEdit(e => ({ ...e, config: { ...e!.config!, fields: next } }));
  const patch = (i: number, x: Partial<TemplateField>) => setFields(fields.map((f, j) => (j === i ? { ...f, ...x } : f)));
  function copySeed(code: string) {
    const seed = PERMIT_SEEDS.find(t => t.code === code);
    // The document code, revision and review notes belong to the AMT document; another company gives its own.
    if (seed) setEdit({ ...structuredClone(seed), company_id: company, ...(company === "amt" ? {} : { source_code: null, code: "", revision: "A", review_note: "" }) });
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (await run("template", async () => { await permitApi("templates", company, "POST", edit); return "บันทึกเป็นเวอร์ชันใหม่แล้ว ตรวจทานก่อนเปิดใช้"; })) setEdit(null);
  }
  return <div className="wp-tm">
    <div className="wp-when">
      <button type="button" className="wp-btn sm" onClick={() => setEdit(blank())}>สร้างแบบฟอร์มใหม่</button>
      <select className="wp-in" aria-label="เริ่มจากต้นแบบ" value="" onChange={e => copySeed(e.target.value)} style={{ width: "auto", maxWidth: "100%", minHeight: 36, padding: "4px 8px" }}><option value="">เริ่มจากต้นแบบ AHS</option>{PERMIT_SEEDS.map(t => <option key={t.code} value={t.code}>{t.code} {t.name}</option>)}</select>
      {company === "amt" && <button type="button" className="wp-btn sm" disabled={busy !== ""} onClick={() => void run("import", async () => { await permitApi("templates", company, "POST", { action: "import" }); await permitApi("templates", company, "POST", { action: "import_v2" }); return "นำเข้าแบบที่ยังขาดแล้ว"; })}>นำเข้าแบบ AHS ที่ยังขาด</button>}
    </div>
    {edit && <form className="wp-tme" onSubmit={e => void save(e)}>
      <h3 className="wp-fmt">{edit.id ? `แก้ ${edit.code} เป็นเวอร์ชันใหม่` : "แบบฟอร์มใหม่"}</h3>
      <div className="wp-g2">{([["code", "รหัสเอกสาร", 60], ["name", "ชื่อแบบฟอร์ม", 200], ["revision", "Revision", 60]] as const).map(([k, label, max]) => <div key={k}><label className="wp-lab" htmlFor={`t-${k}`}>{label}</label><input className="wp-in" id={`t-${k}`} required maxLength={max} value={edit[k] || ""} onChange={e => setEdit({ ...edit, [k]: e.target.value })} /></div>)}</div>
      <div><label className="wp-lab" htmlFor="t-note">ข้อสังเกตจากการทวนสอบ</label><textarea className="wp-in" id="t-note" rows={2} maxLength={3000} value={edit.review_note || ""} onChange={e => setEdit({ ...edit, review_note: e.target.value })} /></div>
      <p className="wp-lab">ช่องกรอกและรายการตรวจ</p>
      {fields.map((f, i) => <div className="wp-tmf" key={f.id}>
        <input className="wp-in" aria-label={`ชื่อช่อง ${i + 1}`} required maxLength={500} value={f.label} onChange={e => patch(i, { label: e.target.value })} />
        <select className="wp-in" aria-label={`ชนิดช่อง ${i + 1}`} value={f.kind} onChange={e => patch(i, { kind: e.target.value as TemplateField["kind"], ...(e.target.value === "choice" && !f.options?.length ? { options: YES_NO } : {}) })}>{KINDS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select>
        <label className="wp-ck"><input type="checkbox" checked={f.required} onChange={e => patch(i, { required: e.target.checked })} />ต้องตอบ</label>
        <button type="button" className="wp-lnk" onClick={() => setFields(fields.filter((_, j) => j !== i))}>ลบ</button>
        {f.kind === "choice" && <textarea className="wp-in" aria-label={`ตัวเลือกของช่อง ${i + 1}`} rows={2} placeholder="หนึ่งตัวเลือกต่อบรรทัด: รหัส=ข้อความ" value={(f.options || []).map(o => `${o.value}=${o.label}`).join("\n")} onChange={e => patch(i, { options: e.target.value.split("\n").map(line => { const at = line.indexOf("="); return at < 0 ? { value: line.trim(), label: "" } : { value: line.slice(0, at).trim(), label: line.slice(at + 1) }; }) })} />}
      </div>)}
      <button type="button" className="wp-btn sm" style={{ alignSelf: "flex-start" }} onClick={() => setFields([...fields, { id: `f_${crypto.randomUUID().replaceAll("-", "")}`, label: "", kind: "textarea", required: true }])}>เพิ่มช่อง</button>
      <p className="wp-note">ลำดับอนุมัติเหมือนกันทุกแบบ: เจ้าของพื้นที่ แล้ว จป. และผู้จัดการโครงการเมื่อเป็นงานโครงการ</p>
      <div className="wp-when"><button className="wp-btn pri" disabled={busy !== ""}>บันทึกเป็นเวอร์ชันใหม่</button><button type="button" className="wp-btn" onClick={() => setEdit(null)}>ยกเลิก</button></div>
    </form>}
    {templates.length > 0 && <div className="wp-scr"><table className="wp-t stack"><thead><tr><th scope="col" style={{ width: "42%" }}>ทุกเวอร์ชัน</th><th scope="col" style={{ width: "18%" }}>สถานะ</th><th scope="col"><span className="wp-vh">จัดการ</span></th></tr></thead><tbody>{templates.map(t => <tr key={t.id}>
      <th scope="row"><b style={{ fontWeight: 600 }}>{t.code}</b> {t.name}<span className="wp-note"> Rev.{t.revision} เวอร์ชัน {t.version} · {t.config.fields.length} ช่อง</span></th>
      <td><span className={`wp-pill ${t.active ? "wp-k-work" : "wp-k-draft"}`}>{t.active ? "เปิดใช้" : "ปิดใช้"}</span></td>
      <td className="full"><button type="button" className="wp-lnk" onClick={() => setEdit(structuredClone(t))}>แก้เป็นเวอร์ชันใหม่</button>{" "}
        {t.active ? <button type="button" className="wp-lnk" style={{ marginLeft: 12 }} disabled={busy !== ""} onClick={() => void run(`off:${t.id}`, async () => { await permitApi("templates", company, "PATCH", { id: t.id, active: false, confirm: true }); return `ปิดใช้ ${t.code} แล้ว`; })}>ปิดใช้</button>
          : read !== t.id ? <button type="button" className="wp-lnk" style={{ marginLeft: 12 }} onClick={() => setRead(t.id)}>ตรวจทานแล้วเปิดใช้</button>
            : <button type="button" className="wp-btn sm pri" style={{ marginLeft: 12 }} disabled={busy !== ""} onClick={() => void run(`on:${t.id}`, async () => { await permitApi("templates", company, "PATCH", { id: t.id, active: true, confirm: true }); setRead(""); return `เปิดใช้ ${t.code} เวอร์ชัน ${t.version} แล้ว`; })}>ยืนยันว่าตรวจแล้ว เปิดใช้</button>}</td></tr>)}</tbody></table></div>}
  </div>;
}
