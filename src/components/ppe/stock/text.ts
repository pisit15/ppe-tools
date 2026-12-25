import { DEPARTMENTS, UNIT_TYPES } from '@/lib/constants';
import { orderMonths } from '@/lib/ppe-order';
import { dayISO, dayNumber, sumByUnit, TO_ORDER, type StockItem, type StockPile, type StockRow } from '@/lib/ppe-stock';
import type { PPETransaction } from '@/lib/types';

/** What the page is calculated from; the same for every product on it. */
export type StockContext = {
  /** Today as a day number (see dayNumber). */
  today: number;
  leadDays: number;
  /** Last of the three months of the formula, and all three as text. */
  endMonth: string;
  period: string;
  /** The six months of the small usage chart, ending with the running month. */
  monthly: string[];
  /** First day of the movements that were read. */
  firstDay: string;
  /** Set only when every company is listed together. */
  companyName?: (companyId: string) => string;
};

const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
export const monthText = (key: string) => MONTHS[Number(key.slice(5, 7)) - 1];
export const periodText = (endMonth: string) => `${monthText(orderMonths(endMonth)[0])} ถึง ${monthText(endMonth)}`;
export const numberText = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 });
export const unitText = (unit: string) => UNIT_TYPES.find(item => item.value === unit)?.label || unit;
export const quantityText = (list: { unit: string; quantity: number }[]) => list.map(item => `${numberText(item.quantity)} ${unitText(item.unit)}`).join(' ');

/** What several products come to, unit by unit. */
export const sumText = (items: StockItem[], valueOf: (item: StockItem) => number) => quantityText(sumByUnit(items, valueOf));

/** Day and month; the Buddhist year is added when the day is more than half a year away. */
export function dayText(day: number | string, today: number): string {
  const iso = typeof day === 'string' ? day.slice(0, 10) : dayISO(day);
  const text = `${Number(iso.slice(8, 10))} ${monthText(iso)}`;
  return Math.abs(dayNumber(iso) - today) > 183 ? `${text} ${String(Number(iso.slice(0, 4)) + 543).slice(2)}` : text;
}

const spanText = (days: number) => days >= 365 ? 'เกิน 1 ปี' : `อีก ${Math.max(1, Math.round(days))} วัน`;
const RUNS_OUT: readonly StockPile[] = ['soon', 'rop', 'ok'];

/** The words of one row: how long the stock lasts, until when, and what is worth knowing about it. */
export function rowText({ model, hits, worst }: StockRow, { today, endMonth, firstDay }: StockContext) {
  const sizes = model.items.filter(item => !item.duplicate);
  const several = sizes.length > 1;
  const same = hits.filter(item => item.pile === worst.pile && !item.duplicate);
  const ofSizes = several && same.length > 1 ? ` ${same.length} ไซซ์` : '';
  const lastOut = same.reduce((last, item) => item.lastOut > last ? item.lastOut : last, '');
  const issued = same.some(item => item.everIssued);
  let cover = '';
  let until = '';
  if (worst.pile === 'out') {
    const days = [...new Set(same.map(item => item.emptySince))].sort();
    cover = `หมดแล้ว${ofSizes}`;
    if (days.every(Boolean)) until = `${days.length > 1 ? 'เริ่มหมด' : 'ตั้งแต่'} ${dayText(days[0], today)}`;
  } else if (RUNS_OUT.includes(worst.pile) && worst.days !== null) {
    cover = spanText(worst.days);
    if (worst.days < 365) until = `ถึง ${dayText(today + worst.days, today)}${several && worst.size ? ` ไซซ์ ${worst.size}` : ''}`;
  } else if (worst.pile === 'idle') {
    cover = issued ? 'ไม่มีใครเบิก' : 'ยังไม่เคยเบิก';
    if (lastOut.slice(0, 7) > endMonth) until = 'ในช่วงที่เลือก';
    else if (lastOut) until = `ตั้งแต่ ${dayText(lastOut, today)}`;
    else if (issued) until = `เกิน ${Math.floor((today - dayNumber(firstDay)) / 30)} เดือน`;
  } else if (worst.pile === 'never') {
    cover = `ยังไม่เคยรับเข้า${same.length < sizes.length ? ofSizes : ''}`;
  } else {
    cover = { wait: 'สั่งแล้ว รอของ', no: 'ไม่สั่งเพิ่ม', off: 'ปิดใช้งานแล้ว' }[worst.pile as 'wait' | 'no' | 'off'];
  }
  // When everything went out on one single day it was probably one large hand-out, not steady use.
  const once = several && hits.length > 1 && TO_ORDER.includes(worst.pile) && hits.every(item => item.issuedOn.length === 1 && item.issuedOn[0] === worst.issuedOn[0]);
  const duplicates = model.items.length - sizes.length;
  return {
    several, sizes, cover, until,
    note: [once ? `ยอดเบิกมาจากวันเดียว ${dayText(worst.issuedOn[0], today)}` : '', duplicates ? `มีชื่อซ้ำในระบบ ${duplicates} รายการ` : ''].filter(Boolean).join(' '),
    minimum: !several && worst.stock > 0 && worst.product.min_stock > worst.stock && !TO_ORDER.includes(worst.pile) && worst.pile !== 'off' ? `ขั้นต่ำ ${numberText(worst.product.min_stock)}` : '',
  };
}

