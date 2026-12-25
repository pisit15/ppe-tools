'use client';

import './chemical.css';
import { usePathname } from 'next/navigation';
import { Suspense, useState } from 'react';
import Sidebar from '@/components/Sidebar';
import { ExactAddress } from '@/components/ExactAddress';
import { useAuth } from '@/components/AuthProvider';
import ChemicalLoginPage from '@/components/ChemicalLoginPage';
import ModuleAccessDenied from '@/components/ModuleAccessDenied';
import { canAccessModule } from '@/lib/companies';

export default function ChemicalLayout({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const editing = pathname === '/chemical/new' || pathname.endsWith('/edit') || pathname.endsWith('/label') || pathname.endsWith('/poster') || pathname === '/chemical/poster-templates';
  const [loginDone, setLoginDone] = useState(false);

  if (!user && !loginDone) {
    return <ChemicalLoginPage onLoginSuccess={() => setLoginDone(true)} />;
  }
  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-purple-600" />
      </div>
    );
  }

  // Module-level access control (allowed_modules on the user account)
  if (!canAccessModule(user, 'chemical')) {
    return <ModuleAccessDenied moduleName="Chemical Management" />;
  }

  return (
    <div className="chemical-shell flex flex-col md:flex-row min-h-screen bg-gray-50">
      <Suspense fallback={null}><ExactAddress /></Suspense>
      {/* Sidebar อ่าน useSearchParams → ต้องครอบ Suspense ตามข้อกำหนด Next */}
      {!editing && <Suspense fallback={<aside className="w-full bg-purple-950 md:min-h-screen md:w-58" />}>
        <Sidebar mode="chemical" />
      </Suspense>}
      <main className="flex-1 min-w-0">
        {/* The register fills the width by itself: its search bar, table header and detail panel stick to the edges. */}
        <div className={pathname === '/chemical' ? undefined : 'p-3 md:p-6'}>
          <Suspense fallback={<div className="text-sm text-gray-500">กำลังโหลด…</div>}>{children}</Suspense>
        </div>
      </main>
    </div>
  );
}
