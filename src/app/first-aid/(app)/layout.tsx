'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, BarChart3, ChevronDown, ClipboardCheck, Image as ImageIcon, LayoutDashboard, List, LogOut, PlusCircle, Settings2 } from 'lucide-react';
import { useAuth, type LoginCompanyOption } from '@/components/AuthProvider';
import ModuleAccessDenied from '@/components/ModuleAccessDenied';
import { CompanySwitcher } from '@/components/CompanySwitcher';
import type { FaState } from '@/lib/first-aid/types';
import { FA_GREEN, FaContext, PAGE_BG, VIZ, btnPrimary, errMsg, getJson, inputClass, labelClass } from '../_components/fa';

const NAV = [
  { href: '/first-aid', label: 'รายการยา', icon: List },
  { href: '/first-aid/dispense', label: 'จ่ายวันนี้', icon: PlusCircle },
  { href: '/first-aid/count', label: 'รับเข้า / ตรวจนับ', icon: ClipboardCheck },
  { href: '/first-aid/report', label: 'รายงาน', icon: BarChart3 },
  { href: '/first-aid/images', label: 'รูปยา', icon: ImageIcon },
  { href: '/first-aid/settings', label: 'ตั้งค่า', icon: Settings2 },
];
/** Admins only, and first: every company on one page. */
const OVERVIEW = { href: '/first-aid/overview', label: 'ภาพรวมทุกบริษัท', icon: LayoutDashboard };
const HOME_KEY = 'fa.overviewShown';
const COMPANY_KEY = 'fa.company'; const SCOPE_KEY = 'fa.scope';
type CompanyOption = { company_id: string; company_name: string };

