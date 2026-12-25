// The request form's own state, and how it becomes permit data. Pure, so every rule here is covered by tests.
import { CHECK_NEEDS, CHIP_GROUPS, GENERAL_CODE, NO_FIRE, RISK_TYPES, fieldShort, hazardShort, touchesFire } from "./form-meta";
import { samePerson } from "./people";
import { approverIssues, controlsOf, hazardKey, isTickForm, permitIssues, type PermitIssue } from "./readiness";
import { addDays, at, bkkDay, bkkTime, isClock, isDay } from "./time";
import { requiredRoles, type Permit, type PermitActor, type PermitData, type PermitForm, type PermitLocation, type PermitRole, type PermitTemplate } from "./types";

export type DraftFile = { id: string; name: string; type: string; data: string };
export type Draft = {
  /** Set once the draft is stored on the server. */
  id?: string; version?: number; no?: string | null;
  /** Why the request came back, when an approver returned it. */
  returned?: string;
  /** The permit this one continues from or was copied from. */
  from?: { id: string; label: string };
  title: string; spot: string; detail: string; phone: string; company: string; workers: string; tools: string;
  /** Id of a company area, OTHER_AREA when typed by hand, or empty. */
  area: string; areaText: string;
  day: string; endDay: string; start: string; end: string;
  fire: "" | "no" | "yes"; fireText: string;
  project: boolean;
  /** Only approvers the requester had to choose; the rest come from the area. */
  approvers: Partial<Record<PermitRole, string>>;
  /** Selected high-risk forms and all answers by form code. Ticks are stored as "yes"; "not used" is filled in by draftData(). */
  codes: string[]; answers: Record<string, Record<string, string>>;
  /** Selected kinds of work that are not switched on yet and still need the paper form. */
  paper: string[];
  files: DraftFile[];
  dirty: boolean; savedAt?: number;
};
export type DraftContext = { company: string; templates: PermitTemplate[]; locations: PermitLocation[]; directory: { actor_key: string; role: string; display_name: string }[]; actor: PermitActor };
export const OTHER_AREA = "other";

/** Newest active template of each form. */
export function activeTemplates(templates: PermitTemplate[]) {
  const latest = new Map<string, PermitTemplate>();
  for (const t of templates) if (t.active && (latest.get(t.code)?.version || 0) < t.version) latest.set(t.code, t);
  return latest;
}
export function blankDraft(actor: PermitActor, now = Date.now()): Draft {
  // After 15:00 a new request is almost always for tomorrow.
  const today = bkkDay(now), day = bkkTime(now) >= "15:00" ? addDays(today, 1) : today;
  return {
    title: "", spot: "", detail: "", phone: "", company: actor.contractorName || actor.department || "", workers: "", tools: "",
    area: "", areaText: "", day, endDay: day, start: "08:00", end: "17:00", fire: "", fireText: "", project: false, approvers: {},
    codes: [], answers: {}, paper: [], files: [], dirty: false,
  };
}
/** Forms this request carries, in form order: general work first when the company has it, then the selected ones. */
export function draftTemplates(d: Draft, ctx: DraftContext): PermitTemplate[] {
  const active = activeTemplates(ctx.templates), general = ctx.company === "amt" ? active.get(GENERAL_CODE) : undefined;
  const chosen = [...active.values()].filter(t => t !== general && d.codes.includes(t.code)).sort((a, b) => a.code.localeCompare(b.code));
  return general ? [general, ...chosen] : chosen;
}
/** Kinds of high-risk work on the form's own list that this company has not switched on. */
export const paperOnly = (ctx: DraftContext) => (ctx.company === "amt" ? RISK_TYPES.filter(r => !activeTemplates(ctx.templates).has(r.code)) : []);

const isMember = (ctx: DraftContext, role: PermitRole, key?: string) => Boolean(key) && ctx.directory.some(m => m.role === role && m.actor_key === key);
const memberName = (ctx: DraftContext, key: string) => ctx.directory.find(m => m.actor_key === key)?.display_name || "";
/** The requester's own account, or a second account of the same person. */
export const isRequester = (ctx: DraftContext, key = "") => key !== "" && samePerson({ key, name: memberName(ctx, key) }, ctx.actor);
/** Everyone who may sign in this role for this requester. */
export const signersFor = (ctx: DraftContext, role: PermitRole) => ctx.directory.filter(m => m.role === role && !isRequester(ctx, m.actor_key));
/** Approvers for the request. Roles in "choose" cannot come from the area: it is typed by hand, its signer left, or is the requester. */
export function draftApprovers(d: Draft, roles: PermitRole[], ctx: DraftContext) {
  const area = ctx.locations.find(l => l.id === d.area), approvers: Partial<Record<PermitRole, string>> = {}, choose: PermitRole[] = [];
  for (const role of roles) {
    const fixed = role === "project_manager" ? undefined : area?.[role];
    if (fixed && !isRequester(ctx, fixed) && isMember(ctx, role, fixed)) { approvers[role] = fixed; continue; }
    const others = [...new Set(signersFor(ctx, role).map(m => m.actor_key))];
    const picked = d.approvers[role];
    if (picked && others.includes(picked)) approvers[role] = picked;
    else if (others.length === 1 && (area || d.area === OTHER_AREA)) approvers[role] = others[0];
    if ((area || d.area === OTHER_AREA) && others.length !== 1) choose.push(role);
  }
  return { approvers, choose, area };
}

