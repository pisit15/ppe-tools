import { calculateOrderRows, type OrderRow } from './ppe-order';
import type { PPEOrderRemark, PPEProduct, PPEStockSummary, PPETransaction } from './types';

/**
 * Where a product stands on the stock page, most urgent first. Whether it must be ordered always comes
 * from calculateOrderRows (purchasing's formula); this file only decides where it is shown.
 */
export const STOCK_PILES = ['out', 'soon', 'rop', 'wait', 'ok', 'no', 'idle', 'never', 'off'] as const;
export type StockPile = (typeof STOCK_PILES)[number];
/** The formula says to order these and no order quantity has been entered yet. */
export const TO_ORDER: readonly StockPile[] = ['out', 'soon', 'rop'];

export type StockItem = {
  id: string;
  companyId: string;
  product: PPEProduct;
  row: OrderRow;
  name: string;
  /** Name without the size; products of one company that share it are sizes of the same model. */
  model: string;
  size: string;
  pile: StockPile;
  stock: number;
  reserved: number;
  /** Days until it runs out at the average rate of the three months. Null when nobody used it. */
  days: number | null;
  /** Quantity to order by the formula, rounded up as on the order page. */
  need: number;
  /** Order quantity entered on the order page for this period. */
  ordered: number;
  /** Quantity issued in each of the months asked for. */
  monthly: number[];
  /** The different days it was issued during the three months. */
  issuedOn: string[];
  lastOut: string;
  everIssued: boolean;
  /** Day the stock ran out, when it is empty and the day is known. */
  emptySince: string;
  /** Same name and size as another product, and never used. */
  duplicate: boolean;
};

export type StockModel = { key: string; companyId: string; name: string; type: string; image: string; items: StockItem[] };
/** A model with the sizes that match what the page is showing, the most urgent one first. */
export type StockRow = { model: StockModel; hits: StockItem[]; worst: StockItem };

const DAY = 86_400_000;
export const dayNumber = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / DAY;
export const dayISO = (day: number) => new Date(Math.round(day) * DAY).toISOString().slice(0, 10);

const SIZE = '(?:XXS|XS|S|M|L|XL|XXL|XXXL|[2-6]XL|\\d{2})';
const LABELLED_SIZE = new RegExp(`\\s*[([]?\\s*(?:size|ไซซ์|ไซส์|เบอร์)\\s*[:.]?\\s*(${SIZE})\\s*[)\\]]?(?=$|\\s|/)`, 'gi');
const TRAILING_SIZE = new RegExp(`\\s+(${SIZE})\\s*$`, 'g');

/** "รองเท้านิรภัย เบอร์ 42" is size 42 of "รองเท้านิรภัย". Names without a size come back unchanged. */
export function splitSize(name: string): { model: string; size: string } {
  const clean = name.replace(/\s+/g, ' ').trim();
  for (const pattern of [LABELLED_SIZE, TRAILING_SIZE]) {
    const match = [...clean.matchAll(pattern)].at(-1);
    if (!match) continue;
    const model = `${clean.slice(0, match.index)} ${clean.slice(match.index + match[0].length)}`.replace(/\s+/g, ' ').replace(/^[ -]+|[ -]+$/g, '');
    if (model) return { model, size: match[1].toUpperCase() };
  }
  return { model: clean, size: '' };
}

const isIssue = (movement: PPETransaction) => movement.transaction_type === 'stock_out' || movement.transaction_type === 'borrow';
const dateOf = (movement: PPETransaction) => (movement.transaction_date || '').slice(0, 10);

/** Net change of each day, newest first. */
function dailyChange(movements: PPETransaction[]): [string, number][] {
  const days = new Map<string, number>();
  movements.forEach(movement => {
    const date = dateOf(movement);
    if (date) days.set(date, (days.get(date) || 0) + (isIssue(movement) ? -movement.quantity : movement.quantity));
  });
  return [...days].sort((a, b) => b[0].localeCompare(a[0]));
}