/** The words of the detail panel for one product. */
export function itemText(item: StockItem, { today, leadDays, period }: StockContext) {
  const { stock, days, pile } = item;
  const unit = unitText(item.product.unit);
  const amount = `${numberText(stock)} ${unit}`;
  const perDay = item.row.avg3 / 30;
  const rate = perDay >= 1 ? `วันละ ${numberText(Math.round(perDay * 10) / 10)}` : `เดือนละ ${numberText(Math.round(item.row.avg3 * 10) / 10)}`;
  const arrival = today + leadDays;
  const buy = `ต้องสั่ง ${numberText(item.need)} ${unit} ตามสูตรจัดซื้อ`;
  let head: string;
  let detail: string;
  if (pile === 'off') {
    head = 'ปิดใช้งานแล้ว';
    detail = stock > 0 ? `ยังมีของเหลือ ${amount}` : 'ไม่มีของเหลือ';
  } else if (days !== null) {
    if (stock <= 0) {
      head = item.emptySince && item.emptySince.slice(0, 10) < dayISO(today) ? `หมดมาแล้ว ${numberText(today - dayNumber(item.emptySince))} วัน` : 'หมดแล้ว';
      detail = `${period} เบิกไป ${numberText(item.row.usage3)} ${unit}`;
    } else {
      head = days > 365 ? 'พอใช้เกิน 1 ปี' : `${days <= leadDays ? 'หมดราว' : 'พอใช้ถึง'} ${dayText(today + days, today)}`;
      detail = `เหลือ ${amount} ใช้${rate} ${unit}`;
    }
  } else if (pile === 'never') {
    head = 'ยังไม่เคยรับเข้า';
    detail = 'มีแต่ชื่อในระบบ';
  } else {
    head = stock < 0 ? `ยอดติดลบ ${amount}` : `ไม่มีใครเบิกช่วง ${period}`;
    detail = stock > 0 ? `เหลือ ${amount}${item.lastOut ? ` เบิกครั้งสุดท้าย ${dayText(item.lastOut, today)}` : item.everIssued ? '' : ' รับเข้าแล้วแต่ยังไม่เคยเบิก'}` : stock < 0 ? 'บันทึกเบิกไว้มากกว่ายอดที่รับเข้า' : 'ไม่มีของเหลือ';
  }
  let advice = '';
  if (pile === 'wait') advice = `สั่งแล้ว ${numberText(item.ordered)} ${unit} รอของมาถึง`;
  else if (pile === 'no') advice = 'ตั้งไว้เป็นไม่สั่งเพิ่ม จึงไม่ขึ้นในรายการต้องสั่ง';
  else if (pile === 'out') advice = `สั่งวันนี้ ของมาถึง ${dayText(arrival, today)} ${buy}`;
  else if (pile === 'soon') {
    const gap = Math.round(arrival) - Math.round(today + (days || 0));
    advice = `สั่งวันนี้ ของมาถึง ${dayText(arrival, today)} ${gap > 0 ? `จะไม่มีของใช้ ${gap} วัน` : 'พอดีกับวันที่หมด'} ${buy}`;
  } else if (pile === 'rop') advice = `สั่งวันนี้ยังทัน ของมาถึง ${dayText(arrival, today)} ${buy}`;
  else if (pile === 'ok' && days !== null && days < 365) advice = `จะถึงจุดสั่งซื้อราว ${dayText(today + days - 2 * leadDays, today)}`;
  else if (pile === 'never') advice = 'ถ้าไม่ได้ใช้แล้ว กดแก้ไขข้อมูล แล้วปิดใช้งานได้';
  return { head, detail, advice };
}

/** Departments of the first version were stored as English words. */
export const departmentText = (name: string | null) => DEPARTMENTS.find(item => item.value === name)?.label || name || '';

/** Who took it, or where it came from. */
export function movementText(movement: PPETransaction): { text: string; quantity: string; incoming: boolean } {
  const incoming = movement.transaction_type === 'stock_in' || movement.transaction_type === 'return';
  const person = [departmentText(movement.department), movement.employee_name].filter(Boolean).join(' ');
  const text = {
    stock_in: `รับเข้า ${movement.po_number || ''}`, return: `รับคืน ${person}`, stock_out: person || 'เบิก', borrow: `ยืม ${person}`,
  }[movement.transaction_type].trim();
  return { text, quantity: `${incoming ? '+' : '−'}${numberText(movement.quantity)}`, incoming };
}
