'use client';
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

export type Notice = { text: string; error?: boolean; undo?: () => Promise<void> };
/** What just happened, with a way back. Stays longer when it can be undone, and waits while the pointer is on it. */
export function ActionToast({ notice, onClose, raised }: { notice: Notice | null; onClose: () => void; raised: boolean }) {
  const [held, setHeld] = useState(false);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!notice || held) return;
    const timer = setTimeout(() => close.current(), notice.undo || notice.error ? 9000 : 4000);
    return () => clearTimeout(timer);
  }, [notice, held]);
  return <div role="status" aria-live="polite" className={`pointer-events-none fixed inset-x-3 z-50 flex justify-center ${raised ? 'bottom-[92px]' : 'bottom-6'}`}>
    {notice && <div onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}
      className={`pointer-events-auto flex max-w-[640px] items-center gap-3 rounded-[10px] py-2 pl-[18px] pr-2 text-sm text-white shadow-xl ${notice.error ? 'bg-red-800' : 'bg-gray-800'}`}>
      <span className="min-w-0 wrap-anywhere">{notice.text}</span>
      {notice.undo && <button type="button" onClick={() => { void notice.undo!(); }} className="h-9 shrink-0 rounded-[7px] border border-gray-400 px-3 font-semibold hover:bg-gray-700 focus-visible:outline-3 focus-visible:outline-white max-sm:h-11">เลิกทำ</button>}
      <button type="button" aria-label="ปิดข้อความ" onClick={onClose} className="flex size-9 shrink-0 items-center justify-center rounded-[7px] hover:bg-white/10 focus-visible:outline-3 focus-visible:outline-white max-sm:size-11"><X size={18} aria-hidden="true" /></button>
    </div>}
  </div>;
}
