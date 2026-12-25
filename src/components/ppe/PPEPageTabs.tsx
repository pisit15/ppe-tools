'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';

const GROUPS = [
  { name: 'รายงาน', tabs: [{ label: 'ภาพรวม', path: '/ppe/reports' }, { label: 'รายสินค้า', path: '/ppe/reports/product' }] },
  { name: 'พนักงานและบัญชี', tabs: [{ label: 'พนักงาน', path: '/ppe/employees' }, { label: 'บัญชีผู้ขอเบิก', path: '/ppe/requesters' }] },
];

/** Pages that share one menu entry link to each other here, and keep the chosen company. Other pages show nothing. */
export default function PPEPageTabs() {
  const pathname = usePathname();
  const company = useSearchParams().get('company_id');
  const group = GROUPS.find(item => item.tabs.some(tab => tab.path === pathname));
  if (!group) return null;
  return (
    <nav aria-label={group.name} className="no-print mb-5 flex gap-1 border-b border-[#DDE1E6] text-sm">
      {group.tabs.map(tab => (
        <Link key={tab.path} href={company ? `${tab.path}?company_id=${encodeURIComponent(company)}` : tab.path} aria-current={pathname === tab.path ? 'page' : undefined}
          className={`-mb-px flex min-h-11 items-center border-b-2 px-3.5 focus-visible:outline-3 focus-visible:outline-offset-[-3px] focus-visible:outline-[#4E79A7] ${pathname === tab.path ? 'border-[#2F5B88] font-semibold text-[#1D1D1F]' : 'border-transparent text-[#5B6470] hover:text-[#1D1D1F]'}`}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
