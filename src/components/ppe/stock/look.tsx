'use client';

import { useState, useSyncExternalStore } from 'react';
import type { StockPile } from '@/lib/ppe-stock';

/** Colour of the marks (VIZ palette), a darker shade of it for text, and a light one for backgrounds. */
export const PILE: Record<StockPile, { label: string; color: string; ink: string; bg: string }> = {
  out: { label: 'หมดแล้ว', color: '#E15759', ink: '#B3282D', bg: '#FBE3E2' },
  soon: { label: 'หมดก่อนของมา', color: '#F28E2B', ink: '#934E08', bg: '#FDE8D2' },
  rop: { label: 'ถึงจุดสั่งซื้อ', color: '#F9CF9F', ink: '#75480F', bg: '#FEF5EA' },
  wait: { label: 'สั่งแล้ว รอของ', color: '#76B7B2', ink: '#1F5F5A', bg: '#E2F1F0' },
  ok: { label: 'พอใช้', color: '#4E79A7', ink: '#2F5B88', bg: '#E3EBF3' },
  no: { label: 'ไม่สั่งเพิ่ม', color: '#9AA3AE', ink: '#5B6470', bg: '#F1F3F5' },
  idle: { label: 'ไม่มีใครเบิก', color: '#BAB0AC', ink: '#5B6470', bg: '#F2F0EF' },
  never: { label: 'ยังไม่เคยรับเข้า', color: '#FFFFFF', ink: '#5B6470', bg: '#FFFFFF' },
  off: { label: 'ปิดใช้งานแล้ว', color: '#BAB0AC', ink: '#5B6470', bg: '#F2F0EF' },
};
export const pileBorder = (pile: StockPile) => pile === 'never' ? '1px solid #A9B2BD' : undefined;

const focus = 'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#4E79A7]';
export const press = `cursor-pointer disabled:cursor-default ${focus}`;
const base = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border px-3.5 text-sm md:min-h-10 ${press}`;
export const button = `${base} border-[#D5DAE0] bg-white font-medium text-[#1D1D1F] hover:bg-[#F6F8FA] disabled:text-[#8A93A0]`;
export const primary = `${base} border-[#2F5B88] bg-[#2F5B88] font-semibold text-white hover:bg-[#264B70] disabled:border-[#E3E7EC] disabled:bg-[#E3E7EC] disabled:text-[#5B6470]`;
export const input = `h-11 min-w-0 rounded-lg border border-[#D5DAE0] bg-white px-3 text-base text-[#1D1D1F] placeholder:text-[#6B7480] md:h-10 md:text-sm ${focus}`;

// One line icon per PPE type, shown when a product has no photo.
const ICONS: Record<string, string> = {
  gloves: 'M8 21v-4.5l-3-4.7a1.5 1.5 0 0 1 2.5-1.7L9 12V5.5a1.5 1.5 0 0 1 3 0V10V4a1.5 1.5 0 0 1 3 0v6V5.5a1.5 1.5 0 0 1 3 0V14c0 2-.8 2.9-.8 4.5V21z',
  shoes: 'M5 4h7v8l6 2.2c1.3.5 2 1.6 2 3V19H5zM5 15.5h7M4 19h17',
  mask: 'M5 9c2.5-1.5 4.5-2.2 7-2.2S16.5 7.5 19 9v4.5c0 3-3.5 5-7 5s-7-2-7-5zM5 10.5H2.5M19 10.5h2.5M9 11.5h6M9 14.5h6',
  vest: 'M9 3h6l4 3v6.5h-3V21h-3.5v-6h-1v6H8v-8.5H5V6zM12 3v9',
  glasses: 'M3 13a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0M14 13a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0M10 12.5c1-1 3-1 4 0M3 12.5 5 7M21 12.5 19 7',
  helmet: 'M4 16a8 8 0 0 1 16 0M2.5 16h19v2.5h-19zM10 8.3V5h4v3.3',
  glove_apron: 'M9 3v4M15 3v4M9 5.5c1 2 5 2 6 0M6 10l3-3h6l3 3v11H6zM9 14h6',
  earplugs: 'M5 9a2.5 2.5 0 0 1 5 0v6a2.5 2.5 0 0 1-5 0zM14 9a2.5 2.5 0 0 1 5 0v6a2.5 2.5 0 0 1-5 0zM7.5 6.5C7.5 2 16.5 2 16.5 6.5',
  goggles: 'M3 10c0-1.5 1-2.5 2.5-2.5h13C20 7.5 21 8.5 21 10v4c0 1.5-1 2.5-2.5 2.5H15l-1.5-2h-3L9 16.5H5.5C4 16.5 3 15.5 3 14z',
  others: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
};

/** Photo of the product, or the icon of its type when there is none or it cannot be loaded. */
export function ProductPicture({ image, type, size = 36 }: { image: string; type: string; size?: number }) {
  const [broken, setBroken] = useState('');
  return (
    <span aria-hidden="true" className="flex shrink-0 items-center justify-center overflow-hidden rounded-[7px] border border-[#E6E9ED] bg-[#F6F8FA] text-[#5B6470]" style={{ width: size, height: size }}>
      {image && broken !== image
        /* eslint-disable-next-line @next/next/no-img-element */
        ? <img src={image} alt="" loading="lazy" decoding="async" onError={() => setBroken(image)} className="size-full object-cover" />
        : <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[type] || ICONS.others} /></svg>}
    </span>
  );
}

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    notify => { const media = window.matchMedia(query); media.addEventListener('change', notify); return () => media.removeEventListener('change', notify); },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
