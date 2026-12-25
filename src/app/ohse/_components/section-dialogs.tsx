'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Pencil } from 'lucide-react';
import SearchableDropdown from '@/components/ui/SearchableDropdown';
import { ConfirmButton, postJson } from '@/app/inspect/_components/ui';
import { OHSE_KIND_LABEL } from '@/lib/ohse/constants';
import type { SectionNode } from '@/lib/ohse/model';
import type { OhseSectionKind } from '@/lib/ohse/types';
import { useOhse } from './context';
import { Dialog, cx } from './bits';
import css from '../ohse.module.css';

/** Name, description and, for a category that opens another system, its link. */
export function SectionDialog({ section }: { section: SectionNode }) {
  const { company, closeDialog, reload, say, fail } = useOhse();
  const [f, setF] = useState({ title: section.title, description: section.description || '', link_url: section.link_url || '' });
  const [busy, setBusy] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      await postJson(`/api/ohse/sections/${section.id}`, { company_id: company, title: f.title, description: f.description || null, ...(section.kind === 'link' ? { link_url: f.link_url.trim() || null } : {}) }, 'PATCH');
      await reload(); closeDialog(); say('บันทึกหมวดแล้ว');
    } catch (error) { fail(error); setBusy(false); }
  };
  return (
    <Dialog title={`แก้หมวด ${section.code}`} size="narrow" onClose={closeDialog}>
      <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <label className={css.label}><span>ชื่อหมวด</span><input className={css.field} value={f.title} maxLength={200} onChange={e => setF({ ...f, title: e.target.value })} /></label>
        <label className={css.label}><span>คำอธิบาย (พนักงานเห็นด้วย)</span><textarea className={css.field} rows={3} value={f.description} maxLength={2000} onChange={e => setF({ ...f, description: e.target.value })} /></label>
        {section.kind === 'link' && <label className={css.label}><span>ลิงก์ไประบบ</span><input className={css.field} value={f.link_url} placeholder="https://" onChange={e => setF({ ...f, link_url: e.target.value })} /></label>}
        <div className={css.actions} style={{ justifyContent: 'flex-end' }}><button type="button" className={css.btn} onClick={closeDialog}>ยกเลิก</button><button type="submit" className={cx(css.btn, css.primary)} disabled={busy || !f.title.trim()}>{busy ? 'กำลังบันทึก…' : 'บันทึก'}</button></div>
      </form>
    </Dialog>
  );
}

