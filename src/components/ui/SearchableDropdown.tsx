'use client';

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search } from 'lucide-react';

/** `tag` stands before the label, for example a coloured code. `keywords` are more words that find the option. */
export interface DropdownOption { value: string; label: string; hint?: string; tag?: ReactNode; keywords?: string }

/** Picker for lists too long for a native select: type to narrow it, arrows and Enter to choose, Escape to leave. */
export default function SearchableDropdown({ id, value, options, onChange, ariaLabel, placeholder = 'เลือก', searchPlaceholder = 'พิมพ์เพื่อค้นหา', invalid = false, disabled = false, className = '' }: {
  /** For a <label> or a link that jumps to this field. */
  id?: string;
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  placeholder?: string;
  searchPlaceholder?: string;
  invalid?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState({ top: 0, left: 0, width: 0, height: 320, font: '' });
  const button = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null), list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const chosen = options.find(o => o.value === value);
  const shown = useMemo(() => {
    const words = term.toLowerCase().split(/\s+/).filter(Boolean);
    return words.length ? options.filter(o => { const text = `${o.label} ${o.hint || ''} ${o.keywords || ''}`.toLowerCase(); return words.every(w => text.includes(w)); }) : options;
  }, [options, term]);

  const show = () => { setTerm(''); setActive(Math.max(0, options.findIndex(o => o.value === value))); setOpen(true); };
  const hide = (focus: boolean) => { setOpen(false); if (focus) button.current?.focus(); };
  const pick = (v: string) => { hide(true); if (v !== value) onChange(v); };

  // drawn on the page body so a scrolling table or dialog cannot cut it off
  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const move = () => {
      const r = button.current!.getBoundingClientRect(), width = Math.min(Math.max(r.width, 300), window.innerWidth - 16);
      const below = window.innerHeight - r.bottom - 12, up = below < 240 && r.top > below, height = Math.min(340, (up ? r.top : below + 6) - 12);
      setPlace({ top: up ? r.top - height - 4 : r.bottom + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), width, height, font: getComputedStyle(button.current!).fontFamily });
    };
    const scrolled = (e: Event) => { if (!panel.current?.contains(e.target as Node)) move(); };
    move();
    window.addEventListener('resize', move);
    window.addEventListener('scroll', scrolled, true);
    return () => { window.removeEventListener('resize', move); window.removeEventListener('scroll', scrolled, true); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { const t = e.target as Node; if (!panel.current?.contains(t) && !button.current?.contains(t)) setOpen(false); };
    document.addEventListener('pointerdown', down);
    return () => document.removeEventListener('pointerdown', down);
  }, [open]);
  useEffect(() => { if (open) list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }); }, [open, active, shown, place.width]);

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, Math.min(shown.length - 1, a + (e.key === 'ArrowDown' ? 1 : -1)))); }
    else if (e.key === 'Enter') { e.preventDefault(); if (shown[active]) pick(shown[active].value); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); hide(true); }
    else if (e.key === 'Tab') hide(false);
  };

  return (
    <>
      <button ref={button} id={id} type="button" disabled={disabled} aria-label={`${ariaLabel}: ${chosen?.label || 'ยังไม่ได้เลือก'}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => (open ? hide(false) : show())}
        className={`flex min-h-10 w-full items-center gap-2 rounded-lg border bg-white px-2.5 py-1.5 text-left ${invalid ? 'border-[#B25E00]' : 'border-[#CDD5DE]'} disabled:bg-gray-50 ${className}`}>
        <span className={`min-w-0 flex-1 ${chosen ? 'text-gray-900' : 'text-gray-500'}`}>{chosen?.tag && <span className="mr-2">{chosen.tag}</span>}{chosen?.label || placeholder}</span>
        <ChevronDown size={14} className="shrink-0 text-gray-500" aria-hidden="true" />
      </button>
      {open && createPortal(
        <div ref={panel} className="fixed z-[80] flex flex-col overflow-hidden rounded-xl border border-[#CDD5DE] bg-white text-sm text-gray-900 shadow-xl" style={{ top: place.top, left: place.left, width: place.width, height: place.height, fontFamily: place.font }}>
          <label className="flex shrink-0 items-center gap-2 border-b border-gray-100 px-3"><Search size={15} className="text-gray-500" aria-hidden="true" />
            <input autoFocus value={term} onChange={e => { setTerm(e.target.value); setActive(0); }} onKeyDown={onKey} placeholder={searchPlaceholder} aria-label={searchPlaceholder} role="combobox" aria-expanded="true" aria-controls={listId}
              aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined} className="h-11 w-full bg-transparent text-base text-gray-900 outline-none placeholder:text-gray-400 sm:text-sm" />
          </label>
          <ul ref={list} id={listId} role="listbox" aria-label={ariaLabel} className="min-h-0 flex-1 overflow-y-auto p-1.5">
            {shown.map((o, i) => (
              <li key={o.value} id={`${listId}-${i}`} role="option" aria-selected={o.value === value} data-active={i === active} onPointerMove={() => setActive(i)} onClick={() => pick(o.value)}
                className={`cursor-pointer rounded-md px-2.5 py-2 ${i === active ? 'bg-[#F0F4F8]' : ''} ${o.value === value ? 'font-semibold text-[#35587D]' : ''}`}>
                {o.tag && <span className="mr-2">{o.tag}</span>}{o.label}{o.hint && <span className="ml-2 text-xs font-normal text-gray-500">{o.hint}</span>}
              </li>
            ))}
            {!shown.length && <li className="px-2.5 py-3 text-gray-500">ไม่พบ “{term}”</li>}
          </ul>
        </div>, document.body)}
    </>
  );
}
