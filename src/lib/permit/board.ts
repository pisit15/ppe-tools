// Pure rules shared by the screens and the tests: what state a permit is in, whose turn it is and since when.
// The database builds the same row in wp_permit_row() (20261225120000_permit_board.sql).
import type { Permit, PermitRole, PermitRow } from "./types";

export type PermitCode = "draft" | "wait" | "ready" | "work" | "stop" | "over" | "check" | "done" | "lapsed" | "cancel";
export const CODE_LABELS: Record<PermitCode, string> = {
  draft: "ร่าง", wait: "รออนุมัติ", ready: "รอเปิดงาน", work: "กำลังทำงาน", stop: "พักงาน", over: "เลยเวลา",
  check: "รอเซ็นปิด", done: "ปิดแล้ว", lapsed: "หมดเวลา", cancel: "ยกเลิก",
};
export const PERMIT_CODES = Object.keys(CODE_LABELS) as PermitCode[];
export const ROLE_SHORT: Record<PermitRole, string> = { area_owner: "เจ้าของพื้นที่", safety: "จป.", project_manager: "ผจก.โครงการ" };
/** Most urgent first. */
export const CODE_RANK: Record<PermitCode, number> = { over: 0, stop: 1, wait: 2, check: 3, ready: 4, work: 5, draft: 6, done: 7, lapsed: 8, cancel: 9 };

export const EVENT_TEXT: Record<string, string> = { create: "เริ่มร่าง", submit: "ส่งคำขอ", approve: "อนุมัติ", return: "ส่งกลับ", start: "เปิดงาน", suspend: "พักงาน", resume: "ให้กลับมาทำงาน", inspect: "ตรวจหน้างาน", request_close: "ขอปิดงาน", close: "เซ็นปิดงาน", cancel: "ยกเลิก", edit: "แก้ไขร่าง" };
/** What a signature was for. Signatures from before a returned request was edited stay in the record, marked as such. */
export function stageText(s: { stage: string; role: string }) {
  const stage = s.stage.replace(/^superseded:\d+:/, "").split(":")[0];
  return `${s.stage.startsWith("superseded:") ? "ฉบับก่อนแก้ · " : ""}${EVENT_TEXT[s.role === "requester" && stage === "close" ? "request_close" : stage] || "ส่งคำขอ"}`;
}

export function permitRow(p: Permit): PermitRow {
  const d = p.data;
  const last = d.events.findLast(e => e.action !== "edit" && !(e.action === "inspect" && e.note.startsWith("บันทึกตรวจ:")));
  return {
    id: p.id, permit_no: p.permit_no ?? null, created_by: p.created_by, status: p.status, version: p.version,
    title: d.title, location: d.location, spot: d.spot || "", contractorName: d.contractorName,
    startsAt: d.startsAt, endsAt: d.endsAt, project: d.project, workerCount: d.workerCount ?? null,
    approvers: d.approvers, requester: d.events[0]?.name || "",
    forms: d.forms.map(f => ({ code: f.template.code, name: f.template.name, roles: f.template.config.roles })),
    signatures: d.signatures.filter(s => !s.stage.startsWith("superseded:")).map(({ stage, role, name, at }) => ({ stage, role, name, at })),
    last: last ? { action: last.action, name: last.name, at: last.at, note: last.note.slice(0, 300) } : null,
  };
}

export function codeOf(p: PermitRow, now: number): PermitCode {
  const past = Date.parse(p.endsAt) <= now;
  switch (p.status) {
    case "draft": return "draft";
    case "submitted": return past ? "lapsed" : "wait";
    case "approved": return past ? "lapsed" : "ready";
    case "active": return past ? "over" : "work";
    case "suspended": return past ? "over" : "stop";
    case "closing": return "check";
    case "closed": return "done";
    default: return "cancel";
  }
}

export function rolesOf(p: PermitRow): PermitRole[] {
  return [...new Set(p.forms.flatMap(f => f.roles).concat(p.project ? ["project_manager"] : []))];
}
const signed = (p: PermitRow, stage: string, role: string) => p.signatures.some(s => s.stage === stage && s.role === role);
export const nextApproval = (p: PermitRow) => rolesOf(p).find(r => !signed(p, "approve", r));
export const nextClosing = (p: PermitRow) => (["area_owner", "safety"] as PermitRole[]).find(r => !signed(p, "close", r));
export const returned = (p: PermitRow) => p.status === "draft" && p.last?.action === "return";

/** Who the permit is waiting for, and for what. Null when nobody has to act (work in progress, closed, cancelled, lapsed). */
export type PermitTurn = { key: string; name: string; role: PermitRole | "requester"; todo: string };
export function turnOf(p: PermitRow, now: number, nameOf: (key?: string) => string): PermitTurn | null {
  const requester = (todo: string): PermitTurn => ({ key: p.created_by, name: p.requester, role: "requester", todo });
  const signer = (role: PermitRole | undefined, todo: string): PermitTurn | null =>
    role ? { key: p.approvers[role] || "", name: nameOf(p.approvers[role]), role, todo } : null;
  switch (codeOf(p, now)) {
    case "draft": return requester(returned(p) ? "แก้แล้วส่งใหม่" : "ส่งคำขอ");
    case "wait": return signer(nextApproval(p), "อนุมัติ");
    case "ready": return signer("area_owner", "เปิดงาน");
    case "stop": return signer("area_owner", "ตรวจหน้างาน");
    case "over": return requester("ปิดงาน");
    case "check": return signer(nextClosing(p), "เซ็นปิดงาน");
    default: return null;
  }
}
/** Milliseconds since the permit started waiting for the person in turnOf(). */
export function waited(p: PermitRow, now: number) {
  const since = Date.parse(p.last?.at || "");
  if (!Number.isFinite(since)) return 0;
  // Nobody is late in opening work before its start time.
  return Math.max(0, now - (p.status === "approved" ? Math.max(since, Date.parse(p.startsAt)) : since));
}
export const overlaps = (p: { startsAt: string; endsAt: string }, from: number, to: number) => Date.parse(p.startsAt) < to && Date.parse(p.endsAt) > from;
