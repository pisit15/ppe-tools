'use client';

export const dynamic = 'force-dynamic';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/components/AuthProvider';
import { refreshMenuCounts } from '@/components/PPEMenu';
import { button, input, PILE, press, primary, useMedia } from '@/components/ppe/stock/look';
import StockItemPanel, { draftOf, ProductFields, valuesOf, type ProductChanges } from '@/components/ppe/stock/StockItemPanel';
import { needOf, StockList, stockOf, StockTable, type Sort, type SortKey } from '@/components/ppe/stock/StockRows';
import StockStatus, { type Shown } from '@/components/ppe/stock/StockStatus';
import { dayText, numberText, periodText, type StockContext } from '@/components/ppe/stock/text';
import { useCompanyNames } from '@/components/useCompanyNames';
import { PPE_TYPES } from '@/lib/constants';
import { lastCompleteMonth, leadTimeDays, monthKey, orderMonths, orderPeriodLabel } from '@/lib/ppe-order';
import { buildStockItems, dayISO, dayNumber, groupModels, runOutWeek, stockRows, TO_ORDER, type StockItem, type StockRow } from '@/lib/ppe-stock';
import type { PPEOrderRemark, PPEOrderSettings, PPEProduct, PPEStockSummary, PPETransaction } from '@/lib/types';

const ALL_ROWS = '20000';
const FIRST_ROWS = 24;
const MORE_ROWS = 200;
/** Each product is saved on its own, so one press never changes more than this many. */
const MOST_AT_ONCE = 200;

type Catalogue = { products: PPEProduct[]; stocks: PPEStockSummary[]; settings: PPEOrderSettings | null };
type Movements = { endMonth: string; transactions: PPETransaction[]; remarks: PPEOrderRemark[] };
type Toast = { text: string; failed?: boolean; undo?: () => void };
/** What the list shows. A search looks through every active product, except among the switched-off ones. */
type View = { shown: Shown; week: number; query: string; type: string; sort: Sort | null; limit: number };

async function read<T>(path: string, query: Record<string, string>, signal: AbortSignal): Promise<T> {
  const response = await fetch(`${path}?${new URLSearchParams(query)}`, { cache: 'no-store', signal });
  const payload = await response.json();
  if (!response.ok || payload.error || !Object.hasOwn(payload, 'data')) throw new Error(`Unable to read ${path}`);
  return payload.data as T;
}

export default function PPEStockPage() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const company = (user?.role === 'admin' ? searchParams.get('company_id') || 'all' : user?.companyId) || '';
  if (!company) return <p role="status" className="py-16 text-center text-sm text-[#5B6470]">กำลังโหลดข้อมูลผู้ใช้งาน…</p>;
  return <Stock key={company} company={company === 'admin' ? 'all' : company} ownName={user?.companyId === company ? user.companyName : ''} />;
}

