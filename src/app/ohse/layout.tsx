'use client';

export const dynamic = 'force-dynamic';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/components/AuthProvider';
import SHELoginPage from '@/components/SHELoginPage';
import { CompanyContext, getJson, type CompanyOption } from '@/app/inspect/_components/ui';

const STORAGE_KEY = 'ohse.company';
/** An admin starts in the company of the opened link (?c=), else the one used last. */
function firstCompany() {
  if (typeof window === 'undefined') return 'amt';
  const linked = new URLSearchParams(window.location.search).get('c');
  return (linked && /^[A-Za-z0-9_-]+$/.test(linked) ? linked : window.localStorage.getItem(STORAGE_KEY)) || 'amt';
}

export default function OhseLayout({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [loginDone, setLoginDone] = useState(false);
  const isAdmin = user?.role === 'admin';
  const [list, setList] = useState<CompanyOption[]>([]);
  const [picked, setPicked] = useState(firstCompany);
  const company = user && !isAdmin ? user.companyId : picked;

  useEffect(() => {
    if (!isAdmin) return;
    getJson<CompanyOption[] | { data: CompanyOption[] }>('/api/companies').then(r => setList(Array.isArray(r) ? r : r.data || [])).catch(() => setList([]));
  }, [isAdmin]);

  const setCompany = useCallback((id: string) => {
    window.localStorage.setItem(STORAGE_KEY, id);
    window.history.replaceState(null, '', '/ohse');
    setPicked(id);
  }, []);
  const companies = useMemo(() => (isAdmin ? list : user ? [{ company_id: user.companyId, company_name: user.companyName }] : []), [isAdmin, list, user]);
  const companyName = companies.find(c => c.company_id === company)?.company_name || company.toUpperCase();
  const ctx = useMemo(() => ({ company, companyName, companies, setCompany, isAdmin }), [company, companyName, companies, setCompany, isAdmin]);

  if (!user && !loginDone) return <SHELoginPage onLoginSuccess={() => setLoginDone(true)} title="SHE Data Center" subtitle="เข้าสู่ระบบเพื่อจัดการเอกสาร SHE" />;
  if (!user) return <div className="min-h-screen flex items-center justify-center"><span className="h-8 w-8 rounded-full border-2 border-gray-200 border-t-[#4E79A7] animate-spin" /></div>;
  return <CompanyContext.Provider value={ctx}>{children}</CompanyContext.Provider>;
}
