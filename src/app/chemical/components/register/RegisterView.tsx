'use client';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Download, FlaskConical, Plus, Search } from 'lucide-react';
import type { ChemRegisterRow, CreateChemSubstanceInput, StorageClassCode } from '@/lib/types';
import type { useCompanyScope } from '@/lib/chemical/useCompanyScope';
import { useMediaQuery, useRegisterView } from '@/lib/chemical/useRegisterView';
import { prefetchDetail, rememberRegisterView, useRegister, useStorageAreas } from '@/lib/chemical/register-store';
import { codeTwins, countCodes, EMPTY_FILTERS, GAPS, lacks, matchesGhs, nextDocumentCode, sameName, searchText, searchWords, sortRows, thaiDate, type GapKey, type SortKey } from '@/lib/chemical/register';
import { STORAGE_CLASS_ORDER, STORAGE_CLASS_SHORT } from '@/lib/chemical/storage-classes';
import SearchableDropdown from '@/components/ui/SearchableDropdown';
import { ActionToast, type Notice } from './ActionToast';
import { BulkBar } from './BulkBar';
import { DetailPanel } from './DetailPanel';
import type { FillContext } from './FillCell';
import { GhsFilter } from './GhsFilter';
import { LabelBatchDialog } from './LabelBatchDialog';
import { PhoneList } from './PhoneList';
import { RegisterTable, rowButtonId } from './RegisterTable';
import { btn, field } from './parts';

const FIRST_ROWS = 40;
const NOTHING: ChemRegisterRow[] = [];
const message = (e: unknown) => e instanceof Error ? e.message : 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่';