export default function FirstAidLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const isAdmin = user?.role === 'admin';
  const nav = useMemo(() => (isAdmin ? [OVERVIEW, ...NAV] : NAV), [isAdmin]);
  const router = useRouter();
  // An admin opening First Aid lands on the overview once per browser tab; after that "รายการยา" opens the list as usual.
  useEffect(() => {
    if (isAdmin && pathname === OVERVIEW.href) { try { window.sessionStorage.setItem(HOME_KEY, '1'); } catch { /* private mode */ } return; }
    if (!isAdmin || pathname !== '/first-aid' || new URLSearchParams(window.location.search).get('company_id')) return;
    try { if (window.sessionStorage.getItem(HOME_KEY)) return; window.sessionStorage.setItem(HOME_KEY, '1'); } catch { return; }
    router.replace(OVERVIEW.href);
  }, [isAdmin, pathname, router]);
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [company, setCompanyState] = useState(() => (typeof window !== 'undefined' && window.localStorage.getItem(COMPANY_KEY)) || '');
  const [scope, setScopeState] = useState(() => (typeof window !== 'undefined' && window.localStorage.getItem(SCOPE_KEY)) || 'all');
  const [menuOpen, setMenuOpen] = useState(false);
  const [state, setState] = useState<FaState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    if (!isAdmin) { Promise.resolve().then(() => { setCompanyState(user.companyId); setCompanies([{ company_id: user.companyId, company_name: user.companyName }]); }); return; }
    getJson<CompanyOption[] | { data: CompanyOption[] }>('/api/companies').then(r => {
      const rows = (Array.isArray(r) ? r : r.data || []).filter(c => c.company_id && !['all', 'admin', 'default'].includes(c.company_id));
      setCompanies(rows);
      const requested = new URLSearchParams(window.location.search).get('company_id');
      setCompanyState(prev => rows.find(c => c.company_id === (requested || prev))?.company_id || prev || rows[0]?.company_id || '');
    }).catch(() => setCompanies([]));
  }, [user, isAdmin]);

  const setCompany = useCallback((id: string) => { setCompanyState(id); setScopeState('all'); window.localStorage.setItem(COMPANY_KEY, id); window.localStorage.setItem(SCOPE_KEY, 'all'); }, []);
  const setScope = useCallback((id: string) => { setScopeState(id); window.localStorage.setItem(SCOPE_KEY, id); }, []);
  // A slower answer for the company shown before must never replace the data of the company shown now
  // (opening ?company_id=… while another company is remembered starts two loads).
  const currentCompany = useRef(company);
  useEffect(() => { currentCompany.current = company; }, [company]);
  const refresh = useCallback(async () => {
    if (!company) return;
    const current = () => currentCompany.current === company;
    try { setError(''); const next = await getJson<FaState>(`/api/first-aid/state?company_id=${encodeURIComponent(company)}`); if (current()) setState(next); }
    catch (e) { if (current()) setError(errMsg(e, 'โหลดข้อมูลไม่สำเร็จ')); }
    finally { if (current()) setLoading(false); }
  }, [company]);
  useEffect(() => { if (user && company) { setLoading(true); setState(null); void refresh(); } }, [user, company, refresh]);
  // Scope must point at a visible location of this company
  useEffect(() => { if (state && scope !== 'all' && !state.locations.some(l => l.id === scope && !l.isRegister)) setScope('all'); }, [state, scope, setScope]);

  const companyName = useMemo(() => companies.find(c => c.company_id === company)?.company_name || company.toUpperCase(), [companies, company]);
  // Back button: the arrow is always there; "EA SHE Tools" is spelled out next to it whenever the top bar really has room
  // (it depends on the company picker, the point picker and the screen, so it is measured rather than guessed).
  const topRow = useRef<HTMLDivElement>(null);
  const [backLabel, setBackLabel] = useState(false);
  const pointCount = state?.locations.filter(l => !l.isRegister).length || 0;
  useEffect(() => {
    const row = topRow.current; if (!row) return;
    const LABEL = 104; // width of the label and its gap
    const fit = () => {
      const kids = (Array.from(row.children) as HTMLElement[]).filter(k => k.offsetWidth > 0);
      const style = getComputedStyle(row);
      const spare = row.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - kids.reduce((sum, k) => sum + k.scrollWidth, 0) - (parseFloat(style.columnGap) || 0) * Math.max(0, kids.length - 1);
      setBackLabel(shown => (shown ? spare >= 0 : spare >= LABEL + 8)); // margin so it does not flip back and forth
    };
    fit();
    const watch = new ResizeObserver(fit); watch.observe(row); Array.from(row.children).forEach(k => watch.observe(k));
    return () => watch.disconnect();
  }, [user, isAdmin, companyName, pointCount, pathname]);
  const ctx = useMemo(() => ({ state, loading, error, refresh, company, setCompany, companies, isAdmin, scope, setScope }), [state, loading, error, refresh, company, setCompany, companies, isAdmin, scope, setScope]);

  if (!user) return <FirstAidLogin />;
  if (user.role !== 'admin' && (user.ppeRole === 'requester' || (user.allowedModules?.length && !user.allowedModules.includes('first-aid')))) return <ModuleAccessDenied moduleName="First Aid & Medicine Control" />;
  const visibleLocations = state?.locations.filter(l => !l.isRegister) || [];
  const isPrint = pathname.startsWith('/first-aid/settings/poster');
  // The overview is about every company: no point picker, and the company picker opens that company instead of filtering.
  const onOverview = pathname.startsWith(OVERVIEW.href); const onReport = pathname.startsWith('/first-aid/report');
  const pickPoint = visibleLocations.length > 1 && !onOverview;

  return (
    <FaContext.Provider value={ctx}>
      <div className="fa-root min-h-screen" style={{ background: PAGE_BG, color: VIZ.text }}>
        {/* On paper: no app chrome, white page, the page's own margins. */}
        <style>{'@media print { @page { margin: 10mm; } .fa-root { background: #fff !important; } .fa-root > main { max-width: none !important; padding: 0 !important; } }'}</style>
        <header className="bg-white border-b border-gray-200 sticky top-0 z-30 print:hidden">
          <div ref={topRow} className="max-w-[1360px] mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <Link href="/" title="กลับ EA SHE Tools" aria-label="กลับ EA SHE Tools" className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-gray-300 bg-white px-2.5 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50">
                <ArrowLeft size={16} aria-hidden="true" />{backLabel && <span className={onReport && pickPoint ? 'max-sm:hidden' : ''}>EA SHE Tools</span>}
              </Link>
              <Link href="/first-aid" className="flex items-center gap-2.5">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-white text-xl font-bold" style={{ background: FA_GREEN }} aria-hidden="true">+</span>
                <span className="hidden sm:block leading-tight"><span className="block whitespace-nowrap font-semibold text-sm" style={{ color: FA_GREEN }}>First Aid</span><span className="block max-w-[120px] truncate text-xs text-gray-500">{onOverview ? 'ทุกบริษัท' : companyName}</span></span>
              </Link>
            </div>
            <nav className="hidden xl:flex items-center gap-1" aria-label="เมนูหลัก">
              {nav.map(({ href, label, icon: Icon }) => {
                const active = href === '/first-aid' ? pathname === href : pathname.startsWith(href);
                return <Link key={href} href={href} aria-current={active ? 'page' : undefined} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition ${active ? 'text-white' : 'text-gray-600 hover:bg-gray-100'}`} style={active ? { background: FA_GREEN } : undefined}><Icon size={15} />{label}</Link>;
              })}
            </nav>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              {/* On a phone the bar has no room for it on every page, but the report is always about the point chosen here. */}
              {pickPoint && (
                <label className={`min-w-[104px] items-center ${onReport ? 'flex' : 'hidden sm:flex'}`}>
                  <select aria-label="เลือกจุดปฐมพยาบาล" title="เลือกจุดปฐมพยาบาล" value={scope} onChange={e => setScope(e.target.value)} className="w-full min-w-0 max-w-[180px] rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900">
                    <option value="all">ทุกจุด ({visibleLocations.length})</option>
                    {visibleLocations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </label>
              )}
              {!isAdmin && <CompanySwitcher />}
              {isAdmin && (
                <div className="relative">
                  <button type="button" onClick={() => setMenuOpen(o => !o)} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"><span className="max-w-[120px] truncate">{onOverview ? 'เปิดบริษัท' : companyName}</span><ChevronDown size={14} /></button>
                  {menuOpen && (<>
                    <button type="button" aria-label="ปิด" className="fixed inset-0 z-10 cursor-default" onClick={() => setMenuOpen(false)} />
                    <ul className="absolute right-0 mt-1 z-20 w-64 max-h-80 overflow-y-auto rounded-xl border border-gray-100 bg-white shadow-lg py-1">
                      {companies.map(c => <li key={c.company_id}><button type="button" onClick={() => { setCompany(c.company_id); setMenuOpen(false); if (onOverview) router.push('/first-aid'); }} className={`w-full text-left px-4 py-2 text-sm hover:bg-gray-50 ${c.company_id === company && !onOverview ? 'font-semibold' : 'text-gray-700'}`} style={c.company_id === company ? { color: FA_GREEN } : undefined}>{c.company_name}<span className="ml-2 text-xs text-gray-500">{c.company_id.toUpperCase()}</span></button></li>)}
                    </ul>
                  </>)}
                </div>
              )}
              <button type="button" onClick={() => void logout()} className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs bg-white hover:bg-gray-50"><LogOut size={14} /><span className="hidden sm:inline">ออกจากระบบ</span></button>
            </div>
          </div>
          <nav className="xl:hidden flex gap-1 px-2 pb-2 overflow-x-auto" aria-label="เมนูหลัก">
            {nav.map(({ href, label, icon: Icon }) => {
              const active = href === '/first-aid' ? pathname === href : pathname.startsWith(href);
              return <Link key={href} href={href} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm whitespace-nowrap ${active ? 'text-white font-medium' : 'text-gray-600'}`} style={active ? { background: FA_GREEN } : undefined}><Icon size={14} />{label}</Link>;
            })}
          </nav>
        </header>
        <main className={isPrint ? '' : 'max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-6'}>
          {error && !state && <div className="rounded-xl border px-4 py-3 text-sm mb-4" style={{ borderColor: `${VIZ.accent}66`, background: `${VIZ.accent}14`, color: VIZ.accent }}>{error} <button type="button" className="underline ml-2" onClick={() => void refresh()}>ลองใหม่</button></div>}
          {!company && isAdmin && <p className="text-sm text-gray-500">กรุณาเลือกบริษัทที่มุมขวาบน</p>}
          {children}
        </main>
        {!isPrint && <footer className="max-w-7xl mx-auto px-3 sm:px-6 pb-8 print:hidden"><Link href="/" className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50"><ArrowLeft size={16} aria-hidden="true" />กลับ EA SHE Tools</Link></footer>}
      </div>
    </FaContext.Provider>
  );
}