/** Balance at the end of each day that had a movement, worked back from the present stock, oldest first. */
export function balanceHistory(stock: number, movements: PPETransaction[]): { opening: number; days: { date: string; balance: number }[] } {
  let balance = stock;
  const days = dailyChange(movements).map(([date, change]) => {
    const day = { date, balance };
    balance -= change;
    return day;
  });
  return { opening: balance, days: days.reverse() };
}

/** Day the stock ran out. Empty when there is stock, or when it was already empty before the first movement we have. */
export function emptySince(stock: number, movements: PPETransaction[]): string {
  if (stock > 0) return '';
  const { opening, days } = balanceHistory(stock, movements);
  const lastWithStock = days.findLastIndex(day => day.balance > 0);
  if (lastWithStock === -1 && opening <= 0) return '';
  return days[lastWithStock + 1]?.date || '';
}

export function stockPile(row: OrderRow, leadDays: number, ordered: boolean, moved: boolean): StockPile {
  if (!row.canReorder) return 'no';
  if (row.requiresOrder) {
    if (ordered) return 'wait';
    if (row.stockOnHand <= 0) return 'out';
    return row.stockOnHand <= row.avg3 * leadDays / 30 ? 'soon' : 'rop';
  }
  if (!moved && row.stockOnHand <= 0) return 'never';
  return row.usage3 > 0 ? 'ok' : 'idle';
}

/** Products whose order quantity has been entered on the order page. */
export function orderedQuantities(remarks: PPEOrderRemark[]): Map<string, number> {
  return new Map(remarks.filter(remark => (remark.actual_order_qty ?? 0) > 0).map(remark => [remark.product_id, remark.actual_order_qty as number]));
}

export function buildStockItems({ products, stocks, transactions, remarks, months, monthly, leadDays }: {
  products: PPEProduct[];
  stocks: PPEStockSummary[];
  transactions: PPETransaction[];
  remarks: PPEOrderRemark[];
  /** The three months of the formula. */
  months: [string, string, string];
  /** Months of the small usage chart. */
  monthly: string[];
  leadDays: number;
}): StockItem[] {
  const stockOf = new Map(stocks.map(stock => [stock.product_id, stock]));
  const ordered = orderedQuantities(remarks);
  const movementsOf = new Map<string, PPETransaction[]>();
  transactions.forEach(movement => {
    const list = movementsOf.get(movement.product_id);
    if (list) list.push(movement); else movementsOf.set(movement.product_id, [movement]);
  });
  const formula = (list: PPEProduct[]) => calculateOrderRows({ products: list, stocks, transactions, months, leadMonths: leadDays / 30 });
  const toItem = (row: OrderRow, product: PPEProduct, off: boolean): StockItem => {
    const stock = stockOf.get(product.id);
    const movements = movementsOf.get(product.id) || [];
    const issues = movements.filter(movement => isIssue(movement) && movement.transaction_date);
    const moved = movements.length > 0 || (stock?.total_in ?? 0) > 0 || (stock?.total_out ?? 0) > 0;
    const pile = off ? 'off' : stockPile(row, leadDays, ordered.has(product.id), moved);
    const usage = monthly.map(() => 0);
    issues.forEach(issue => {
      const index = monthly.indexOf(issue.transaction_date.slice(0, 7));
      if (index !== -1) usage[index] += issue.quantity;
    });
    return {
      id: product.id, companyId: product.company_id, product, row,
      name: product.name.replace(/\s+/g, ' ').trim(), ...splitSize(product.name),
      pile, stock: row.stockOnHand, reserved: stock?.reserved_quantity ?? 0,
      days: row.usage3 > 0 ? Math.max(0, row.stockOnHand) / (row.avg3 / 30) : null,
      need: pile === 'no' || pile === 'off' ? 0 : Math.ceil(Math.max(row.needToOrder, 0)),
      ordered: ordered.get(product.id) || 0,
      monthly: usage,
      issuedOn: [...new Set(issues.map(dateOf).filter(date => months.includes(date.slice(0, 7))))],
      lastOut: issues.reduce((last, issue) => dateOf(issue) > last ? dateOf(issue) : last, ''),
      everIssued: issues.length > 0 || (stock?.total_out ?? 0) > 0,
      emptySince: emptySince(row.stockOnHand, movements),
      duplicate: false,
    };
  };
  // The formula skips products that are switched off, so those are read as if active, only for their stock and usage.
  const off = products.filter(product => product.is_active === false);
  const offById = new Map(off.map(product => [product.id, product]));
  return [
    ...formula(products).map(row => toItem(row, row.product, false)),
    ...formula(off.map(product => ({ ...product, is_active: true }))).map(row => toItem(row, offById.get(row.product.id)!, true)),
  ];
}

