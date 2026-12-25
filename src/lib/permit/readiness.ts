// Everything a request still needs before it can be sent. The form uses the whole list to tell the requester what is
// missing and where; the server refuses to accept a request while the same list is not empty.
import { hazardShort, helpFor } from "./form-meta";
import { samePerson, type Person } from "./people";
import { requiredRoles, type PermitData, type PermitForm, type PermitRole } from "./types";

/** step: "work", "crew" or "form:<code>". id: the element on the form to jump to. */
export type PermitIssue = { step: string; id: string; label: string };
export const formStep = (code: string) => `form:${code}`;
export const isTickForm = (f: PermitForm) => f.template.config.layoutVersion === "amt-2026-11-v2";
export const hazardKey = (field: string) => field.slice("hazard_".length);
export const controlsOf = (f: PermitForm, key: string) =>
  f.template.config.fields.filter(x => x.id.startsWith(`control_${key}_`) && !x.id.endsWith("_text"));
/** The hazard a control belongs to. Several hazard keys can share a prefix, so the longest match wins. */
export function hazardOfControl(f: PermitForm, control: string) {
  return f.template.config.fields
    .filter(h => h.id.startsWith("hazard_") && control.startsWith(`control_${hazardKey(h.id)}_`))
    .sort((a, b) => b.id.length - a.id.length)[0];
}
const filled = (v?: string) => Boolean(v?.trim());
export const isNa = (v?: string) => Boolean(v?.startsWith("na:"));
export const naReason = (v?: string) => (v?.startsWith("na:") ? v.slice(3) : "");

const HEIGHT_EQUIPMENT = ["equipment_mewp", "equipment_scaffold", "equipment_ladder", "equipment_other"];
const HEIGHT_PPE = ["ppe_helmet", "ppe_harness", "ppe_shoes", "ppe_glasses", "ppe_gloves", "ppe_other_1", "ppe_mask", "ppe_hearing", "ppe_other_2"];

function formIssues(f: PermitForm): PermitIssue[] {
  const out: PermitIssue[] = [], step = formStep(f.template.code), a = f.answers, fields = f.template.config.fields;
  const add = (label: string, id: string) => out.push({ step, label, id: `${f.template.code}-${id}` });
  const ticks = isTickForm(f), height = ticks && f.template.source_code === "004";
  const hazards = ticks ? fields.filter(x => x.id.startsWith("hazard_")) : [];
  for (const h of hazards) {
    if (a[h.id] !== "yes") continue;
    const controls = controlsOf(f, hazardKey(h.id));
    if (!controls.some(c => a[c.id] === "yes")) add(`มาตรการของ ${hazardShort(h)}`, h.id);
    else if (controls.some(c => !filled(a[c.id]))) add(`มาตรการของ ${hazardShort(h)} ยังตอบไม่ครบ`, h.id);
  }
  const open = hazards.filter(h => !filled(a[h.id])).length;
  if (open) add(`ยืนยันอันตรายอีก ${open} ข้อ`, "rest");
  const grouped = new Set<string>();
  if (height) {
    for (const [ids, label, id] of [[HEIGHT_EQUIPMENT, "ใช้อะไรขึ้นไป", "equipment"], [HEIGHT_PPE, "PPE ที่ต้องใช้", "ppe"]] as const) {
      ids.forEach(x => grouped.add(x));
      if (!ids.some(x => a[x] === "yes") || ids.some(x => fields.some(field => field.id === x) && !filled(a[x]))) add(label, id);
    }
  }
  const checks = fields.filter(x => x.kind === "check");
  const unanswered = checks.filter(x => x.required && !filled(a[x.id])).length;
  for (const x of fields) {
    if (x.kind === "check" || grouped.has(x.id) || x.id.startsWith("hazard_") || x.id === "equipment") continue; // equipment: asked once, with the crew
    if (ticks && x.id.startsWith("control_") && !x.id.endsWith("_text")) continue; // covered by its hazard above
    const parent = x.id.endsWith("_text") ? fields.find(p => p.id === x.id.slice(0, -5)) : undefined;
    if (parent ? a[parent.id] === "yes" && !filled(a[x.id]) : x.required && !filled(a[x.id])) add(helpFor(f.template.code, x.id).label || x.label, x.id); // the words on the form
  }
  if (unanswered) add(`รายการตรวจอีก ${unanswered} ข้อ`, "checks");
  checks.forEach((x, i) => {
    if (a[x.id] === "no") add(`ข้อ ${i + 1} ยังไม่ผ่าน`, x.id);
    else if (isNa(a[x.id]) && naReason(a[x.id]).trim().length < 3) add(`เหตุผลที่ข้อ ${i + 1} ไม่เกี่ยว`, x.id);
  });
  if (height) {
    if (a.check_3 === "yes" && a.ppe_harness !== "yes") add("เลือกเข็มขัดนิรภัยใน PPE ให้ตรงกับข้อ 3", "ppe");
    if (a.equipment_ladder === "yes" && isNa(a.check_1)) add("ข้อ 1 ต้องตอบใช่ เพราะเลือกใช้บันได", "check_1");
    if (a.equipment_scaffold === "yes" && isNa(a.check_2)) add("ข้อ 2 ต้องตอบใช่ เพราะเลือกใช้นั่งร้าน", "check_2");
  }
  return out;
}