function Stock({ company, ownName }: { company: string; ownName: string }) {
  const everyCompany = company === 'all';
  const names = useCompanyNames(!ownName);
  const nameOf = (id: string) => names?.(id) || id.toUpperCase();
  const wide = useMedia('(min-width: 768px)');
  const beside = useMedia('(min-width: 1280px)');
  const [clock] = useState(() => {
    const now = new Date();
    const [year, month] = [now.getFullYear(), now.getMonth()];
    return {
      today: dayNumber(`${monthKey(year, month)}-${String(now.getDate()).padStart(2, '0')}`),
      month: monthKey(year, month), complete: lastCompleteMonth(year, month),
      monthly: Array.from({ length: 6 }, (_, index) => monthKey(year, month - 5 + index)),
      choices: Array.from({ length: 18 }, (_, index) => monthKey(year, month - index)),
    };
  });
  const [endMonth, setEndMonth] = useState(clock.complete);
  const months = useMemo(() => orderMonths(endMonth), [endMonth]);
  const firstDay = `${months[0] < clock.monthly[0] ? months[0] : clock.monthly[0]}-01`;

  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [movements, setMovements] = useState<Movements | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const query = { company_id: company };
    Promise.all([
      read<PPEProduct[]>('/api/ppe/products', { ...query, limit: ALL_ROWS }, controller.signal),
      read<PPEStockSummary[]>('/api/ppe/stock', { ...query, limit: ALL_ROWS }, controller.signal),
      read<PPEOrderSettings | null>('/api/ppe/order-settings', query, controller.signal),
    ]).then(([products, stocks, settings]) => setCatalogue({ products, stocks, settings }))
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [company, attempt]);
  useEffect(() => {
    const controller = new AbortController();
    const query = { company_id: company };
    Promise.all([
      read<PPETransaction[]>('/api/ppe/transactions', { ...query, limit: ALL_ROWS, start_date: firstDay }, controller.signal),
      read<PPEOrderRemark[]>('/api/ppe/order-remarks', { ...query, period: endMonth }, controller.signal),
    ]).then(([transactions, remarks]) => setMovements({ endMonth, transactions, remarks }))
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [company, endMonth, firstDay, attempt]);

  const leadDays = leadTimeDays(catalogue?.settings || null);
  const ready = catalogue && movements?.endMonth === endMonth;
  const items = useMemo(() => ready ? buildStockItems({ ...catalogue, transactions: movements.transactions, remarks: movements.remarks, months, monthly: clock.monthly, leadDays }) : [], [ready, catalogue, movements, months, clock, leadDays]);
  const active = useMemo(() => items.filter(item => item.pile !== 'off'), [items]);
  const off = useMemo(() => items.filter(item => item.pile === 'off'), [items]);
  const models = useMemo(() => ({ active: groupModels(active), off: groupModels(off) }), [active, off]);
  const movementsOf = useMemo(() => {
    const map = new Map<string, PPETransaction[]>();
    movements?.transactions.forEach(row => map.set(row.product_id, [...(map.get(row.product_id) || []), row]));
    return map;
  }, [movements]);
  const context: StockContext = {
    today: clock.today, leadDays, endMonth, period: periodText(endMonth), monthly: clock.monthly, firstDay,
    companyName: everyCompany ? nameOf : undefined,
  };

  const [chosen, setChosen] = useState<Partial<View>>({});
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [openId, setOpenId] = useState('');
  const [adding, setAdding] = useState(false);
  const needs = active.some(item => TO_ORDER.includes(item.pile));
  // "Show all" lists every product of one company at once; only every company together still comes in parts.
  const view: View = { shown: needs ? 'need' : 'rest', week: -1, query: '', type: '', sort: null, limit: chosen.shown === 'all' ? FIRST_ROWS + MORE_ROWS : FIRST_ROWS, ...chosen };
  const show = (change: Partial<View>) => {
    setChosen({ shown: view.shown, ...change });
    setPicked(new Set());
    setOpenId('');
  };
  const query = view.query.trim().toLocaleLowerCase();
  const among = view.shown === 'off' ? off : active;
  const matches = (item: StockItem) => `${item.name} ${item.product.item_code || ''} ${typeText(item.product.type)} ${everyCompany ? nameOf(item.companyId) : ''}`.toLocaleLowerCase().includes(query);
  const found = among.filter(item => {
    if (query) return matches(item);
    if (view.shown === 'off') return true;
    if (view.week >= 0) return runOutWeek(item) === view.week;
    if (view.shown === 'all') return true;
    if (view.shown === 'need') return TO_ORDER.includes(item.pile);
    if (view.shown === 'rest') return !TO_ORDER.includes(item.pile);
    return item.pile === view.shown;
  });
  const types = PPE_TYPES.map(type => ({ ...type, count: found.filter(item => item.product.type === type.value).length })).filter(type => type.count).sort((a, b) => b.count - a.count);
  const listed = view.type ? found.filter(item => item.product.type === view.type) : found;
  const rows = sortRows(stockRows(view.shown === 'off' ? models.off : models.active, new Set(listed.map(item => item.id))), view.sort);
  const offCount = query ? off.filter(matches).length : off.length;
  const title = `${query ? `${view.shown === 'off' ? 'ปิดใช้งานแล้ว ' : ''}ค้นหา “${view.query.trim()}”`
    : view.shown === 'off' ? 'ปิดใช้งานแล้ว' : view.week >= 0 ? `หมดในสัปดาห์ ${dayText(clock.today + view.week * 7, clock.today)}`
    : view.shown === 'all' ? 'ทั้งหมด' : view.shown === 'need' ? 'ต้องสั่ง' : view.shown === 'rest' ? 'ยังไม่ต้องสั่ง' : PILE[view.shown].label} ${numberText(listed.length)} รายการ${rows.length < listed.length ? ` ใน ${numberText(rows.length)} รุ่น` : ''}`;
  const more = rows.length - view.limit;
  const pickedItems = rows.filter(row => picked.has(row.model.key)).flatMap(row => row.hits);

  const [toast, setToast] = useState<Toast | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.undo ? 10000 : 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  /** Saves each product on its own and shows the ones that were saved. Returns the ids that failed. */
  const saveProducts = useCallback(async (changes: { id: string; values: ProductChanges }[]): Promise<Set<string>> => {
    const saved = new Map<string, ProductChanges>();
    const waiting = [...changes];
    setSaving(true);
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        const { id, values } = next;
        try {
          const response = await fetch('/api/ppe/products', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...values }) });
          if (response.ok) saved.set(id, values);
        } catch { /* counted as failed below */ }
      }
    }));
    setSaving(false);
    setCatalogue(current => current && { ...current, products: current.products.map(product => saved.has(product.id) ? { ...product, ...saved.get(product.id) } : product) });
    if (saved.size) refreshMenuCounts();
    return new Set(changes.map(change => change.id).filter(id => !saved.has(id)));
  }, []);

  /** Changes one setting of several products at once, and offers to take it back. */
  async function change(list: StockItem[], values: ProductChanges, done: (count: string) => string) {
    const before = list.map(({ product }) => ({ id: product.id, values: Object.fromEntries(Object.keys(values).map(key => [key, key === 'can_reorder' ? product.can_reorder !== false : key === 'is_active' ? product.is_active !== false : product[key as keyof PPEProduct]])) as ProductChanges }));
    const failures = await saveProducts(list.map(item => ({ id: item.id, values })));
    const saved = before.filter(entry => !failures.has(entry.id));
    setPicked(new Set());
    if (!saved.length) { setToast({ text: 'บันทึกไม่สำเร็จ กรุณาลองใหม่', failed: true }); return false; }
    setToast({
      text: `${done(`${numberText(saved.length)} รายการ`)}${failures.size ? ` อีก ${numberText(failures.size)} รายการบันทึกไม่สำเร็จ` : ''}`, failed: failures.size > 0,
      undo: async () => {
        setToast(null);
        const kept = await saveProducts(saved);
        setToast(kept.size ? { text: `เลิกทำไม่สำเร็จ ${numberText(kept.size)} รายการ`, failed: true } : { text: 'กลับเป็นเหมือนเดิมแล้ว' });
      },
    });
    return true;
  }
  const switchOff = (list: StockItem[]) => change(list, { is_active: false }, count => `ปิดใช้งานแล้ว ${count} ประวัติเดิมยังอยู่`);
  const switchOn = (list: StockItem[]) => change(list, { is_active: true }, count => `เปิดใช้งานแล้ว ${count}`);
  async function saveItem(item: StockItem, values: ProductChanges): Promise<boolean> {
    if (values.is_active !== undefined) {
      const saved = await (values.is_active ? switchOn : switchOff)([item]);
      if (saved) setOpenId('');
      return saved;
    }
    const saved = !(await saveProducts([{ id: item.id, values }])).size;
    setToast(saved ? { text: `บันทึก “${values.name || item.name}” แล้ว` } : { text: 'บันทึกไม่สำเร็จ กรุณาลองใหม่', failed: true });
    return saved;
  }
  function added(product: PPEProduct) {
    setCatalogue(current => current && { ...current, products: [...current.products, product] });
    setAdding(false);
    show({ shown: 'rest', query: product.name });
    setOpenId(product.id);
    setToast({ text: `เพิ่ม “${product.name}” แล้ว` });
    refreshMenuCounts();
  }

  const openItem = items.find(item => item.id === openId);
  const openModel = openItem && [...models.active, ...models.off].find(model => model.items.some(item => item.id === openId));
  const panel = openItem && openModel && (
    <StockItemPanel key={openModel.key} item={openItem} model={openModel} movements={movementsOf.get(openId) || []} context={context}
      onOpen={setOpenId} onSave={saveItem} onClose={() => setOpenId('')} inRow={!beside} withSizes={beside || !wide} />
  );
  const open = (id: string) => setOpenId(current => current === id ? '' : id);
  const lastOut = items.reduce((last, item) => item.lastOut > last && item.lastOut <= dayISO(clock.today) ? item.lastOut : last, '');
  const daysAgo = lastOut ? clock.today - dayNumber(lastOut) : 0;
  const companyName = everyCompany ? 'ทุกบริษัท' : ownName || nameOf(company);
  const link = (path: string) => `${path}?company_id=${encodeURIComponent(company)}`;

  return (
    <div className="mx-auto max-w-[1600px] space-y-3.5 text-sm text-[#1D1D1F]">
      <header className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <h1 className="mr-1.5 text-[22px] font-bold leading-10 max-md:flex-1">สต็อก PPE <span className="max-md:hidden">{companyName}</span></h1>
        <span className="rounded-lg bg-[#EEF1F4] px-3 py-1.5 font-semibold md:hidden">{companyName}</span>
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[#5B6470] max-xl:order-last max-xl:w-full">
          {!everyCompany && lastOut && <span className="max-md:hidden">บันทึกเบิกถึงวันที่ {dayText(lastOut, clock.today)} ({daysAgo ? `${numberText(daysAgo)} วันก่อน` : 'วันนี้'})</span>}
          <label className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">คำนวณจากยอดเบิก
            <select aria-label="ช่วงการใช้งาน" value={endMonth} onChange={event => { setEndMonth(event.target.value); setFailed(false); show({}); }} className={`h-9 min-w-0 rounded-lg border border-[#D5DAE0] bg-white px-2 text-[#1D1D1F] ${press}`}>
              {clock.choices.map(month => <option key={month} value={month}>{orderPeriodLabel(month, clock.month)}</option>)}
            </select>
          </label>
        </p>
        {!everyCompany && <div className="ml-auto flex gap-2 max-md:hidden"><Link href={link('/ppe/stock-in')} className={button}>รับเข้า</Link><Link href={link('/ppe/stock-out')} className={primary}>เบิกออก</Link></div>}
      </header>

      {failed ? (
        <div role="alert" className="rounded-[10px] bg-[#FBE3E2] px-5 py-8 text-center"><p className="font-semibold text-[#B3282D]">โหลดข้อมูลไม่สำเร็จ</p><p className="mt-1">ยังแสดงยอดของบริษัทและช่วงนี้ไม่ได้</p><button type="button" onClick={() => { setFailed(false); setAttempt(value => value + 1); }} className={`mt-4 ${button}`}>ลองอีกครั้ง</button></div>
      ) : !ready ? <p role="status" className="py-16 text-center text-[#5B6470]">กำลังโหลดสต็อก…</p> : <>
        <StockStatus items={active} context={context} shown={query || view.week >= 0 ? '' : view.shown} week={query ? -1 : view.week} onShow={shown => show({ shown })} onWeek={week => show({ week })} />

        <div className="flex flex-wrap items-center gap-2">
          <h2 aria-live="polite" className="mr-1.5 text-[15px] font-semibold max-md:order-last max-md:grow">{title}</h2>
          {!query && active.length > 0 && (view.shown !== 'all' || view.week >= 0) && <button type="button" onClick={() => show({ shown: 'all' })} className={`max-md:order-last ${button}`}>ดูทั้งหมด {numberText(active.length)} รายการ</button>}
          {types.length > 1 && <div role="group" aria-label="ประเภทสินค้า" className="flex flex-wrap gap-2 max-md:hidden">{types.map(type => <button key={type.value} type="button" aria-pressed={view.type === type.value} onClick={() => show({ week: view.week, query: view.query, type: view.type === type.value ? '' : type.value })} className={`min-h-[34px] rounded-full border px-3 text-[13px] ${press} ${view.type === type.value ? 'border-[#1F2A37] bg-[#1F2A37] text-white' : 'border-[#D5DAE0] bg-white hover:bg-[#F6F8FA]'}`}>{type.label} {numberText(type.count)}</button>)}</div>}
          <div className="flex gap-2 max-md:w-full md:ml-auto">
            <input type="search" aria-label="ค้นหาสินค้า" placeholder="ค้นหาสินค้า" value={view.query} onChange={event => show({ query: event.target.value })} className={`${input} w-full md:w-[180px]`} />
            {!everyCompany && <button type="button" aria-expanded={adding} onClick={() => setAdding(value => !value)} className={`max-md:hidden ${button}`}>เพิ่มสินค้า</button>}
          </div>
        </div>
        {adding && <AddProduct company={company} onAdded={added} onClose={() => setAdding(false)} onFailed={() => setToast({ text: 'เพิ่มสินค้าไม่สำเร็จ กรุณาลองใหม่', failed: true })} />}

        {wide && pickedItems.length > 0 && <PickedBar items={pickedItems} rows={picked.size} saving={saving} off={view.shown === 'off'} onClear={() => setPicked(new Set())}
          onReorder={value => change(pickedItems, { can_reorder: value }, count => `${value ? 'ให้สั่งเพิ่มได้แล้ว' : 'ตั้งเป็นไม่สั่งเพิ่มแล้ว'} ${count}`)} onSwitch={on => (on ? switchOn : switchOff)(pickedItems)} />}

        <div className="flex items-start gap-3.5">
          <section aria-label="รายการสินค้า" className={`min-w-0 flex-1 ${wide ? 'overflow-x-auto rounded-[10px] border border-[#DDE1E6]' : ''}`}>
            {rows.length === 0 ? <p className="px-4 py-9 text-center text-[#5B6470]">{query ? 'ไม่พบสินค้าที่ค้นหา' : items.length === 0 ? 'ยังไม่มีสินค้าในบริษัทนี้' : view.shown === 'need' ? 'ไม่มีรายการที่ต้องสั่ง' : 'ไม่มีรายการในกองนี้'}</p>
              : wide ? <StockTable rows={rows.slice(0, view.limit)} context={context} openId={openId} onOpen={open} detail={beside ? null : panel} sort={view.sort} onSort={key => show({ ...view, sort: nextSort(view.sort, key) })}
                picked={picked} onPick={key => setPicked(current => { const next = new Set(current); if (!next.delete(key)) next.add(key); return next; })}
                allPicked={picked.size === rows.length} onPickAll={() => setPicked(current => current.size === rows.length ? new Set() : new Set(rows.map(row => row.model.key)))} />
              : <StockList rows={rows.slice(0, view.limit)} context={context} openId={openId} onOpen={open} detail={panel} />}
            {more > 0 && <div className="border-t border-[#E6E9ED] p-2.5 text-center"><button type="button" onClick={() => setChosen({ ...view, limit: view.limit + MORE_ROWS })} className={button}>{more <= MORE_ROWS ? `ดูอีก ${numberText(more)} รุ่น` : `ดูอีก ${MORE_ROWS} จาก ${numberText(more)} รุ่น`}</button></div>}
          </section>
          {beside && panel && <aside aria-label="รายละเอียดสินค้า" className="sticky top-6 max-h-[calc(100dvh-48px)] w-[380px] shrink-0 overflow-y-auto overscroll-contain rounded-[10px] [scrollbar-width:thin] border border-[#C3CAD2] px-4 pb-4 pt-3.5">{panel}</aside>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {view.shown !== 'off' && offCount > 0 && <button type="button" onClick={() => show({ shown: 'off', query: view.query })} className={`min-h-10 rounded px-1 text-[#2F5B88] underline-offset-[3px] hover:underline ${press}`}>ดูที่ปิดใช้งานแล้ว {numberText(offCount)} รายการ</button>}
          {!everyCompany && <button type="button" aria-expanded={adding} onClick={() => setAdding(value => !value)} className={`ml-auto md:hidden ${button}`}>เพิ่มสินค้า</button>}
        </div>
      </>}

      {toast && <div role="status" className="fixed bottom-24 left-1/2 z-50 flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-3 rounded-lg bg-[#1F2A37] py-2 pl-4 pr-2 text-white shadow-lg md:bottom-6">
        <span className={toast.failed ? 'text-[#FFC9C6]' : ''}>{toast.text}</span>
        {toast.undo && <button type="button" onClick={toast.undo} className={`min-h-10 rounded-md border border-[#55657A] px-3.5 font-semibold ${press}`}>เลิกทำ</button>}
        <button type="button" onClick={() => setToast(null)} className={`min-h-10 rounded-md px-2.5 text-[#D6DEE8] ${press}`}>ปิด</button>
      </div>}
    </div>
  );
}

const typeText = (type: string) => PPE_TYPES.find(item => item.value === type)?.label || type;

/** First press sorts one way, the second the other way, the third goes back to the most urgent first. */
function nextSort(sort: Sort | null, key: SortKey): Sort | null {
  const first = key === 'need' || key === 'stock';
  if (sort?.key !== key) return { key, descending: first };
  return sort.descending === first ? { key, descending: !first } : null;
}

function sortRows(rows: StockRow[], sort: Sort | null): StockRow[] {
  if (!sort) return rows;
  const direction = sort.descending ? -1 : 1;
  if (sort.key === 'name') return [...rows].sort((a, b) => a.model.name.localeCompare(b.model.name, 'th') * direction);
  const value = { stock: stockOf, need: needOf, days: (row: StockRow) => row.worst.days }[sort.key];
  // Products nobody used have no number of days, and stay last whichever way the list is sorted.
  return [...rows].sort((a, b) => {
    const [first, second] = [value(a), value(b)];
    return first === null || second === null ? Number(first === null) - Number(second === null) : (first - second) * direction;
  });
}

function PickedBar({ items, rows, saving, off, onClear, onReorder, onSwitch }: { items: StockItem[]; rows: number; saving: boolean; off: boolean; onClear: () => void; onReorder: (value: boolean) => void; onSwitch: (on: boolean) => void }) {
  const held = items.filter(item => item.stock > 0).length;
  const tooMany = items.length > MOST_AT_ONCE;
  const noReorder = items.every(item => item.product.can_reorder === false);
  return (
    <div role="group" aria-label="ทำกับรายการที่เลือก" className="flex flex-wrap items-center gap-2 rounded-lg bg-[#E3EBF3] py-2 pl-4 pr-2">
      <p className="flex-1"><strong className="font-semibold">เลือกไว้ {numberText(rows)} รุ่น {numberText(items.length)} รายการ</strong>{tooMany ? ` ทำได้ครั้งละไม่เกิน ${MOST_AT_ONCE} รายการ` : held && !off ? ` ยังมีของเหลืออยู่ ${numberText(held)} รายการ` : ''}</p>
      {off ? <button type="button" disabled={saving || tooMany} onClick={() => onSwitch(true)} className={button}>เปิดใช้งานอีกครั้ง</button> : <>
        <button type="button" disabled={saving || tooMany} onClick={() => onReorder(noReorder)} className={button}>{noReorder ? 'ให้สั่งเพิ่มได้' : 'ตั้งเป็นไม่สั่งเพิ่ม'}</button>
        <button type="button" disabled={saving || tooMany} onClick={() => onSwitch(false)} className={button}>ปิดใช้งาน</button>
      </>}
      <button type="button" disabled={saving} onClick={onClear} className={button}>{saving ? 'กำลังบันทึก…' : 'ไม่เลือก'}</button>
    </div>
  );
}

function AddProduct({ company, onAdded, onClose, onFailed }: { company: string; onAdded: (product: PPEProduct) => void; onClose: () => void; onFailed: () => void }) {
  const [draft, setDraft] = useState(draftOf);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { form.current?.querySelector('input')?.focus(); }, []);
  async function submit() {
    setBusy(true);
    try {
      const { name, type, unit, min_stock, image_url, can_reorder } = valuesOf(draft);
      const response = await fetch('/api/ppe/products', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company_id: company, name, type, unit, min_stock, image_url, can_reorder }) });
      if (!response.ok) throw new Error('Unable to add product');
      onAdded((await response.json()).data as PPEProduct);
    } catch { onFailed(); setBusy(false); }
  }
  return (
    <form ref={form} aria-label="เพิ่มสินค้า" onSubmit={event => { event.preventDefault(); void submit(); }} className="grid max-w-3xl grid-cols-1 gap-2.5 rounded-[10px] bg-[#F6F8FA] p-4 sm:grid-cols-3">
      <ProductFields draft={draft} onChange={setDraft} adding />
      <div className="col-span-full flex gap-2"><button type="submit" disabled={busy} className={primary}>{busy ? 'กำลังบันทึก…' : 'บันทึก'}</button><button type="button" disabled={busy} onClick={onClose} className={button}>ยกเลิก</button></div>
    </form>
  );
}
