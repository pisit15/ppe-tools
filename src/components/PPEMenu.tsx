'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine, ArrowLeft, ArrowUpFromLine, ChartColumn, ChevronsUpDown, CircleUserRound, ClipboardCheck, Ellipsis,
  History, LogOut, Package, PanelLeftClose, PanelLeftOpen, ShoppingCart, Users, X, type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { lastCompleteMonth } from '@/lib/ppe-order';

type Entry = { label: string; short?: string; path: string; also?: string; icon: LucideIcon; count?: 'order' | 'requests' };

const STOCK: Entry = { label: 'สต็อก', path: '/ppe', icon: Package };
const ORDER: Entry = { label: 'สั่งซื้อ', path: '/ppe/reports/order', icon: ShoppingCart, count: 'order' };
const ISSUE: Entry = { label: 'เบิกออก', path: '/ppe/stock-out', icon: ArrowUpFromLine };
const RECEIVE: Entry = { label: 'รับเข้า', path: '/ppe/stock-in', icon: ArrowDownToLine };
const REQUESTS: Entry = { label: 'คำขอเบิก', short: 'คำขอ', path: '/ppe/requests', icon: ClipboardCheck, count: 'requests' };
const PAST: Entry = { label: 'ประวัติ', path: '/ppe/history', icon: History };
const REPORTS: Entry = { label: 'รายงาน', path: '/ppe/reports', also: '/ppe/reports/product', icon: ChartColumn };
const PEOPLE: Entry = { label: 'พนักงานและบัญชี', path: '/ppe/employees', also: '/ppe/requesters', icon: Users };
// Accounts that may only request PPE see this one page.
const OWN_REQUESTS: Entry = { label: 'ขอเบิก / ยืนยันรับ PPE', path: '/ppe/requests', icon: ClipboardCheck };

const GROUPS: { name?: string; entries: Entry[] }[] = [
  { entries: [STOCK, ORDER] },
  { name: 'บันทึก', entries: [ISSUE, RECEIVE, REQUESTS] },
  { name: 'ข้อมูล', entries: [PAST, REPORTS, PEOPLE] },
];
const TABS = [STOCK, ISSUE, RECEIVE, REQUESTS];
const MORE = [ORDER, PAST, REPORTS, PEOPLE];

const DATA_CHANGED = 'ppe-data-changed';
/** Pages call this after saving something that can change the numbers in the menu. */
export function refreshMenuCounts() { window.dispatchEvent(new Event(DATA_CHANGED)); }

type Counts = { order: number; requests: number };

