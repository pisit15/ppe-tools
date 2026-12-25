"use client";
import Image from "next/image";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import SearchableDropdown, { type DropdownOption } from "@/components/ui/SearchableDropdown";
import type { PermitActor, PermitLocation, PermitTemplate } from "@/lib/permit/types";
import type { DirectoryEntry } from "./api";

export const PATHS = {
  back: "m12 19-7-7 7-7M19 12H5", plus: "M12 5v14M5 12h14", close: "M18 6 6 18M6 6l12 12",
  paper: "M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M9 13h6M9 17h6",
  warn: "M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
};
export function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return <svg className="wp-ic" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
}
const HAZARD_ICONS = new Set(["machine", "slip", "noise", "toxic", "electricity", "pressure", "smell", "falling_object", "low_height", "sharp", "heat", "fire", "hot_surface", "vehicle"]);
export function HazardIcon({ id, size }: { id: string; size: number }) {
  return HAZARD_ICONS.has(id) ? <Image className="wp-hzi" src={`/permit-hazards/${id}.png`} width={size} height={size} alt="" unoptimized loading="eager" style={{ width: size, height: size }} /> : <span style={{ width: size, height: size }} />;
}

export type PermitTools = {
  actor: PermitActor; company: string; now: number; today: string;
  templates: PermitTemplate[]; directory: DirectoryEntry[]; locations: PermitLocation[];
  nameOf: (key?: string) => string;
  toast: (msg: string, type?: "success" | "error") => void;
  /** Opens a message ready to paste into LINE. */
  message: (to: string, text: string) => void;
};
const ToolsContext = createContext<PermitTools | null>(null);
export const PermitToolsProvider = ToolsContext.Provider;
export function usePermitTools() {
  const tools = useContext(ToolsContext);
  if (!tools) throw new Error("PermitToolsProvider is missing");
  return tools;
}

/** Native select for short lists, type-to-find for long ones. */
export function Picker({ id, label, value, options, placeholder = "เลือก", onChange, disabled }: { id?: string; label: string; value: string; options: DropdownOption[]; placeholder?: string; onChange: (v: string) => void; disabled?: boolean }) {
  if (options.length > 20) return <SearchableDropdown id={id} ariaLabel={label} value={value} options={options} placeholder={placeholder} onChange={onChange} disabled={disabled} className="wp-in" />;
  return <select className="wp-in" id={id} aria-label={label} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
    <option value="">{placeholder}</option>
    {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
  </select>;
}

/** Overlay with focus kept inside, closed by Escape or a click outside. */
export function Overlay({ label, className, onClose, children }: { label: string; className: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLElement>(null), close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null, overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    box.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); close.current(); return; }
      if (e.key !== "Tab") return;
      const items = Array.from(box.current?.querySelectorAll<HTMLElement>("button:not([disabled]),a[href],select,input,textarea,[tabindex='0']") || []).filter(x => x.offsetParent !== null);
      const first = items[0], last = items.at(-1);
      if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = overflow; before?.focus?.(); };
  }, []);
  return <div className="wp-ov" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section ref={box} tabIndex={-1} className={className} role="dialog" aria-modal="true" aria-label={label}>{children}</section>
  </div>;
}

export function MessageDialog({ to, text, onClose }: { to: string; text: string; onClose: () => void }) {
  const [state, setState] = useState<"" | "copied" | "manual">("");
  const pre = useRef<HTMLPreElement>(null);
  async function copy() {
    try { await navigator.clipboard.writeText(text); setState("copied"); }
    catch {
      // Clipboard refused (old browser or in-app browser): select the text so it can be copied by hand.
      const range = document.createRange(), selection = getSelection();
      if (pre.current) { range.selectNodeContents(pre.current); selection?.removeAllRanges(); selection?.addRange(range); }
      setState("manual");
    }
  }
  return <Overlay label="ข้อความ" className="wp-md" onClose={onClose}>
    <h2 className="wp-sec">ข้อความถึง {to}</h2>
    <pre ref={pre}>{text}</pre>
    <button type="button" className="wp-btn pri wide" onClick={() => void copy()}>{state === "copied" ? "คัดลอกแล้ว วางใน LINE ได้เลย" : state === "manual" ? "เลือกข้อความให้แล้ว กดค้างแล้วคัดลอก" : "คัดลอกข้อความ"}</button>
    <button type="button" className="wp-btn wide" onClick={onClose}>ปิด</button>
  </Overlay>;
}

/** Two or three exclusive choices drawn as one control. */
export function Choice({ name, options, value, onChange, style }: { name: string; options: { value: string; label: string; tone?: "nn" | "gg" | "bb" }[]; value: string; onChange: (v: string) => void; style?: React.CSSProperties }) {
  return <span className="wp-yn" style={style}>{options.map(o => <label key={o.value} className={o.tone} style={style ? { flex: 1 } : undefined}><input className="wp-vh" type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} />{o.label}</label>)}</span>;
}
export function Chip({ on, onChange, children }: { on: boolean; onChange: () => void; children: ReactNode }) {
  return <label className={`wp-chip${on ? " on" : ""}`}><input className="wp-vh" type="checkbox" checked={on} onChange={onChange} />{children}</label>;
}
