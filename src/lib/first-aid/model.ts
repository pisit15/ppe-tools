/** Read-only stock rules shared by the pages and the public form; mirrors the database RPCs. */
import { FA_ANON_NAME, type FaItem, type FaLot, type FaState, type FaThreshold, type WriteOffReason } from './types';

export type ItemStatusKey = 'ok' | 'low' | 'out' | 'expired' | 'pending' | 'open_expired';

export function expiryDays(expiry: string | null | undefined, asOf: string) {
  if (!expiry) return null;
  return Math.round((Date.parse(`${expiry}T00:00:00Z`) - Date.parse(`${asOf}T00:00:00Z`)) / 86400000);
}
export function usableLots(state: Pick<FaState, 'lots' | 'items' | 'asOf'>, itemId: string, locationId = 'all') {
  const tracked = state.items.find(i => i.id === itemId)?.trackExpiry !== false;
  return state.lots.filter(l => l.itemId === itemId && (locationId === 'all' || l.locationId === locationId) && l.quantity > 0 && (l.expiry ? (expiryDays(l.expiry, state.asOf) ?? -1) >= 0 : !tracked))
    .sort((a, b) => (a.expiry || '9999-12-31').localeCompare(b.expiry || '9999-12-31'));
}
export function pendingLots(state: Pick<FaState, 'lots' | 'items'>, itemId: string, locationId = 'all') {
  const tracked = state.items.find(i => i.id === itemId)?.trackExpiry !== false;
  return tracked ? state.lots.filter(l => l.itemId === itemId && (locationId === 'all' || l.locationId === locationId) && l.quantity > 0 && !l.expiry) : [];
}
export function expiredLots(state: Pick<FaState, 'lots' | 'asOf'>, itemId: string, locationId = 'all') {
  return state.lots.filter(l => l.itemId === itemId && (locationId === 'all' || l.locationId === locationId) && l.quantity > 0 && !!l.expiry && (expiryDays(l.expiry, state.asOf) ?? 0) < 0);
}
export const balance = (state: Pick<FaState, 'lots' | 'items' | 'asOf'>, itemId: string, locationId = 'all') => usableLots(state, itemId, locationId).reduce((s, l) => s + l.quantity, 0);
export function minFor(thresholds: FaThreshold[], item: FaItem, locationId = 'all') {
  const ts = thresholds.filter(t => t.itemId === item.id && (locationId === 'all' || t.locationId === locationId));
  return ts.length ? ts.reduce((s, t) => s + t.min, 0) : item.min || 0;
}
/** The shared container opened at one point (or the soonest-expiring one across points). `until` = min(label expiry, opened + open life). */
export type OpenedInfo = { locationId: string; openedAt: string; lotCode: string; until: string | null; days: number | null; expired: boolean;
  /** Uses since opened; with the item's bottle size and amount per use, the estimated ml used (capped at the size) and whether it is nearly empty (≥ 80 %). */
  uses: number; usedMl: number | null; containerMl: number | null; nearlyEmpty: boolean };