/** Products to order and requests waiting, for one company. The menu works without them, so failures stay silent. */
function useMenuCounts(company: string, pathname: string): Counts | null {
  const [counts, setCounts] = useState<(Counts & { company: string }) | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const refresh = () => setVersion(value => value + 1);
    window.addEventListener(DATA_CHANGED, refresh);
    return () => window.removeEventListener(DATA_CHANGED, refresh);
  }, []);
  useEffect(() => {
    if (!company || company === 'all') return;
    const controller = new AbortController();
    const now = new Date();
    const query = new URLSearchParams({ company_id: company, period: lastCompleteMonth(now.getFullYear(), now.getMonth()) });
    fetch(`/api/ppe/menu-counts?${query}`, { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) return;
        const { data } = await response.json() as { data: Counts };
        setCounts({ ...data, company });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [company, pathname, version]);
  return counts?.company === company ? counts : null;
}

const focus = 'focus-visible:outline-3 focus-visible:outline-offset-[-2px] focus-visible:outline-[#8FB4DA]';
const dark = `rounded-lg text-white hover:bg-[#2B3A4D] ${focus}`;

export default function PPEMenu() {
  const [folded, setFolded] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const more = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, logout } = useAuth();
  const isAdmin = user?.role === 'admin';
  const requester = user?.ppeRole === 'requester';
  const company = (isAdmin ? searchParams.get('company_id') || 'all' : user?.companyId) || '';
  const counts = useMenuCounts(requester ? '' : company, pathname);

  const [companies, setCompanies] = useState<{ company_id: string; company_name: string }[]>([]);
  useEffect(() => {
    if (!isAdmin) return;
    fetch('/api/companies').then(response => response.json())
      .then(list => { if (Array.isArray(list)) setCompanies(list); })
      .catch(() => {});
  }, [isAdmin]);
  const companyName = company === 'all' ? 'ทุกบริษัท'
    : companies.find(item => item.company_id === company)?.company_name || (!isAdmin && user?.companyName) || company.toUpperCase();

  // The phone sheet makes the page behind it inert, so it must not stay open when the window becomes wide.
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 768px)');
    const close = () => { if (wide.matches) more.current?.close(); };
    wide.addEventListener('change', close);
    return () => wide.removeEventListener('change', close);
  }, []);

  const href = (entry: Entry) => requester ? entry.path : `${entry.path}?company_id=${encodeURIComponent(company)}`;
  const isActive = (entry: Entry) => pathname === entry.path || pathname === entry.also;
  const countOf = (entry: Entry) => entry.count ? counts?.[entry.count] || 0 : 0;
  const nameOf = (entry: Entry, label = entry.label) => countOf(entry) ? `${label} ${countOf(entry)} รายการ` : label;
  const closeMore = () => more.current?.close();
  const leave = async () => { await logout(); window.location.href = '/'; };
  const changeCompany = (next: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('company_id', next);
    params.delete('product_id');
    closeMore();
    router.push(`${pathname}?${params}`);
  };
  const companyField = (look: string) => isAdmin ? (
    <select aria-label="เลือกบริษัท" value={company} onChange={event => changeCompany(event.target.value)} className={`h-10 w-full rounded-lg border px-2 text-sm font-semibold ${look}`}>
      <option value="all" className="bg-white text-[#1D1D1F]">ทุกบริษัท</option>
      {company !== 'all' && !companies.some(item => item.company_id === company) && <option value={company} className="bg-white text-[#1D1D1F]">{companyName}</option>}
      {companies.map(item => <option key={item.company_id} value={item.company_id} className="bg-white text-[#1D1D1F]">{item.company_name}</option>)}
    </select>
  ) : <p className="truncate px-2 text-sm font-semibold">{companyName}</p>;

  const link = (entry: Entry) => {
    const active = isActive(entry);
    const count = countOf(entry);
    return (
      <li key={entry.path}>
        <Link href={href(entry)} aria-label={nameOf(entry)} aria-current={active ? 'page' : undefined} title={folded ? nameOf(entry) : undefined}
          className={`relative flex min-h-10 items-center gap-[11px] text-sm ${dark} ${folded ? 'justify-center' : 'px-3'} ${active ? 'bg-[#46566A] font-semibold hover:bg-[#46566A]' : ''}`}>
          <entry.icon size={18} strokeWidth={1.8} aria-hidden="true" className={`shrink-0 ${active ? '' : 'opacity-80'}`} />
          {!folded && <span className="min-w-0 flex-1">{entry.label}</span>}
          {count > 0 && (folded
            ? <i className={`absolute right-1.5 top-1.5 size-2 rounded-full ${entry.count === 'requests' ? 'bg-[#F28E2B]' : 'bg-[#B4C0CE]'}`} aria-hidden="true" />
            : <span className={`min-w-6 rounded-full px-1.5 text-center text-xs font-semibold leading-5 tabular-nums ${entry.count === 'requests' ? 'bg-[#F28E2B] text-[#1D1D1F]' : active ? 'bg-[#172638]' : 'bg-[#33435A]'}`}>{count}</span>)}
        </Link>
      </li>
    );
  };

  return (
    <>
      <aside aria-label="เมนู PPE" className={`sticky top-0 hidden h-dvh shrink-0 flex-col self-start bg-[#172638] text-white md:flex ${folded ? 'w-16' : 'w-56'}`}>
        <div className={`flex items-center gap-1 p-3 ${folded ? 'flex-col' : ''}`}>
          {requester ? !folded && <p className="flex-1 px-2 text-[15px] font-bold">PPE</p> : (
            <Link href="/" aria-label="PPE กลับไปหน้าเลือกเครื่องมือ" title="กลับไปหน้าเลือกเครื่องมือ" className={`flex h-10 items-center gap-2 text-[15px] font-bold ${dark} ${folded ? 'order-last w-10 justify-center' : 'min-w-0 flex-1 px-2'}`}>
              <ArrowLeft size={16} aria-hidden="true" className="shrink-0 opacity-70" />{!folded && 'PPE'}
            </Link>
          )}
          <button type="button" aria-label={folded ? 'ขยายเมนู' : 'ย่อเมนู'} aria-expanded={!folded} onClick={() => { setFolded(value => !value); setAccountOpen(false); }}
            className={`flex size-10 shrink-0 items-center justify-center ${dark}`}>
            {folded ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
          </button>
        </div>
        {!folded && <div className="px-3 pb-2.5">{companyField(`border-[#46566A] bg-[#2B3A4D] text-white ${focus}`)}</div>}
        <nav aria-label="เมนูหลัก PPE" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3">
          {(requester ? [{ entries: [OWN_REQUESTS] }] : GROUPS).map((group, index) => (
            <div key={index}>
              {'name' in group && group.name && (folded
                ? <hr className="mx-1 my-2 border-[#33435A]" />
                : <p id={`ppe-menu-${index}`} className="px-3 pb-1 pt-3.5 text-xs text-[#B4C0CE]">{group.name}</p>)}
              <ul aria-labelledby={'name' in group && group.name && !folded ? `ppe-menu-${index}` : undefined} className="space-y-0.5">{group.entries.map(link)}</ul>
            </div>
          ))}
        </nav>
        {user && <div className="border-t border-[#33435A] px-3 py-2.5">
          {accountOpen && <button type="button" onClick={leave} className={`mb-1.5 flex min-h-10 w-full items-center gap-[11px] bg-[#2B3A4D] px-3 text-left text-sm hover:bg-[#33435A] ${dark}`}><LogOut size={18} aria-hidden="true" className="shrink-0 opacity-80" />ออกจากระบบ</button>}
          <button type="button" aria-label={`บัญชี ${user.displayName}`} aria-expanded={accountOpen} title={folded ? user.displayName : undefined}
            onClick={() => { setAccountOpen(folded || !accountOpen); setFolded(false); }}
            className={`flex min-h-11 w-full items-center gap-3 text-left ${dark} ${folded ? 'justify-center' : 'px-3'}`}>
            {folded ? <CircleUserRound size={18} aria-hidden="true" /> : <>
              <span className="min-w-0 flex-1 text-sm leading-snug"><span className="block truncate">{user.displayName}</span><span className="block truncate text-xs text-[#B4C0CE]">{isAdmin ? 'แอดมิน' : user.username}</span></span>
              <ChevronsUpDown size={16} aria-hidden="true" className="shrink-0 opacity-70" />
            </>}
          </button>
        </div>}
      </aside>

      {/* Phones: pages that do not name the company themselves get this line. */}
      {(requester || pathname !== STOCK.path) && (
        <div className="no-print flex min-h-11 w-full items-center gap-2 border-b border-[#DDE1E6] bg-white px-4 text-sm text-[#1D1D1F] md:hidden">
          <p className="min-w-0 flex-1 truncate"><strong>PPE</strong> {companyName}</p>
          {requester && <button type="button" onClick={leave} className="min-h-11 px-2 font-medium text-[#2F5B88]">ออกจากระบบ</button>}
        </div>
      )}
      {!requester && <>
        <nav aria-label="เมนูหลัก PPE" className="no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[#DDE1E6] bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
          {TABS.map(entry => {
            const active = isActive(entry);
            return (
              <Link key={entry.path} href={href(entry)} aria-label={nameOf(entry)} aria-current={active ? 'page' : undefined}
                className={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs ${focus} ${active ? 'font-bold text-[#2F5B88]' : 'font-medium text-[#4B5563]'}`}>
                <entry.icon size={22} strokeWidth={active ? 2.1 : 1.7} aria-hidden="true" />{entry.short || entry.label}
                {countOf(entry) > 0 && <span className="absolute left-1/2 top-1 ml-1.5 min-w-[18px] rounded-full bg-[#F28E2B] px-1 text-center text-[11px] font-bold leading-[18px] text-[#1D1D1F]">{countOf(entry)}</span>}
              </Link>
            );
          })}
          <button type="button" aria-haspopup="dialog" onClick={() => more.current?.showModal()}
            className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs ${focus} ${MORE.some(isActive) ? 'font-bold text-[#2F5B88]' : 'font-medium text-[#4B5563]'}`}>
            <Ellipsis size={22} strokeWidth={1.7} aria-hidden="true" />เพิ่มเติม
          </button>
        </nav>
        <dialog ref={more} aria-labelledby="ppe-more-title" className="m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto overscroll-contain bg-white p-0 text-[#1D1D1F] md:hidden">
          <div className="space-y-4 px-4 pb-6 pt-3.5">
            <div className="flex items-center gap-3"><h2 id="ppe-more-title" className="flex-1 text-[22px] font-bold">เพิ่มเติม</h2><button type="button" aria-label="ปิด" onClick={closeMore} className={`flex size-11 items-center justify-center rounded-lg text-[#5B6470] ${focus}`}><X size={22} aria-hidden="true" /></button></div>
            {companyField(`!h-12 border-[#D5DAE0] bg-white !text-base ${focus}`)}
            <ul className="divide-y divide-[#E6E9ED] rounded-[10px] border border-[#DDE1E6]">
              {MORE.map(entry => <li key={entry.path}><Link href={href(entry)} aria-label={nameOf(entry)} aria-current={isActive(entry) ? 'page' : undefined} onClick={closeMore} className={`flex min-h-14 items-center gap-3 px-4 text-[15px] ${focus} ${isActive(entry) ? 'font-semibold text-[#2F5B88]' : ''}`}><entry.icon size={21} strokeWidth={1.7} aria-hidden="true" /><span className="flex-1">{entry.label}</span>{countOf(entry) > 0 && <span className="font-semibold text-[#B3282D]">{countOf(entry)}</span>}</Link></li>)}
            </ul>
            <ul className="divide-y divide-[#E6E9ED] rounded-[10px] border border-[#DDE1E6] text-[15px]">
              <li className="px-4 py-3"><span className="block font-semibold">{user?.displayName}</span><span className="block text-[13px] text-[#5B6470]">{isAdmin ? 'แอดมิน' : user?.username}</span></li>
              <li><Link href="/" className={`flex min-h-13 items-center gap-3 px-4 ${focus}`}><ArrowLeft size={20} strokeWidth={1.7} aria-hidden="true" />กลับไปหน้าเลือกเครื่องมือ</Link></li>
              <li><button type="button" onClick={leave} className={`flex min-h-13 w-full items-center gap-3 px-4 text-left ${focus}`}><LogOut size={20} strokeWidth={1.7} aria-hidden="true" />ออกจากระบบ</button></li>
            </ul>
          </div>
        </dialog>
      </>}
    </>
  );
}