/** The chemical register of one company (or an overview of all of them): find a substance, see what to do, fill in what is missing. */
export function RegisterView({ scope }: { scope: ReturnType<typeof useCompanyScope> }) {
  const { companyId, companyName, isAdmin, isAll, canWrite, q: scopeQuery } = scope;
  const { view, change, query } = useRegisterView();
  const { store, rows: loaded, demoCount, error } = useRegister(companyId, view.demo);
  const storage = useStorageAreas(companyId);
  const phone = useMediaQuery('(max-width: 899px)');
  const docked = useMediaQuery(view.gap ? '(min-width: 1500px)' : '(min-width: 1280px)');
  const rows = loaded || NOTHING;
  const editable = canWrite && !view.demo;

  // ── search box: filters as you type, reaches the address bar a moment later ──
  const [text, setText] = useState(view.q);
  const [sent, setSent] = useState(view.q); // what this box last put in the address
  const [seen, setSeen] = useState(view.q); // what the address last said; it answers a little after it is written
  if (view.q !== seen) {
    setSeen(view.q);
    if (view.q !== sent) { setSent(view.q); setText(view.q); } // not from here: Back or a link brought another search
  }
  useEffect(() => {
    const next = text.trim();
    if (next === sent) return;
    const timer = setTimeout(() => { setSent(next); change({ q: next }); }, 300);
    return () => clearTimeout(timer);
  }, [text, sent, change]);
  const typed = useRef(text);
  useEffect(() => { typed.current = text; }, [text]);
  const search = useDeferredValue(text.trim());

  useEffect(() => { rememberRegisterView(companyId, query); }, [companyId, query]);

  // ── what is missing ──
  const codes = useMemo(() => countCodes(rows), [rows]);
  const missing = useMemo(() => new Map(GAPS.map(g => [g.key, new Set(rows.filter(r => lacks(g.key, r, codes)).map(r => r.id))])), [rows, codes]);
  const lacking = view.gap ? missing.get(view.gap)! : null;
  // While filling in, a finished row stays in its place: neither the list nor the order moves under the person's hands.
  const keepFor = view.gap && `${view.gap}|${view.sort}|${view.desc}`;
  const [kept, setKept] = useState<{ for: string; order: string[] }>({ for: '', order: [] });
  const keptAt = useMemo(() => new Map(kept.order.map((id, i) => [id, i])), [kept.order]);
  if (kept.for !== keepFor) {
    const same = !!view.gap && kept.for.startsWith(`${view.gap}|`); // another sort order of the same work
    setKept({ for: keepFor, order: sortRows(rows.filter(r => lacking?.has(r.id) || (same && keptAt.has(r.id))), view.sort, view.desc).map(r => r.id) });
  } else if (lacking && [...lacking].some(id => !keptAt.has(id))) {
    setKept({ for: keepFor, order: [...kept.order, ...sortRows(rows.filter(r => lacking.has(r.id) && !keptAt.has(r.id)), view.sort, view.desc).map(r => r.id)] });
  }

  // ── rows on screen ──
  const hay = useMemo(() => new Map(rows.map(r => [r.id, searchText(r)])), [rows]);
  const beforeClass = useMemo(() => {
    const words = searchWords(search);
    return rows.filter(r => (!view.gap || keptAt.has(r.id)) && words.every(w => hay.get(r.id)!.includes(w)) && (!view.area || r.storage_area_id === view.area));
  }, [rows, hay, search, view.gap, view.area, keptAt]);
  const beforeGhs = useMemo(() => view.cls ? beforeClass.filter(r => view.cls === 'none' ? !r.storage_class : r.storage_class === view.cls) : beforeClass, [beforeClass, view.cls]);
  const list = useMemo(() => {
    const matching = view.ghs ? beforeGhs.filter(r => matchesGhs(r, view.ghs)) : beforeGhs;
    return view.gap ? [...matching].sort((a, b) => keptAt.get(a.id)! - keptAt.get(b.id)!) : sortRows(matching, view.sort, view.desc);
  }, [beforeGhs, view.ghs, view.gap, view.sort, view.desc, keptAt]);
  const filterKey = [view.ghs, view.cls, view.area, view.gap, search].join('|');
  const filtered = filterKey !== '||||';
  const [expanded, setExpanded] = useState(''); // the filter for which "show the rest" was pressed
  const openAt = list.findIndex(r => r.id === view.open);
  const shown = expanded === filterKey ? list : list.slice(0, Math.max(FIRST_ROWS, openAt + 6));
  const current = rows.find(r => r.id === view.open);
  const classCounts = useMemo(() => { const n = new Map<string, number>(); beforeClass.forEach(r => n.set(r.storage_class || 'none', (n.get(r.storage_class || 'none') || 0) + 1)); return n; }, [beforeClass]);

  // A new filter starts at its first result, even when the page was scrolled down.
  const top = useRef<HTMLDivElement>(null);
  const lastFilter = useRef(filterKey);
  useEffect(() => {
    if (lastFilter.current === filterKey) return;
    lastFilter.current = filterKey;
    if (top.current && top.current.getBoundingClientRect().top < 0) top.current.scrollIntoView({ block: 'start' });
  }, [filterKey]);

  // ── ticked rows ──
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchor = useRef('');
  const order = useRef<string[]>([]);
  useEffect(() => { order.current = list.map(r => r.id); }, [list]);
  const picked = useMemo(() => rows.filter(r => selected.has(r.id)), [rows, selected]);
  const inList = useMemo(() => new Set(list.map(r => r.id)), [list]);
  const allSelected = list.length > 0 && list.every(r => selected.has(r.id));
  const select = useCallback((id: string, range: boolean) => {
    const from = order.current.indexOf(anchor.current), to = order.current.indexOf(id);
    anchor.current = id;
    setSelected(old => {
      const next = new Set(old), on = !old.has(id);
      const ids = range && from >= 0 && to >= 0 ? order.current.slice(Math.min(from, to), Math.max(from, to) + 1) : [id];
      ids.forEach(i => { if (on) next.add(i); else next.delete(i); });
      return next;
    });
  }, []);
  const selectAll = () => setSelected(old => { const next = new Set(old); list.forEach(r => { if (allSelected) next.delete(r.id); else next.add(r.id); }); return next; });

  // ── notices ──
  const [notice, setNotice] = useState<Notice | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [printing, setPrinting] = useState(false);
  const fail = useCallback((e: unknown) => setNotice({ text: message(e), error: true }), []);
  /** Shows what was done with a button that takes it back. */
  const done = (textDone: string, undo?: () => Promise<unknown>) => setNotice({ text: textDone, undo: undo && (async () => { setNotice(null); try { await undo(); setNotice({ text: 'เลิกทำแล้ว' }); } catch (e) { fail(e); } }) });

  // ── the open substance ──
  const pushed = useRef(false);
  const openRow = useCallback((id: string) => {
    const now = new URLSearchParams(window.location.search).get('open');
    if (now === id) { change({ open: '' }); return; }
    if (!now) { // the first one opened is a step that Back can close: what was just typed belongs to the step before it
      const q = typed.current.trim();
      setSent(q); change({ q });
      pushed.current = true;
    }
    change({ open: id }, !now);
  }, [change]);
  const returnTo = useRef('');
  const close = useCallback(() => {
    returnTo.current = new URLSearchParams(window.location.search).get('open') || '';
    if (phone && pushed.current) window.history.back(); else change({ open: '' });
    pushed.current = false;
  }, [change, phone]);
  useEffect(() => {
    if (view.open || !returnTo.current) return;
    document.getElementById(rowButtonId(returnTo.current))?.focus({ preventScroll: phone }); // the keyboard goes on from the row that was open
    returnTo.current = '';
  }, [view.open, phone]);
  const step = (by: 1 | -1) => { const next = list[openAt + by]; if (next) change({ open: next.id }); };
  const peek = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const onPeek = useCallback((row: ChemRegisterRow) => { clearTimeout(peek.current); peek.current = setTimeout(() => prefetchDetail(row), 140); }, []);
  useEffect(() => () => clearTimeout(peek.current), []);
  useEffect(() => {
    if (!view.open || openAt < 0) return;
    const timer = setTimeout(() => { prefetchDetail(list[openAt + 1]); prefetchDetail(list[openAt - 1]); }, 250);
    return () => clearTimeout(timer);
  }, [view.open, openAt, list]);
  // Keep the open row in sight while stepping, and find it again after coming back from the form.
  const ready = !!loaded;
  useEffect(() => { if (view.open && ready && !phone) document.getElementById(rowButtonId(view.open))?.closest('tr')?.scrollIntoView({ block: 'nearest' }); }, [view.open, ready, phone]);
  useEffect(() => {
    if (!current) return;
    const escape = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement && !!e.target.value; // Escape empties the search box first
      if (e.key === 'Escape' && !e.defaultPrevented && !typing && !document.querySelector('dialog[open]')) close();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [current, close]);

  // ── changes ──
  const save = useCallback((row: ChemRegisterRow, patch: Partial<CreateChemSubstanceInput>) => store.save(row.id, patch), [store]);
  const nextCode = useMemo(() => view.gap === 'code' ? nextDocumentCode(rows, companyId) : '', [view.gap, rows, companyId]);
  const suppliers = useMemo(() => view.gap === 'sup' ? [...new Set(rows.map(r => r.supplier?.trim()).filter((s): s is string => !!s))].sort((a, b) => a.localeCompare(b, 'th')) : [], [view.gap, rows]);
  const { areas, create: createArea, discard: discardArea } = storage;
  const latest = useRef({ rows, createArea });
  useEffect(() => { latest.current = { rows, createArea }; }, [rows, createArea]);
  const fill = useMemo<FillContext>(() => ({
    areas, nextCode, save,
    createArea: async name => (await latest.current.createArea(name)).area,
    codeOwner: (code, exceptId) => latest.current.rows.find(r => r.id !== exceptId && r.document_code && sameName(r.document_code, code))?.name,
  }), [areas, nextCode, save]);

  const assign = async (name: string) => {
    setAssigning(true);
    try {
      const known = areas.find(a => sameName(a.name, name));
      const { area, created } = known ? { area: known, created: false } : await createArea(name.replace(/\s+/g, ' ').trim());
      const ids = picked.map(r => r.id);
      const { saved, conflicts, before } = await store.saveAreas(ids.map(id => ({ id, storage_area_id: area.id })));
      const moved = new Set(before.map(b => b.id));
      setSelected(old => new Set([...old].filter(id => !moved.has(id))));
      setKept(k => k.for.startsWith('area|') ? { ...k, order: k.order.filter(id => !moved.has(id)) } : k); // done as a group: make room for the rest
      done(`ใส่พื้นที่เก็บ ${area.name} ให้ ${saved} รายการแล้ว${conflicts ? ` อีก ${conflicts} รายการมีคนแก้ไปก่อน ยังเลือกค้างไว้ให้ลองอีกครั้ง` : ''}`, saved ? async () => {
        await store.saveAreas(before);
        if (created) await discardArea(area.id);
      } : undefined);
      return conflicts === 0;
    } catch (e) { fail(e); void store.load(); return false; } // part of it may have been saved
    finally { setAssigning(false); }
  };
  const remove = async () => {
    if (!current) return;
    try { const undo = await store.remove(current.id); done(`นำ ${current.name} ออกจากทะเบียนแล้ว`, undo); close(); } catch (e) { fail(e); }
  };
  const moveDemo = async () => {
    if (!current) return;
    try { const undo = await store.setDemo(current.id, !current.is_demo); done(current.is_demo ? `นำ ${current.name} กลับทะเบียนจริงแล้ว` : `ย้าย ${current.name} ไปข้อมูลสาธิตแล้ว`, undo); close(); } catch (e) { fail(e); }
  };
  const setAreaOf = (row: ChemRegisterRow) => { pushed.current = false; setSelected(new Set([row.id])); setText(''); change({ ...EMPTY_FILTERS, gap: 'area', open: '' }); };
  const clear = () => { setText(''); setSelected(new Set()); change(EMPTY_FILTERS); };
  // The chip says how many are missing in the whole register, so pressing it shows exactly those.
  const pickGap = (key: GapKey) => { setSelected(new Set()); if (view.gap === key) { change({ gap: '', open: '' }); return; } setText(''); change({ ...EMPTY_FILTERS, gap: key, open: '' }); };
  const exportExcel = async () => {
    try {
      const { downloadRegister } = await import('@/lib/chemical/register-export');
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
      const where = isAll ? 'ทุกบริษัท' : companyId.toUpperCase();
      await downloadRegister(list, `ทะเบียนสารเคมี ${isAll ? 'ทุกบริษัท' : companyName} ${list.length} รายการ${list.length < rows.length ? ` (กรองจาก ${rows.length})` : ''} ข้อมูล ณ ${thaiDate(day, true)}`, `ทะเบียนสารเคมี_${where}_${day}`);
    } catch (e) { fail(e); }
  };

  // ── screen ──
  const empty = ready && !rows.length;
  const gapInfo = GAPS.find(g => g.key === view.gap);
  const found = !ready ? '' : filtered ? `พบ ${list.length} จาก ${rows.length}` : `${rows.length} รายการ`;
  const shownGaps = GAPS.filter(g => missing.get(g.key)!.size > 0 || view.gap === g.key);
  const detail = current && <DetailPanel row={current} rows={rows} index={openAt} total={list.length} phone={phone} canWrite={canWrite} isAdmin={isAdmin} onStep={step} onClose={close}
    className={docked ? 'sticky top-0 h-dvh' : 'fixed inset-y-0 right-0 z-30 max-w-[calc(100vw-1rem)] shadow-[-12px_0_32px_rgba(16,24,40,.18)]'}
    onSetArea={() => setAreaOf(current)} onRemove={() => { void remove(); }} onDemo={() => { void moveDemo(); }} />;
  const notices = <ActionToast notice={notice} onClose={() => setNotice(null)} raised={phone && !!current} />;
  const demoNote = view.demo && <p className="flex flex-wrap items-center gap-x-3 rounded-[10px] border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-amber-900">ข้อมูลสาธิต ไม่รวมในทะเบียนใช้งานจริง <button type="button" onClick={() => change({ demo: false, open: '' })} className={btn.link}>กลับทะเบียนจริง</button></p>;
  const status = !ready ? error
    ? <div role="alert" className="flex flex-col items-center gap-3 py-12 text-red-800"><p>{error}</p><button type="button" onClick={() => { void store.load(); }} className={`${btn.plain} h-11`}>ลองใหม่</button></div>
    : <p role="status" className="py-12 text-center text-gray-600">กำลังโหลด…</p>
    : empty ? <div className="flex flex-col items-center gap-3 py-12 text-gray-700"><FlaskConical size={36} aria-hidden="true" className="text-gray-400" /><p>{view.demo ? 'ไม่มีข้อมูลสาธิต' : 'ยังไม่มีสารเคมีในทะเบียน'}</p>{editable && <Link href={`/chemical/new${scopeQuery}`} className={`${btn.primary} h-11`}><Plus size={18} aria-hidden="true" />เพิ่มสารเคมีรายการแรก</Link>}</div>
    : !list.length ? <div className="flex flex-col items-center gap-3 py-10 text-gray-700"><p>ไม่มีสารที่ตรงกับตัวกรองนี้</p><button type="button" onClick={clear} className={`${btn.plain} h-11`}>ล้างตัวกรอง</button></div> : null;
  const stale = ready && error && <p role="alert" className="text-[13px] text-amber-800">รีเฟรชไม่สำเร็จ กำลังแสดงข้อมูลที่โหลดไว้ก่อนหน้า <button type="button" onClick={() => { void store.load(); }} className={btn.link}>ลองใหม่</button></p>;
  const more = list.length > shown.length && <button type="button" onClick={() => setExpanded(filterKey)} className={`${btn.plain} ${phone ? 'h-12 w-full rounded-[10px]' : 'h-10 self-center px-[18px]'}`}>แสดงอีก {list.length - shown.length} รายการ</button>;
  const title = `ทะเบียนสารเคมี ${isAll ? 'ทุกบริษัท' : companyName}`;

  if (phone) return <div className="text-[15px] text-gray-900">
    <div inert={!!current} className="min-h-dvh bg-white">
    {/* On a phone the purple bar above already carries the title. */}
    <h1 className="sr-only md:not-sr-only md:px-4 md:pt-4 md:text-[22px] md:font-bold">{title}</h1>
    <div className="sticky top-14 z-20 border-b border-gray-200 bg-white md:top-0">
      <div className="relative px-4 pb-2.5 pt-3"><Search size={20} aria-hidden="true" className="absolute left-[30px] top-[26px] text-gray-600" />
        <input type="search" aria-label="ค้นหาสารเคมี" placeholder="ชื่อ รหัส CAS หรือผู้ผลิต" value={text} onChange={e => setText(e.target.value)} className={`h-12 w-full rounded-[10px] pl-[46px] pr-3 text-base ${field}`} /></div>
      <GhsFilter rows={loaded && beforeGhs} value={view.ghs} onChange={ghs => change({ ghs })} phone />
    </div>
    <div ref={top} className="scroll-mt-48 md:scroll-mt-36" />
    <div className="flex min-h-11 flex-wrap items-center gap-x-4 bg-gray-50 px-4 text-[13.5px] text-gray-600">
      <span aria-live="polite">{found}</span>{filtered && <button type="button" onClick={clear} className={`${btn.link} min-h-11`}>ล้างตัวกรอง</button>}
      {editable && <Link href={`/chemical/new${scopeQuery}`} className="ml-auto inline-flex min-h-11 items-center gap-1 font-semibold text-purple-800"><Plus size={17} aria-hidden="true" />เพิ่มสารเคมี</Link>}
    </div>
    {(demoNote || stale) && <div className="px-4 py-2">{demoNote}{stale}</div>}
    {status || <PhoneList rows={shown} query={search} showCompany={isAll} onOpen={openRow} />}
    {more && <div className="px-4 pb-6 pt-3.5">{more}</div>}
    </div>
    {detail}{notices}
  </div>;

  const classOptions = STORAGE_CLASS_ORDER.filter(c => classCounts.has(c) || view.cls === c);
  return <div className="flex items-start bg-gray-50 text-sm text-gray-900">
    <div className="min-w-0 flex-1 pb-2">
      <div className="@container flex flex-col gap-3 px-6 pt-4">
        <header className="flex flex-wrap items-center gap-2.5">
          <h1 className="mr-auto text-[22px] font-bold leading-[1.3]">{title}</h1>
          <button type="button" disabled={!list.length} onClick={() => { void exportExcel(); }} className={`${btn.plain} h-10`}><Download size={17} aria-hidden="true" />ส่งออก Excel</button>
          {editable ? <Link href={`/chemical/new${scopeQuery}`} className={`${btn.primary} h-10`}><Plus size={18} aria-hidden="true" />เพิ่มสารเคมี</Link>
            : isAll && <span className="text-[13px] text-gray-600">เลือกบริษัทที่แถบซ้ายเพื่อเพิ่มหรือแก้ไข</span>}
        </header>
        <GhsFilter rows={loaded && beforeGhs} value={view.ghs} onChange={ghs => change({ ghs })} phone={false} />
      </div>
      <div ref={top} />
      <div className="sticky top-0 z-[5] flex items-center gap-2.5 bg-gray-50 px-6 pb-2 pt-3">
        <div className="relative min-w-0 flex-[1_1_240px]"><Search size={18} aria-hidden="true" className="absolute left-[13px] top-[13px] text-gray-600" />
          <input type="search" aria-label="ค้นหาสารเคมี" placeholder="ค้นหาชื่อ รหัส CAS UN ผู้ผลิต หรือส่วนประกอบ" value={text} onChange={e => setText(e.target.value)} className={`h-11 w-full pl-[42px] pr-3 ${field}`} /></div>
        <select aria-label="ประเภทการจัดเก็บ" value={view.cls} onChange={e => change({ cls: e.target.value as StorageClassCode | 'none' | '' })} className={`h-11 min-w-0 flex-[0_1_236px] px-2.5 ${field}`}>
          <option value="">ทุกประเภทจัดเก็บ</option>
          {classOptions.map(c => <option key={c} value={c}>{c} {STORAGE_CLASS_SHORT[c]} ({classCounts.get(c) || 0})</option>)}
          {(classCounts.has('none') || view.cls === 'none') && <option value="none">ยังไม่ระบุ ({classCounts.get('none') || 0})</option>}
        </select>
        {!isAll && areas.length > 0 && <SearchableDropdown ariaLabel="พื้นที่เก็บ" value={view.area || 'all'} placeholder="ทุกพื้นที่เก็บ" onChange={area => change({ area: area === 'all' ? '' : area })} className={`h-11 min-w-0 flex-[0_1_200px] px-3 [&>span]:truncate ${field}`}
          options={[{ value: 'all', label: 'ทุกพื้นที่เก็บ' }, ...areas.map(a => ({ value: a.id, label: a.name, hint: String(rows.filter(r => r.storage_area_id === a.id).length) }))]} />}
        <div className="flex w-[116px] shrink-0 flex-col items-end leading-[1.35]"><strong aria-live="polite" className="whitespace-nowrap text-sm">{found}</strong>
          {filtered && <button type="button" onClick={clear} className={`${btn.link} text-[13px]`}>ล้างตัวกรอง</button>}</div>
      </div>
      <div className="@container flex flex-col gap-2.5 px-6 pb-6 pt-0.5">
        {demoNote}{stale}
        {ready && (shownGaps.length > 0 || demoCount > 0) && <div role="group" aria-label="ข้อมูลที่ยังขาด" className="-m-[3px] flex items-center gap-1.5 overflow-x-auto p-[3px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0">
          {shownGaps.length > 0 && <span className="mr-1 text-[13px] text-gray-600">ยังขาด</span>}
          {shownGaps.map(g => { const on = view.gap === g.key; return <button key={g.key} type="button" aria-pressed={on} onClick={() => pickGap(g.key)}
            className={`h-8 whitespace-nowrap rounded-2xl border px-[11px] text-[13px] focus-visible:outline-3 focus-visible:outline-purple-700 ${on ? 'border-amber-900 bg-amber-900 text-white' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100'}`}>{g.label} <strong className={on ? 'text-white' : 'text-amber-800'}>{missing.get(g.key)!.size}</strong></button>; })}
          {!view.demo && demoCount > 0 && <button type="button" onClick={() => change({ ...EMPTY_FILTERS, demo: true, open: '' })} className={`${btn.link} ml-auto px-2 text-[13px]`}>ดูข้อมูลสาธิต {demoCount}</button>}
        </div>}
        {gapInfo && ready && <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 rounded-[10px] border border-amber-200 bg-amber-50 py-2 pl-3.5 pr-2.5">
          <p className="flex-[1_1_380px]"><strong>{gapInfo.why}</strong> <span className="text-amber-950">{editable ? gapInfo.how : isAll ? 'เลือกบริษัทที่แถบซ้ายก่อน แล้วจะเติมในหน้านี้ได้' : ''}</span></p>
          <span className="whitespace-nowrap text-[13px] text-amber-900">เหลือ {lacking!.size}</span>
          <button type="button" onClick={() => pickGap(gapInfo.key)} className={`${btn.plain} h-9`}>เสร็จแล้ว</button>
        </div>}
        {status || <RegisterTable rows={shown} twins={row => codeTwins(row, codes)} openId={view.open} query={search} showCompany={isAll} selectable={editable} selected={selected} allSelected={allSelected} onSelectAll={selectAll}
          sort={view.sort} desc={view.desc} onSort={(key: SortKey) => change({ sort: key, desc: view.sort === key && !view.desc })}
          gap={view.gap} done={row => !!lacking && !lacking.has(row.id)} canFill={editable} fill={fill} onOpen={openRow} onSelect={select} onPeek={onPeek} />}
        {more}
      </div>
      {editable && <datalist id="register-areas">{areas.map(a => <option key={a.id} value={a.name} />)}</datalist>}
      {suppliers.length > 0 && <datalist id="register-suppliers">{suppliers.map(s => <option key={s} value={s} />)}</datalist>}
      {nextCode && <datalist id="register-next-code"><option value={nextCode} /></datalist>}
      {editable && picked.length > 0 && <BulkBar picked={picked} all={rows} hidden={picked.filter(r => !inList.has(r.id)).length} areas={areas} busy={assigning} onAssign={assign} onPrint={() => setPrinting(true)}
        onDrop={ids => setSelected(old => { const next = new Set(old); ids.forEach(id => next.delete(id)); return next; })} onClear={() => setSelected(new Set())} />}
    </div>
    {detail}{notices}
    {printing && <LabelBatchDialog rows={picked} companyId={companyId} onClose={() => setPrinting(false)} />}
  </div>;
}
