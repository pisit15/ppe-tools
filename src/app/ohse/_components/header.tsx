'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronLeft, FolderOpen, LogOut, Plus, Search } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { CompanySwitcher } from '@/components/CompanySwitcher';
import { useCompany } from '@/app/inspect/_components/ui';
import { thaiDate } from '@/lib/ohse/dates';
import { docName } from '@/lib/ohse/model';
import { useOhse, type OhseContextValue } from './context';
import { Popover, cx, useDismiss } from './bits';
import { OVERVIEW } from './view';
import css from '../ohse.module.css';

const EXAMPLES = ['น้ำเสีย', 'งานร้อน', 'LOTO', 'AHS-5', 'น้ำเสีย ก.ค. 2568', 'ไม่ผ่าน'];

/** Companies of an admin, with a filter once the list is long. */
function CompanyList({ onPick }: { onPick: () => void }) {
  const { company, companies, setCompany } = useCompany();
  const [term, setTerm] = useState('');
  const shown = companies.filter(c => `${c.company_name} ${c.company_id}`.toLowerCase().includes(term.trim().toLowerCase()));
  return (
    <>
      {companies.length > 12 && <input className={css.field} style={{ marginBottom: 6 }} value={term} onChange={e => setTerm(e.target.value)} placeholder="ค้นหาบริษัท" aria-label="ค้นหาบริษัท" />}
      {shown.map(c => (
        <button key={c.company_id} type="button" className={css.menuItem} aria-pressed={c.company_id === company} onClick={() => { onPick(); if (c.company_id !== company) setCompany(c.company_id); }}>
          <span className={c.company_id === company ? css.strong : undefined}>{c.company_name} <span className={cx(css.mute, css.small)}>{c.company_id.toUpperCase()}</span></span>
        </button>
      ))}
      {!shown.length && <p className={css.mute} style={{ padding: '8px 10px' }}>ไม่พบบริษัท</p>}
    </>
  );
}

function CompanyChooser() {
  const { companyName, isAdmin } = useCompany(), { user } = useAuth();
  if (isAdmin) return <Popover label={`บริษัท ${companyName}`} className={css.btn} trigger={<>{companyName}<ChevronDown size={14} aria-hidden="true" /></>}>{close => <CompanyList onPick={close} />}</Popover>;
  return (user?.companies?.length || 0) > 1 ? <CompanySwitcher /> : <span className={css.strong}>{companyName}</span>;
}

/** Phone: company, home page and log out behind one button. */
function PhoneMenu() {
  const { companyName, isAdmin } = useCompany(), { user, logout } = useAuth();
  return (
    <Popover label={`${companyName} เมนู`} className={css.btn} right trigger={<><span style={{ maxWidth: 88, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{companyName}</span><ChevronDown size={14} aria-hidden="true" /></>}>
      {close => (
        <>
          {isAdmin ? <CompanyList onPick={close} /> : (user?.companies?.length || 0) > 1 && <div style={{ padding: '6px 10px' }}><CompanySwitcher /></div>}
          <div className={css.menuLine} />
          <Link href="/" className={css.menuItem}>หน้าหลัก tools.eashe.org</Link>
          <button type="button" className={css.menuItem} onClick={() => void logout()}>ออกจากระบบ</button>
        </>
      )}
    </Popover>
  );
}

function SearchBox({ o }: { o: OhseContextValue }) {
  const { view, go, model, recent, openDoc, phone } = o;
  const [hints, setHints] = useState(false);
  const close = useCallback(() => setHints(false), []);
  const ref = useDismiss(hints, close);
  const search = (query: string, typing: boolean) => go({ query, facet: '', doc: '', round: false }, typing ? { typing: true } : {});
  const opened = recent.map(id => model.docs.find(d => d.id === id)).filter(d => !!d).slice(0, 4);
  // "/" jumps to the search box
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement as HTMLElement | null)?.tagName || '')) return;
      const input = ref.current?.querySelector('input');
      if (input) { e.preventDefault(); input.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [ref]);
  return (
    <div ref={ref} className={css.search}>
      <Search size={18} aria-hidden="true" />
      <input type="search" aria-label="ค้นหาเอกสารทุกหมวด" placeholder={phone ? 'ค้นเลขที่ หรือคำไทย' : 'ค้นเลขที่ ชื่อเอกสาร หรือคำไทย ทุกหมวด'} autoComplete="off" value={view.query}
        onFocus={() => setHints(true)} onChange={e => search(e.target.value, true)} onKeyDown={e => { if (e.key === 'Enter') { close(); e.currentTarget.blur(); } }} />
      {hints && !view.query && (
        <div className={css.hints}>
          {opened.length > 0 && <span className={cx(css.mute, css.small)}>เปิดล่าสุด</span>}
          {opened.map(d => (
            <button key={d.id} type="button" className={css.hint} onClick={() => { close(); openDoc(d, { ...OVERVIEW, section: d.section.code }); }}>
              <span className={css.mute} style={{ whiteSpace: 'nowrap' }}>{d.number || (d.section.kind === 'monitoring' && d.date ? thaiDate(d.date, true) : d.section.code)}</span><span>{docName(model, d)}</span>
            </button>
          ))}
          <span className={cx(css.mute, css.small)}>ลองค้น</span>
          <div className={css.chips}>{EXAMPLES.map(w => <button key={w} type="button" className={css.chip} onClick={() => { close(); search(w, false); }}>{w}</button>)}</div>
        </div>
      )}
    </div>
  );
}

