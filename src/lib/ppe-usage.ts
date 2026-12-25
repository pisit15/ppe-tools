import { UNIT_TYPES } from './constants';
import type { PPEStockSummary, PPETransaction } from './types';

export type UsageMovement = PPETransaction & { ppe_products?: { name: string; unit: string } | null };
export type UsageView = 'dept' | 'product' | 'emp';
export type UsageRow = {
  company: string; department: string; productId: string; product: string;
  employee: string; employeeCode: string; unit: string; issued: number; borrowed: number;
  /** How many issue or borrow entries were added up here. */
  entries: number;
};
export type UsageGroup = { key: string; name: string; company: string; subtitle: string; rows: UsageRow[] };
export function usageUnit(unit: string) { return UNIT_TYPES.find(u => u.value === unit || u.label === unit)?.label || unit || 'ไม่ระบุ'; }
export function reportPeriod(from: string, to: string) {
  const valid = (s: string) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(s);
  if (!valid(from) || !valid(to) || from > to) throw new Error('ช่วงเดือนไม่ถูกต้อง');
  const [fy, fm] = from.split('-').map(Number), [ty, tm] = to.split('-').map(Number);
  const months = (ty - fy) * 12 + tm - fm + 1;
  return { start: `${from}-01`, end: new Date(Date.UTC(ty, tm, 0)).toISOString().slice(0,10), previousStart: new Date(Date.UTC(fy, fm - 1 - months, 1)).toISOString().slice(0,10) };
}
export function usageRows(transactions: UsageMovement[], stocks: PPEStockSummary[], from: string, to: string): UsageRow[] {
  const { start, end } = reportPeriod(from, to);
  const products = new Map(stocks.map(s => [JSON.stringify([s.company_id,s.product_id]), s]));
  const rows = new Map<string, UsageRow>();
  for (const t of transactions) {
    if (!['stock_out','borrow'].includes(t.transaction_type) || t.transaction_date < start || t.transaction_date > end) continue;
    const p = products.get(JSON.stringify([t.company_id,t.product_id]));
    const unit = usageUnit(t.unit || t.ppe_products?.unit || p?.unit || '');
    const department = t.department?.trim() || 'ไม่ระบุแผนก';
    const employeeCode = t.employee_code?.trim() || '';
    const employee = t.employee_name?.trim() || employeeCode || 'ไม่ระบุพนักงาน';
    const key = JSON.stringify([t.company_id,department,t.product_id,unit,employeeCode || employee]);
    let row = rows.get(key);
    if (!row) {
      row = { company:t.company_id, department, productId:t.product_id, product:t.ppe_products?.name || p?.name || t.product_id, employee, employeeCode, unit, issued:0, borrowed:0, entries:0 };
      rows.set(key,row);
    }
    row[t.transaction_type === 'stock_out' ? 'issued' : 'borrowed'] += Number(t.quantity);
    row.entries += 1;
  }
  return [...rows.values()];
}
export function usageGroups(rows: UsageRow[], view: UsageView, search = ''): UsageGroup[] {
  const groups = new Map<string, UsageGroup>();
  const sums = new Map<string, Map<string, UsageRow>>();
  const query = search.trim().toLocaleLowerCase('th');
  for (const r of rows) {
    const key = JSON.stringify([r.company, view === 'dept' ? r.department : view === 'product' ? r.productId : [r.employeeCode || r.employee,r.department]]);
    let group = groups.get(key);
    if (!group) {
      group = { key, name:view === 'dept' ? r.department : view === 'product' ? r.product : r.employee, company:r.company, subtitle:view === 'emp' ? [r.employeeCode,r.department].filter(Boolean).join(' · ') : '', rows:[] };
      groups.set(key,group); sums.set(key,new Map());
    }
    const rowKey = JSON.stringify([r.productId,r.department,r.unit]);
    const existing = sums.get(key)!.get(rowKey);
    if (existing) { existing.issued += r.issued; existing.borrowed += r.borrowed; existing.entries += r.entries; }
    else sums.get(key)!.set(rowKey,{...r, ...(view !== 'emp' ? {employee:'',employeeCode:''} : {})});
  }
  for (const group of groups.values()) {
    const groupMatches = [group.name,group.company,group.subtitle].join(' ').toLocaleLowerCase('th').includes(query);
    group.rows = [...sums.get(group.key)!.values()].filter(r => groupMatches || [r.product,r.department,r.employee,r.employeeCode,r.unit].join(' ').toLocaleLowerCase('th').includes(query))
      .sort((a,b) => (view === 'product' ? a.department.localeCompare(b.department,'th') : a.product.localeCompare(b.product,'th')) || a.unit.localeCompare(b.unit,'th') || a.productId.localeCompare(b.productId));
  }
  return [...groups.values()].filter(g => g.rows.length).sort((a,b) => a.company.localeCompare(b.company) || a.name.localeCompare(b.name,'th') || a.key.localeCompare(b.key));
}
export function usageTotals(rows: Pick<UsageRow,'unit'|'issued'|'borrowed'>[]) {
  const totals = new Map<string,{unit:string;issued:number;borrowed:number}>();
  for (const r of rows) {
    const total = totals.get(r.unit) || {unit:r.unit,issued:0,borrowed:0};
    total.issued += r.issued; total.borrowed += r.borrowed; totals.set(r.unit,total);
  }
  return [...totals.values()].sort((a,b) => a.unit.localeCompare(b.unit,'th'));
}

