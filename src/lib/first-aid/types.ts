export type FirstAidMode = 'controlled' | 'self_service';
export type TransactionKind = 'issue' | 'receive' | 'transfer' | 'dispose';
export type PersonSnapshot = { id?: string | null; code?: string; name: string; department: string; identityMethod?: 'self_declared' };
/** `usage` only for shared-use items: 'use' = one use from the opened container (no stock change), 'open' = take a new container out of stock. */
export type MovementUsage = 'stock' | 'use' | 'open';
export type TransactionLine = { itemId: string; quantity: number; lotId?: string; usage?: Exclude<MovementUsage, 'stock'> };
export type TransactionInput = {
  idempotencyKey: string; kind: TransactionKind; locationId: string; destinationId?: string;
  date: string; lines: TransactionLine[]; expiry?: string | null; lotCode?: string;
  /** Items whose warning the person acknowledged on screen (dispense only). */ acknowledged?: string[];
  requesterId?: string; recipientId?: string; requesterPerson?: PersonSnapshot; recipientPerson?: PersonSnapshot;
  requester?: PersonSnapshot; onBehalf?: boolean; note?: string;
};

export type FirstAidEmployee = { id: string; code: string; name: string; department: string };

export type FirstAidPermissions = { canManage: boolean; canClinical: boolean; public: boolean };

/** Placeholder name stored when the person collecting was not recorded (staff dispensing or anonymous QR pick). */
export const FA_ANON_NAME = 'ไม่ระบุ';
export const FA_ANON_DEPARTMENT = 'ไม่ระบุ';

export type FaIcon = '' | 'pill' | 'bottle' | 'sachet' | 'plaster' | 'gauze' | 'mask' | 'glove' | 'device' | 'cream' | 'other';
export const DISPENSE_MODES: { id: DispenseMode; label: string; hint: string }[] = [
  { id: 'unit', label: 'เบิกทั้งชิ้น', hint: 'จ่ายเป็นเม็ด / ซอง / ชิ้น ตัดสต๊อกตามจำนวน' },
  { id: 'shared', label: 'แบ่งใช้จากขวด/หลอดเดียว', hint: 'เช่น ยาล้างตา ยานวด เบตาดีน — บันทึก “ใช้ 1 ครั้ง” ไม่ตัดสต๊อก ตัดเมื่อ “เปิดขวดใหม่”' },
  { id: 'fixed', label: 'อุปกรณ์ประจำจุด (ไม่เบิก)', hint: 'เช่น กรรไกร ปรอท เครื่องวัดความดัน AED — ไม่ขึ้นในหน้าเบิกและหน้า QR บันทึกเฉพาะรับเข้า / โอน / ชำรุด / สูญหาย' },
];
/** Why stock was written off; stored as the leading word of the document note so reports can group by it. */
export const WRITE_OFF_REASONS = ['ชำรุด', 'สูญหาย', 'หมดอายุ', 'อื่น ๆ'] as const;
export type WriteOffReason = 'damaged' | 'lost' | 'expired' | 'uncounted' | 'other';
export const FA_ICONS: { id: Exclude<FaIcon, ''>; label: string }[] = [
  { id: 'pill', label: 'ยาเม็ด / แคปซูล' }, { id: 'bottle', label: 'ยาน้ำ / ขวด' }, { id: 'sachet', label: 'ซอง' }, { id: 'cream', label: 'ครีม / หลอด' },
  { id: 'plaster', label: 'พลาสเตอร์' }, { id: 'gauze', label: 'ผ้าก๊อซ / ผ้าพัน' }, { id: 'mask', label: 'หน้ากาก' }, { id: 'glove', label: 'ถุงมือ' }, { id: 'device', label: 'อุปกรณ์' }, { id: 'other', label: 'อื่น ๆ' },
];