const LETTER_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', '5XL', '6XL'];
const sizeRank = (size: string) => !size ? 1000 : /^\d+$/.test(size) ? Number(size) : 100 + LETTER_SIZES.indexOf(size);
const thai = new Intl.Collator('th').compare;

/** Puts the sizes of one model together, separately for each company. */
export function groupModels(items: StockItem[]): StockModel[] {
  const groups = new Map<string, StockItem[]>();
  items.forEach(item => {
    const key = `${item.companyId}|${item.model.toLowerCase()}`;
    const group = groups.get(key);
    if (group) group.push(item); else groups.set(key, [item]);
  });
  return [...groups].map(([key, group]) => {
    const sorted = [...group].sort((a, b) => sizeRank(a.size) - sizeRank(b.size)
      || Number(a.pile === 'never') - Number(b.pile === 'never') || b.stock - a.stock || thai(a.name, b.name));
    const seen = new Set<string>();
    const sizes = sorted.map(item => {
      const duplicate = seen.has(item.size) && item.pile === 'never';
      seen.add(item.size);
      return duplicate ? { ...item, duplicate } : item;
    });
    const image = sizes.map(item => item.product.image_url?.trim()).find(Boolean) || '';
    const several = sizes.filter(item => !item.duplicate).length > 1;
    return { key, companyId: sizes[0].companyId, name: several ? sizes[0].model : sizes[0].name, type: sizes[0].product.type, image, items: sizes };
  });
}

const rank = (item: StockItem) => STOCK_PILES.indexOf(item.pile);
const daysLeft = (item: StockItem) => item.days ?? 1e9;
export const byUrgency = (a: StockItem, b: StockItem) => rank(a) - rank(b) || daysLeft(a) - daysLeft(b);

/** Rows for the products in `shown`: most urgent model first, and among empty ones the most used first. */
export function stockRows(models: StockModel[], shown: ReadonlySet<string>): StockRow[] {
  const used = (model: StockModel) => model.items.reduce((sum, item) => sum + item.row.usage3, 0);
  return models.flatMap(model => {
    const hits = model.items.filter(item => shown.has(item.id)).sort(byUrgency);
    return hits.length ? [{ model, hits, worst: hits[0] }] : [];
  }).sort((a, b) => rank(a.worst) - rank(b.worst)
    || (a.worst.pile === 'out' ? used(b.model) - used(a.model) : daysLeft(a.worst) - daysLeft(b.worst))
    || b.worst.stock - a.worst.stock || thai(a.model.name, b.model.name) || a.model.companyId.localeCompare(b.model.companyId));
}

/** Weeks from today until it runs out, or -1 when it does not run out within 13 weeks or new stock is on its way. */
export function runOutWeek(item: StockItem): number {
  return item.stock > 0 && item.days !== null && item.days < 91 && item.pile !== 'wait' && item.pile !== 'off' ? Math.floor(item.days / 7) : -1;
}

/** Adds quantities up per unit, because sizes of one model are sometimes registered in different units. */
export function sumByUnit(items: StockItem[], quantity: (item: StockItem) => number): { unit: string; quantity: number }[] {
  const totals = new Map<string, number>();
  items.forEach(item => { if (quantity(item)) totals.set(item.product.unit, (totals.get(item.product.unit) || 0) + quantity(item)); });
  return totals.size ? [...totals].map(([unit, total]) => ({ unit, quantity: total })) : [{ unit: items[0].product.unit, quantity: 0 }];
}