/** One line of the report table. Departments and people count entries; products count pieces of their own unit. */
export type UsageCell = { count: number; quantity: number };
export type UsageTableRow = {
  key: string; groupKey: string; name: string; company: string; subtitle: string;
  /** Unit of the product; empty for departments and people, whose entries have different units. */
  unit: string; cells: UsageCell[]; total: UsageCell; often: string[];
};
/** Every month from the first to the last one, as YYYY-MM. */
export function monthsBetween(from: string, to: string): string[] {
  reportPeriod(from, to);
  const [fy, fm] = from.split('-').map(Number), [ty, tm] = to.split('-').map(Number);
  return Array.from({ length: (ty - fy) * 12 + tm - fm + 1 }, (_, i) => new Date(Date.UTC(fy, fm - 1 + i, 1)).toISOString().slice(0, 7));
}
/** The same groups and the same search as usageGroups, spread over the months. Busiest first. */
export function usageTable(transactions: UsageMovement[], stocks: PPEStockSummary[], from: string, to: string, view: UsageView, search = ''): UsageTableRow[] {
  const months = monthsBetween(from, to);
  const position = new Map(months.map((month, index) => [month, index]));
  const byMonth = new Map<string, UsageMovement[]>();
  for (const t of transactions) {
    const month = t.transaction_date.slice(0, 7);
    if (!position.has(month)) continue;
    const list = byMonth.get(month);
    if (list) list.push(t); else byMonth.set(month, [t]);
  }
  const table = new Map<string, UsageTableRow>();
  const often = new Map<string, Map<string, number>>();
  for (const [month, list] of byMonth) {
    for (const group of usageGroups(usageRows(list, stocks, month, month), view, search)) {
      for (const line of group.rows) {
        const unit = view === 'product' ? line.unit : '';
        const key = JSON.stringify([group.key, unit]);
        let row = table.get(key);
        if (!row) {
          row = { key, groupKey: group.key, name: group.name, company: group.company, subtitle: group.subtitle, unit, cells: months.map(() => ({ count: 0, quantity: 0 })), total: { count: 0, quantity: 0 }, often: [] };
          table.set(key, row); often.set(key, new Map());
        }
        for (const cell of [row.cells[position.get(month)!], row.total]) { cell.count += line.entries; cell.quantity += line.issued + line.borrowed; }
        const products = often.get(key)!;
        products.set(line.product, (products.get(line.product) || 0) + line.entries);
      }
    }
  }
  for (const row of table.values()) row.often = [...often.get(row.key)!].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'th')).map(([name]) => name);
  return [...table.values()].sort((a, b) => b.total.count - a.total.count || b.total.quantity - a.total.quantity || a.name.localeCompare(b.name, 'th') || a.key.localeCompare(b.key));
}