const split = (v: string) => v.split("\n").map(x => x.trim()).filter(Boolean);
export const workerLines = split;
/** "Hazard: controls" lines for forms that ask for them as text, taken from the ticks on the general form. */
export function hazardText(general: PermitForm) {
  return general.template.config.fields.filter(h => h.id.startsWith("hazard_") && general.answers[h.id] === "yes")
    .map(h => `${hazardShort(h)}: ${controlsOf(general, hazardKey(h.id)).filter(c => general.answers[c.id] === "yes").map(fieldShort).join(", ")}`).join("\n");
}

function fillAnswers(t: PermitTemplate, raw: Record<string, string>, tools: string): Record<string, string> {
  const a: Record<string, string> = {}, fields = t.config.fields;
  for (const f of fields) a[f.id] = f.id === "equipment" ? tools : raw[f.id] || "";
  if (t.config.layoutVersion !== "amt-2026-11-v2") return a;
  // A tick not made is an answer ("not used"), but only after its question has been answered at all.
  const form: PermitForm = { template: t, answers: a };
  for (const h of fields.filter(f => f.id.startsWith("hazard_"))) {
    const controls = controlsOf(form, hazardKey(h.id));
    if (a[h.id] === "yes" && controls.some(c => a[c.id] === "yes")) controls.forEach(c => { a[c.id] ||= "no"; });
    if (a[h.id] !== "yes") controls.forEach(c => { a[c.id] = ""; });
  }
  for (const g of CHIP_GROUPS) {
    const items = fields.filter(f => f.kind === "choice" && f.id.startsWith(g.prefix));
    if (items.some(f => a[f.id] === "yes")) items.forEach(f => { a[f.id] ||= "no"; });
  }
  for (const [check, need] of Object.entries(CHECK_NEEDS)) {
    const used = fields.some(f => f.kind === "choice" && f.id.startsWith(need.group) && a[f.id] === "yes");
    if (check in a && !a[check] && used && a[need.answer] !== "yes") a[check] = `na:${need.reason}`;
  }
  for (const f of fields) if (f.id.endsWith("_text") && a[f.id.slice(0, -5)] !== "yes" && f.id.slice(0, -5) in a) a[f.id] = "";
  return a;
}

