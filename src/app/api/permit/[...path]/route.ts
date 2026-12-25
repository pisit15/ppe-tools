import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getSupabaseServer } from "@/lib/supabase";
import {
  AccessError,
  apiError,
  assertSameOrigin,
  TOOLS_COOKIE,
  TOOLS_COOKIE_OPTIONS,
} from "@/lib/toolsSession";
import {
  PERMIT_COOKIE,
  PERMIT_COOKIE_OPTIONS,
  issuePermitSession,
  permitActor,
  permitCompany,
  permitAdmin,
  canReadPermit,
} from "@/lib/permit/session";
import {
  accountKey,
  assertReady,
  jsonBody,
  text,
  uuid,
  validateData,
  validateTemplate,
} from "@/lib/permit/validation";
import { event, transition } from "@/lib/permit/workflow";
import { approverIssues } from "@/lib/permit/readiness";
import { samePerson } from "@/lib/permit/people";
import { PERMIT_SEEDS } from "@/lib/permit/catalog";
import { AMT_V2_SEEDS } from "@/lib/permit/amt-forms";
import { templateReplacementSnapshot } from "@/lib/permit/template-upgrade";
import { idList, listVisits, newPassword, nextUsername, visitorAreas, withoutFiles, withStoredFiles } from "@/lib/permit/server";
import { PERMIT_CODES } from "@/lib/permit/board";
import { DAY, dayStart, isDay } from "@/lib/permit/time";
import {
  requiredRoles,
  type Permit,
  type PermitActor,
  type PermitData,
  type PermitRow,
  type PermitTemplate,
} from "@/lib/permit/types";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const response = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const safeContractor = (r: Record<string, unknown>) => ({
  id: r.id,
  username: r.username,
  display_name: r.display_name,
  contractor_name: r.contractor_name,
  requester_type: r.requester_type,
  department: r.department,
  starts_at: r.starts_at,
  expires_at: r.expires_at,
  active: r.active,
});
/** Contractors request for their own company only. A department can request for the contractor it hired. */
function fixCompany(actor: PermitActor, data: PermitData) {
  if (actor.requesterType === "employee") data.contractorName ||= actor.department || "";
  else if (actor.contractor) data.contractorName = actor.contractorName || data.contractorName;
}
type Context = { params: Promise<{ path: string[] }> };
async function handle(req: NextRequest, context: Context) {
  try {
    const parts = (await context.params).path;
    const resource = parts[0];
    const method = req.method;
    const db = getSupabaseServer();
    const methods: Record<string, string[]> = {
      session: ["GET", "POST", "DELETE"],
      preview: ["POST"],
      companies: ["GET"],
      directory: ["GET"],
      members: ["GET", "POST", "DELETE"],
      contractors: ["GET", "POST", "PATCH"],
      locations: ["GET", "POST", "PATCH"],
      templates: ["GET", "POST", "PATCH"],
      sources: ["GET"],
      permits: ["GET", "POST", "PUT"],
      board: ["GET"],
      clashes: ["GET"],
      visits: ["GET"],
    };
    const pdfRequest = resource === "permits" && parts.length === 3 && parts[2] === "pdf" && method === "GET";
    if (!methods[resource]?.includes(method) || (parts.length > 2 && !pdfRequest))
      throw new AccessError("ไม่รองรับคำขอนี้", 405);
    if (resource === "session" && method === "DELETE") {
      assertSameOrigin(req);
      const r = response({ ok: true });
      r.cookies.set(PERMIT_COOKIE, "", { ...PERMIT_COOKIE_OPTIONS, maxAge: 0 });
      return r;
    }
    if (resource === "session" && method === "POST") {
      assertSameOrigin(req);
      const b = await jsonBody(req, 4000);
      const username = text(b.username, "ชื่อผู้ใช้", 60).toLowerCase();
      const password = text(b.password, "รหัสผ่าน", 128);
      if (!/^[a-z0-9][a-z0-9._-]{2,59}$/.test(username))
        throw new AccessError("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง", 401);
      const limit = await db.rpc("wp_login_attempt", {
        p_key: createHash("sha256").update(username).digest("hex"),
      });
      if (limit.error) throw limit.error;
      if (limit.data !== true)
        throw new AccessError("ลองเข้าสู่ระบบหลายครั้ง กรุณารอ 15 นาที", 429);
      const { data: r, error } = await db
        .from("wp_contractors")
        .select("*")
        .eq("username", username)
        .maybeSingle();
      if (error) throw error;
      // Always perform bcrypt to reduce account enumeration timing differences.
      const valid = await bcrypt.compare(
        password,
        r?.password_hash ||
          "$2b$12$C6UzMDM.H6dfI/f/IKcEe.5wN5c6YcwbAAUe2lsYKB4P8rO2M6k5q",
      );
      if (
        !r ||
        !valid ||
        !r.active ||
        Date.parse(r.starts_at) > Date.now() ||
        Date.parse(r.expires_at) <= Date.now()
      )
        throw new AccessError(
          "ชื่อผู้ใช้ รหัสผ่าน หรือช่วงเวลาใช้งานไม่ถูกต้อง",
          401,
        );
      const result = response({ ok: true });
      result.cookies.set(
        PERMIT_COOKIE,
        issuePermitSession(r),
        PERMIT_COOKIE_OPTIONS,
      );
      result.cookies.set(TOOLS_COOKIE, "", {
        ...TOOLS_COOKIE_OPTIONS,
        maxAge: 0,
      });
      return result;
    }
    const actor = await permitActor(req);
    if (resource === "session") return response({ actor });
    if (resource === "companies" && method === "GET") {
      if (!actor.admin) throw new AccessError("เฉพาะผู้ดูแลส่วนกลาง", 403);
      const { data, error } = await db
        .from("company_settings")
        .select("company_id,company_name")
        .order("company_name");
      if (error) throw error;
      return response({ data });
    }
    const company = permitCompany(
      actor,
      req.nextUrl.searchParams.get("company_id") || actor.companyId,
    );
    if(resource === "preview") {
      const b=await jsonBody(req,400000);
      const requestKey=text(b.requestKey??"","รหัสตัวอย่าง",80,false);
      const t=await db.from("wp_templates").select("*").eq("company_id",company).eq("active",true);
      if(t.error)throw t.error;
      const raw=b.data as Record<string,unknown>|undefined;
      if(!raw||typeof raw!=="object"||Array.isArray(raw))throw new AccessError("ข้อมูลตัวอย่างไม่ถูกต้อง",400);
      const data=validateData({...raw,attachments:[],signatures:[],events:[],sourcePermitId:undefined},t.data as PermitTemplate[],{preview:true});
      fixCompany(actor,data);
      if(data.locationId) {
        const loc=await db.from("wp_locations").select("name").eq("id",data.locationId).eq("company_id",company).eq("active",true).maybeSingle();
        if(loc.error)throw loc.error;if(!loc.data)throw new AccessError("พื้นที่มาตรฐานไม่อยู่ในบริษัทหรือเลิกใช้แล้ว",400);
        data.location=loc.data.name;
      }
      const {renderPermitPdf,supportsOriginalPdf}=await import("@/lib/permit/pdf");
      const permit:Permit={id:"00000000-0000-4000-8000-000000000000",company_id:company,created_by:actor.key,version:0,status:"draft",created_at:new Date().toISOString(),updated_at:new Date().toISOString(),data};
      if(!supportsOriginalPdf(permit))throw new AccessError("แม่แบบนี้ยังไม่มีตัวอย่าง PDF ตรงต้นฉบับ",400);
      const warnings:import("@/lib/permit/pdf").PdfOverflowWarning[]=[];
      const bytes=await renderPermitPdf(permit,{preview:true,onOverflow:w=>warnings.push(w)});
      return response({pdf:Buffer.from(bytes).toString("base64"),warnings,requestKey});
    }
    if (resource === "board") {
      const day = req.nextUrl.searchParams.get("day") || "";
      if (!isDay(day)) throw new AccessError("วันที่ไม่ถูกต้อง", 400);
      const from = dayStart(day);
      const r = await db.rpc("wp_board", { p_company: company, p_actor: actor.key, p_own: actor.contractor, p_from: new Date(from).toISOString(), p_to: new Date(from + DAY).toISOString() });
      if (r.error) throw r.error;
      return response({ data: r.data });
    }
    if (resource === "clashes") {
      const q = req.nextUrl.searchParams, exclude = q.get("exclude") || null;
      const location = text(q.get("location") ?? "", "พื้นที่", 300), from = Date.parse(q.get("from") || ""), to = Date.parse(q.get("to") || "");
      if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || (exclude && !uuid.test(exclude))) throw new AccessError("ช่วงเวลาไม่ถูกต้อง", 400);
      const r = await db.rpc("wp_clashes", { p_company: company, p_location: location, p_from: new Date(from).toISOString(), p_to: new Date(to).toISOString(), p_exclude: exclude });
      if (r.error) throw r.error;
      // Requesters may only read their own permits, so they learn when and what kind of work it is, not who does it.
      // Accounts of contractor companies do not get the job title either.
      return response({ data: (r.data as PermitRow[]).map((p) => ({ id: actor.contractor ? "" : p.id, title: actor.requesterType === "contractor" ? "" : p.title, startsAt: p.startsAt, endsAt: p.endsAt, codes: p.forms.map((f) => f.code) })) });
    }
    if (resource === "visits") {
      if (parts[1] && !uuid.test(parts[1])) throw new AccessError("รหัสคำขอเข้าพื้นที่ไม่ถูกต้อง", 400);
      const data = await listVisits(actor, company, parts[1]);
      if (!parts[1]) return response({ data });
      if (!data[0]) throw new AccessError("ไม่พบคำขอเข้าพื้นที่นี้", 404);
      return response({ data: data[0] });
    }
    if (resource === "directory" && method === "GET") {
      const { data, error } = await db
        .from("wp_members")
        .select("actor_key,display_name,role")
        .eq("company_id", company);
      if (error) throw error;
      return response({ data });
    }
    if (resource === "members") {
      permitAdmin(actor);
      if (method === "GET") {
        const results = await Promise.all(
          ["company_users", "tools_users", "admin_accounts"].map(
            async (table) => {
              let q = db
                .from(table)
                .select("id,username,display_name,is_active")
                .eq("is_active", true);
              if (table !== "admin_accounts") q = q.eq("company_id", company);
              const { data, error } = await q;
              if (error) {
                // Some legacy company tables do not have display_name.
                let retry = db
                  .from(table)
                  .select("id,username,is_active")
                  .eq("is_active", true);
                if (table !== "admin_accounts")
                  retry = retry.eq("company_id", company);
                const r = await retry;
                if (r.error) throw r.error;
                return (r.data || []).map((r) => ({
                  key: `${table}:${r.id}`,
                  name: r.username,
                  username: r.username,
                }));
              }
              return (data || []).map((r) => ({
                key: `${table}:${r.id}`,
                name: r.display_name || r.username,
                username: r.username,
              }));
            },
          ),
        );
        return response({ data: results.flat() });
      }
      const b = await jsonBody(req, 4000);
      const { key, table, id } = accountKey(b.actor_key);
      const role = text(b.role, "บทบาท", 40);
      if (!["area_owner", "safety", "project_manager", "permit_admin"].includes(role))
        throw new AccessError("บทบาทไม่ถูกต้อง", 400);
      if (role === "permit_admin" && !actor.admin) throw new AccessError("ผู้ดูแลส่วนกลางเป็นผู้มอบหมายสิทธิ์ดูแลบริษัท", 403);
      if (method === "DELETE") {
        const r = await db
          .from("wp_members")
          .delete()
          .eq("company_id", company)
          .eq("actor_key", key)
          .eq("role", role);
        if (r.error) throw r.error;
        return response({ ok: true });
      }
      const r = await db
        .from(table)
        .select("*")
        .eq("id", id)
        .eq("is_active", true)
        .maybeSingle();
      if (r.error) throw r.error;
      if (
        !r.data ||
        (table !== "admin_accounts" && r.data.company_id !== company)
      )
        throw new AccessError("บัญชีไม่อยู่ในบริษัทนี้", 400);
      if(table!=="admin_accounts"&&Array.isArray(r.data.allowed_modules)&&r.data.allowed_modules.length&&!r.data.allowed_modules.includes("permit"))throw new AccessError("บัญชีนี้ยังไม่ได้รับสิทธิ์ใช้ Work Permit",400);
      const result = await db
        .from("wp_members")
        .insert({
          company_id: company,
          actor_key: key,
          display_name: r.data.display_name || r.data.username,
          role,
        });
      if (result.error) {
        if (result.error.code === "23505")
          throw new AccessError("บัญชีนี้มีบทบาทดังกล่าวแล้ว", 409);
        throw result.error;
      }
      return response({ ok: true }, 201);
    }
    if (resource === "locations") {
      if (method === "GET") {
        let q = db.from("wp_locations").select("*").eq("company_id",company).order("name");
        if (!actor.admin && !actor.manager) q=q.eq("active",true);
        const r=await q;if(r.error)throw r.error;
        if (!actor.admin && !actor.manager) return response({data:r.data});
        const known=new Set((r.data||[]).map((x)=>x.name));
        return response({data:r.data,suggested:(await visitorAreas(company)).filter((a)=>!known.has(a))});
      }
      permitAdmin(actor);
      const b=await jsonBody(req,60000);
      const members=await db.from("wp_members").select("*").eq("company_id",company);if(members.error)throw members.error;
      const signer=(role:"area_owner"|"safety",v:unknown)=>{
        const key=text(v??"",role==="safety"?"จป.":"เจ้าของพื้นที่",150);
        if(!members.data?.some(m=>m.actor_key===key&&m.role===role))throw new AccessError("กำหนดสิทธิ์ผู้ลงนามก่อนผูกพื้นที่",400);
        return key;
      };
      const person=(key:string)=>({key,name:String(members.data?.find(m=>m.actor_key===key)?.display_name||"")});
      const different=(owner:string,safety:string)=>{
        if(samePerson(person(owner),person(safety)))throw new AccessError("เจ้าของพื้นที่กับ จป. ต้องเป็นคนละคน",400);
      };
      const failed=(e:{code?:string})=>{
        if(e.code==="23505")return new AccessError("พื้นที่ชื่อนี้มีอยู่แล้ว",409);
        if(e.code==="23514")return new AccessError("เจ้าของพื้นที่กับ จป. ต้องเป็นคนละคน",400);
        return e;
      };
      if(method==="PATCH") {
        const ids=idList(b,"พื้นที่"),patch:Record<string,unknown>={};
        if(typeof b.active==="boolean")patch.active=b.active;
        if(b.area_owner!==undefined)patch.area_owner=signer("area_owner",b.area_owner);
        if(b.safety!==undefined)patch.safety=signer("safety",b.safety);
        if(!Object.keys(patch).length)throw new AccessError("ข้อมูลพื้นที่ไม่ถูกต้อง",400);
        if(patch.area_owner||patch.safety){
          const now=await db.from("wp_locations").select("area_owner,safety").in("id",ids).eq("company_id",company);
          if(now.error)throw now.error;
          for(const x of now.data||[])different(String(patch.area_owner||x.area_owner),String(patch.safety||x.safety));
        }
        const r=await db.from("wp_locations").update(patch).in("id",ids).eq("company_id",company).select("*");
        if(r.error)throw failed(r.error);if(!r.data?.length)throw new AccessError("ไม่พบพื้นที่",404);return response({data:r.data});
      }
      const names=[...new Set((Array.isArray(b.names)?b.names:[b.name]).map((n)=>text(n??"","ชื่อพื้นที่",200)))];
      if(!names.length||names.length>100)throw new AccessError("เพิ่มพื้นที่ได้ครั้งละ 1–100 แห่ง",400);
      const area_owner=signer("area_owner",b.area_owner),safety=signer("safety",b.safety);
      different(area_owner,safety);
      const department=text(b.department||"","แผนก",200,false);
      const r=await db.from("wp_locations").insert(names.map((name)=>({company_id:company,name,department,area_owner,safety}))).select("*");
      if(r.error)throw failed(r.error);
      return response({data:r.data},201);
    }
    if (resource === "contractors") {
      permitAdmin(actor);
      if (method === "GET") {
        const { data, error } = await db
          .from("wp_contractors")
          .select("*")
          .eq("company_id", company)
          .order("created_at", { ascending: false });
        if (error) throw error;
        return response({ data: (data || []).map(safeContractor) });
      }
      const b = await jsonBody(req, 6000);
      if (method === "PATCH") {
        if (!uuid.test(String(b.id))) throw new AccessError("ข้อมูลบัญชีไม่ถูกต้อง", 400);
        const patch: Record<string, unknown> = {};
        const password = b.reset === true ? newPassword() : "";
        if (typeof b.active === "boolean") patch.active = b.active;
        if (b.days !== undefined) {
          if (!Number.isInteger(b.days) || Number(b.days) < 1 || Number(b.days) > 366) throw new AccessError("จำนวนวันไม่ถูกต้อง", 400);
          patch.expires_at = new Date(Date.now() + Number(b.days) * DAY).toISOString();
          patch.active = true;
        }
        // A new password signs the old sessions out: every session carries a mark of the password it was issued for.
        if (password) patch.password_hash = await bcrypt.hash(password, 12);
        if (!Object.keys(patch).length) throw new AccessError("ข้อมูลบัญชีไม่ถูกต้อง", 400);
        const { data, error } = await db
          .from("wp_contractors")
          .update(patch)
          .eq("id", b.id)
          .eq("company_id", company)
          .select("*")
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new AccessError("ไม่พบบัญชี", 404);
        return response({ data: safeContractor(data), ...(password ? { password } : {}) });
      }
      const requesterType = b.requester_type ?? "contractor";
      if (!["employee", "contractor"].includes(String(requesterType)))
        throw new AccessError("ประเภทผู้ขออนุญาตไม่ถูกต้อง", 400);
      const department = requesterType === "employee" ? text(b.department, "แผนก", 200) : "";
      const contractorName = requesterType === "contractor" ? text(b.contractor_name, "บริษัทผู้รับเหมา", 200) : "";
      // Without a user name and password the system makes both; the password is returned once and never stored readable.
      const generated = b.username === undefined && b.password === undefined ? newPassword() : "";
      const username = generated ? await nextUsername(company) : text(b.username, "ชื่อผู้ใช้", 60).toLowerCase();
      if (!/^[a-z0-9][a-z0-9._-]{2,59}$/.test(username))
        throw new AccessError(
          "ชื่อผู้ใช้ใช้ a-z, 0-9, จุด ขีด หรือ _ ความยาว 3–60 ตัว",
          400,
        );
      const password = generated || text(b.password, "รหัสผ่าน", 72);
      if (password.length < 12 || Buffer.byteLength(password) > 72)
        throw new AccessError(
          "รหัสผ่านต้องยาวอย่างน้อย 12 ตัว และไม่เกิน 72 ไบต์",
          400,
        );
      const start = Date.parse(String(b.starts_at)),
        end = Date.parse(String(b.expires_at));
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        end <= start ||
        end <= Date.now()
      )
        throw new AccessError("ช่วงเวลาใช้งานไม่ถูกต้อง", 400);
      const { data, error } = await db
        .from("wp_contractors")
        .insert({
          company_id: company,
          username,
          password_hash: await bcrypt.hash(password, 12),
          display_name: text(b.display_name, "ชื่อผู้ใช้จริง", 150),
          requester_type: requesterType,
          department,
          contractor_name: contractorName,
          starts_at: new Date(start).toISOString(),
          expires_at: new Date(end).toISOString(),
        })
        .select("*")
        .single();
      if (error) {
        if (error.code === "23505")
          throw new AccessError(generated ? "มีผู้สร้างบัญชีพร้อมกัน กดสร้างอีกครั้ง" : "ชื่อผู้ใช้นี้ถูกใช้แล้ว", 409);
        throw error;
      }
      return response({ data: safeContractor(data), ...(generated ? { password } : {}) }, 201);
    }
    if (resource === "templates") {
      if (method === "GET") {
        const { data, error } = await db
          .from("wp_templates")
          .select("*")
          .eq("company_id", company)
          .order("code")
          .order("version", { ascending: false });
        if (error) throw error;
        return response({
          data: actor.admin || actor.manager ? data : (data || []).filter((t) => t.active),
        });
      }
      permitAdmin(actor);
      const b = await jsonBody(req, 120000);
      if (b.action === "import" || b.action === "import_v2") {
        if (company !== "amt")
          throw new AccessError(
            "ต้นฉบับ AMITA นำเข้าได้ในบริษัท AMT จากนั้นคัดลอกไปปรับใช้กับบริษัทอื่น",
            400,
          );
        // Independent inserts make retries safe when imports were partially completed.
        for (const seed of b.action === "import_v2" ? AMT_V2_SEEDS : PERMIT_SEEDS) {
          const r = await db.from("wp_templates").insert(seed);
          if (r.error && r.error.code !== "23505") throw r.error;
        }
        return response({ ok: true });
      }
      if (method === "PATCH") {
        if (
          !uuid.test(String(b.id)) ||
          typeof b.active !== "boolean" ||
          b.confirm !== true
        )
          throw new AccessError("ยืนยันการตรวจทานแม่แบบก่อนเปลี่ยนสถานะ", 400);
        const existing=await db.from("wp_templates").select("id").eq("id",b.id).eq("company_id",company).maybeSingle();
        if(existing.error)throw existing.error;if(!existing.data)throw new AccessError("ไม่พบแม่แบบ",404);
        const { data, error } = await db.rpc("wp_set_template_active",{p_company:company,p_id:b.id,p_active:b.active,p_reviewer:actor.key});
        if (error) throw error;
        if (!data) throw new AccessError("ไม่พบแม่แบบ", 404);
        return response({ data });
      }
      const code = text(b.code, "รหัสเอกสาร", 60);
      const config = validateTemplate(b.config);
      if(config.layoutVersion) {
        const packageTemplate=AMT_V2_SEEDS.find(t=>t.code===code&&t.source_code===b.source_code&&t.revision===b.revision&&t.config.sourceSha256===config.sourceSha256);
        if(company!=="amt"||!packageTemplate)throw new AccessError("ผังพิมพ์ไม่ตรงเลขแบบฟอร์มหรือ Revision",400);
      }
      const latest = await db
        .from("wp_templates")
        .select("version")
        .eq("company_id", company)
        .eq("code", code)
        .order("version", { ascending: false })
        .limit(1);
      if (latest.error) throw latest.error;
      const { data, error } = await db
        .from("wp_templates")
        .insert({
          company_id: company,
          code,
          name: text(b.name, "ชื่อแบบฟอร์ม", 200),
          revision: text(b.revision, "Revision", 60),
          version: (latest.data?.[0]?.version || 0) + 1,
          config,
          review_note: text(b.review_note || "", "ข้อสังเกต", 3000, false),
          source_code:
            company === "amt" &&
            PERMIT_SEEDS.some((t) => t.source_code === b.source_code)
              ? b.source_code
              : null,
          active: false,
        })
        .select("*")
        .single();
      if (error) {
        if (error.code === "23505")
          throw new AccessError(
            "มีผู้บันทึกเวอร์ชันใหม่พร้อมกัน กรุณาลองใหม่",
            409,
          );
        throw error;
      }
      return response({ data }, 201);
    }
    if (resource === "sources" && method === "GET") {
      if (
        company !== "amt" ||
        !PERMIT_SEEDS.some((t) => t.source_code === parts[1])
      )
        throw new AccessError("ไม่พบต้นฉบับ", 404);
      const bytes = await readFile(
        path.join(process.cwd(), "data", "permit-templates", `${parts[1]}.pdf`),
      );
      return new NextResponse(bytes, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="AHS-${parts[1]}.pdf"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    if (resource !== "permits") throw new AccessError("ไม่พบรายการ", 404);
    const id = parts[1];
    if (!id && method === "GET") {
      const q = req.nextUrl.searchParams, limit = 30;
      const page = Number(q.get("page") || 1), query = (q.get("q") || "").trim(), status = q.get("status") || "all", sort = q.get("sort") || "no", dir = q.get("dir") || "desc";
      if (!Number.isInteger(page) || page < 1 || page > 100000 || query.length > 200 || !["all", ...PERMIT_CODES].includes(status) || !["no", "title", "area", "kind", "date", "status"].includes(sort) || !["asc", "desc"].includes(dir))
        throw new AccessError("เงื่อนไขค้นหาไม่ถูกต้อง", 400);
      const r = await db.rpc("wp_permit_list", { p_company: company, p_actor: actor.key, p_own: actor.contractor, p_query: query, p_status: status, p_sort: sort, p_desc: dir === "desc", p_offset: (page - 1) * limit, p_limit: limit });
      if (r.error) throw r.error;
      return response({ ...r.data, page, pageSize: limit });
    }
    if (id && !uuid.test(id))
      throw new AccessError("รหัสเอกสารไม่ถูกต้อง", 400);
    let existing: Permit | null = null;
    if (id) {
      const r = await db
        .from("wp_permits")
        .select("*")
        .eq("id", id)
        .eq("company_id", company)
        .maybeSingle();
      if (r.error) throw r.error;
      if (!r.data) throw new AccessError("ไม่พบใบอนุญาต", 404);
      existing = r.data as Permit;
      canReadPermit(actor, existing);
    }
    if (existing && method === "GET" && parts[2] === "pdf") {
      const { renderPermitPdf, supportsOriginalPdf } = await import("@/lib/permit/pdf");
      if (!supportsOriginalPdf(existing)) throw new AccessError("แม่แบบหรือ Revision นี้ยังไม่มีผังพิมพ์ตรงต้นฉบับ กรุณาใช้พิมพ์สรุปข้อมูล", 400);
      const bytes = await renderPermitPdf(existing);
      return new NextResponse(Buffer.from(bytes), { headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="Work-Permit-${existing.id}-v${existing.version}.pdf"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      }});
    }
    if (existing && method === "GET") return response({ data: existing });
    const b = await jsonBody(req);
    if ((method === "POST" && !id) || (method === "PUT" && existing)) {
      if (
        existing &&
        (existing.created_by !== actor.key ||
          existing.status !== "draft" ||
          existing.version !== b.version)
      )
        throw new AccessError(
          "แก้ไขได้เฉพาะร่างของตนเอง กรุณาโหลดข้อมูลล่าสุด",
          409,
        );
      const t = await db
        .from("wp_templates")
        .select("*")
        .eq("company_id", company)
        .eq("active", true);
      if (t.error) throw t.error;
      let source: Permit | undefined;
      const sourceId = (b.data as PermitData | undefined)?.sourcePermitId;
      if (sourceId) {
        if (!uuid.test(String(sourceId))) throw new AccessError("ไม่พบใบอนุญาตต้นทาง", 400);
        const found = await db.from("wp_permits").select("*").eq("id", sourceId).eq("company_id", company).maybeSingle();
        if (found.error) throw found.error;
        if (!found.data) throw new AccessError("ไม่พบใบอนุญาตต้นทาง", 400);
        canReadPermit(actor, found.data);
        source = found.data as Permit;
      }
      const data = validateData(withStoredFiles(b.data, source?.data, existing?.data), t.data as PermitTemplate[], { draft: true });
      if(data.locationId) {
        const loc=await db.from("wp_locations").select("*").eq("id",data.locationId).eq("company_id",company).eq("active",true).maybeSingle();
        if(loc.error)throw loc.error;if(!loc.data)throw new AccessError("พื้นที่มาตรฐานเลิกใช้หรือไม่อยู่ในบริษัทนี้",400);
        data.location=loc.data.name;
        data.approvers.area_owner=loc.data.area_owner;data.approvers.safety=loc.data.safety;
      }
      fixCompany(actor, data);
      const archivedDocument = existing ? templateReplacementSnapshot(existing.data, data) : undefined;
      const editEvent = event(actor, existing ? "edit" : "create", archivedDocument
        ? "เปลี่ยนแม่แบบในร่าง เก็บคำตอบและเอกสารฉบับก่อนเปลี่ยนไว้ในประวัติ กรุณาประเมินรายการใหม่ก่อนส่งคำขอ"
        : "");
      data.events = [
        ...(existing?.data.events || []),
        { ...editEvent, ...(archivedDocument ? { document: archivedDocument } : {}) },
      ];
      data.signatures = existing?.data.signatures || [];
      if (existing) {
        const r = await db
          .from("wp_permits")
          .update({
            data,
            version: existing.version + 1,
            updated_at: new Date().toISOString(),
          })
          .eq("id", id)
          .eq("company_id", company)
          .eq("version", existing.version)
          .select("*")
          .maybeSingle();
        if (r.error) throw r.error;
        if (!r.data)
          throw new AccessError(
            "ข้อมูลเปลี่ยนระหว่างบันทึก กรุณาโหลดใหม่",
            409,
          );
        return response({ data: withoutFiles(r.data as Permit) });
      }
      const r = await db
        .from("wp_permits")
        .insert({
          id: randomUUID(),
          company_id: company,
          created_by: actor.key,
          status: "draft",
          version: 1,
          data,
        })
        .select("*")
        .single();
      if (r.error) throw r.error;
      return response({ data: withoutFiles(r.data as Permit) }, 201);
    }
    if (existing && method === "POST") {
      if (existing.version !== b.version)
        throw new AccessError(
          "มีผู้ดำเนินการกับเอกสารนี้แล้ว กรุณาโหลดใหม่",
          409,
        );
      if (b.action === "submit") {
        assertReady(existing.data);
        const active=await db.from("wp_templates").select("id").eq("company_id",company).eq("active",true);
        if(active.error)throw active.error;
        if(existing.data.forms.some(f=>!active.data?.some(t=>t.id===f.template.id)))throw new AccessError("แม่แบบในร่างเลิกใช้แล้ว กรุณาแก้ไขร่างและเลือกแม่แบบที่เปิดใช้อยู่",400);
        const members = await db
          .from("wp_members")
          .select("*")
          .eq("company_id", company);
        if (members.error) throw members.error;
        const [conflict] = approverIssues(existing.data, actor, (key) => String(members.data?.find((m) => m.actor_key === key)?.display_name || ""));
        if (conflict) throw new AccessError(conflict.label, 400);
        for (const role of requiredRoles(existing.data)) {
          const key = existing.data.approvers[role];
          if (
            !members.data?.some((m) => m.actor_key === key && m.role === role)
          )
            throw new AccessError(
              "ผู้อนุมัติไม่มีบทบาทที่กำหนด กรุณาแก้ไขร่าง",
              400,
            );
          const [table, actorId] = (key || "").split(":");
          if (
            !["company_users", "tools_users", "admin_accounts"].includes(table)
          )
            throw new AccessError("ผู้อนุมัติไม่ถูกต้อง", 400);
          const r = await db
            .from(table)
            .select("*")
            .eq("id", actorId)
            .eq("is_active", true)
            .maybeSingle();
          if (r.error) throw r.error;
          if (
            !r.data ||
            (table !== "admin_accounts" && r.data.company_id !== company)
          )
            throw new AccessError("ผู้อนุมัติถูกระงับหรือเปลี่ยนบริษัท", 400);
        }
      }
      const next = transition(existing, actor, String(b.action), b);
      const r = await db
        .from("wp_permits")
        .update({
          status: next.status,
          version: next.version,
          data: next.data,
          updated_at: next.updated_at,
        })
        .eq("id", id)
        .eq("company_id", company)
        .eq("version", existing.version)
        .select("*")
        .maybeSingle();
      if (r.error) throw r.error;
      if (!r.data)
        throw new AccessError("ข้อมูลเปลี่ยนระหว่างลงนาม กรุณาโหลดใหม่", 409);
      return response({ data: r.data });
    }
    throw new AccessError("ไม่รองรับคำขอนี้", 405);
  } catch (e) {
    return apiError(e);
  }
}
export {
  handle as GET,
  handle as POST,
  handle as PUT,
  handle as PATCH,
  handle as DELETE,
};