function FirstAidLogin() {
  const { login, isLoading } = useAuth();
  const [username, setUsername] = useState(''); const [password, setPassword] = useState('');
  const [error, setError] = useState(''); const [companies, setCompanies] = useState<LoginCompanyOption[] | null>(null);
  async function signIn(companyId?: string) {
    if (isLoading) return; setError('');
    const result = await login(username, password, companyId);
    if (result.success) { setPassword(''); return; }
    if (result.needCompanySelection && result.companies) setCompanies(result.companies);
    else setError(result.error || 'เข้าสู่ระบบไม่สำเร็จ กรุณาลองอีกครั้ง');
  }
  function submit(e: FormEvent) { e.preventDefault(); if (!username.trim() || !password) { setError('กรุณากรอกชื่อผู้ใช้และรหัสผ่าน'); return; } void signIn(); }
  return (
    <main className="min-h-screen flex items-center justify-center px-4" style={{ background: PAGE_BG }}>
      <div className="w-full max-w-md rounded-2xl border border-gray-100 bg-white p-8 shadow-sm">
        <Link href="/" className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50"><ArrowLeft size={16} aria-hidden="true" />กลับ EA SHE Tools</Link>
        <div className="mt-6 mb-6 flex items-center gap-3"><span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl text-white text-3xl font-bold" style={{ background: FA_GREEN }} aria-hidden="true">+</span><div><h1 className="text-xl font-semibold" style={{ color: FA_GREEN }}>First Aid & Medicine Control</h1><p className="text-sm text-gray-500">เข้าสู่ระบบด้วยบัญชี EA SHE Tools</p></div></div>
        {companies ? (
          <div className="space-y-2">
            <p className="text-sm text-gray-600">เลือกบริษัทที่ต้องการเข้าใช้งาน</p>
            {companies.map(c => <button key={c.companyId} type="button" disabled={isLoading} onClick={() => void signIn(c.companyId)} className="w-full text-left rounded-lg border border-gray-200 px-4 py-3 hover:bg-gray-50 disabled:opacity-50">{c.companyName}</button>)}
            <button type="button" className="text-sm text-gray-500 mt-2" onClick={() => { setCompanies(null); setError(''); }}>กลับไปแก้ไขบัญชี</button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4" aria-busy={isLoading}>
            <div><label className={labelClass} htmlFor="fu">ชื่อผู้ใช้</label><input id="fu" className={inputClass} value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" required /></div>
            <div><label className={labelClass} htmlFor="fp">รหัสผ่าน</label><input id="fp" type="password" className={inputClass} value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required /></div>
            <button type="submit" disabled={isLoading} className={`${btnPrimary} w-full`} style={{ background: FA_GREEN }}>{isLoading ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบ'}</button>
          </form>
        )}
        {error && <p role="alert" className="mt-4 rounded-lg px-3 py-2 text-sm" style={{ background: `${VIZ.accent}14`, color: VIZ.accent }}>{error}</p>}
        <p className="mt-6 text-xs text-gray-500">ผู้ที่หยิบของจากตู้เองสแกน QR หน้าตู้ได้โดยไม่ต้องเข้าสู่ระบบ</p>
      </div>
    </main>
  );
}
