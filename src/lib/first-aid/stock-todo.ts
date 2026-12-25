/**
 * What the stock needs somebody to do, for one point or the whole company. Pure; the same rules as the to-do box on the
 * medicine list and the all-companies overview, so the three never disagree.
 */
import { expiryDays, itemStatus, openedContainers, type ItemStatus, type OpenedInfo } from './model';
import type { FaItem, FaLocation, FaLot, FaState } from './types';

/** "Runs out soon" on every First Aid screen. */
export const SOON_DAYS = 90;

export type StockTodo = {
  /** everything on the shelf, soonest to expire first, undated last */ lots: FaLot[];
  expired: FaLot[]; /** tracked for expiry but without a date, so it cannot be dispensed yet */ undated: FaLot[]; soon: FaLot[];
  /** below its minimum, or gone although the point is meant to hold it */ refill: { item: FaItem; st: ItemStatus }[]; /** items with a minimum; 0 = nothing can ever show as "refill" */ withMin: number; items: number;
  points: FaLocation[]; /** points without a stock take in the month */ uncounted: FaLocation[];
  opened: { item: FaItem; info: OpenedInfo }[];
};

/** Stock is always today's (the system keeps no month-end snapshot); only the stock take belongs to `period`. */
export function stockTodo(state: FaState, scope = 'all', period = state.asOf.slice(0, 7)): StockTodo {
  const here = (locationId: string) => scope === 'all' || locationId === scope;
  const tracked = new Set(state.items.filter(i => i.trackExpiry).map(i => i.id)); const ever = new Set(state.lots.filter(l => here(l.locationId)).map(l => l.itemId));
  const lots = state.lots.filter(l => l.quantity > 0 && here(l.locationId)).sort((a, b) => (a.expiry || '9999').localeCompare(b.expiry || '9999'));
  const days = (l: FaLot) => expiryDays(l.expiry, state.asOf); const within = (l: FaLot, from: number, to: number) => { const d = days(l); return d !== null && d >= from && d <= to; };
  const status = state.items.map(item => ({ item, st: itemStatus(state, item, scope) }));
  const points = state.locations.filter(l => !l.isRegister && here(l.id));
  const counted = new Set([...state.inspections.filter(i => i.date.startsWith(period)).map(i => i.locationId), ...points.filter(p => p.lastChecked?.startsWith(period)).map(p => p.id)]);
  return {
    lots, expired: lots.filter(l => within(l, -Infinity, -1)), undated: lots.filter(l => !l.expiry && tracked.has(l.itemId)), soon: lots.filter(l => within(l, 0, SOON_DAYS)),
    refill: status.filter(r => (r.st.key === 'low' || r.st.key === 'out') && (r.st.min > 0 || ever.has(r.item.id))).sort((a, b) => (a.st.balance - a.st.min) - (b.st.balance - b.st.min)),
    withMin: status.filter(r => r.st.min > 0).length, items: state.items.length, points, uncounted: points.filter(p => !counted.has(p.id)),
    opened: state.items.flatMap(item => openedContainers(state, item.id, scope).map(info => ({ item, info }))).sort((a, b) => (a.info.until || '9999').localeCompare(b.info.until || '9999')),
  };
}
/** How many kinds of things are waiting: the number on the tab. */
export const todoCount = (t: StockTodo) => [t.expired.length, t.undated.length, t.soon.length, t.refill.length || (t.lots.length && !t.withMin), t.uncounted.length, t.opened.some(o => o.info.expired)].filter(Boolean).length;
