'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ArrowLeft, BarChart3, BookOpen, Eye, EyeOff, LogOut, Settings2, UserX } from 'lucide-react';
import { useAuth, type LoginCompanyOption } from '@/components/AuthProvider';
import ModuleAccessDenied from '@/components/ModuleAccessDenied';
import { canAccessModule, type AuthUser } from '@/lib/companies';
import { VIZ, cardClass, inputClass, labelClass } from '../_components/ui';

/** A shared company login (username = company id) is not a person; the API refuses it too. */
const isShared = (user: AuthUser) => user.role !== 'admin' && user.username.trim().toLowerCase() === user.companyId.trim().toLowerCase();

export default function LearnLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  if (!user) return <LearnLogin />;
  if (!canAccessModule(user, 'learn') || user.ppeRole === 'requester') return <ModuleAccessDenied moduleName="E-Learning" />;
  const shared = isShared(user);
  const nav = [
    { href: '/learn', label: 'หลักสูตรของฉัน', icon: BookOpen, active: pathname === '/learn' || pathname.startsWith('/learn/c/') },
    ...(shared ? [] : [
      { href: '/learn/manage', label: 'จัดการหลักสูตร', icon: Settings2, active: pathname.startsWith('/learn/manage') && !pathname.startsWith('/learn/manage/results') },
      { href: '/learn/manage/results', label: 'ผลการเรียน', icon: BarChart3, active: pathname.startsWith('/learn/manage/results') },
    ]),
  ];
  return (
    <div className="min-h-screen" style={{ background: '#F5F6F8', color: VIZ.text }}>
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <Link href="/learn" className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/ea-logo.svg" alt="EA" width={40} height={32} />
            <span><span className="block font-semibold" style={{ color: VIZ.primary }}>E-Learning</span><span className="hidden sm:block text-xs text-gray-500">หลักสูตรออนไลน์ของ EA SHE</span></span>
          </Link>
          <nav className="hidden md:flex items-center gap-1">
            {nav.map(({ href, label, icon: Icon, active }) => (
              <Link key={href} href={href} aria-current={active ? 'page' : undefined} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${active ? 'bg-[#4E79A7]/10 text-[#4E79A7]' : 'text-gray-600 hover:bg-gray-100'}`}><Icon size={16} />{label}</Link>
            ))}
          </nav>
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden sm:block text-right"><span className="block font-medium">{user.nickname || user.displayName}</span><span className="block text-xs text-gray-500">{user.role === 'admin' ? 'ผู้ดูแลระบบ' : user.companyName}</span></span>
            <button type="button" onClick={() => void logout()} className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs bg-white"><LogOut size={14} />ออกจากระบบ</button>
          </div>
        </div>
        {nav.length > 1 && (
          <nav className="md:hidden flex gap-1 px-4 pb-2 overflow-x-auto">
            {nav.map(({ href, label, active }) => <Link key={href} href={href} className={`rounded-lg px-3 py-1.5 text-sm whitespace-nowrap ${active ? 'bg-[#4E79A7]/10 text-[#4E79A7]' : 'text-gray-600'}`}>{label}</Link>)}
          </nav>
        )}
      </header>
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
        {shared ? (
          <div className={`${cardClass} max-w-xl mx-auto text-center`}>
            <UserX size={36} className="mx-auto mb-3" style={{ color: VIZ.secondary }} />
            <h1 className="text-lg font-semibold mb-2">บัญชีกลางของบริษัทใช้เรียนไม่ได้</h1>
            <p className="text-sm text-gray-600">ระบบต้องรู้ว่าใครเป็นผู้เรียน ผลการเรียนจึงบันทึกเป็นรายบุคคล กรุณาเข้าสู่ระบบด้วยบัญชีส่วนตัว หากยังไม่มี ให้ขอจากผู้ดูแลระบบ</p>
          </div>
        ) : children}
      </main>
      <footer className="max-w-6xl mx-auto px-6 pb-8 text-xs text-gray-400"><Link href="/" className="inline-flex items-center gap-1 hover:text-gray-600"><ArrowLeft size={12} />กลับ EA SHE Tools</Link></footer>
    </div>
  );
}

function LearnLogin() {
  const { login, isLoading } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [companies, setCompanies] = useState<LoginCompanyOption[] | null>(null);

  async function signIn(companyId?: string) {
    if (isLoading) return;
    setError('');
    const result = await login(username, password, companyId);
    if (result.success) { setPassword(''); return; }
    if (result.needCompanySelection && result.companies) setCompanies(result.companies);
    else setError(result.error || 'เข้าสู่ระบบไม่สำเร็จ กรุณาลองอีกครั้ง');
  }
  function submit(e: FormEvent) { e.preventDefault(); if (!username.trim() || !password) { setError('กรุณากรอกชื่อผู้ใช้และรหัสผ่าน'); return; } void signIn(); }

  return (
    <div className="min-h-screen flex items-center justify-center px-4" style={{ background: '#F5F6F8' }}>
      <div className={`${cardClass} w-full max-w-md`}>
        <div className="flex items-center gap-3 mb-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/ea-logo.svg" alt="EA" width={44} height={36} />
          <div><h1 className="text-xl font-semibold" style={{ color: VIZ.primary }}>E-Learning</h1><p className="text-sm text-gray-500">เข้าสู่ระบบด้วยบัญชีส่วนตัวเดียวกับ EA SHE Tools</p></div>
        </div>
        {companies ? (
          <div>
            <p className="text-sm text-gray-600 mb-3">เลือกบริษัทที่ต้องการเข้าใช้งาน</p>
            {companies.map(c => <button key={c.companyId} type="button" disabled={isLoading} onClick={() => void signIn(c.companyId)} className="w-full text-left rounded-lg border border-gray-200 px-4 py-3 mb-2 hover:bg-gray-50">{c.companyName}</button>)}
            {error && <p role="alert" className="text-sm mt-2" style={{ color: VIZ.accent }}>{error}</p>}
            <button type="button" className="mt-3 text-sm text-gray-500" onClick={() => { setCompanies(null); setError(''); }}>กลับไปแก้ไขบัญชี</button>
          </div>
        ) : (
          <form onSubmit={submit} aria-busy={isLoading} className="space-y-4">
            <div><label className={labelClass} htmlFor="lu">ชื่อผู้ใช้</label><input id="lu" className={inputClass} value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" required /></div>
            <div><label className={labelClass} htmlFor="lp">รหัสผ่าน</label>
              <div className="relative"><input id="lp" type={visible ? 'text' : 'password'} className={`${inputClass} pr-20`} value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required />
                <button type="button" onClick={() => setVisible(v => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 text-xs text-gray-500">{visible ? <EyeOff size={14} /> : <Eye size={14} />}{visible ? 'ซ่อน' : 'แสดง'}</button></div></div>
            {error && <p role="alert" className="text-sm rounded-lg px-3 py-2" style={{ background: `${VIZ.accent}1A`, color: VIZ.accent }}>{error}</p>}
            <button type="submit" disabled={isLoading} className="w-full rounded-lg py-2.5 text-white font-medium disabled:opacity-60" style={{ background: VIZ.primary }}>{isLoading ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบ'}</button>
          </form>
        )}
      </div>
    </div>
  );
}
