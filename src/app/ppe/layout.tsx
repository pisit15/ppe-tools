'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import PPEMenu from '@/components/PPEMenu';
import PPEPageTabs from '@/components/ppe/PPEPageTabs';
import { useAuth } from '@/components/AuthProvider';
import PPELoginPage from '@/components/PPELoginPage';
import ModuleAccessDenied from '@/components/ModuleAccessDenied';
import { canAccessModule } from '@/lib/companies';

export default function PPELayout({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [loginDone, setLoginDone] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const requesterRedirect = user?.ppeRole === 'requester' && pathname !== '/ppe/requests';
  useEffect(() => { if (requesterRedirect) router.replace('/ppe/requests'); }, [requesterRedirect, router]);
  if (requesterRedirect) return <p className="p-6">กำลังเปิดหน้าขอเบิก PPE…</p>;

  // Show login page if not authenticated
  if (!user && !loginDone) {
    return <PPELoginPage onLoginSuccess={() => setLoginDone(true)} />;
  }

  // After login, user state will be set by AuthProvider
  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
      </div>
    );
  }

  // Module-level access control (allowed_modules on the user account)
  if (!canAccessModule(user, 'ppe')) {
    return <ModuleAccessDenied moduleName="PPE Inventory" />;
  }

  return (
    <div className={`flex min-h-screen min-w-0 flex-col md:flex-row ${['/ppe', '/ppe/reports', '/ppe/stock-out', '/ppe/stock-in'].includes(pathname) ? 'bg-white' : 'bg-gray-50'}`}>
      <PPEMenu />
      {/* On phones the tab bar covers the bottom of the page. */}
      <main id="ppe-main-content" className={`min-w-0 flex-1 ${user.ppeRole === 'requester' ? '' : 'pb-20 md:pb-0'}`}>
        <div className="min-w-0 p-3 sm:p-5 lg:p-6"><PPEPageTabs />{children}</div>
      </main>
    </div>
  );
}