export function NewSectionDialog({ parent }: { parent: SectionNode | null }) {
  const { company, model, closeDialog, reload, say } = useOhse();
  const [f, setF] = useState({ parent: parent?.id || '', code: '', title: '', kind: 'documents' as OhseSectionKind, link_url: '', description: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const options = useMemo(() => [{ value: '', label: 'หมวดหลัก' }, ...model.sections.map(s => ({ value: s.id, label: `${s.code} ${s.name}`, hint: s.english }))], [model]);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^[A-Za-z0-9.-]{1,20}$/.test(f.code.trim()) || !f.title.trim()) { setError('ใส่รหัสและชื่อหมวด รหัสใช้ได้เฉพาะตัวเลข ตัวอักษรอังกฤษ จุด และขีด'); return; }
    setBusy(true); setError('');
    try {
      const siblings = f.parent ? model.byId.get(f.parent)?.children || [] : model.tops;
      await postJson('/api/ohse/sections', {
        company_id: company, parent_id: f.parent || null, code: f.code.trim(), title: f.title.trim(), kind: f.kind, description: f.description.trim() || null,
        link_url: f.kind === 'link' ? f.link_url.trim() || null : null, employee_visible: false, sort_order: Math.max(0, ...siblings.map(s => s.sort_order)) + 10,
      });
      await reload(); closeDialog(); say('เพิ่มหมวดแล้ว');
    } catch (err) { setError(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ'); setBusy(false); }
  };
  return (
    <Dialog title={parent ? 'เพิ่มหมวดย่อย' : 'เพิ่มหมวด'} size="narrow" onClose={closeDialog}>
      <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className={css.label}><span>อยู่ใต้หมวด</span><SearchableDropdown value={f.parent} options={options} onChange={v => setF({ ...f, parent: v })} ariaLabel="อยู่ใต้หมวด" /></div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 12 }}>
          <label className={css.label}><span>รหัส</span><input className={css.field} value={f.code} maxLength={20} autoComplete="off" placeholder="เช่น 7.7" onChange={e => setF({ ...f, code: e.target.value })} /></label>
          <label className={css.label}><span>ชื่อหมวด</span><input className={css.field} value={f.title} maxLength={200} autoComplete="off" onChange={e => setF({ ...f, title: e.target.value })} /></label>
        </div>
        <label className={css.label}><span>ประเภท</span><select className={css.field} value={f.kind} onChange={e => setF({ ...f, kind: e.target.value as OhseSectionKind })}>{Object.entries(OHSE_KIND_LABEL).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
        {f.kind === 'link' && <label className={css.label}><span>ลิงก์ไประบบ</span><input className={css.field} value={f.link_url} placeholder="https://" onChange={e => setF({ ...f, link_url: e.target.value })} /></label>}
        <label className={css.label}><span>คำอธิบาย</span><textarea className={css.field} rows={2} value={f.description} maxLength={2000} onChange={e => setF({ ...f, description: e.target.value })} /></label>
        <span className={cx(css.mute, css.small)}>หมวดใหม่เห็นเฉพาะทีม SHE จนกว่าจะเปิดให้พนักงานเห็น</span>
        {error && <span role="alert" className={css.red}>{error}</span>}
        <div className={css.actions} style={{ justifyContent: 'flex-end' }}><button type="button" className={css.btn} onClick={closeDialog}>ยกเลิก</button><button type="submit" className={cx(css.btn, css.primary)} disabled={busy}>{busy ? 'กำลังบันทึก…' : 'เพิ่มหมวด'}</button></div>
      </form>
    </Dialog>
  );
}

/** Order of the categories under one parent, with a way to each category's name and link. */
export function OrderDialog({ parent }: { parent: SectionNode | null }) {
  const { company, model, closeDialog, openDialog, reload, say, fail } = useOhse();
  const now = parent ? model.byId.get(parent.id)?.children || [] : model.tops;
  const [ids, setIds] = useState(() => now.map(s => s.id));
  const [busy, setBusy] = useState(false);
  const list = ids.map(id => model.byId.get(id)).filter(s => !!s), changed = list.some((s, i) => s.id !== now[i]?.id);
  const move = (i: number, by: number) => setIds(old => { const next = [...old]; [next[i], next[i + by]] = [next[i + by], next[i]]; return next; });
  const save = async () => {
    setBusy(true);
    try { await postJson('/api/ohse/sections/order', { company_id: company, ids }, 'PATCH'); await reload(); closeDialog(); say('เรียงลำดับแล้ว'); } catch (error) { fail(error); setBusy(false); }
  };
  return (
    <Dialog title={parent ? `หมวดย่อยของ ${parent.code} ${parent.name}` : 'จัดการหมวด'} size="medium" onClose={closeDialog}
      footer={<><span className={css.mute}>{changed ? 'ลำดับเปลี่ยนแล้ว ยังไม่ได้บันทึก' : 'กดลูกศรเพื่อเลื่อนลำดับ'}</span>{!parent && <button type="button" className={css.btn} onClick={() => openDialog({ kind: 'code' })}>รหัสเข้าดูใน LINE</button>}<button type="button" className={cx(css.btn, css.primary)} disabled={busy || !changed} onClick={() => void save()}>{busy ? 'กำลังบันทึก…' : 'บันทึกลำดับ'}</button></>}>
      <div>
        {list.map((s, i) => (
          <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 0', borderTop: i ? '1px solid #E9EDF2' : 0 }}>
            <button type="button" className={css.icon} aria-label={`เลื่อน ${s.name} ขึ้น`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></button>
            <button type="button" className={css.icon} aria-label={`เลื่อน ${s.name} ลง`} disabled={i === list.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></button>
            <span style={{ flex: 1, minWidth: 0 }}><span className={css.code}>{s.code}</span>{' '}{s.name}<br /><span className={cx(css.mute, css.small)}>{OHSE_KIND_LABEL[s.kind]} · {s.employee_visible ? 'พนักงานเห็น' : 'เฉพาะทีม SHE'}</span></span>
            <button type="button" className={css.icon} aria-label={`แก้หมวด ${s.name}`} disabled={changed} onClick={() => openDialog({ kind: 'section', section: s })}><Pencil size={16} /></button>
          </div>
        ))}
      </div>
    </Dialog>
  );
}

export function CodeDialog() {
  const { company, model, closeDialog, reload, say, fail } = useOhse();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (value: string) => {
    setBusy(true);
    try { await postJson('/api/ohse/settings', { company_id: company, access_code: value }, 'PUT'); await reload(); closeDialog(); say(value ? 'ตั้งรหัสแล้ว พนักงานเปิดดูใน LINE ได้' : 'ปิดการเข้าดูของพนักงานแล้ว'); } catch (error) { fail(error); setBusy(false); }
  };
  return (
    <Dialog title="รหัสเข้าดูสำหรับพนักงาน" size="narrow" onClose={closeDialog}>
      <form onSubmit={e => { e.preventDefault(); if (code.length >= 6) void save(code); }} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <span>พนักงานเปิดเมนู เอกสาร SHE ใน LINE EA SHE แล้วใส่รหัสนี้ครั้งเดียว เห็นเฉพาะหมวดที่ตั้งว่าพนักงานเห็น</span>
        <span>ตอนนี้: <strong className={cx(css.strong, model.hasAccessCode ? css.green : css.amber)}>{model.hasAccessCode ? 'เปิดให้พนักงานแล้ว' : 'ยังไม่ได้ตั้งรหัส'}</strong></span>
        <label className={css.label}><span>{model.hasAccessCode ? 'รหัสใหม่' : 'รหัส'} 6–20 ตัว (A–Z, 0–9)</span><input className={css.field} style={{ fontSize: 16 }} value={code} autoComplete="off" placeholder="เช่น AMT2026" onChange={e => setCode(e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 20))} /></label>
        <span className={cx(css.mute, css.small)}>ระบบเก็บเฉพาะค่าที่เข้ารหัส ดูรหัสเดิมย้อนหลังไม่ได้ จดไว้ให้ดี</span>
        <div className={css.actions}>
          {model.hasAccessCode && <ConfirmButton label="ปิดการเข้าดู" confirmLabel="ยืนยันปิด" danger disabled={busy} className={css.btn} onConfirm={() => void save('')} />}
          <div className={css.spacer} /><button type="button" className={css.btn} onClick={closeDialog}>ยกเลิก</button>
          <button type="submit" className={cx(css.btn, css.primary)} disabled={busy || code.length < 6}>{model.hasAccessCode ? 'เปลี่ยนรหัส' : 'ตั้งรหัส'}</button>
        </div>
      </form>
    </Dialog>
  );
}
