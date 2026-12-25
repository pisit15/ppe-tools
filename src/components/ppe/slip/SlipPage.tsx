'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/components/AuthProvider';
import EditTransactionModal from '@/components/EditTransactionModal';
import { refreshMenuCounts } from '@/components/PPEMenu';
import { button, input, press, useMedia } from '@/components/ppe/stock/look';
import { departmentText, numberText } from '@/components/ppe/stock/text';
import SearchableDropdown from '@/components/ui/SearchableDropdown';
import { useCompanyNames } from '@/components/useCompanyNames';
import { DEPARTMENTS, PPE_TYPES } from '@/lib/constants';
import { lastCompleteMonth, leadTimeDays, monthKey, orderMonths } from '@/lib/ppe-order';
import { busiestPeople, isIssueType, slipItems, slipsOf, takenOften, type Slip } from '@/lib/ppe-slip';
import { buildStockItems, dayISO, dayNumber, groupModels, TO_ORDER, type StockItem } from '@/lib/ppe-stock';
import type { PPEDepartment, PPEEmployee, PPEOrderRemark, PPEOrderSettings, PPEProduct, PPEStockSummary, PPETransaction, TransactionType } from '@/lib/types';
import ProductPicker, { availableOf, type Tab } from './ProductPicker';
import RecentSlips from './RecentSlips';
import SlipCard, { lineState, type Line } from './SlipCard';
import SlipDate, { weekdayText } from './SlipDate';

type Data = {
  products: PPEProduct[]; stocks: PPEStockSummary[]; settings: PPEOrderSettings | null; transactions: PPETransaction[]; remarks: PPEOrderRemark[];
  employees: PPEEmployee[]; departments: PPEDepartment[];
};
type Toast = { text: string; failed?: boolean; undo?: () => void };
const ALL_ROWS = '20000';
/** People, products and slips that are offered first come from the last half year. */
const RECENT_DAYS = 183;
const WORD: Record<TransactionType, string> = { stock_out: 'ใบเบิก', borrow: 'ใบยืม', stock_in: 'ใบรับเข้า', return: 'ใบรับคืน' };
const shortName = (name: string) => name.replace(/^(นางสาว|นาง|นาย|น\.ส\.)\s*/, '');
const shortDepartment = (name: string | null) => departmentText(name).replace(/^ฝ่าย\s+/, '');

async function read<T>(path: string, query: Record<string, string>, signal: AbortSignal): Promise<T> {
  const response = await fetch(`${path}?${new URLSearchParams(query)}`, { cache: 'no-store', signal });
  const payload = await response.json();
  if (!response.ok || payload.error || !Object.hasOwn(payload, 'data')) throw new Error(`Unable to read ${path}`);
  return payload.data as T;
}

/** Stock-out and stock-in: choose who (or which PO) and the day once, then as many products as needed. */
export default function SlipPage({ out }: { out: boolean }) {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const company = (user?.role === 'admin' ? searchParams.get('company_id') || 'all' : user?.companyId) || '';
  const product = searchParams.get('product_id') || '';
  if (!user || !company) return <p role="status" className="py-16 text-center text-sm text-[#5B6470]">กำลังโหลดข้อมูลผู้ใช้งาน…</p>;
  if (company === 'all' || company === 'admin') return <div className="text-sm text-[#1D1D1F]"><h1 className="text-[22px] font-bold leading-10">{out ? 'เบิกออก' : 'รับเข้า'}</h1><p className="mt-2 rounded-[10px] border border-[#DDE1E6] px-4 py-10 text-center text-[#5B6470]">เลือกบริษัทจากเมนูก่อน แล้วจึงบันทึก{out ? 'เบิกออก' : 'รับเข้า'}</p></div>;
  return <SlipForm key={`${company}|${product}`} out={out} company={company} product={product} recorder={user.displayName || user.username} ownName={user.companyId === company ? user.companyName : ''} />;
}

