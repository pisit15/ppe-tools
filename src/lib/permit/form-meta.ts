// How the AMT forms are shown on screen: short names, icons and quick choices. The forms themselves (fields, wording,
// what is required) always come from the active template; a field without an entry here is shown with its own label.
import type { TemplateField } from "./types";

export const GENERAL_CODE = "AHS-003";
/** High-risk work listed in section A of AHS-003, in the order of the form. */
export const RISK_TYPES: { code: string; name: string; rule: string; icon: string }[] = [
  { code: "AHS-004", name: "งานบนที่สูง", rule: "สูง 2 เมตรขึ้นไป", icon: "M8 3v18M16 3v18M8 7h8M8 12h8M8 17h8" },
  { code: "AHS-005", name: "งานประกายไฟ", rule: "เชื่อม ตัด เจาะ เจียร์", icon: "M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z" },
  { code: "AHS-006", name: "ที่อับอากาศ", rule: "", icon: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" },
  { code: "AHS-013", name: "ยกของหนัก", rule: "เครนหรือรถยกที่ไม่ใช่งานประจำ", icon: "M12 2v7M8 9h8M12 9v4a3.5 3.5 0 1 1-3.5 3.5" },
  { code: "AHS-014", name: "ขุดเจาะ เปิดหน้าดิน", rule: "ลึกกว่า 60 ซม.", icon: "M2 22v-5l5-5 5 5-5 5zM9.5 14.5 16 8M17 2l5 5-.5.5a3.53 3.53 0 0 1-5-5z" },
  { code: "AHS-015", name: "รื้อถอน", rule: "เกิน 2 เมตร เช่น อาคาร ผนัง", icon: "m15 12-8.4 8.4a1 1 0 1 1-3-3L12 9M18 15l4-4M21.5 11.5l-1.9-1.9A2 2 0 0 1 19 8.2V7l-2.3-2.3a6 6 0 0 0-4.2-1.7L9 3l.9.8A6.2 6.2 0 0 1 12 8.4V10l2 2h1.2a2 2 0 0 1 1.4.6l1.9 1.9" },
  { code: "AHS-016", name: "ไฟฟ้าแรงสูง", rule: "", icon: "M13 2 3 14h9l-1 8 10-12h-9l1-8z" },
  { code: "AHS-029", name: "ตัดต่อท่อที่มีอันตราย", rule: "แรงดัน สารเคมี", icon: "M2 9h6v6h14M2 6v6M22 12v6M12 11l3 8" },
];
export const GENERAL_ICON = "M9 4h6a1 1 0 0 1 1 1v1H8V5a1 1 0 0 1 1-1zM16 5h2a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2M9 14l2 2 4-4";
const byCode = new Map(RISK_TYPES.map(r => [r.code, r]));
export const riskOf = (code: string) => byCode.get(code);
/** Short name of a form: "งานบนที่สูง", or the template's own name before the slash. */
export const workName = (code: string, name = "") => (code === GENERAL_CODE ? "งานทั่วไป" : byCode.get(code)?.name || name.split(" / ")[0] || code);
/** "งานบนที่สูง + งานประกายไฟ"; empty for general work only. */
export const riskNames = (codes: string[], names: Record<string, string> = {}) => codes.filter(c => c !== GENERAL_CODE).map(c => workName(c, names[c])).join(" + ");

const HAZARD_SHORT: Record<string, string> = {
  hazard_machine: "จุดหนีบของเครื่องจักร", hazard_slip: "ลื่น สะดุด หกล้ม ช่องเปิดที่พื้น", hazard_toxic: "เป็นพิษ ทางหายใจ ปาก ผิวหนัง ตา",
  hazard_pressure: "แรงดันสูง น้ำ ลม อื่น ๆ", hazard_low_height: "ตกจากที่สูงไม่ถึง 2 เมตร", hazard_sharp: "ตัด บาด จากมีดหรือขอบคม",
  hazard_heat: "ลมแดด หรืออากาศร้อน", hazard_hot_surface: "พื้นผิวหรือวัสดุที่ร้อน", hazard_vehicle: "รถยก เครื่องจักรเคลื่อนที่",
};
export const hazardShort = (f: TemplateField) => HAZARD_SHORT[f.id] || f.label.replace(/^มีอันตราย:\s*/, "");
const FIELD_SHORT: Record<string, string> = {
  control_low_height_other_1: "มาตรการอื่น ข้อ 1", control_low_height_other_2: "มาตรการอื่น ข้อ 2",
  equipment_mewp: "รถกระเช้า (MEWP)", equipment_scaffold: "นั่งร้าน", equipment_ladder: "บันได", equipment_other: "อุปกรณ์อื่น ๆ",
  ppe_helmet: "หมวกนิรภัย", ppe_harness: "เข็มขัดนิรภัยเต็มตัว", ppe_shoes: "รองเท้านิรภัย", ppe_glasses: "แว่นตานิรภัย", ppe_gloves: "ถุงมือ",
  ppe_mask: "หน้ากากกันฝุ่น / เคมี", ppe_hearing: "ครอบหู / ปลั๊กอุดหู", ppe_other_1: "PPE อื่น ข้อ 1", ppe_other_2: "PPE อื่น ข้อ 2",
};
export const fieldShort = (f: TemplateField) => FIELD_SHORT[f.id] || f.label;

/** Groups of yes/no choices drawn as one row of chips. An item not picked is recorded as "not used" once the group is answered. */
export const CHIP_GROUPS: { prefix: string; title: string; id: string }[] = [
  { prefix: "equipment_", title: "ใช้อะไรขึ้นไป", id: "equipment" },
  { prefix: "ppe_", title: "PPE ที่ต้องใช้", id: "ppe" },
];
/** Check items that do not apply when a piece of equipment is not used. */
export const CHECK_NEEDS: Record<string, { answer: string; group: string; reason: string }> = {
  check_1: { answer: "equipment_ladder", group: "equipment_", reason: "ไม่ได้ใช้บันได" },
  check_2: { answer: "equipment_scaffold", group: "equipment_", reason: "ไม่ได้ใช้นั่งร้าน" },
};

/** Quick choices for text answers, taken from the original paper forms. They only write text into the same field. */
export type TextHelp = { label?: string; placeholder?: string; chips?: string[]; quick?: { label: string; value: string }[] };
const HOT_EQUIPMENT = ["ถังดับเพลิง ห่างจุดทำงานไม่เกิน 3 ม.", "อุปกรณ์ป้องกันไฟย้อนกลับ", "ไม่มีวัตถุไวไฟในรัศมี 5 เมตร", "ถังก๊าซวางตั้ง มีเชือกรัดมั่นคง", "ผ้ากันไฟ", "ตัดแยกอุปกรณ์ตรวจจับควัน", "เครื่องมือไม่ชำรุด", "ล้อมรั้ว อาณาเขต"];
const HOT_PPE = ["หมวกนิรภัย", "หน้ากากเชื่อม / แว่นเชื่อม", "ถุงมือ", "รองเท้านิรภัย", "หน้ากากกันฝุ่น / เคมี", "ครอบหู / ปลั๊กอุดหู"];
export const TEXT_HELP: Record<string, Record<string, TextHelp>> = {
  "AHS-004": { access: { label: "ความสูงและวิธีขึ้นไปทำงาน", placeholder: "เช่น สูง 6 เมตร ขึ้นทางบันไดข้างอาคาร" } },
  "AHS-005": {
    hot_work_type: { label: "ทำแบบไหน", chips: ["เชื่อมไฟฟ้า", "ตัด เจียร โลหะ", "เจาะ", "เชื่อมอาร์กอน"] },
    fire_watch: { label: "ผู้เฝ้าระวังไฟ และการตรวจหลังงาน", placeholder: "ชื่อคนที่เฝ้าตลอดเวลา และหลังเลิกงานอีก 30 นาที" },
    additional: { label: "อุปกรณ์ความปลอดภัยและ PPE", chips: [...HOT_EQUIPMENT, ...HOT_PPE] },
    gas_readings: { label: "ผลตรวจบรรยากาศ", placeholder: "เช่น O2 20.9% LEL 0% เวลา 08:30 ผู้ตรวจและเครื่องมือที่ใช้", quick: [{ label: "ไม่ได้อยู่ใกล้ที่เก็บสารไวไฟ", value: "ไม่เกี่ยวข้อง: ไม่ได้อยู่ใกล้ที่เก็บสารไวไฟ" }] },
  },
};
export const helpFor = (code: string, field: string): TextHelp => TEXT_HELP[code]?.[field] || {};
export const NO_FIRE = "ไม่กระทบ";
export const touchesFire = (fireImpact: string) => Boolean(fireImpact.trim()) && !/^(ไม่กระทบ|ไม่มี)/.test(fireImpact.trim());