export function Header() {
  const o = useOhse(), { go, openDialog, model } = o, { logout } = useAuth();
  const empty = !model.sections.length;
  return (
    <header className={css.header}>
      <div className={css.bar}>
        <button type="button" className={css.brand} aria-label="SHE Data Center กลับหน้ารวมหมวด" onClick={() => go(OVERVIEW)}><span className={css.logo}><FolderOpen size={20} /></span><strong>SHE Data Center</strong></button>
        <CompanyChooser />
        {!empty && <SearchBox o={o} />}
        <div className={css.spacer} />
        {!empty && <button type="button" className={cx(css.btn, css.primary)} style={{ minHeight: 44 }} onClick={() => openDialog({ kind: 'add', start: {} })}><Plus size={16} aria-hidden="true" />เพิ่มเอกสาร</button>}
        <Link href="/" className={css.homeLink}>หน้าหลัก</Link>
        <button type="button" className={css.icon} aria-label="ออกจากระบบ" title="ออกจากระบบ" onClick={() => void logout()}><LogOut size={18} /></button>
      </div>
    </header>
  );
}

/** Phone header: the brand on the overview, a title with a back arrow everywhere else. */
export function PhoneHeader({ title, code, count, onBack, children }: { title?: string; code?: string; count?: number; onBack?: () => void; children?: React.ReactNode }) {
  const o = useOhse(), { openDialog, model } = o;
  return (
    <header className={css.header}>
      <div className={css.phoneBar}>
        {title ? (
          <div className={css.phoneTop} style={{ marginLeft: -10, gap: 4 }}>
            <button type="button" className={css.icon} aria-label="กลับ" onClick={onBack}><ChevronLeft size={22} /></button>
            <h1>{code && <><span className={css.code}>{code}</span>{' '}</>}{title}</h1>
            {count ? <span className={css.mute}>{count}</span> : null}
          </div>
        ) : (
          <div className={css.phoneTop}>
            <span className={css.logo} style={{ width: 36, height: 36 }}><FolderOpen size={18} aria-hidden="true" /></span>
            <strong style={{ flex: 1, fontSize: 17, color: '#35587D' }}>SHE Data Center</strong>
            <PhoneMenu />
            {model.sections.length > 0 && <button type="button" className={cx(css.btn, css.primary)} style={{ width: 44, padding: 0 }} aria-label="เพิ่มเอกสาร" onClick={() => openDialog({ kind: 'add', start: {} })}><Plus size={18} /></button>}
          </div>
        )}
        {!title && model.sections.length > 0 && <SearchBox o={o} />}
        {children}
      </div>
    </header>
  );
}
