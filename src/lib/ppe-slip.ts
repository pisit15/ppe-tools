import type { PPETransaction, TransactionType } from './types';

/** One saving of the stock-out or stock-in page: one person or PO, one day, several products. */
export type SlipInput = {
  company_id: string; transaction_type: TransactionType; transaction_date: string;
  employee_code: string | null; department: string | null; po_number: string | null; notes: string | null;
  items: { product_id: string; quantity: number }[];
};
/** Entries that were written together on one slip. */
export type Slip = { key: string; type: TransactionType; date: string; person: string; employeeCode: string; department: string; po: string; savedAt: string; lines: PPETransaction[] };

const MOST_ITEMS = 100;
const TYPES: readonly string[] = ['stock_in', 'return', 'stock_out', 'borrow'] satisfies TransactionType[];
export const isIssueType = (type: TransactionType) => type === 'stock_out' || type === 'borrow';
/** The date in Thailand, whatever the clock of the server says. */
export const thaiDate = (now: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

const text = (value: unknown, longest: number): string | null => typeof value === 'string' && value.trim() ? value.trim().slice(0, longest) : null;

/** Checks what the browser sent. Returns the reason in Thai when it cannot be saved. */
export function parseSlip(body: Record<string, unknown>, today: string): SlipInput | string {
  if (typeof body.company_id !== 'string' || !body.company_id) return 'กรุณาเลือกบริษัท';
  if (typeof body.transaction_type !== 'string' || !TYPES.includes(body.transaction_type)) return 'ประเภทรายการไม่ถูกต้อง';
  const type = body.transaction_type as TransactionType;
  const date = typeof body.transaction_date === 'string' ? body.transaction_date : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) return 'วันที่ไม่ถูกต้อง';
  if (date > today) return 'วันที่ต้องไม่เกินวันนี้';
  if (!Array.isArray(body.items) || !body.items.length) return 'ยังไม่มีสินค้าในใบ';
  if (body.items.length > MOST_ITEMS) return `ใบหนึ่งใส่ได้ไม่เกิน ${MOST_ITEMS} รายการ`;
  const items: SlipInput['items'] = [];
  for (const item of body.items as ({ product_id?: unknown; quantity?: unknown } | null)[]) {
    const { product_id, quantity } = item || {};
    if (typeof product_id !== 'string' || !product_id) return 'สินค้าไม่ถูกต้อง';
    if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1 || quantity > 1_000_000) return 'จำนวนต้องเป็นตัวเลขมากกว่า 0';
    if (items.some(other => other.product_id === product_id)) return 'มีสินค้าซ้ำในใบเดียวกัน';
    items.push({ product_id, quantity });
  }
  const employee_code = text(body.employee_code, 100);
  const department = text(body.department, 200);
  if (isIssueType(type) && !employee_code && !department) return 'กรุณาเลือกผู้เบิกหรือฝ่าย';
  return { company_id: body.company_id, transaction_type: type, transaction_date: date, employee_code, department, po_number: text(body.po_number, 200), notes: text(body.notes, 1000), items };
}

/** Puts entries of the same day, kind and person (or PO) back together. Last saved first. */
export function slipsOf(transactions: PPETransaction[]): Slip[] {
  const slips = new Map<string, Slip>();
  for (const line of transactions) {
    const issue = isIssueType(line.transaction_type);
    const who = issue ? line.employee_code || line.employee_name || line.department || '' : (line.po_number || '').trim();
    const key = JSON.stringify([line.company_id, line.transaction_type, line.transaction_date.slice(0, 10), who]);
    const slip = slips.get(key);
    if (slip) {
      slip.lines.push(line);
      if (line.created_at > slip.savedAt) slip.savedAt = line.created_at;
    } else slips.set(key, {
      key, type: line.transaction_type, date: line.transaction_date.slice(0, 10), person: line.employee_name || '', employeeCode: line.employee_code || '',
      department: line.department || '', po: (line.po_number || '').trim(), savedAt: line.created_at, lines: [line],
    });
  }
  return [...slips.values()].sort((a, b) => b.savedAt.localeCompare(a.savedAt) || b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
}

/** Total of each product on a slip, in the order it was written. */
export function slipItems(slip: Slip): { product_id: string; quantity: number }[] {
  const items = new Map<string, number>();
  slip.lines.forEach(line => items.set(line.product_id, (items.get(line.product_id) || 0) + line.quantity));
  return [...items].map(([product_id, quantity]) => ({ product_id, quantity }));
}

/** Products this person takes, most often first, with the quantity of the last time. Everybody together without a code. */
export function takenOften(slips: Slip[], employeeCode: string): Map<string, number> {
  const count = new Map<string, { slips: number; date: string; quantity: number }>();
  for (const slip of slips) {
    if (!isIssueType(slip.type) || (employeeCode && slip.employeeCode !== employeeCode)) continue;
    for (const { product_id, quantity } of slipItems(slip)) {
      const seen = count.get(product_id);
      if (!seen) count.set(product_id, { slips: 1, date: slip.date, quantity });
      else { seen.slips += 1; if (slip.date > seen.date) { seen.date = slip.date; seen.quantity = quantity; } }
    }
  }
  return new Map([...count].sort((a, b) => b[1].slips - a[1].slips || b[1].date.localeCompare(a[1].date) || a[0].localeCompare(b[0])).map(([id, { quantity }]) => [id, quantity]));
}

/** Employee codes with the most slips. */
export function busiestPeople(slips: Slip[]): string[] {
  const count = new Map<string, number>();
  slips.forEach(slip => { if (isIssueType(slip.type) && slip.employeeCode) count.set(slip.employeeCode, (count.get(slip.employeeCode) || 0) + 1); });
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([code]) => code);
}
