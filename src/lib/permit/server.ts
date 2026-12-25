import { randomInt } from "node:crypto";
import { getSupabaseServer } from "@/lib/supabase";
import { AccessError } from "@/lib/toolsSession";
import { PURPOSE_CONTRACTOR } from "@/lib/visitor/constants";
import { addDays, bkkDay } from "./time";
import { text, uuid } from "./validation";
import type { Permit, PermitActor, PermitData, PermitVisit } from "./types";

const db = () => getSupabaseServer();

/** Work areas the visitor module already knows for a company, minus the catch-all "other" choice. */
export async function visitorAreas(company: string): Promise<string[]> {
  const r = await db().from("visitor_company_options").select("areas").eq("company_id", company).maybeSingle();
  if (r.error) throw r.error;
  return ((r.data?.areas as string[] | null) || []).filter(a => a.trim() && !/^อื่น\s*ๆ?$/.test(a.trim()));
}

// "บริษัท ก จำกัด" and "ก" are the same company.
const companyKey = (v: string) => v.toLowerCase().replace(/บริษัท|จำกัด|\(?มหาชน\)?|co\.?,?\s*ltd\.?|company|limited/g, "").replace(/[^a-z0-9ก-๙]/g, "");
type VisitRow = { id: string; visitor_company: string; arrival_date: string; time_from: string; time_to: string; work_areas: string[] | null; work_area_detail: string | null; informer_phone: string | null };

/** Contractor visits approved for today and tomorrow. A contractor account only gets visits of its own company. */
export async function listVisits(actor: PermitActor, company: string, id?: string): Promise<PermitVisit[]> {
  const today = bkkDay(Date.now());
  let q = db().from("visitor_requests")
    .select("id,visitor_company,arrival_date,time_from,time_to,work_areas,work_area_detail,informer_phone")
    .eq("company_id", company).eq("status", "approved").eq("purpose", PURPOSE_CONTRACTOR)
    .in("arrival_date", [today, addDays(today, 1)]);
  if (id) q = q.eq("id", id);
  const r = await q.order("arrival_date").order("time_from").limit(60);
  if (r.error) throw r.error;
  let rows = (r.data || []) as VisitRow[];
  if (actor.requesterType === "contractor") rows = rows.filter(v => companyKey(v.visitor_company) !== "" && companyKey(v.visitor_company) === companyKey(actor.contractorName || ""));
  if (!rows.length) return [];
  const people = await db().from("visitor_persons").select("request_id,seq,name,detail").in("request_id", rows.map(v => v.id)).order("seq").limit(1000);
  if (people.error) throw people.error;
  return rows.map(v => {
    const own = (people.data || []).filter(p => p.request_id === v.id && String(p.name || "").trim());
    return {
      id: v.id, company: v.visitor_company, day: v.arrival_date, from: v.time_from.slice(0, 5), to: v.time_to.slice(0, 5),
      areas: v.work_areas || [], spot: v.work_area_detail || "", phone: v.informer_phone || "", people: own.length,
      // Names are sent only for the one visit the requester chose to use.
      ...(id ? { workers: own.map(p => [p.name, p.detail].map(x => String(x || "").trim()).filter(Boolean).join(" ")) } : {}),
    };
  });
}

/** Files already stored are sent back by the form as an id without content; put the stored content back in place. */
export function withStoredFiles(data: unknown, ...sources: (PermitData | undefined)[]) {
  const d = data as PermitData;
  if (!d || !Array.isArray(d.attachments)) return data;
  const stored = new Map(sources.flatMap(s => s?.attachments || []).map(a => [a.id, a]));
  return {
    ...d,
    attachments: d.attachments.map(a => {
      if (a?.data) return a;
      const found = stored.get(a?.id);
      if (!found) throw new AccessError(`ไม่พบไฟล์ ${text(a?.name ?? "", "ชื่อไฟล์", 150, false)} ในร่างนี้ แนบใหม่อีกครั้ง`, 400);
      return found;
    }),
  };
}
/** A saved draft without the file contents the form already has. */
export const withoutFiles = (p: Permit): Permit => ({ ...p, data: { ...p.data, attachments: p.data.attachments.map(a => ({ ...a, data: "" })) } });

/** Easy to read out and type: no 0/o, 1/l/i. 12 random characters, about 59 bits. */
export function newPassword() {
  const letters = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join("")).join("-");
}
export async function nextUsername(company: string) {
  const base = `${company.toLowerCase().replace(/[^a-z0-9]/g, "") || "ea"}-req`;
  const r = await db().from("wp_contractors").select("username").eq("company_id", company);
  if (r.error) throw r.error;
  const used = (r.data || []).map(x => String(x.username)).filter(u => u.startsWith(base)).map(u => Number(u.slice(base.length))).filter(Number.isInteger);
  return `${base}${String(Math.max(0, ...used) + 1).padStart(2, "0")}`;
}
export function idList(b: Record<string, unknown>, label: string) {
  const ids = Array.isArray(b.ids) ? b.ids : [b.id];
  if (!ids.length || ids.length > 200 || ids.some(x => typeof x !== "string" || !uuid.test(x))) throw new AccessError(`${label}ไม่ถูกต้อง`, 400);
  return ids as string[];
}