function SlipForm({ out, company, product, recorder, ownName }: { out: boolean; company: string; product: string; recorder: string; ownName: string }) {
  const names = useCompanyNames(!ownName);
  const companyName = ownName || names?.(company) || company.toUpperCase();
  const wide = useMedia('(min-width: 1280px)');
  const [clock] = useState(() => {
    const now = new Date();
    const [year, month] = [now.getFullYear(), now.getMonth()];
    const today = `${monthKey(year, month)}-${String(now.getDate()).padStart(2, '0')}`;
    return { today, endMonth: lastCompleteMonth(year, month), since: dayISO(dayNumber(today) - 365), recent: dayISO(dayNumber(today) - RECENT_DAYS) };
  });
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reload = () => setAttempt(value => value + 1);

  const [type, setType] = useState<TransactionType>(out ? 'stock_out' : 'stock_in');
  const [date, setDate] = useState(clock.today);
  const [person, setPerson] = useState('');
  const [department, setDepartment] = useState('');
  const [byDepartment, setByDepartment] = useState(false);
  const [po, setPo] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>(product ? [{ id: product, quantity: '' }] : []);
  const [tab, setTab] = useState('');
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<PPETransaction | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.undo ? 10000 : 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const controller = new AbortController();
    const get = <T,>(path: string, more: Record<string, string> = {}) => read<T>(`/api/ppe/${path}`, { company_id: company, ...more }, controller.signal);
    Promise.all([
      get<PPEProduct[]>('products', { limit: ALL_ROWS }), get<PPEStockSummary[]>('stock', { limit: ALL_ROWS }), get<PPEOrderSettings | null>('order-settings'),
      get<PPETransaction[]>('transactions', { limit: ALL_ROWS, start_date: clock.since }), get<PPEOrderRemark[]>('order-remarks', { period: clock.endMonth }),
      get<PPEEmployee[]>('employees'), get<PPEDepartment[]>('departments'),
    ]).then(([products, stocks, settings, transactions, remarks, employees, departments]) => { setData({ products, stocks, settings, transactions, remarks, employees, departments }); setFailed(false); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [company, clock, attempt]);

  const items = useMemo(() => data ? buildStockItems({ ...data, months: orderMonths(clock.endMonth), monthly: [], leadDays: leadTimeDays(data.settings) }).filter(item => item.pile !== 'off') : [], [data, clock]);
  const itemById = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);
  const slips = useMemo(() => slipsOf(data?.transactions || []), [data]);
  const recent = useMemo(() => slips.filter(slip => slip.date >= clock.recent), [slips, clock]);
  const employees = useMemo(() => new Map((data?.employees || []).map(employee => [employee.employee_code, employee])), [data]);
  const often = useMemo(() => takenOften(recent, out ? person : ''), [recent, out, person]);
  const frequent = useMemo(() => busiestPeople(recent).flatMap(code => employees.get(code) || []).slice(0, 4), [recent, employees]);
  const chosen = employees.get(person);
  const departments = useMemo(() => {
    const used = [...(data?.departments || []).map(item => item.name), ...(data?.employees || []).map(item => (item.department || '').trim()), department].filter(Boolean);
    const all = used.length ? used : DEPARTMENTS.map(item => item.value);
    return [...new Set(all)].map(value => ({ value, label: departmentText(value) })).sort((a, b) => a.label.localeCompare(b.label, 'th'));
  }, [data, department]);

  const need = (item: StockItem) => TO_ORDER.includes(item.pile) || item.pile === 'wait';
  const ordering = type === 'stock_in' && items.some(need);
  const tabs: Tab[] = [...(ordering ? [{ key: 'need', label: 'ที่ต้องสั่ง' }] : often.size ? [{ key: 'often', label: 'เบิกบ่อย' }] : []), { key: 'all', label: out ? 'ทุกรายการที่มีของ' : 'ทุกรายการ' }];
  const view = tabs.some(item => item.key === tab) ? tab : tabs[0].key;
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const models = useMemo(() => {
    const rank = new Map([...often.keys()].map((id, index) => [id, index]));
    const found = (item: StockItem) => {
      if (words.length) { const text = `${item.name} ${item.product.item_code || ''} ${PPE_TYPES.find(entry => entry.value === item.product.type)?.label || ''}`.toLocaleLowerCase(); return words.every(word => text.includes(word)); }
      return view === 'often' ? rank.has(item.id) : view === 'need' ? need(item) : !out || item.stock > 0;
    };
    const order = (list: StockItem[]) => Math.min(...list.map(item => view === 'often' ? rank.get(item.id) ?? 1e6 : view === 'need' ? (need(item) ? -item.row.usage3 : 1e6) : 0));
    return groupModels(items)
      .map(model => ({ ...model, items: model.items.filter(item => !item.duplicate && (!out || item.pile !== 'never')) }))
      .filter(model => model.items.some(found))
      .map(model => ({ model, order: words.length ? 0 : order(model.items) }))
      .sort((a, b) => a.order - b.order || a.model.name.localeCompare(b.model.name, 'th')).map(entry => entry.model);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the words are the query
  }, [items, often, view, query, out]);

  const list = useRef<HTMLUListElement>(null);
  const [focusOn, setFocusOn] = useState('');
  useEffect(() => {
    if (!focusOn) return;
    const field = list.current?.querySelector<HTMLInputElement>(`[data-line="${CSS.escape(focusOn)}"]`);
    field?.focus({ preventScroll: true });
    field?.closest('li')?.scrollIntoView({ block: wide ? 'nearest' : 'center' });
    field?.select();
  }, [focusOn, wide]);
  const valid = lines.filter(line => itemById.has(line.id));
  const change = (next: Line[]) => { setLines(next); setError(''); };
  const remove = (id: string) => { change(lines.filter(line => line.id !== id)); setFocusOn(''); };
  const toggle = (item: StockItem) => {
    if (lines.some(line => line.id === item.id)) return remove(item.id);
    const last = out && person ? often.get(item.id) || 0 : 0;
    const quantity = last && last <= availableOf(item) ? String(last) : '';
    change([...lines, { id: item.id, quantity }]);
    // Below 1280 px the slip stands above the list: go there only when a quantity must be typed.
    setFocusOn(wide || !quantity ? item.id : '');
  };
  const pickPerson = (code: string) => { setPerson(code); setDepartment(employees.get(code)?.department?.trim() || ''); setByDepartment(false); setTab(''); setError(''); };
  /** The department follows the person. It is asked for when that is unknown: no list of people, or a person without one. */
  const mustPickDepartment = !data?.employees.length || Boolean(chosen && !chosen.department?.trim());
  const past = out && person ? slips.filter(slip => isIssueType(slip.type) && slip.employeeCode === person).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4) : [];
  const reuse = (slip: Slip) => {
    const next = slipItems(slip).filter(item => itemById.has(item.product_id)).map(item => ({ id: item.product_id, quantity: String(item.quantity) }));
    const before = lines;
    const gone = slipItems(slip).length - next.length;
    change(next);
    setFocusOn('');
    setToast({ text: `ใส่ตามใบ ${weekdayText(slip.date, clock.today)} แล้ว ${next.length} รายการ${gone ? ` อีก ${gone} รายการปิดใช้งานแล้ว` : ''}`, undo: before.length ? () => { change(before); setToast(null); } : undefined });
  };

  const states = valid.map(line => lineState(line, itemById.get(line.id)!, out));
  const blank = states.filter(state => !state.good).length;
  const over = states.filter(state => state.over).length;
  const word = WORD[type];
  const reason = !valid.length ? 'ยังไม่มีรายการในใบ' : out && !person && !department ? 'เลือกผู้เบิกหรือฝ่ายก่อน' : over ? `ของไม่พอ ${over} รายการ` : blank ? `ยังไม่ได้ใส่จำนวน ${blank} รายการ` : '';
  const who = out ? [shortDepartment(department), chosen && shortName(chosen.name)].filter(Boolean).join(' ') : po.trim();

  async function save() {
    setSaving(true);
    setError('');
    const kept = { lines: valid, notes };
    try {
      const response = await fetch('/api/ppe/transactions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: company, transaction_type: type, transaction_date: date, employee_code: out ? person || null : null, department: out ? department || null : null, po_number: out ? null : po.trim() || null, notes: notes.trim() || null, items: valid.map(line => ({ product_id: line.id, quantity: Number(line.quantity) })) }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) { setError(result.error || 'บันทึกไม่สำเร็จ ยังไม่มีรายการใดถูกบันทึก กรุณาลองใหม่'); reload(); return; }
      const ids = result.data.ids as string[];
      setLines([]);
      setNotes('');
      setQuery('');
      setFocusOn('');
      setToast({ text: `บันทึก${word} ${weekdayText(date, clock.today)} ${who} แล้ว ${ids.length} รายการ`, undo: () => undo(ids, kept) });
      reload();
      refreshMenuCounts();
    } catch {
      // Without an answer it is unknown whether the slip was stored, so do not invite a second press.
      setError('การเชื่อมต่อขาดระหว่างบันทึก ดูที่ “บันทึกล่าสุด” ก่อนว่ามีใบนี้แล้วหรือยัง ถ้ายังไม่มีจึงกดบันทึกอีกครั้ง');
      reload();
    } finally { setSaving(false); }
  }
  async function undo(ids: string[], kept: { lines: Line[]; notes: string }) {
    setToast({ text: 'กำลังเลิกทำ…' });
    let left = 0;
    for (const id of ids) {
      try { if (!(await fetch(`/api/ppe/transactions/${id}`, { method: 'DELETE' })).ok) left += 1; } catch { left += 1; }
    }
    if (left) setToast({ text: `เลิกทำไม่สำเร็จ ${left} จาก ${ids.length} รายการ แก้ไขได้ที่ “บันทึกล่าสุด”`, failed: true });
    else { setLines(kept.lines); setNotes(kept.notes); setToast({ text: 'เลิกทำแล้ว รายการกลับมาอยู่ในใบ' }); }
    reload();
    refreshMenuCounts();
  }

  const mine = slips.filter(slip => isIssueType(slip.type) === out);
  const orders = [...new Set(mine.map(slip => slip.po).filter(value => /^[\w/-]{4,}$/.test(value)))].slice(0, 3);
  const kinds: { key: TransactionType; label: string }[] = out ? [{ key: 'stock_out', label: 'เบิก' }, { key: 'borrow', label: 'ยืม' }] : [{ key: 'stock_in', label: 'รับเข้า' }, { key: 'return', label: 'รับคืน' }];
  const box = 'min-w-0 border-[#E6E9ED] px-3.5 pb-3 pt-2.5';
  const caption = 'mb-1.5 text-[12.5px] text-[#5B6470]';

  if (failed && !data) return <div role="alert" className="rounded-[10px] bg-[#FBE3E2] px-5 py-8 text-center text-sm"><p className="font-semibold text-[#B3282D]">โหลดข้อมูลไม่สำเร็จ</p><button type="button" onClick={reload} className={`mt-4 ${button}`}>ลองอีกครั้ง</button></div>;
  if (!data) return <p role="status" className="py-16 text-center text-sm text-[#5B6470]">กำลังโหลดรายการสินค้า…</p>;

  const card = (
    <SlipCard out={out} title={word} subtitle={[who, weekdayText(date, clock.today)].filter(Boolean).join(' ')} lines={valid} itemOf={id => itemById.get(id)} list={list}
      onChange={(id, quantity) => change(lines.map(line => line.id === id ? { ...line, quantity } : line))} onRemove={remove} notes={notes} onNotes={setNotes}
      recorder={recorder} reason={reason} saveLabel={`บันทึก${word} ${numberText(valid.length)} รายการ`} saving={saving} error={error} onSave={save} />
  );
  const picker = (
    <ProductPicker key={type} out={out} models={models} tabs={tabs} tab={view} onTab={key => { setTab(key); setQuery(''); }} query={query} onQuery={setQuery} inSlip={new Set(lines.map(line => line.id))} onToggle={toggle} first={wide ? 14 : 8}
      lastLabel={ordering ? 'ต้องสั่ง' : out && person ? 'ครั้งก่อน' : ''} lastOf={item => ordering ? item.need : out && person ? often.get(item.id) || 0 : 0}
      empty={query ? 'ไม่พบสินค้าที่ค้นหา' : !items.length ? 'ยังไม่มีสินค้าในบริษัทนี้' : 'ยังไม่มีสินค้าที่มีของ ให้รับเข้าก่อน'} />
  );

  return (
    <div className="mx-auto max-w-[1600px] space-y-3.5 text-sm text-[#1D1D1F] max-md:pb-16">
      <header className="flex flex-wrap items-baseline gap-x-3"><h1 className="text-[22px] font-bold leading-10">{out ? 'เบิกออก' : 'รับเข้า'} PPE {companyName}</h1><p className="text-[#5B6470]">{out ? 'ใบเดียวใส่ได้หลายรายการ บันทึกครั้งเดียว' : 'PO เดียวใส่ได้หลายรายการ บันทึกครั้งเดียว'}</p></header>

      <section aria-label="ข้อมูลของใบ" className="flex flex-col rounded-[10px] border border-[#DDE1E6] divide-[#E6E9ED] max-xl:divide-y xl:flex-row xl:divide-x">
        {out ? (
          <div className={`flex-1 ${box}`}>
            <div className="mb-1.5 flex items-center justify-between text-[12.5px] text-[#5B6470]"><p>ผู้เบิก</p>
              {!mustPickDepartment && <button type="button" aria-expanded={byDepartment} onClick={() => setByDepartment(value => !value)} className={`-my-2 min-h-9 rounded px-1 font-medium text-[#2F5B88] underline-offset-[3px] hover:underline ${press}`}>{chosen ? 'เปลี่ยนฝ่าย' : 'ใส่แค่ฝ่าย'}</button>}
            </div>
            {data.employees.length > 0 && <div className="grid grid-cols-2 gap-1.5 md:flex md:flex-wrap xl:flex-nowrap">
              {frequent.map(employee => { const on = person === employee.employee_code; return (
                <button key={employee.employee_code} type="button" aria-pressed={on} title={`${employee.name} ${departmentText(employee.department)}`} onClick={() => pickPerson(on ? '' : employee.employee_code)} className={`min-h-[46px] min-w-0 rounded-lg border px-3 py-1 text-left leading-tight md:max-w-[200px] md:shrink md:grow md:basis-[130px] ${press} ${on ? 'border-[#1F2A37] bg-[#1F2A37] text-white' : 'border-[#D5DAE0] hover:bg-[#F6F8FA]'}`}>
                  <strong className="block truncate font-semibold">{shortName(employee.name)}</strong><span className={`block truncate text-[12.5px] ${on ? 'text-[#D6DEE8]' : 'text-[#5B6470]'}`}>{shortDepartment(employee.department) || employee.employee_code}</span>
                </button>
              ); })}
              <div className="min-w-0 max-md:col-span-2 md:max-w-[240px] md:shrink md:grow md:basis-[130px]"><SearchableDropdown ariaLabel="เลือกผู้เบิก" value={frequent.some(employee => employee.employee_code === person) ? 'above' : person} placeholder={frequent.length ? 'คนอื่น' : 'เลือกผู้เบิก'} searchPlaceholder="พิมพ์ชื่อ รหัส หรือฝ่าย" onChange={pickPerson}
                options={[...(person ? [{ value: '', label: 'ไม่ระบุคน' }] : []), ...data.employees.map(employee => ({ value: employee.employee_code, label: employee.name, hint: `${employee.employee_code} ${shortDepartment(employee.department)}` }))]} className="!min-h-[46px]" /></div>
            </div>}
            {(byDepartment || mustPickDepartment) && <div className="mt-1.5 md:max-w-[340px]"><SearchableDropdown ariaLabel="เลือกฝ่าย" value={department} placeholder="เลือกฝ่าย" searchPlaceholder="พิมพ์ชื่อฝ่าย" onChange={value => { setDepartment(value); setError(''); }} options={departments} className="!min-h-[46px]" /></div>}
          </div>
        ) : (
          <div className={`flex-1 ${box}`}>
            <label htmlFor="slip-po" className={`block ${caption}`}>{type === 'stock_in' ? 'เลข PO' : 'เลขอ้างอิง'} (ไม่บังคับ)</label>
            <div className="flex flex-wrap items-center gap-1.5">
              <input id="slip-po" type="text" autoComplete="off" value={po} onChange={event => setPo(event.target.value)} className={`${input} !h-[46px] w-[220px] !text-[15px] font-semibold max-md:w-full`} />
              {type === 'stock_in' && orders.map(value => <button key={value} type="button" aria-pressed={po.trim() === value} onClick={() => setPo(value)} className={`${button} !min-h-[46px] ${po.trim() === value ? '!border-[#1F2A37] !bg-[#1F2A37] !text-white' : ''}`}>{value}</button>)}
            </div>
          </div>
        )}
        <div className="flex xl:divide-x xl:divide-[#E6E9ED]">
        <div className={`flex-[3] xl:w-[290px] xl:flex-none ${box} max-md:pr-1.5`}><p className={caption}>{out ? 'วันที่เบิก' : 'วันที่รับ'}</p><SlipDate label={out ? 'วันที่เบิก' : 'วันที่รับ'} value={date} today={clock.today} onChange={setDate} /></div>
        <div className={`flex-[2] xl:w-[180px] xl:flex-none ${box} max-md:pl-1.5`}><p className={caption}>แบบ</p>
          <div role="group" aria-label="แบบ" className="flex gap-[3px] rounded-[9px] bg-[#EEF1F4] p-[3px]">{kinds.map(kind => <button key={kind.key} type="button" aria-pressed={type === kind.key} onClick={() => { setType(kind.key); setTab(''); setError(''); }} className={`min-h-10 flex-1 rounded-[7px] font-semibold ${press} ${type === kind.key ? 'bg-white shadow-sm' : 'hover:bg-[#E3E7EC]'}`}>{kind.label}</button>)}</div>
        </div>
        </div>
      </section>

      {past.length > 0 && chosen && <div role="group" aria-label="ใส่ตามใบก่อน" className="flex flex-wrap items-center gap-1.5"><span className="mr-1 text-[#39424E] max-md:w-full">ใส่ตามใบก่อนของ {shortName(chosen.name)}</span>{past.map(slip => <button key={slip.key} type="button" onClick={() => reuse(slip)} className={`${button} md:!min-h-9`}>{weekdayText(slip.date, clock.today)} <strong className="font-semibold">{slipItems(slip).length} รายการ</strong></button>)}</div>}

      <div className="grid grid-cols-1 items-start gap-3.5 xl:grid-cols-[minmax(0,1fr)_430px]">
        {wide ? <>{picker}{card}</> : <>{valid.length > 0 && card}{picker}</>}
      </div>
      <RecentSlips slips={mine} today={clock.today} nameOf={line => itemById.get(line.product_id)?.name || (line as PPETransaction & { ppe_products?: { name: string } | null }).ppe_products?.name || 'ไม่พบชื่อสินค้า'} onEdit={setEditing} />

      <EditTransactionModal transaction={editing} products={data.products} employees={data.employees} mode={out ? 'stock_out_borrow' : 'stock_in_return'} onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); setToast({ text: 'แก้ไขรายการแล้ว' }); reload(); refreshMenuCounts(); }} onDeleted={() => { setEditing(null); setToast({ text: 'ลบรายการแล้ว' }); reload(); refreshMenuCounts(); }} />
      {toast && <div role="status" className="fixed bottom-32 left-1/2 z-50 flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-3 rounded-lg bg-[#1F2A37] py-2 pl-4 pr-2 text-white shadow-lg md:bottom-6">
        <span className={toast.failed ? 'text-[#FFC9C6]' : ''}>{toast.text}</span>
        {toast.undo && <button type="button" onClick={toast.undo} className={`min-h-10 shrink-0 rounded-md border border-[#55657A] px-3.5 font-semibold ${press}`}>เลิกทำ</button>}
        <button type="button" onClick={() => setToast(null)} className={`min-h-10 shrink-0 rounded-md px-2.5 text-[#D6DEE8] ${press}`}>ปิด</button>
      </div>}
    </div>
  );
}