export function permitIssues(d: PermitData, now = Date.now()): PermitIssue[] {
  const out: PermitIssue[] = [], add = (step: string, label: string, id: string) => out.push({ step, label, id });
  if (!filled(d.title)) add("work", "ชื่องาน", "f-title");
  if (!d.forms.length) add("work", "ลักษณะงาน", "f-types");
  if (!filled(d.location)) add("work", "พื้นที่", "f-area");
  const start = Date.parse(d.startsAt), end = Date.parse(d.endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) add("work", "เวลาเริ่มและเวลาเลิก", "f-from");
  else if (end <= start) add("work", "เวลาเลิกต้องหลังเวลาเริ่ม", "f-to");
  else if (end <= now) add("work", "เลือกวันเวลาใหม่ ช่วงที่ขอผ่านไปแล้ว", "f-from");
  if (!filled(d.detail)) add("work", "รายละเอียดงาน", "f-detail");
  if (!filled(d.fireImpact)) add("work", "ผลต่อระบบดับเพลิง", "f-fire");
  if (!filled(d.contractorName)) add("crew", "บริษัทหรือแผนกที่ทำงาน", "f-co");
  if (!filled(d.phone)) add("crew", "เบอร์ติดต่อ", "f-phone");
  if (!filled(d.workers)) add("crew", "รายชื่อผู้ปฏิบัติงาน", "f-names");
  else if (!d.workerCount && d.forms.some(isTickForm)) add("crew", "จำนวนผู้ปฏิบัติงาน", "f-names");
  if (d.forms.some(f => f.template.config.fields.some(x => x.id === "equipment" && x.required) && !filled(f.answers.equipment))) add("crew", "เครื่องมือที่ใช้", "f-tools");
  if (d.forms.some(f => f.template.source_code === "006") && !d.attachments.length) add("crew", "หลักฐานสำหรับงานที่อับอากาศ", "f-files");
  for (const f of d.forms) out.push(...formIssues(f));
  return out;
}

/** Every role needs its own signer, and nobody approves their own request, also not through a second account. */
export function approverIssues(d: PermitData, requester: Person, nameOf: (key: string) => string = () => ""): { role: PermitRole; label: string }[] {
  const names: Record<PermitRole, string> = { area_owner: "เจ้าของพื้นที่", safety: "จป.", project_manager: "ผู้จัดการโครงการ" };
  const seen: Person[] = [], out: { role: PermitRole; label: string }[] = [];
  for (const role of requiredRoles(d)) {
    const key = d.approvers[role];
    if (!key) { out.push({ role, label: `เลือก${names[role]}ที่จะอนุมัติ` }); continue; }
    const signer = { key, name: nameOf(key) };
    if (samePerson(signer, requester)) out.push({ role, label: `${names[role]}ต้องไม่ใช่ผู้ขอ` });
    else if (seen.some(p => samePerson(p, signer))) out.push({ role, label: `${names[role]}ต้องเป็นคนละคนกับผู้อนุมัติคนอื่น` });
    seen.push(signer);
  }
  return out;
}
