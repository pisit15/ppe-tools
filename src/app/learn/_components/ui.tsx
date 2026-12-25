'use client';

import { useEffect, useState, type ReactNode } from 'react';

export const VIZ = {
  primary: '#4E79A7',
  secondary: '#F28E2B',
  accent: '#E15759',
  positive: '#59A14F',
  neutral: '#BAB0AC',
  muted: '#D4D4D4',
  bg: '#EEEEEE',
  text: '#333333',
  lightText: '#666666',
  grid: '#EEEEEE',
};

const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
/** An ISO time as a Bangkok date: 11 ธ.ค. 2569 */
export function thaiDate(iso: string | null | undefined) {
  if (!iso) return '–';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '–';
  const bk = new Date(d.getTime() + 7 * 3600 * 1000);
  return `${bk.getUTCDate()} ${TH_MONTHS[bk.getUTCMonth()]} ${bk.getUTCFullYear() + 543}`;
}
export function thaiDateTime(iso: string | null | undefined) {
  if (!iso) return '–';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '–';
  return `${thaiDate(iso)} ${new Date(d.getTime() + 7 * 3600 * 1000).toISOString().slice(11, 16)}`;
}
/** 95 → "2 นาที", 40 → "40 วินาที" */
export function spentLabel(seconds: number) {
  if (seconds <= 0) return '–';
  return seconds < 60 ? `${seconds} วินาที` : `${Math.round(seconds / 60)} นาที`;
}

export class FetchError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', ...init });
  let data: unknown = null;
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok) {
    const msg = data && typeof data === 'object' && 'error' in data ? String((data as { error: unknown }).error) : 'ดำเนินการไม่สำเร็จ';
    throw new FetchError(msg, res.status);
  }
  return data as T;
}
export const postJson = <T,>(url: string, body: unknown) =>
  getJson<T>(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const errorText = (error: unknown, fallback: string) => (error instanceof FetchError ? error.message : fallback);

export type Toast = { type: 'success' | 'error'; msg: string } | null;
export function useToast() {
  const [toast, setToast] = useState<Toast>(null);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), toast.type === 'error' ? 6000 : 3000); return () => clearTimeout(t); } }, [toast]);
  return { toast, setToast };
}
export function ToastView({ toast }: { toast: Toast }) {
  if (!toast) return null;
  return (
    <div role="status" className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-[92vw] px-5 py-3 rounded-lg shadow-lg text-white text-sm font-medium"
      style={{ background: toast.type === 'success' ? VIZ.positive : VIZ.accent }}>
      {toast.msg}
    </div>
  );
}

export function Badge({ color, children, large = false }: { color: string; children: ReactNode; large?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full font-medium whitespace-nowrap ${large ? 'px-4 py-1.5 text-base' : 'px-2.5 py-0.5 text-xs'}`}
      style={{ background: `${color}1A`, color, border: `1px solid ${color}55` }}>
      <span className="w-2 h-2 rounded-full" style={{ background: color }} />
      {children}
    </span>
  );
}

export function ProgressBar({ percent, color = VIZ.primary }: { percent: number; color?: string }) {
  const value = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <div className="h-2 w-full rounded-full overflow-hidden" style={{ background: VIZ.bg }} role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full transition-all" style={{ width: `${value}%`, background: color }} />
    </div>
  );
}

export function Loading({ label = 'กำลังโหลด…' }: { label?: string }) {
  return <p className="py-16 text-center text-sm text-gray-500">{label}</p>;
}
export function ErrorNote({ message }: { message: string }) {
  return <p role="alert" className="rounded-lg px-4 py-3 text-sm" style={{ background: `${VIZ.accent}14`, color: VIZ.accent }}>{message}</p>;
}

export const inputClass = 'w-full rounded-lg border border-gray-300 px-3 py-2.5 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#4E79A7] bg-white';
export const labelClass = 'block text-sm font-medium text-gray-700 mb-1';
export const cardClass = 'bg-white rounded-xl border border-gray-100 shadow-sm p-6';
export const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed';
export const ghostButtonClass = `${buttonClass} border border-gray-300 bg-white text-gray-700 hover:bg-gray-50`;
