import type { ReactNode } from 'react';
import type { SignalWord, StorageClassCode } from '@/lib/types';
import { ghsName } from '@/lib/chemical/register';
import { STORAGE_CLASS_SHORT, storageClassDef } from '@/lib/chemical/storage-classes';
import { GROUP_COLORS } from '../ui';

/* Button looks used across the register. Every target on a phone is at least 44 px tall. */
const focus = 'focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-purple-700';
export const btn = {
  primary: `inline-flex items-center justify-center gap-2 rounded-lg bg-purple-700 px-4 font-semibold text-white hover:bg-purple-800 disabled:bg-gray-300 disabled:text-gray-600 ${focus}`,
  plain: `inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-3.5 font-semibold text-gray-800 enabled:hover:bg-gray-100 disabled:text-gray-500 ${focus}`,
  link: `rounded text-purple-800 underline underline-offset-2 hover:text-purple-950 ${focus}`,
  icon: `inline-flex items-center justify-center rounded-lg text-gray-900 enabled:hover:bg-gray-100 disabled:text-gray-300 ${focus}`,
};
export const field = 'rounded-lg border border-gray-400 bg-white text-gray-900 placeholder:text-gray-500 focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-purple-700';

/** A pictogram in a list, a filter or the panel. The large original files are kept for printing. */
export function GhsIcon({ code, size, alt, className = '' }: { code: string; size: number; alt?: string; className?: string }) {
  const name = alt ?? ghsName(code);
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/ghs/icon/${code}.png`} alt={name} title={name || undefined} width={size} height={size} className={`shrink-0 ${className}`} style={className ? undefined : { width: size, height: size }} />;
}

/** Storage class as its code on the group colour, with the short name beside it when there is room. */
export function ClassTag({ code, name = false, children }: { code: StorageClassCode | null; name?: boolean | string; children?: ReactNode }) {
  const def = storageClassDef(code);
  const color = def ? GROUP_COLORS[def.group] : { bg: '#fef3c7', fg: '#8a4b08' };
  return <span className="inline-flex min-w-0 items-center gap-1.5" title={def ? `${def.code} ${def.nameTh}` : 'ยังไม่ระบุประเภทการจัดเก็บ'}>
    <span className="min-w-[26px] shrink-0 rounded-[5px] px-1.5 py-0.5 text-center text-[13px] font-bold" style={{ background: color.bg, color: color.fg }}>{def?.code || '?'}</span>
    {name && <span className={typeof name === 'string' ? name : undefined}>{def ? STORAGE_CLASS_SHORT[def.code] : 'ยังไม่ระบุ'}</span>}
    {children}
  </span>;
}

export const SIGNAL_LOOK: Record<SignalWord, { label: string; bg: string; ink: string }> = {
  Danger: { label: 'อันตราย', bg: '#fee2e2', ink: '#b01818' },
  Warning: { label: 'ระวัง', bg: '#fef3c7', ink: '#8a4b08' },
  None: { label: 'ไม่มี', bg: '#eef0f3', ink: '#364153' },
};
export function SignalTag({ word, className = 'px-2 py-0.5 text-[12.5px]' }: { word: SignalWord | null; className?: string }) {
  if (!word || word === 'None') return null;
  const look = SIGNAL_LOOK[word];
  return <span className={`shrink-0 rounded-[5px] font-semibold ${className}`} style={{ background: look.bg, color: look.ink }}>{look.label}</span>;
}
