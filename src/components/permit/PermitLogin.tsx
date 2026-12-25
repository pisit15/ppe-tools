"use client";
import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { errorText, permitApi } from "./api";
import { Choice, Icon, PATHS } from "./ui";

export default function PermitLogin({ company, notice }: { company: string; notice?: string }) {
  const auth = useAuth();
  const [mode, setMode] = useState("requester"), [username, setUsername] = useState(""), [password, setPassword] = useState("");
  const [companies, setCompanies] = useState<{ companyId: string; companyName: string }[]>([]), [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(notice || "");
  async function login(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      await permitApi("session", company, "DELETE");
      if (mode === "staff") {
        const r = await auth.login(username, password, chosen || undefined);
        if (r.needCompanySelection) { setCompanies(r.companies || []); return; }
        if (!r.success) throw new Error(r.error || "เข้าสู่ระบบไม่สำเร็จ");
      } else await permitApi("session", company, "POST", { username, password });
      window.location.reload();
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }
  return <div className="wp-app"><main className="wp-login">
    <Link href="/" className="wp-btn sm"><Icon d={PATHS.back} size={16} />หน้าเครื่องมือ SHE</Link>
    <form className="wp-card wp-box" onSubmit={login}>
      <div><h1>ใบอนุญาตทำงาน</h1><p className="wp-note">Work Permit</p></div>
      <Choice name="account" value={mode} onChange={v => { setMode(v); setCompanies([]); setChosen(""); setError(""); }} style={{ width: "100%" }} options={[{ value: "requester", label: "ผู้ขออนุญาตทำงาน" }, { value: "staff", label: "ผู้อนุมัติและ SHE" }]} />
      <p className="wp-note">{mode === "staff" ? "ใช้บัญชี EA SHE Tools เดียวกับหน้าเครื่องมืออื่น" : "ใช้บัญชีขอใบอนุญาตที่ผู้ดูแล SHE ส่งให้"}</p>
      <div className="wp-fld"><label className="wp-lab" htmlFor="login-user">ชื่อผู้ใช้</label><input className="wp-in" id="login-user" required autoComplete="username" autoCapitalize="none" value={username} onChange={e => setUsername(e.target.value)} /></div>
      <div className="wp-fld"><label className="wp-lab" htmlFor="login-pass">รหัสผ่าน</label><input className="wp-in" id="login-pass" type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></div>
      {companies.length > 0 && <div className="wp-fld"><label className="wp-lab" htmlFor="login-co">บริษัท</label><select className="wp-in" id="login-co" required value={chosen} onChange={e => setChosen(e.target.value)}><option value="">เลือกบริษัท</option>{companies.map(c => <option key={c.companyId} value={c.companyId}>{c.companyName}</option>)}</select></div>}
      {error && <p className="wp-err" role="alert">{error}</p>}
      <button className="wp-btn pri wide" disabled={busy}>{busy ? "กำลังเข้าสู่ระบบ" : "เข้าสู่ระบบ"}</button>
      <p className="wp-note">เข้าไม่ได้หรือยังไม่มีบัญชี ติดต่อ SHE ของบริษัท</p>
    </form>
  </main></div>;
}
