'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Download, LoaderCircle, X } from 'lucide-react';
import type { ChemRegisterRow } from '@/lib/types';
import { applyLabelPreset, DEFAULT_LABEL_OPTIONS, LABEL_PRESETS, labelDraft, labelLayout, labelProblems, type LabelOptions, type LabelPreset, type LabelSource } from '@/lib/chemical/label';
import { restoreLabel, type LabelSnapshot } from '@/lib/chemical/label-versions';
import { api } from '@/lib/chemical/register-store';
import { btn, field } from './parts';

type Source = { substance: LabelSource; saved: LabelSnapshot | null };
const LIMIT = 200;
const sized = (content: LabelOptions['content'], preset: LabelPreset): LabelOptions => ({ ...applyLabelPreset({ ...DEFAULT_LABEL_OPTIONS, content, fontSize: content === 'compact' ? 8 : 9 }, preset), copies: 1 });
const presetName = (p: LabelPreset) => `${p.count} ดวงต่อ A4 ${p.orientation === 'portrait' ? 'แนวตั้ง' : 'แนวนอน'} (${p.width} × ${p.height} มม.)`;

/** Labels of the ticked substances in one PDF. A label saved for a substance is used as it was saved; the size is common to all. */
export function LabelBatchDialog({ rows, companyId, onClose }: { rows: ChemRegisterRow[]; companyId: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  // The choice as it was when the dialog opened, those that can be printed first.
  const [ids] = useState(() => [...rows].sort((a, b) => Number(b.label_ready) - Number(a.label_ready)).slice(0, LIMIT).map(r => r.id));
  const [sources, setSources] = useState<Source[] | null>(null);
  const [content, setContent] = useState<LabelOptions['content']>('full');
  const [copies, setCopies] = useState(1);
  const [chosen, setChosen] = useState('');
  /** Height each label needs in each size, so the sizes that hold everything can be told apart before printing. */
  const [need, setNeed] = useState<{ content: string; heights: Map<string, number[]> } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [printed, setPrinted] = useState(0);
  useEffect(() => { const d = dialog.current!; d.showModal(); return () => d.close(); }, []);
  useEffect(() => {
    let live = true;
    api<{ data: Source[] }>(`/api/chemical/substances?company_id=${encodeURIComponent(companyId)}&view=labels&ids=${ids.join(',')}`)
      .then(({ data }) => { if (live) setSources(ids.flatMap(id => data.find(d => d.substance.id === id) || [])); }, e => { if (live) setError(e instanceof Error ? e.message : 'โหลดข้อมูลฉลากไม่สำเร็จ'); });
    return () => { live = false; };
  }, [ids, companyId]);

  const items = useMemo(() => (sources || []).map(s => {
    const draft = s.saved ? restoreLabel(s.saved, s.substance) : labelDraft(s.substance);
    return { ...s, draft, problems: labelProblems(draft, { ...DEFAULT_LABEL_OPTIONS, content }) };
  }), [sources, content]);
  const ready = useMemo(() => items.filter(i => !i.problems.length), [items]);
  const blocked = items.filter(i => i.problems.length);
  useEffect(() => {
    if (!ready.length) return;
    let live = true;
    void (async () => {
      const { measureChemicalLabel } = await import('@/lib/chemical/label-pdf');
      const heights = new Map<string, number[]>();
      for (const preset of LABEL_PRESETS) {
        const list: number[] = [];
        for (const item of ready) { if (!live) return; list.push(await measureChemicalLabel(item.draft, sized(content, preset))); }
        heights.set(preset.id, list);
        await new Promise(resolve => setTimeout(resolve)); // let the dialog breathe between sizes
      }
      if (live) setNeed({ content, heights });
    })().catch(e => { if (live) setError(e instanceof Error ? e.message : 'เตรียมฉลากไม่สำเร็จ'); });
    return () => { live = false; };
  }, [ready, content]);

  const measured = need?.content === content ? need.heights : null;
  const fits = (p: LabelPreset) => measured?.get(p.id)?.filter(h => h <= p.height).length ?? 0;
  // Unless the person picks one: the size that holds the most labels, and among those the one that saves the most paper.
  const best = measured ? [...LABEL_PRESETS].sort((a, b) => fits(b) - fits(a) || b.count - a.count)[0] : undefined;
  const preset = LABEL_PRESETS.find(p => p.id === chosen) || best;
  const tooLong = preset && measured ? ready.flatMap((item, i) => { const height = measured.get(preset.id)?.[i] ?? 0; return height > preset.height ? [{ item, height }] : []; }) : [];
  const printable = preset && measured ? ready.filter(item => !tooLong.some(t => t.item === item)) : [];
  const pages = preset ? Math.ceil(printable.length * copies / labelLayout(sized(content, preset)).perPage) : 0;

  const print = async () => {
    if (!preset) return;
    setProgress(0); setError(''); setPrinted(0);
    try {
      const { downloadLabelBatch } = await import('@/lib/chemical/label-pdf');
      const result = await downloadLabelBatch(printable.map(i => i.draft), { ...sized(content, preset), copies }, `ฉลากสารเคมี ${companyId.toUpperCase()} ${printable.length} รายการ`, setProgress);
      setPrinted(result.printed);
    } catch (e) { setError(e instanceof Error ? e.message : 'สร้าง PDF ไม่สำเร็จ'); }
    finally { setProgress(null); }
  };
  const busy = progress !== null;
  return <dialog ref={dialog} aria-labelledby="label-batch-title" onCancel={e => { e.preventDefault(); if (!busy) onClose(); }} className="m-auto w-[calc(100%-2rem)] max-w-[580px] rounded-2xl bg-white p-0 text-sm text-gray-900 shadow-2xl backdrop:bg-black/40">
    <div className="flex items-center justify-between border-b border-gray-200 py-2 pl-5 pr-3">
      <h2 id="label-batch-title" className="text-lg font-bold">พิมพ์ฉลาก</h2>
      <button type="button" aria-label="ปิด" disabled={busy} onClick={onClose} className={`${btn.icon} size-11`}><X size={20} aria-hidden="true" /></button>
    </div>
    <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto px-5 py-4">
      {!error && (!sources || (ready.length > 0 && !measured)) && <p role="status" className="flex items-center gap-2 text-gray-600"><LoaderCircle size={16} aria-hidden="true" className="animate-spin" />กำลังเตรียมฉลาก</p>}
      {sources && <>
        <fieldset disabled={busy} className="flex flex-wrap gap-x-5 gap-y-1"><legend className="mb-1 font-semibold">ข้อความบนฉลาก</legend>
          <label className="flex min-h-9 items-center gap-2"><input type="radio" name="batch-content" checked={content === 'full'} onChange={() => { setContent('full'); setPrinted(0); }} className="accent-purple-700" />ครบทุกข้อ</label>
          <label className="flex min-h-9 items-center gap-2"><input type="radio" name="batch-content" checked={content === 'compact'} onChange={() => { setContent('compact'); setPrinted(0); }} className="accent-purple-700" />ฉลากย่อ (ไม่มีข้อควรระวัง P และผู้จำหน่าย)</label>
        </fieldset>
        {preset && <div className="grid grid-cols-[1fr_112px] gap-3">
          <label className="flex min-w-0 flex-col gap-1 font-semibold">ขนาดฉลาก
            <select disabled={busy} value={preset.id} onChange={e => { setChosen(e.target.value); setPrinted(0); }} className={`h-11 px-2.5 font-normal ${field}`}>
              {LABEL_PRESETS.map(p => <option key={p.id} value={p.id}>{presetName(p)}{measured && fits(p) < ready.length ? ` ใส่ได้ ${fits(p)} จาก ${ready.length}` : ''}</option>)}
            </select></label>
          <label className="flex flex-col gap-1 font-semibold">สารละกี่ดวง
            <input type="number" min={1} max={20} disabled={busy} value={copies} onChange={e => { setCopies(Math.max(1, Math.min(20, Math.round(Number(e.target.value)) || 1))); setPrinted(0); }} className={`h-11 px-2.5 font-normal ${field}`} /></label>
        </div>}
        {tooLong.length > 0 && <div className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900"><strong>ข้อความยาวเกินขนาดนี้ {tooLong.length} รายการ</strong> จะไม่พิมพ์ เลือกขนาดใหญ่ขึ้นหรือใช้ฉลากย่อ
          <ul className="mt-1 list-disc pl-5 text-[13px]">{tooLong.map(t => <li key={t.item.substance.id}>{t.item.draft.name} ต้องสูง {t.height} มม.</li>)}</ul></div>}
        {blocked.length > 0 && <details className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900"><summary className="cursor-pointer font-semibold">ข้อมูลยังไม่ครบ {blocked.length} รายการ จะไม่พิมพ์</summary>
          <ul className="mt-2 flex flex-col gap-2">{blocked.map(i => <li key={i.substance.id}><Link href={`/chemical/${i.substance.id}/label`} className="font-semibold underline underline-offset-2">{i.substance.name}</Link><span className="block text-[13px]">{i.problems.join(', ')}</span></li>)}</ul></details>}
        {rows.length > LIMIT && <p className="text-[13px] text-amber-900">พิมพ์ได้ครั้งละ {LIMIT} รายการ รอบนี้ใช้ {LIMIT} รายการแรก</p>}
      </>}
      {printed > 0 && <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-green-800">ดาวน์โหลดฉลาก {printed} รายการแล้ว ตอนพิมพ์เลือกขนาดจริง 100%</p>}
      {error && <p role="alert" className="text-red-800">{error}</p>}
    </div>
    <div className="flex items-center justify-between gap-3 border-t border-gray-200 px-5 py-3">
      <span className="text-[13px] text-gray-600">{printable.length > 0 && `${printable.length} รายการ ${printable.length * copies} ดวง ${pages} หน้า`}</span>
      <button type="button" disabled={!printable.length || busy} onClick={() => { void print(); }} className={`${btn.primary} h-11`}>
        {busy ? <><LoaderCircle size={17} aria-hidden="true" className="animate-spin" />กำลังทำ {progress} จาก {printable.length}</> : <><Download size={17} aria-hidden="true" />ดาวน์โหลด PDF</>}</button>
    </div>
  </dialog>;
}
