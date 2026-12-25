export type PermitRole = "area_owner" | "safety" | "project_manager";
export type PermitMemberRole = PermitRole | "permit_admin";
export type PermitActor = {
  key: string;
  id: string;
  name: string;
  companyId: string;
  admin: boolean;
  manager?: boolean;
  contractor: boolean;
  // Legacy contractor flag means a permit-only requester, including employees.
  requesterType?: "employee" | "contractor";
  department?: string;
  contractorName?: string;
  expiresAt?: string;
  roles: PermitRole[];
};
export type TemplateField = {
  id: string;
  label: string;
  required: boolean;
  kind: "text" | "textarea" | "check" | "choice";
  options?: { value: string; label: string }[];
  section?: string;
  print?: { page?: number; x: number; y: number; width?: number; height?: number; marks?: { value: string; x: number; y: number }[] };
};
export type PermitTemplate = {
  id: string;
  company_id: string;
  code: string;
  name: string;
  revision: string;
  version: number;
  active: boolean;
  source_code: string | null;
  review_note: string;
  config: { fields: TemplateField[]; roles: PermitRole[]; layoutVersion?: string; sourceSha256?: string };
  created_at: string;
};
export type PermitForm = {
  template: PermitTemplate;
  answers: Record<string, string>;
};
export type PermitSignature = {
  actor: string;
  name: string;
  role: string;
  stage: string;
  at: string;
  image: string;
  hash: string;
};
export type PermitEvent = {
  id: string;
  actor: string;
  name: string;
  action: string;
  at: string;
  note: string;
  document?: Omit<PermitData, "events">;
};
export type PermitData = {
  title: string;
  location: string;
  /** Exact spot inside the area, e.g. "หลังคา แนวเสา C4". Older permits do not have it. */
  spot?: string;
  detail: string;
  contractorName: string;
  phone: string;
  workers: string;
  workerCount?: number;
  locationId?: string;
  inspections?: { id: string; at: string; actor: string; name: string; formCode: string; answers: Record<string, string>; note: string }[];
  startsAt: string;
  endsAt: string;
  fireImpact: string;
  project: boolean;
  forms: PermitForm[];
  approvers: Partial<Record<PermitRole, string>>;
  attachments: { id: string; name: string; type: string; data: string }[];
  signatures: PermitSignature[];
  events: PermitEvent[];
  sourcePermitId?: string;
};
export type PermitStatus =
  | "draft"
  | "submitted"
  | "approved"
  | "active"
  | "suspended"
  | "closing"
  | "closed"
  | "cancelled";
export type Permit = {
  id: string;
  /** WP-YYMM-NNN, given when the request is first sent. Null for unsent drafts and permits older than 25 Dec 2026. */
  permit_no?: string | null;
  company_id: string;
  created_by: string;
  status: PermitStatus;
  version: number;
  data: PermitData;
  created_at: string;
  updated_at: string;
};
/** One permit without templates, signature images and attachments: what the board and the list load. */
export type PermitRow = {
  id: string;
  permit_no: string | null;
  created_by: string;
  status: PermitStatus;
  version: number;
  title: string;
  location: string;
  spot: string;
  contractorName: string;
  startsAt: string;
  endsAt: string;
  project: boolean;
  workerCount: number | null;
  approvers: Partial<Record<PermitRole, string>>;
  requester: string;
  forms: { code: string; name: string; roles: PermitRole[] }[];
  signatures: { stage: string; role: string; name: string; at: string }[];
  /** Last event that moved the permit on. Draft edits and passed inspections do not count. */
  last: { action: string; name: string; at: string; note: string } | null;
};
export type PermitLocation = {
  id: string;
  company_id: string;
  name: string;
  department: string;
  area_owner: string;
  safety: string;
  active: boolean;
};
/** A contractor visit already approved in the visitor module, offered to fill in a request. */
export type PermitVisit = {
  id: string;
  company: string;
  day: string;
  from: string;
  to: string;
  areas: string[];
  spot: string;
  phone: string;
  people: number;
  workers?: string[];
};
export const ROLE_LABELS: Record<PermitRole, string> = {
  area_owner: "เจ้าของพื้นที่",
  safety: "เจ้าหน้าที่ความปลอดภัย",
  project_manager: "ผู้จัดการโครงการ",
};
export const MEMBER_ROLE_LABELS: Record<PermitMemberRole, string> = {
  ...ROLE_LABELS, permit_admin: "ผู้ดูแล Work Permit ของบริษัท",
};
export const STATUS_LABELS: Record<string, string> = {
  draft: "ร่าง",
  submitted: "รออนุมัติ",
  approved: "อนุมัติแล้ว",
  active: "กำลังทำงาน",
  suspended: "พักงาน",
  closing: "รอตรวจรับปิดงาน",
  closed: "ปิดงานแล้ว",
  cancelled: "ยกเลิก",
  expired: "หมดอายุ",
};
export function displayStatus(p: Permit, now = Date.now()) {
  return ["submitted", "approved", "active", "suspended"].includes(p.status) &&
    Date.parse(p.data.endsAt) <= now
    ? "expired"
    : p.status;
}
export function requiredRoles(data: PermitData): PermitRole[] {
  return [
    ...new Set(
      data.forms
        .flatMap((f) => f.template.config.roles)
        .concat(data.project ? ["project_manager"] : []),
    ),
  ];
}
