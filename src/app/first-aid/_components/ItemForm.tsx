'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Link2, Share2, Trash2 } from 'lucide-react';
import { compressImage } from '@/app/inspect/_components/photo';
import { DISPENSE_MODES, FA_ICONS, type DispenseMode, type FaIcon, type FaItem } from '@/lib/first-aid/types';
import { FA_GREEN, ItemImage, Modal, Pictogram, VIZ, btnPrimary, btnSecondary, errMsg, inputClass, labelClass, manage, useFa } from './fa';
import { ComboInput } from './ComboInput';

const BASE_CATEGORIES = ['ยา', 'เวชภัณฑ์', 'อุปกรณ์'];
const BASE_UNITS = ['เม็ด', 'แผง', 'ซอง', 'ขวด', 'หลอด', 'ตลับ', 'ม้วน', 'แผ่น', 'ชิ้น', 'ห่อ', 'ถุง', 'กล่อง', 'คู่', 'ชุด', 'อัน', 'เครื่อง'];

type ImageResult = { ok: true; imageUrl: string | null; hasImage: boolean; imageSource: string };

/** Picture controls for one item: take/upload a photo, paste a link, or remove. Updates are saved immediately. */
export function ImageField({ item, onChanged, compact = false }: { item: FaItem; onChanged: (next: Partial<FaItem>) => void; compact?: boolean }) {
  const { company, isAdmin, refresh } = useFa();
  const [busy, setBusy] = useState(''); const [url, setUrl] = useState(''); const [err, setErr] = useState('');
  const [sharedNote, setSharedNote] = useState('');
  const file = useRef<HTMLInputElement>(null);
  /** Admin: copy this item's picture into the shared library, so every company's same-named item shows it by default. */
  async function makeDefault() {
    setBusy('กำลังตั้งเป็นรูปเริ่มต้น…'); setErr(''); setSharedNote('');
    try {
      const r = await manage<{ ok: true; keywords: string[]; replaced: boolean }>(company, { action: 'default-image-add', itemId: item.id });
      setSharedNote(`${r.replaced ? 'เปลี่ยนรูปเริ่มต้นแล้ว' : 'ตั้งเป็นรูปเริ่มต้นของทุกบริษัทแล้ว'} · คำค้น: ${r.keywords.join(', ')} (แก้ได้ที่หน้า รูปยา)`);
      void refresh();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(''); }
  }
  async function upload(f: File) {
    setBusy('กำลังย่อและอัปโหลด…'); setErr('');
    try {
      const c = await compressImage(f, 600, 0.8);
      const signed = await manage<{ ok: true; path: string; signedUrl: string }>(company, { action: 'image-sign', itemId: item.id, ext: c.ext });
      const put = await fetch(signed.signedUrl, { method: 'PUT', headers: { 'content-type': c.blob.type, 'x-upsert': 'false' }, body: c.blob });
      if (!put.ok) throw new Error('อัปโหลดรูปไม่สำเร็จ');
      const r = await manage<ImageResult>(company, { action: 'image-from-url', itemId: item.id, path: signed.path, source: 'upload' });
      onChanged({ imageUrl: r.imageUrl, hasImage: r.hasImage, imageSource: r.imageSource });
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(''); if (file.current) file.current.value = ''; }
  }
  async function fromUrl() {
    if (!url.trim()) return;
    setBusy('กำลังดาวน์โหลดรูปจากลิงก์…'); setErr('');
    try { const r = await manage<ImageResult>(company, { action: 'image-from-url', itemId: item.id, url: url.trim() }); onChanged({ imageUrl: r.imageUrl, hasImage: r.hasImage, imageSource: r.imageSource }); setUrl(''); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(''); }
  }
  async function clear() {
    setBusy('กำลังลบ…'); setErr('');
    try { const r = await manage<ImageResult>(company, { action: 'image-clear', itemId: item.id }); onChanged({ imageUrl: r.imageUrl, hasImage: r.hasImage, imageSource: r.imageSource }); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(''); }
  }
  return (
    <div className={`flex ${compact ? 'items-center gap-3' : 'flex-col gap-3'}`}>
      {!compact && <ItemImage item={item} size={160} rounded={12} />}
      <div className="flex-1 min-w-0 space-y-2">
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnSecondary} disabled={!!busy} onClick={() => file.current?.click()}><Camera size={15} />ถ่าย / อัปโหลด</button>
          {item.hasImage && <button type="button" className={btnSecondary} disabled={!!busy} onClick={() => void clear()}><Trash2 size={15} />ลบรูป</button>}
          {isAdmin && item.hasImage && <button type="button" className={btnSecondary} disabled={!!busy} onClick={() => void makeDefault()} title="ทุกบริษัทที่มียาชื่อเดียวกันและยังไม่มีรูปของตัวเอง จะเห็นรูปนี้"><Share2 size={15} />ใช้เป็นรูปเริ่มต้นทุกบริษัท</button>}
          {/* No `capture`: with it a phone opens the camera straight away and a saved picture cannot be chosen. Without it the phone offers camera, photo library and files. */}
          <input ref={file} type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
        </div>
        <div className="flex gap-2">
          <input value={url} onChange={e => setUrl(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void fromUrl(); } }} placeholder="หรือวางลิงก์รูป (https://…jpg)" aria-label="ลิงก์รูป" className={inputClass} disabled={!!busy} />
          <button type="button" className={`${btnSecondary} whitespace-nowrap`} disabled={!!busy || !url.trim()} onClick={() => void fromUrl()}><Link2 size={15} />ใช้ลิงก์</button>
        </div>
        {busy && <p className="text-xs text-gray-500">{busy}</p>}
        {err && <p className="text-xs" style={{ color: VIZ.accent }}>{err}</p>}
        {sharedNote && !busy && <p className="text-xs" style={{ color: VIZ.positive }}>{sharedNote}</p>}
        {!busy && !item.hasImage && item.imageDefault && <p className="text-xs text-gray-500">กำลังใช้รูปเริ่มต้นร่วม — ใส่รูปของบริษัทเองเพื่อแทนที่ได้</p>}
        {!busy && item.imageSource && item.imageSource !== 'upload' && <p className="text-xs text-gray-500 truncate" title={item.imageSource}>ที่มา: {item.imageSource}</p>}
      </div>
    </div>
  );
}

