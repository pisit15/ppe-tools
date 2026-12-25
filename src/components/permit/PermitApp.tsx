"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import type { PermitActor, PermitLocation, PermitTemplate } from "@/lib/permit/types";
import { errorText, permitApi, PermitError, type DirectoryEntry } from "./api";
import PermitLogin from "./PermitLogin";
import PermitWorkspace from "./PermitWorkspace";

export type CompanyOption = { company_id: string; company_name: string };
export type PermitMeta = { actor: PermitActor; companies: CompanyOption[]; templates: PermitTemplate[]; directory: DirectoryEntry[]; locations: PermitLocation[]; suggested: string[] };
async function loadMeta(company: string): Promise<PermitMeta> {
  let { actor } = await permitApi<{ actor: PermitActor }>("session", company);
  const own = actor.admin ? company : actor.companyId;
  // Roles are given per company: ask again when the address named a company that is not theirs.
  if (own !== company) ({ actor } = await permitApi<{ actor: PermitActor }>("session", own));
  const [templates, directory, locations, companies] = await Promise.all([
    permitApi<{ data: PermitTemplate[] }>("templates", own),
    permitApi<{ data: DirectoryEntry[] }>("directory", own),
    permitApi<{ data: PermitLocation[]; suggested?: string[] }>("locations", own),
    actor.admin ? permitApi<{ data: CompanyOption[] }>("companies", own) : Promise.resolve({ data: [] as CompanyOption[] }),
  ]);
  return { actor, templates: templates.data, directory: directory.data, locations: locations.data, suggested: locations.suggested || [], companies: companies.data };
}

/** Signs in, loads what every screen needs for one company, then hands over to the workspace. */
export default function PermitApp() {
  const query = useSearchParams(), auth = useAuth();
  const [company, setCompany] = useState(query.get("company_id") || "amt");
  const [meta, setMeta] = useState<{ company: string; data: PermitMeta } | null>(null);
  const [state, setState] = useState<{ kind: "loading" | "signed-out" | "ready" | "failed"; text?: string }>({ kind: "loading" });

  const wanted = useRef(company);
  useEffect(() => { wanted.current = company; }, [company]);
  const refresh = useCallback(async () => {
    const data = await loadMeta(company);
    // The administrator may have switched company while this was loading.
    if (wanted.current === company) setMeta({ company: data.actor.admin ? company : data.actor.companyId, data });
  }, [company]);
  useEffect(() => {
    let live = true;
    loadMeta(company).then(data => {
      if (!live) return;
      setMeta({ company: data.actor.admin ? company : data.actor.companyId, data });
      setState({ kind: "ready" });
    }).catch(e => {
      if (!live) return;
      setState(e instanceof PermitError && e.status === 401 ? { kind: "signed-out" } : { kind: "failed", text: errorText(e) });
    });
    return () => { live = false; };
  }, [company]);
  async function logout() {
    await permitApi("session", company, "DELETE");
    if (!meta?.data.actor.contractor) await auth.logout();
    setMeta(null);
    setState({ kind: "signed-out" });
  }
  if (state.kind === "signed-out") return <PermitLogin company={company} />;
  if (state.kind === "failed") return <div className="wp-app"><main className="wp-login"><div className="wp-card wp-box"><p role="alert">{state.text}</p><button type="button" className="wp-btn pri" onClick={() => window.location.reload()}>ลองใหม่</button><button type="button" className="wp-btn" onClick={() => setState({ kind: "signed-out" })}>เข้าด้วยบัญชีอื่น</button></div></main></div>;
  if (!meta) return <div className="wp-app"><p className="wp-load" role="status">กำลังเปิด Work Permit</p></div>;
  return <PermitWorkspace key={`${meta.company}:${meta.data.actor.key}`} company={meta.company} meta={meta.data} onRefreshMeta={refresh} onLogout={logout}
    onCompany={id => { const url = new URL(window.location.href); url.search = `?company_id=${encodeURIComponent(id)}`; window.history.replaceState(null, "", url); setMeta(null); setState({ kind: "loading" }); setCompany(id); }} />;
}
