'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { bareName, foldName } from '@/lib/first-aid/names';
import { findEmployee, foldCode, registerOf, suggestEmployees, type NameHit } from '@/lib/first-aid/register';
import type { FirstAidEmployee } from '@/lib/first-aid/types';
import { FA_GREEN, VIZ } from './fa';

/** Staff screens hold the register and search it while typing. The QR page has no login: it asks the server, which answers by the rule in register.ts (namesForQr). */
export type NameSource = { employees: FirstAidEmployee[] } | { ask: (typed: string) => Promise<NameHit[]> };
type Offer = { id: string; name: string; sub: string };
type Check = { offers: Offer[]; /** The offers are one letter off what was typed. */ near: boolean; /** Set once the person is known. */ found: string; /** The register knows the department. */ department: boolean; /** Nobody by that name. */ unknown: boolean };
const NOTHING: Check = { offers: [], near: false, found: '', department: false, unknown: false };

/**
 * Who is collecting, checked against the employee register while the name is typed: a few letters and a tap instead of
 * the whole name, and a name one letter off is asked about before it is saved. Anybody else is simply typed.
 * `children` = the department, asked for only when the register does not have it.
 */
export function WhoField({ id, label, source, who, whoId = '', onWho, placeholder, hint, children }: {
  id: string; label: ReactNode; source: NameSource; who: string; /** Staff screens: the employee the name stands for. */ whoId?: string;
  onWho: (name: string, id: string) => void; placeholder: string; /** Shown until somebody is found. */ hint?: string; children?: ReactNode;
}) {
  const employees = 'employees' in source ? source.employees : null; const ask = 'ask' in source ? source.ask : null;
  const register = useMemo(() => (employees ? registerOf(employees) : null), [employees]);
  const typed = who.trim(); const input = useRef<HTMLInputElement>(null);
  const [answer, setAnswer] = useState<{ typed: string; names: NameHit[] } | null>(null);
  const [cursor, setCursor] = useState(-1); const [closed, setClosed] = useState('');
  useEffect(() => { // ask when the typing pauses; without an answer the field is an ordinary one
    if (!ask || typed.length < 3 || answer?.typed === typed) return;
    let live = true; const timer = setTimeout(() => { ask(typed).then(names => { if (live) setAnswer({ typed, names }); }).catch(() => undefined); }, 350);
    return () => { live = false; clearTimeout(timer); };
  }, [ask, typed, answer]);

  const { offers, near, found, department, unknown } = useMemo((): Check => {
    if (employees && register) {
      const line = (e: FirstAidEmployee) => [foldCode(e.code) ? `รหัส ${e.code}` : '', e.department ? `แผนก ${e.department}` : ''].filter(Boolean);
      const employee = whoId ? employees.find(e => e.id === whoId) : undefined;
      if (employee) return { ...NOTHING, found: [foldName(typed) === foldName(employee.name) ? 'ตรงกับทะเบียนพนักงาน' : bareName(employee.name), ...line(employee)].join(' · '), department: !!employee.department };
      const list = suggestEmployees(register, typed);
      return { ...NOTHING, offers: list.map(s => ({ id: s.employee.id, name: bareName(s.employee.name), sub: line(s.employee).join(' · ') || 'ไม่ระบุแผนก' })), near: !!list[0]?.near, unknown: typed.length > 1 && !list.length && employees.length > 0 };
    }
    if (!answer || typed.length < 3) return NOTHING;
    // Between two answers, the names already on screen that still fit stay there.
    const fresh = answer.typed === typed; const names = fresh ? answer.names : answer.names.filter(n => n.match === 'part' && foldName(n.name).startsWith(foldName(typed)));
    const sure = fresh && (names[0]?.match === 'exact' || names[0]?.match === 'code') ? names[0] : null;
    if (sure) return { ...NOTHING, found: sure.match === 'code' ? 'พบรหัสนี้ในทะเบียนพนักงาน' : 'ตรงกับทะเบียนพนักงาน', department: sure.department };
    return { ...NOTHING, offers: names.map(n => ({ id: n.name, name: n.name, sub: '' })), near: names[0]?.match === 'near' };
  }, [employees, register, whoId, typed, answer]);
  const open = offers.length > 0 && closed !== typed;
  const top = near ? -1 : 0; const at = Math.max(top, Math.min(cursor, offers.length - 1)); // Enter alone never swaps a typed name for one that is a letter off

  const type = (text: string) => { setCursor(-1); onWho(text, (register && findEmployee(register, text)?.id) || ''); };
  const pick = (offer: Offer) => {
    if (ask) setAnswer(a => ({ typed: offer.name, names: (a?.names || []).filter(n => n.name === offer.name).map(n => ({ ...n, match: 'exact' as const })) }));
    onWho(offer.name, ask ? '' : offer.id); setCursor(-1);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (ask) { if (e.key === 'Enter') e.currentTarget.blur(); return; } // puts the phone's keyboard away; only a tap chooses a name
    if (!open) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setCursor(Math.max(top, Math.min(offers.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))); }
    else if (e.key === 'Enter' && at >= 0) { e.preventDefault(); pick(offers[at]); }
    else if (e.key === 'Escape') { e.stopPropagation(); setClosed(typed); }
  };
  const title = near ? `ไม่มีชื่อนี้ในทะเบียน หมายถึง${offers.length > 1 ? 'ใครในนี้ไหม' : 'คนนี้ใช่ไหม'}` : ask ? 'แตะชื่อของคุณ' : '';
  return (
    <div>
      <label className="mb-1 block text-sm font-medium text-gray-800" htmlFor={id}>{label}</label>
      <div className="relative">
        <input ref={input} id={id} value={who} maxLength={120} autoComplete="off" role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={`${id}-hits`} aria-activedescendant={open && !ask && at >= 0 ? `${id}-hit-${at}` : undefined}
          onChange={e => type(e.target.value)} onKeyDown={onKey} placeholder={placeholder} className="w-full rounded-lg border border-gray-300 bg-white py-2.5 pl-3 pr-11 text-base text-gray-900 placeholder:text-gray-500" />
        {who && <button type="button" aria-label="ล้างชื่อ" onClick={() => { type(''); input.current?.focus(); }} className="absolute inset-y-0 right-0 grid w-11 place-items-center text-gray-500"><X size={18} aria-hidden="true" /></button>}
      </div>
      <div id={`${id}-hits`} role="listbox" aria-label="ชื่อในทะเบียนพนักงาน" hidden={!open} className="mt-1.5 overflow-hidden rounded-xl border bg-white" style={{ borderColor: near ? VIZ.secondary : VIZ.primary }}>
        {title && <p role="presentation" className="px-3 pb-1 pt-2 text-sm text-gray-700">{title}</p>}
        {offers.map((o, i) => (
          <div key={o.id} id={`${id}-hit-${i}`} role="option" aria-selected={!ask && i === at} onMouseDown={e => e.preventDefault()} onMouseEnter={() => setCursor(i)} onClick={() => pick(o)}
            className={`flex min-h-12 cursor-pointer flex-col justify-center px-3 py-1.5 ${i || title ? 'border-t border-gray-100' : ''} ${!ask && i === at ? 'bg-[#4E79A7]/10' : 'active:bg-[#4E79A7]/10'}`}>
            <span className="font-medium text-gray-900 [overflow-wrap:anywhere]">{o.name}</span>{o.sub && <span className="text-xs text-gray-600">{o.sub}</span>}
          </div>))}
        {!ask && !near && <p role="presentation" className="border-t border-gray-100 bg-gray-50 px-3 py-1.5 text-xs text-gray-600">ไม่มีในรายการ พิมพ์ชื่อต่อได้เลย</p>}
      </div>
      {found ? <p role="status" className="mt-1.5 text-sm text-gray-700"><strong style={{ color: FA_GREEN }}>✓</strong> {found}{children && !department ? ' · เลือกแผนกด้านล่าง' : ''}</p>
        : unknown ? <p className="mt-1.5 text-sm text-gray-600">ไม่พบในทะเบียนพนักงาน จะบันทึกตามที่พิมพ์</p>
          : hint && !open && <p className="mt-1.5 text-xs leading-relaxed text-gray-600">{hint}</p>}
      {!(found && department) && children}
    </div>
  );
}
