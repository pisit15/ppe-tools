'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { BookOpen, FolderOpen, X } from 'lucide-react';
import { AMT_COVER_CODES } from '@/lib/ohse/constants';
import type { SectionLink, SectionNode, Tone } from '@/lib/ohse/model';
import css from '../ohse.module.css';

export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ');
export const BAR = { red: '#E15759', amber: '#F28E2B' } as const;
export const toneClass = (tone: Tone) => (tone === 'red' ? css.red : css.amber);

/** Runs onLeave on a click outside or Escape. */
export function useDismiss(open: boolean, onLeave: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onLeave(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onLeave(); } };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key, true); };
  }, [open, onLeave]);
  return ref;
}

export function Popover({ label, trigger, className, right = false, width, children }: { label: string; trigger: ReactNode; className: string; right?: boolean; width?: number; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const [close] = useState(() => () => setOpen(false));
  const ref = useDismiss(open, close);
  return (
    <div ref={ref} className={css.pop}>
      <button type="button" className={className} aria-label={label} aria-expanded={open} onClick={() => setOpen(o => !o)}>{trigger}</button>
      {open && <div className={cx(css.menu, right && css.menuRight)} style={width ? { width } : undefined}>{children(close)}</div>}
    </div>
  );
}

/** Centred window; full screen on a phone. */
export function Dialog({ title, onClose, size, children, footer }: { title: string; onClose: () => void; size?: 'narrow' | 'medium'; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null, overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = overflow; before?.focus?.(); };
  }, [onClose]);
  return (
    <div className={css.veil}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={cx(css.dialog, size && css[size])} style={{ outline: 'none' }}>
        <div className={css.dialogBar}><h2>{title}</h2><button type="button" className={css.icon} aria-label="ปิด" onClick={onClose}><X size={18} /></button></div>
        <div className={css.dialogBody}>{children}</div>
        {footer && <div className={css.dialogFoot}>{footer}</div>}
      </div>
    </div>
  );
}

// ── category pictures: one protected image, fetched once per visit ────────
let sheet: Promise<string> | null = null;
function loadSheet() {
  sheet ||= fetch('/api/ohse/covers', { cache: 'no-store' }).then(async r => (r.ok ? URL.createObjectURL(await r.blob()) : '')).catch(() => '');
  return sheet;
}
export function useCoverSheet(enabled: boolean) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void loadSheet().then(u => { if (live) setUrl(u); });
    return () => { live = false; };
  }, [enabled]);
  return url;
}
export function Thumb({ section, sheetUrl, size }: { section: SectionNode; sheetUrl: string; size: number }) {
  const at = section.company_id === 'amt' ? AMT_COVER_CODES.indexOf(section.code) : -1;
  const style: CSSProperties | undefined = at >= 0 && sheetUrl
    ? { backgroundImage: `url(${sheetUrl})`, backgroundSize: `${AMT_COVER_CODES.length * size}px ${size}px`, backgroundPosition: `${-at * size}px 0` } : undefined;
  return <span className={css.thumb} style={style} aria-hidden="true">{at < 0 && (section.code === 'H' ? <BookOpen size={28} strokeWidth={1.6} /> : <FolderOpen size={26} strokeWidth={1.6} />)}</span>;
}

/** A category: a button, or a real link when it lives in another system. */
export function SectionButton({ link, onOpen, className, children, current }: { link: SectionLink | null; onOpen: () => void; className: string; children: ReactNode; current?: boolean }) {
  if (link?.href.startsWith('/')) return <Link href={link.href} target="_blank" className={className}>{children}</Link>;
  if (link) return <a href={link.href} target="_blank" rel="noopener noreferrer" className={className}>{children}</a>;
  return <button type="button" className={className} aria-current={current ? 'page' : undefined} onClick={onOpen}>{children}</button>;
}

/** The little squares of the monitoring table. */
export type SquareKind = 'pass' | 'not_pass' | 'none' | 'due' | 'planned' | 'skipped';
export function Square({ kind }: { kind: SquareKind }) {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
      {kind === 'pass' && <rect width="12" height="12" rx="2.3" fill="#59A14F" />}
      {kind === 'not_pass' && <><rect width="12" height="12" rx="2.3" fill="#E15759" /><path d="m3.5 3.5 5 5m0-5-5 5" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" /></>}
      {kind === 'none' && <rect width="12" height="12" rx="2.3" fill="#8C9196" />}
      {kind === 'due' && <rect x=".8" y=".8" width="10.4" height="10.4" rx="2" fill="none" stroke="#B25E00" strokeWidth="1.5" strokeDasharray="2.2 1.6" />}
      {kind === 'planned' && <rect x=".5" y=".5" width="11" height="11" rx="2" fill="none" stroke="#8C9196" />}
      {kind === 'skipped' && <path d="M2 6h8" stroke="#8C9196" strokeWidth="2" strokeLinecap="round" />}
    </svg>
  );
}