export function IconPicker({ value, onChange }: { value: FaIcon; onChange: (v: FaIcon) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {FA_ICONS.map(ic => (
        <button key={ic.id} type="button" title={ic.label} aria-label={ic.label} aria-pressed={value === ic.id} onClick={() => onChange(ic.id)} className="rounded-lg border p-1" style={{ borderColor: value === ic.id ? FA_GREEN : '#E5E7EB', background: value === ic.id ? `${FA_GREEN}14` : '#fff' }}>
          <Pictogram icon={ic.id} size={30} />
        </button>
      ))}
    </div>
  );
}

/** Create / edit one medicine. `item` null = new. */
export function ItemFormModal({ open, item, onClose, onSaved }: { open: boolean; item: FaItem | null; onClose: () => void; onSaved: (id: string) => void }) {
  const { company, state, refresh } = useFa();
  // Standard choices first (a company with no items yet still gets a list), then whatever this company already uses.
  const categories = useMemo(() => [...new Set([...BASE_CATEGORIES, ...(state?.items || []).map(i => i.category).sort((a, b) => a.localeCompare(b, 'th'))])], [state]);
  const units = useMemo(() => [...new Set([...BASE_UNITS, ...(state?.items || []).map(i => i.unit).sort((a, b) => a.localeCompare(b, 'th'))])], [state]);
  const [form, setForm] = useState({ name: '', generic: '', description: '', category: 'ยา', unit: 'เม็ด', min: 0, trackExpiry: true, icon: '' as FaIcon, dispenseMode: 'unit' as DispenseMode, openLifeDays: '', containerMl: '', useMl: '', usageNote: '', warningNote: '' });
  const [saving, setSaving] = useState(false); const [err, setErr] = useState('');
  const [draft, setDraft] = useState<FaItem | null>(item);
  // The minimum every screen reads is the one of each point; the item's own number is the standard a point starts from.
  // `pointRows` = the points that already hold this item. A company with one point sees one number (that point's);
  // with several points the form lists them, and `pointEdits` keeps only the ones the person changed here.
  const pointRows = useMemo(() => (item && state ? state.thresholds.filter(t => t.itemId === item.id && state.locations.some(l => l.id === t.locationId)) : []), [item, state]);
  const solo = state?.locations.length === 1 && pointRows.length === 1 ? pointRows[0] : null;
  const soloMin = solo ? solo.min : null;
  const [pointEdits, setPointEdits] = useState<Record<string, number>>({});
  // "Betadine scrub 500 ml" → 500, used when the size box is left empty.
  const sizeFromName = useMemo(() => { const m = /(\d{1,6})\s*(ml|มล\.?|cc)\b/i.exec(form.name); return m ? Number(m[1]) : 0; }, [form.name]);
  // One id per "add" attempt: stable while the form stays open (a retry cannot create two items), new each time it opens.
  // The form stays mounted between uses, so a single id made the second new item of a visit fail.
  const [createId, setCreateId] = useState(() => (typeof crypto !== 'undefined' ? crypto.randomUUID() : ''));
  useEffect(() => {
    if (!open) return;
    setDraft(item); setErr(''); setPointEdits({}); if (!item) setCreateId(crypto.randomUUID());
    setForm(item ? { name: item.name, generic: item.generic, description: item.description, category: item.category, unit: item.unit, min: soloMin ?? item.min, trackExpiry: item.trackExpiry, icon: item.icon, dispenseMode: item.dispenseMode, openLifeDays: item.openLifeDays ? String(item.openLifeDays) : '', containerMl: item.containerMl ? String(item.containerMl) : '', useMl: item.useMl ? String(item.useMl) : '', usageNote: item.usageNoteShared ? '' : item.usageNote || '', warningNote: item.warningNoteShared ? '' : item.warningNote || '' } : { name: '', generic: '', description: '', category: 'ยา', unit: 'เม็ด', min: 0, trackExpiry: true, icon: '', dispenseMode: 'unit', openLifeDays: '', containerMl: '', useMl: '', usageNote: '', warningNote: '' });
  }, [open, item, soloMin]);
  // What a point's box shows: the number typed for it here, or what saving will leave there — a point still on the
  // item's old standard follows the new one (the same rule the server applies), any other point keeps its own.
  const pointMin = (t: { locationId: string; min: number }) => pointEdits[t.locationId] ?? (item && t.min === item.min && Number(form.min) !== item.min ? Number(form.min) || 0 : t.min);
  async function save() {
    if (!form.name.trim()) { setErr('กรุณาระบุชื่อยา'); return; }
    setSaving(true); setErr('');
    try {
      const r = await manage<{ ok: true; id: string }>(company, { action: 'item', ...(item ? { id: item.id } : { createId }), name: form.name.trim(), generic: form.generic.trim(), description: form.description.trim(), usageNote: form.dispenseMode === 'fixed' ? '' : form.usageNote.trim(), warningNote: form.dispenseMode === 'fixed' ? '' : form.warningNote.trim(), category: form.category.trim() || 'ยา', unit: form.unit.trim() || 'ชิ้น', min: Number(form.min) || 0, trackExpiry: form.trackExpiry, icon: form.icon, dispenseMode: form.dispenseMode, openLifeDays: form.dispenseMode === 'shared' && form.openLifeDays ? Number(form.openLifeDays) : null,
        containerMl: form.dispenseMode === 'shared' && (form.containerMl || sizeFromName) ? Number(form.containerMl || sizeFromName) : null, useMl: form.dispenseMode === 'shared' && form.useMl ? Number(form.useMl) : null,
        ...(item && solo ? { points: [{ locationId: solo.locationId, min: Number(form.min) || 0 }] } : item && Object.keys(pointEdits).length ? { points: Object.entries(pointEdits).map(([locationId, min]) => ({ locationId, min })) } : {}) });
      await refresh(); onSaved(r.id);
    } catch (e) { setErr(errMsg(e)); } finally { setSaving(false); }
  }
  // Same rule as the database guard: the unit is fixed once something is in stock or a record that is not cancelled uses it (state.events leaves cancelled ones out).
  const locked = !!item && (state?.lots.some(l => l.itemId === item.id && l.quantity !== 0) || state?.events.some(e => e.itemId === item.id));
  return (
    <Modal open={open} onClose={onClose} title={item ? `แก้ไข · ${item.name}` : 'เพิ่มยา / เวชภัณฑ์'} footer={<div className="flex justify-end gap-2"><button type="button" className={btnSecondary} onClick={onClose}>ปิด</button><button type="button" className={btnPrimary} style={{ background: FA_GREEN }} disabled={saving} onClick={() => void save()}>{saving ? 'กำลังบันทึก…' : 'บันทึก'}</button></div>}>
      <div className="grid gap-4 sm:grid-cols-[1fr_220px]">
        <div className="space-y-3">
          <div><label className={labelClass} htmlFor="if-name">ชื่อยา / เวชภัณฑ์ *</label><input id="if-name" className={inputClass} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} autoFocus /></div>
          <div><label className={labelClass} htmlFor="if-desc">คำอธิบายสั้น <span className="text-gray-500 font-normal">(แสดงใต้ชื่อ เช่น แก้ปวด ลดไข้)</span></label><input id="if-desc" className={inputClass} maxLength={160} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} /></div>
          <div><label className={labelClass} htmlFor="if-gen">ชื่อสามัญ / รายละเอียด</label><input id="if-gen" className={inputClass} maxLength={200} value={form.generic} onChange={e => setForm(f => ({ ...f, generic: e.target.value }))} /></div>
          {form.dispenseMode !== 'fixed' && <>
            <div><label className={labelClass} htmlFor="if-usage">วิธีใช้ <span className="font-normal text-gray-500">(แสดงตอนเบิก · ไม่บังคับ)</span></label><textarea id="if-usage" rows={2} maxLength={300} className={inputClass} value={form.usageNote} onChange={e => setForm(f => ({ ...f, usageNote: e.target.value }))} placeholder="เช่น ครั้งละ 1–2 เม็ด ทุก 4–6 ชั่วโมง หลังอาหาร" /><SharedNote text={item?.usageNoteShared ? item.usageNote : ''} own={form.usageNote} /></div>
            <div><label className={labelClass} htmlFor="if-warn">คำเตือน <span className="font-normal text-gray-500">(ผู้เบิกต้องกดรับทราบก่อนบันทึก · ไม่บังคับ)</span></label><textarea id="if-warn" rows={2} maxLength={300} className={inputClass} value={form.warningNote} onChange={e => setForm(f => ({ ...f, warningNote: e.target.value }))} placeholder="เช่น อาจทำให้ง่วง ห้ามขับรถหรือทำงานกับเครื่องจักร" /><SharedNote text={item?.warningNoteShared ? item.warningNote : ''} own={form.warningNote} />
              <p className="mt-1 text-xs text-gray-500">ข้อความเรื่องขนาดยาและข้อห้ามควรให้พยาบาลหรือแพทย์ของบริษัทตรวจก่อนใช้จริง</p></div>
          </>}
          <div className="grid grid-cols-3 gap-2">
            <div><label className={labelClass} htmlFor="if-cat">หมวด</label><ComboInput id="if-cat" value={form.category} onChange={category => setForm(f => ({ ...f, category }))} options={categories} /></div>
            <div><label className={labelClass} htmlFor="if-unit">หน่วย</label><ComboInput id="if-unit" value={form.unit} disabled={locked} onChange={unit => setForm(f => ({ ...f, unit }))} options={units} /></div>
            <div><label className={labelClass} htmlFor="if-min">{form.dispenseMode === 'fixed' ? 'ต้องมี' : 'ขั้นต่ำ'}{(state?.locations.length || 0) > 1 ? ' ต่อจุด' : ''}</label><input id="if-min" type="number" min={0} className={inputClass} value={form.min} onChange={e => setForm(f => ({ ...f, min: Number(e.target.value) }))} /></div>
          </div>
          {pointRows.length > 0 && !solo && state && (
            <div className="rounded-lg border border-gray-200 p-3">
              <div className="text-sm font-medium text-gray-900">{form.dispenseMode === 'fixed' ? 'ต้องมี' : 'ขั้นต่ำ'}ของแต่ละจุดที่มีรายการนี้</div>
              <p className="mt-0.5 text-xs text-gray-500">ช่องด้านบนเป็นค่ามาตรฐาน จุดที่ใช้ค่าเดียวกันจะเปลี่ยนตาม · แก้เฉพาะจุดได้ที่นี่ · หน้ารายการแสดงผลรวมของทุกจุด</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">{pointRows.map(t => { const name = state.locations.find(l => l.id === t.locationId)?.name || ''; return (
                <label key={t.locationId} className="flex items-center justify-between gap-2 text-sm"><span className="min-w-0 flex-1 text-gray-700">{name}</span><span className="w-20 shrink-0"><input type="number" min={0} aria-label={`ขั้นต่ำที่ ${name}`} className={inputClass} value={pointMin(t)} onChange={e => setPointEdits(p => ({ ...p, [t.locationId]: Math.max(0, Math.floor(Number(e.target.value) || 0)) }))} /></span></label>); })}</div>
            </div>)}
          {locked && <p className="text-xs text-gray-500">รายการนี้มีสต็อก/ประวัติแล้ว จึงเปลี่ยนหน่วยไม่ได้</p>}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.trackExpiry} onChange={e => setForm(f => ({ ...f, trackExpiry: e.target.checked }))} className="h-4 w-4" />{form.dispenseMode === 'fixed' ? 'มีวันครบกำหนดตรวจ / เปลี่ยน (เช่น แผ่นและแบตเตอรี่ AED, สอบเทียบเครื่องวัดความดัน)' : 'ติดตามวันหมดอายุ (ปิดสำหรับอุปกรณ์ เช่น กรรไกร ปรอท)'}</label>
          <div>
            <span className={labelClass}>วิธีจ่าย</span>
            <div className="grid gap-1.5">{DISPENSE_MODES.map(m => <label key={m.id} className="flex items-start gap-2 rounded-lg border px-3 py-2 text-sm cursor-pointer" style={{ borderColor: form.dispenseMode === m.id ? FA_GREEN : '#E5E7EB', background: form.dispenseMode === m.id ? `${FA_GREEN}0D` : '#fff' }}><input type="radio" name="if-mode" className="mt-1 h-4 w-4" checked={form.dispenseMode === m.id} onChange={() => setForm(f => ({ ...f, dispenseMode: m.id, ...(m.id === 'fixed' && !item ? { trackExpiry: false } : {}) }))} /><span><b className="text-gray-900">{m.label}</b><span className="block text-xs text-gray-500">{m.hint}</span></span></label>)}</div>
            {form.dispenseMode === 'shared' && <div className="mt-2 flex items-center gap-2 text-sm"><label htmlFor="if-life" className="text-gray-700">อายุหลังเปิดขวด</label><input id="if-life" type="number" min={1} max={3650} className={`${inputClass} w-24`} value={form.openLifeDays} onChange={e => setForm(f => ({ ...f, openLifeDays: e.target.value }))} placeholder="เช่น 28" /><span className="text-gray-500">วัน <span className="text-xs text-gray-500">(เว้นว่าง = ใช้วันหมดอายุบนฉลากอย่างเดียว · ยาล้างตาส่วนใหญ่ 28 วัน)</span></span></div>}
            {form.dispenseMode === 'shared' && (
              <div className="mt-2 rounded-lg bg-gray-50 p-2.5 text-sm">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <label className="flex items-center gap-2"><span className="text-gray-700">ขนาดขวด</span><input type="number" min={1} max={100000} className={`${inputClass} w-24`} value={form.containerMl} placeholder={sizeFromName ? String(sizeFromName) : 'เช่น 500'} onChange={e => setForm(f => ({ ...f, containerMl: e.target.value }))} aria-label="ขนาดขวด (ml)" /><span className="text-gray-500">ml</span></label>
                  <label className="flex items-center gap-2"><span className="text-gray-700">ใช้ครั้งละประมาณ</span><input type="number" min={1} max={10000} className={`${inputClass} w-24`} value={form.useMl} placeholder="เช่น 30" onChange={e => setForm(f => ({ ...f, useMl: e.target.value }))} aria-label="ใช้ครั้งละประมาณ (ml)" /><span className="text-gray-500">ml</span></label>
                </div>
                <p className="mt-1.5 text-xs text-gray-500">ใช้ประมาณว่าขวดที่เปิดอยู่เหลือเท่าไร เช่น “ใช้ไป 8 ครั้ง ≈ 240/500 ml” และเตือน “ใกล้หมด” เมื่อถึง 80% · สต็อกยังนับเป็น{form.unit || 'ขวด'}เหมือนเดิม · เว้นว่างได้{sizeFromName && !form.containerMl ? ` · ขนาดขวดอ่านจากชื่อได้ ${sizeFromName} ml` : ''}</p>
              </div>)}
          </div>
          <div><span className={labelClass}>ไอคอนสำรอง (ใช้เมื่อไม่มีรูป · เว้นว่าง = ระบบเลือกให้)</span><IconPicker value={form.icon} onChange={v => setForm(f => ({ ...f, icon: f.icon === v ? '' : v }))} /></div>
          {err && <p className="text-sm" style={{ color: VIZ.accent }}>{err}</p>}
        </div>
        <div>
          <span className={labelClass}>รูป</span>
          {draft ? <ImageField item={draft} onChanged={next => { setDraft(d => (d ? { ...d, ...next } : d)); void refresh(); }} /> : <p className="text-xs text-gray-500">บันทึกรายการก่อน แล้วค่อยเพิ่มรูปได้</p>}
        </div>
      </div>
    </Modal>
  );
}

/** The text EA SHE set for every company, shown under an empty field: it is what staff see until the company writes its own. */
function SharedNote({ text, own }: { text: string; own: string }) {
  if (!text) return null;
  const active = !own.trim();
  return (
    <div className="mt-1 rounded-lg border px-2.5 py-1.5 text-xs leading-relaxed" style={{ borderColor: active ? FA_GREEN : '#E5E7EB', background: active ? '#F0FAF4' : '#F9FAFB', color: active ? '#333333' : '#9CA3AF' }}>
      <span className="font-semibold" style={{ color: active ? FA_GREEN : '#9CA3AF' }}>{active ? 'ใช้ข้อความมาตรฐาน' : 'ข้อความมาตรฐาน (ถูกแทนด้วยข้อความของบริษัท)'}</span> · <span className={active ? '' : 'line-through'}>{text}</span>
    </div>
  );
}
