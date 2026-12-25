"use client";
import { CHIP_GROUPS, fieldShort, helpFor, workName } from "@/lib/permit/form-meta";
import { isNa, naReason } from "@/lib/permit/readiness";
import type { PermitTemplate, TemplateField } from "@/lib/permit/types";
import { Chip, Choice } from "./ui";

type Props = { template: PermitTemplate; raw: Record<string, string>; filled: Record<string, string>; fromGeneral: boolean; onAnswer: (patch: Record<string, string>) => void };
/** One high-risk form. Fields, wording and what is required come from the template; only the layout is decided here. */
export default function FormStep({ template: t, raw, filled, fromGeneral, onAnswer }: Props) {
  const fields = t.config.fields, ticks = t.config.layoutVersion === "amt-2026-11-v2", name = workName(t.code, t.name);
  const groups = ticks ? CHIP_GROUPS.map(g => ({ ...g, items: fields.filter(f => f.kind === "choice" && f.id.startsWith(g.prefix)) })).filter(g => g.items.length) : [];
  const grouped = new Set(groups.flatMap(g => g.items.flatMap(f => [f.id, `${f.id}_text`])));
  const checks = fields.filter(f => f.kind === "check");
  // Asked with the crew, or taken from the ticks on the general form.
  const hidden = (f: TemplateField) => f.id === "equipment" || (fromGeneral && f.id === "hazards") || (ticks && ["hazards", "additional"].includes(f.id));
  const rest = fields.filter(f => f.kind !== "check" && !grouped.has(f.id) && !hidden(f) && !(f.id.endsWith("_text") && fields.some(p => p.id === f.id.slice(0, -5) && raw[p.id] !== "yes")))
    .sort((a, b) => Number(b.required) - Number(a.required));
  return <section className="wp-card wp-box" aria-label={name}>
    <div><h2 className="wp-sec">{name}</h2><p className="wp-note">แบบ {t.code}{groups.length ? " ติ๊กเฉพาะที่ใช้ ที่เหลือบันทึกว่าไม่ใช้" : ""}{fromGeneral ? " อันตรายและมาตรการดึงจากขั้นอันตรายให้แล้ว" : ""}</p></div>
    {rest.filter(f => f.kind !== "choice").map(f => <TextAnswer key={f.id} code={t.code} field={f} value={raw[f.id] || ""} onChange={v => onAnswer({ [f.id]: v })} />)}
    {rest.filter(f => f.kind === "choice").map(f => <fieldset key={f.id} id={`${t.code}-${f.id}`} tabIndex={-1}><legend className="wp-lab">{f.label}{!f.required && <small> ถ้ามี</small>}</legend><div className="wp-chips">{(f.options || []).map(o => <label key={o.value} className={`wp-chip${raw[f.id] === o.value ? " on" : ""}`}><input className="wp-vh" type="radio" name={`${t.code}-${f.id}`} checked={raw[f.id] === o.value} onChange={() => onAnswer({ [f.id]: o.value })} />{o.label}</label>)}</div></fieldset>)}
    {groups.map(g => <fieldset key={g.id} id={`${t.code}-${g.id}`} tabIndex={-1}><legend className="wp-lab">{g.title}</legend>
      <div className="wp-chips">{g.items.map(f => <Chip key={f.id} on={raw[f.id] === "yes"} onChange={() => onAnswer({ [f.id]: raw[f.id] === "yes" ? "" : "yes" })}>{fieldShort(f)}</Chip>)}</div>
      {g.items.filter(f => raw[f.id] === "yes" && fields.some(x => x.id === `${f.id}_text`)).map(f => <input key={f.id} className="wp-in" style={{ marginTop: 8, maxWidth: 460 }} id={`${t.code}-${f.id}_text`} aria-label={`ระบุ ${fieldShort(f)}`} placeholder={`ระบุ ${fieldShort(f)}`} maxLength={500} value={raw[`${f.id}_text`] || ""} onChange={e => onAnswer({ [`${f.id}_text`]: e.target.value })} />)}</fieldset>)}
    {checks.length > 0 && <fieldset id={`${t.code}-checks`} tabIndex={-1}><legend className="wp-lab">ผู้ขอรับรองว่าจะจัดให้มี</legend><ol className="wp-qs">{checks.map((f, i) => {
      const v = filled[f.id] || "", na = isNa(v);
      return <li key={f.id}><span className="wp-q">{i + 1}. {f.label}</span><Choice name={`${t.code}-${f.id}`} value={v === "yes" ? "yes" : na ? "na" : ""} onChange={x => onAnswer({ [f.id]: x === "na" ? `na:${naReason(v)}` : x })} options={[{ value: "yes", label: "ใช่" }, { value: "na", label: "ไม่เกี่ยว", tone: "nn" }]} />
        {na && <span className="wp-w"><input className="wp-in" id={`${t.code}-${f.id}`} aria-label={`เหตุผลที่ข้อ ${i + 1} ไม่เกี่ยว`} placeholder="เพราะอะไรถึงไม่เกี่ยว" maxLength={200} value={naReason(v)} onChange={e => onAnswer({ [f.id]: `na:${e.target.value}` })} style={{ maxWidth: 460 }} /></span>}</li>;
    })}</ol></fieldset>}
  </section>;
}
/** Text answer, with quick choices from the paper form where there are some. The choices only write into the same text. */
function TextAnswer({ code, field, value, onChange }: { code: string; field: TemplateField; value: string; onChange: (v: string) => void }) {
  const help = helpFor(code, field.id), id = `${code}-${field.id}`, parts = value.split(", ").filter(Boolean), chips = help.chips || [];
  const picked = chips.filter(c => parts.includes(c)), other = help.chips ? value.split(", ").filter(p => !chips.includes(p)).join(", ") : value;
  const join = (list: string[], text: string) => [...chips.filter(c => list.includes(c)), ...(text ? [text] : [])].join(", ");
  return <div className="wp-fld"><label className="wp-lab" htmlFor={id}>{help.label || field.label}{!field.required && <small> ถ้ามี</small>}</label>
    {chips.length > 0 && <div className="wp-chips" style={{ marginBottom: 8 }}>{chips.map(c => <Chip key={c} on={picked.includes(c)} onChange={() => onChange(join(picked.includes(c) ? picked.filter(x => x !== c) : [...picked, c], other))}>{c}</Chip>)}</div>}
    {help.quick?.map(q => <button type="button" key={q.value} className="wp-btn sm" style={{ marginBottom: 8 }} aria-pressed={value === q.value} onClick={() => onChange(q.value)}>{q.label}</button>)}
    {field.kind === "text" || help.placeholder || chips.length ? <input className="wp-in" id={id} maxLength={2000} placeholder={help.placeholder || (chips.length ? "อื่น ๆ พิมพ์เพิ่ม" : "")} value={other} onChange={e => onChange(chips.length ? join(picked, e.target.value) : e.target.value)} />
      : <textarea className="wp-in" id={id} rows={2} maxLength={5000} value={value} onChange={e => onChange(e.target.value)} />}</div>;
}