/** Start and end as typed. Null while a time is unfinished or impossible. */
export function draftTimes(d: Draft) {
  if (!isDay(d.day) || !isDay(d.endDay) || !isClock(d.start) || !isClock(d.end)) return null;
  const startsAt = at(d.day, d.start), endsAt = at(d.endDay, d.end);
  return Date.parse(endsAt) > Date.parse(startsAt) ? { startsAt, endsAt } : null;
}
export function draftData(d: Draft, ctx: DraftContext): PermitData {
  const templates = draftTemplates(d, ctx), tools = d.tools.trim();
  const forms: PermitForm[] = templates.map(t => ({ template: t, answers: fillAnswers(t, d.answers[t.code] || {}, tools) }));
  const general = forms.find(isTickForm);
  // Forms that ask for hazards as text get the ticks already made on the general form.
  if (general?.template.code === GENERAL_CODE) for (const f of forms) if (!isTickForm(f) && "hazards" in f.answers) f.answers.hazards = hazardText(general);
  const roles = requiredRoles({ forms, project: d.project } as PermitData);
  const { approvers, area } = draftApprovers(d, roles.length ? roles : ["area_owner", "safety"], ctx);
  const fromArea = area && approvers.area_owner === area.area_owner && approvers.safety === area.safety;
  const day = isDay(d.day) ? d.day : bkkDay(Date.now());
  const lines = split(d.workers);
  return {
    title: d.title.trim(), location: area ? area.name : d.area === OTHER_AREA ? d.areaText.trim() : "", ...(d.spot.trim() ? { spot: d.spot.trim() } : {}),
    ...(fromArea ? { locationId: area.id } : {}),
    detail: d.detail.trim(), contractorName: d.company.trim(), phone: d.phone.trim(), workers: lines.join("\n"), ...(lines.length ? { workerCount: Math.min(500, lines.length) } : {}),
    // A draft always carries a valid range; draftIssues() reports the unfinished one.
    ...(draftTimes(d) || { startsAt: at(day, "08:00"), endsAt: at(day, "17:00") }),
    fireImpact: d.fire === "no" ? NO_FIRE : d.fire === "yes" ? d.fireText.trim() : "", project: d.project, forms, approvers,
    attachments: d.files, signatures: [], events: [], ...(d.from ? { sourcePermitId: d.from.id } : {}),
  };
}
export function draftIssues(d: Draft, ctx: DraftContext, now = Date.now()): PermitIssue[] {
  const data = draftData(d, ctx), out = permitIssues(data, now), timed = draftTimes(d);
  if (!timed) {
    const whole = isDay(d.day) && isDay(d.endDay) && isClock(d.start) && isClock(d.end);
    const at = out.findIndex(i => i.id === "f-from" || i.id === "f-to");
    if (at >= 0) out.splice(at, 1);
    out.splice(Math.min(2, out.length), 0, { step: "work", id: whole ? "f-to" : "f-from", label: whole ? "เวลาเลิกต้องหลังเวลาเริ่ม" : "เวลาเริ่มและเวลาเลิก" });
  }
  for (const code of d.paper) out.unshift({ step: "work", id: "f-types", label: `${RISK_TYPES.find(r => r.code === code)?.name || code} ยังส่งในระบบไม่ได้` });
  if (data.location) for (const i of approverIssues(data, ctx.actor, key => memberName(ctx, key))) out.push({ step: "work", id: `f-${i.role}`, label: i.label });
  const order = (s: string) => (s === "work" ? 0 : s === "crew" ? 1 : 2);
  return out.sort((a, b) => order(a.step) - order(b.step));
}
export const hasContent = (d: Draft) => Boolean(d.title.trim() || d.area || d.detail.trim() || d.workers.trim() || d.files.length);

/** Opens a stored draft again, or starts a new request from an older permit (copy). */
export function draftFrom(p: Permit, ctx: DraftContext, copy?: { label: string; day: string }): Draft {
  const x = p.data, active = activeTemplates(ctx.templates), answers: Draft["answers"] = {};
  for (const f of x.forms) {
    const same = active.get(f.template.code)?.id === f.template.id, ticks = isTickForm(f);
    // Answers given on another edition are never carried over as safety decisions, only the free text.
    const usable = (k: string) => k !== "equipment" && (same || ["hazards", "additional", "access"].includes(k));
    // On tick-box forms "not used" is worked out again, and a copy must confirm the absent hazards again.
    const redo = (k: string, v: string) => ticks && ((v === "no" && (copy || !k.startsWith("hazard_"))) || (k in CHECK_NEEDS && v === `na:${CHECK_NEEDS[k].reason}`));
    answers[f.template.code] = Object.fromEntries(Object.entries(f.answers).filter(([k, v]) => v && usable(k) && !redo(k, v)));
  }
  const area = x.locationId || ctx.locations.find(l => l.name === x.location)?.id || "", known = ctx.locations.some(l => l.id === area);
  const day = bkkDay(x.startsAt), nights = Math.round((Date.parse(`${bkkDay(x.endsAt)}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86400000);
  const start = copy ? copy.day : day;
  return {
    ...(copy ? { from: { id: p.id, label: copy.label } } : { id: p.id, version: p.version, no: p.permit_no ?? null, ...(x.sourcePermitId ? { from: { id: x.sourcePermitId, label: "" } } : {}) }),
    ...(!copy && p.status === "draft" && x.events.findLast(e => e.action !== "edit")?.action === "return" ? { returned: x.events.findLast(e => e.action === "return")?.note || "" } : {}),
    title: x.title, spot: x.spot || "", detail: x.detail, phone: x.phone, company: ctx.actor.requesterType === "contractor" ? ctx.actor.contractorName || "" : x.contractorName, workers: x.workers,
    tools: x.forms.map(f => f.answers.equipment).find(Boolean) || "",
    area: known ? area : x.location ? OTHER_AREA : "", areaText: known ? "" : x.location,
    day: start, endDay: addDays(start, nights), start: bkkTime(x.startsAt), end: bkkTime(x.endsAt),
    fire: touchesFire(x.fireImpact) ? "yes" : x.fireImpact.trim() ? "no" : "", fireText: touchesFire(x.fireImpact) ? x.fireImpact : "",
    project: x.project, approvers: { ...x.approvers },
    codes: x.forms.map(f => f.template.code).filter(c => active.has(c) && !(ctx.company === "amt" && c === GENERAL_CODE)), answers, paper: [],
    files: x.attachments.map(a => ({ id: a.id, name: a.name, type: a.type, data: "" })),
    dirty: Boolean(copy),
  };
}