// ---- Shapes returned by /api/first-aid/state (normalized at the API boundary) ----
export type FaLocation = { id: string; name: string; type: string; area: string; issueMode: FirstAidMode; lastChecked: string | null; inspectionIssue: boolean; hasPublicLink: boolean; /** The current QR link is kept, so it can be shown and printed again without creating a new one. */ qrViewable: boolean; requireRequester: boolean; icon: string; isRegister: boolean };
/** unit = handed out whole · shared = one opened container used many times · fixed = equipment kept at the point, never dispensed. */
export type DispenseMode = 'unit' | 'shared' | 'fixed';
export type FaItem = { id: string; name: string; generic: string; description: string; category: string; unit: string; min: number; trackExpiry: boolean; icon: FaIcon; imageUrl: string | null; /** The company's own picture. */ hasImage: boolean; /** No own picture: the one shown is the shared default set by an admin. */ imageDefault: boolean; imageSource: string; dispenseMode: DispenseMode; openLifeDays: number | null; /** Shared bottles: size and a rough amount per use, both ml, for the "≈ left in the open bottle" estimate. Display only. */ containerMl: number | null; useMl: number | null; /** Written by the company: how it is taken, and a warning that must be acknowledged before a dispense. */ usageNote: string; warningNote: string; /** The note shown comes from the shared defaults (the company wrote none). */ usageNoteShared: boolean; warningNoteShared: boolean };
/** A shared default picture (admin-managed, all companies): shown on every item whose name matches a keyword and that has no picture of its own. */
export type FaDefaultImage = { id: string; title: string; keywords: string[]; imageUrl: string | null; source: string; usageNote: string; warningNote: string };
export type FaLot = { id: string; itemId: string; locationId: string; code: string; expiry: string | null; quantity: number };
/** One item at one point: minimum, plus the shared container currently opened there (if any). */
export type FaThreshold = { itemId: string; locationId: string; min: number; openedAt: string | null; openedLotCode: string; openedExpiry: string | null; /** Uses recorded since the open bottle was opened (cancelled tickets left out). */ openedUses?: number };
export type FaInspection = { id: string; locationId: string; date: string; notes: string; hasIssue: boolean; ready: boolean; lowItems: string[]; expiredLots: string[] };
export type FaVisit = { id: string; date: string; person: string; service: string; note: string; timeIn: string; timeOut: string };
export type FaAllocation = { lotId: string; code: string; expiry: string | null; quantity: number };
export type FaEvent = {
  id: string; documentId: string; date: string; datePrecision: 'day' | 'month'; kind: TransactionKind; itemId: string; locationId: string; destinationId?: string; quantity: number; usage: MovementUsage;
  allocations: FaAllocation[]; requester: PersonSnapshot | null; recipientPerson: PersonSnapshot | null; recipient: string; onBehalf: boolean; note: string;
  recordedBy: { id: string; name: string; identityMethod: 'legacy_import' | 'self_declared' | 'authenticated_session' }; recordingMode: 'legacy' | 'staff' | 'self_service'; recordedAt: string;
  /** The dispense ticket or stock receipt was cancelled (its stock change undone). Cancelled records are left out of every list and report unless asked for. */ voided: { at: string; by: string; reason: string } | null;
};
/** A problem reported at a point — from its QR page or by staff — kept open until someone closes it. */
export type IssueKind = 'out' | 'expired' | 'damaged' | 'other';
export const ISSUE_KINDS: { id: IssueKind; label: string }[] = [{ id: 'out', label: 'ของหมด' }, { id: 'expired', label: 'ของหมดอายุ' }, { id: 'damaged', label: 'ชำรุด / สูญหาย' }, { id: 'other', label: 'อื่น ๆ' }];
export type FaIssueReport = { id: string; locationId: string; kind: IssueKind; detail: string; reporterName: string; reporterDepartment: string; source: 'qr' | 'staff'; status: 'open' | 'closed'; createdAt: string; closedAt: string | null; closedBy: string; closedNote: string };
/** How many days after its date a dispense ticket or a stock receipt can still be cancelled (the database enforces the same limit). */
export const VOID_WINDOW_DAYS = 7;
export type FaUsageSummary = { monthUsesByLocation: { locationId: string; count: number }[]; dailyUsesByLocation: { locationId: string; date: string; count: number }[] };
export type FaState = {
  schemaVersion: number; asOf: string; company: { id: string; name: string; short: string; infirmary: boolean };
  locations: FaLocation[]; archivedLocations: FaLocation[]; items: FaItem[]; archivedItems: FaItem[]; thresholds: FaThreshold[]; lots: FaLot[];
  events: FaEvent[]; inspections: FaInspection[]; visits: FaVisit[]; employees: FirstAidEmployee[]; /** People who have left: only for counting old tickets (register.ts). */ formerEmployees: FirstAidEmployee[]; departments: string[];
  /** Open reports, plus those closed in the last 30 days. */ issueReports: FaIssueReport[];
  /** Admin sessions only: the shared default pictures, for the library on the pictures page. */ defaultImages: FaDefaultImage[];
  session: { id: string; name: string; identityMethod: string }; permissions: FirstAidPermissions; usageSummary: FaUsageSummary; historyLimit: number; historyHasMore: boolean;
};
export type FaPublicState = {
  schemaVersion: number; asOf: string; company: { name: string; short: string; infirmary: boolean };
  locations: FaLocation[]; items: FaItem[]; lots: FaLot[]; thresholds: FaThreshold[]; departments: string[]; /** The company has people in its employee register, so typing a name can find them. */ register: boolean; permissions: FirstAidPermissions;
};

/** One row of a stock take (ตรวจนับ). `counted` null = not counted (no change). */
export type FaCountLine = { itemId: string; counted: number | null; expiry?: string | null };
export type FaCountInput = { createId: string; locationId: string; date: string; lines: FaCountLine[]; disposeLotIds: string[]; notes: string; hasIssue: boolean };

/** Admin overview of every company that uses First Aid: counts only, no person is named anywhere. */
/**
 * Counted by visits.ts, the same rules as the company's own report. tickets = visits (one ticket = one visit);
 * identified = visits that name who came; Excel imports name nobody, so their months have no people count.
 * ticketsToDay / peopleToDay count only the days of the month up to today's day (visits dated to a whole month — monthOnly — are left out).
 */
export type FaOverviewMonth = { month: string; tickets: number; identified: number; imported: number; monthOnly: number; selfService: number; people: number; ticketsToDay: number; peopleToDay: number };
export type FaOverviewCompany = {
  id: string; name: string; short: string;
  points: number; countedThisMonth: number; lastCount: string | null; lastIssue: string | null;
  items: number; ok: number; low: number; out: number; expiredLots: number; nearLots: number; pendingLots: number;
  /** Setup: items that have stock, items with a minimum (without one nothing can ever show as "refill"), points with a QR, bottles open past their date, problems reported and still open. */
  stocked: number; withMin: number; qrPoints: number; openedExpired: number; openReports: number;
  refill: { name: string; balance: number; min: number; out: boolean }[];
  months: FaOverviewMonth[];
  /** Visits by complaint and by medicine; byMonth follows FaOverview.months. */
  health: { group: string; label: string; count: number; byMonth: number[] }[];
  meds: { name: string; count: number; byMonth: number[] }[];
};
export type FaOverview = { asOf: string; months: string[]; companies: FaOverviewCompany[] };