/** "ใช้ไป 8 ครั้ง ≈ 240/500 ml" — the line every screen shows for an opened bottle. Empty when no use was recorded. */
export function openedUseLabel(o: Pick<OpenedInfo, 'uses' | 'usedMl' | 'containerMl'>) {
  if (!o.uses) return '';
  return o.usedMl != null && o.containerMl ? `ใช้ไป ${o.uses} ครั้ง ≈ ${o.usedMl}/${o.containerMl} ml` : `ใช้ไป ${o.uses} ครั้ง`;
}
export function addDays(date: string, days: number) { return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10); }
export function openedContainers(state: Pick<FaState, 'thresholds' | 'items' | 'asOf'>, itemId: string, locationId = 'all'): OpenedInfo[] {
  const item = state.items.find(i => i.id === itemId);
  if (!item || item.dispenseMode !== 'shared') return [];
  return state.thresholds.filter(t => t.itemId === itemId && !!t.openedAt && (locationId === 'all' || t.locationId === locationId)).map(t => {
    const byLife = item.openLifeDays ? addDays(t.openedAt!, item.openLifeDays) : null;
    const until = [byLife, t.openedExpiry].filter((d): d is string => !!d).sort()[0] || null;
    const days = expiryDays(until, state.asOf);
    const uses = t.openedUses || 0;
    const usedMl = item.useMl ? Math.min(uses * item.useMl, item.containerMl || Infinity) : null;
    const nearlyEmpty = usedMl != null && !!item.containerMl && usedMl >= item.containerMl * 0.8;
    return { locationId: t.locationId, openedAt: t.openedAt!, lotCode: t.openedLotCode, until, days, expired: days !== null && days < 0, uses, usedMl, containerMl: item.containerMl ?? null, nearlyEmpty };
  }).sort((a, b) => (a.until || '9999').localeCompare(b.until || '9999'));
}
export type ItemStatus = { key: ItemStatusKey; balance: number; min: number; nearest: FaLot | null; expiredQty: number; pendingQty: number; opened: OpenedInfo | null };
export function itemStatus(state: Pick<FaState, 'lots' | 'items' | 'asOf' | 'thresholds'>, item: FaItem, locationId = 'all'): ItemStatus {
  const usable = usableLots(state, item.id, locationId);
  const bal = usable.reduce((s, l) => s + l.quantity, 0);
  const min = minFor(state.thresholds, item, locationId);
  const expired = expiredLots(state, item.id, locationId).reduce((s, l) => s + l.quantity, 0);
  const pending = pendingLots(state, item.id, locationId).reduce((s, l) => s + l.quantity, 0);
  const nearest = usable.find(l => l.expiry) || null;
  const opened = openedContainers(state, item.id, locationId)[0] || null;
  let key: ItemStatusKey = 'ok';
  if (opened?.expired) key = 'open_expired';
  else if (opened && bal === 0 && min === 0) key = 'ok';
  else if (expired > 0 && bal === 0) key = 'expired';
  else if (bal === 0 && pending > 0) key = 'pending';
  else if (bal === 0 && !opened) key = 'out';
  else if (bal < min) key = 'low';
  return { key, balance: bal, min, nearest, expiredQty: expired, pendingQty: pending, opened };
}
/** Fixed equipment never appears on the dispense board or the QR page. */
export const isDispensable = (item: Pick<FaItem, 'dispenseMode'>) => item.dispenseMode !== 'fixed';
/** Everything physically at the point, whatever its date — what can be written off. */
export const physicalQty = (state: Pick<FaState, 'lots'>, itemId: string, locationId = 'all') => state.lots.filter(l => l.itemId === itemId && (locationId === 'all' || l.locationId === locationId) && l.quantity > 0).reduce((s, l) => s + l.quantity, 0);
const STATUS_TEXT: Record<ItemStatusKey, string> = { ok: 'เพียงพอ', low: 'ต้องเติม', out: 'หมด', expired: 'หมดอายุ', pending: 'รอวันหมดอายุ', open_expired: 'ขวดที่เปิดเกินกำหนด' };
const FIXED_STATUS_TEXT: Record<ItemStatusKey, string> = { ok: 'ครบ', low: 'ไม่ครบ', out: 'ไม่มีที่จุด', expired: 'เกินกำหนด', pending: 'รอวันครบกำหนด', open_expired: 'เกินกำหนด' };
/** Status wording: consumables are "enough / refill", fixed equipment is "complete / missing / past due". */
export const statusLabel = (item: Pick<FaItem, 'dispenseMode'>, key: ItemStatusKey) => (item.dispenseMode === 'fixed' ? FIXED_STATUS_TEXT : STATUS_TEXT)[key];
/** Classify a write-off from its note (manual reason chip, stock-count adjustment, or free text). */
export function writeOffReason(note: string): WriteOffReason {
  const n = note || '';
  if (/ไม่ได้บันทึก/.test(n)) return 'uncounted';
  if (/สูญหาย|ไม่พบ/.test(n)) return 'lost';
  if (/ชำรุด|เสีย|แตก|พัง|รั่ว/.test(n)) return 'damaged'; // before the bare "หาย" below: "เสียหาย" means damaged
  if (/หมดอายุ|เกินกำหนด/.test(n)) return 'expired';
  if (/หาย/.test(n)) return 'lost';
  return 'other';
}
/** "Name · department"; a pick recorded with a department but no name reads "ไม่ระบุชื่อ · department"; nothing recorded → ''. */
export function personLabel(p: { name?: string; department?: string } | null | undefined) {
  if (!p) return '';
  const named = !!p.name && p.name !== FA_ANON_NAME; const dept = p.department && p.department !== FA_ANON_NAME ? p.department : '';
  if (!named) return dept ? `ไม่ระบุชื่อ · ${dept}` : '';
  return dept ? `${p.name} · ${dept}` : p.name!;
}
