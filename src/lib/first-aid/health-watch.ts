/**
 * Health watch: people who come for medicine often, so the person who looks after the cabinet can ask how they are.
 * This is the one report that names people. It is for care only — never for appraisal or attendance — and it stays
 * inside the company's own report: the cross-company overview and the monthly summary carry counts, not names.
 *
 * A "visit" is a day on which the person took medicine for an illness. Two tickets on the same day are one visit
 * (a second ticket minutes later is the same complaint), and refills of a team box, masks and other supplies do not count.
 */
import { HEALTH_GROUPS, healthRows, type HealthGroupId } from './health';
import { eventPersonKey } from './report-stats';
import type { FaEvent, FaItem } from './types';

/** Listed when either rule is met. Chosen by the owner on 11 Dec 2026; not a medical standard. */
export const WATCH_RULES = [{ days: 30, visits: 4 }, { days: 90, visits: 8 }] as const;
/** The longest window any rule looks back over. */
export const WATCH_DAYS = Math.max(...WATCH_RULES.map(r => r.days));
/** Several people of one department with the same complaint in the short window points at the work, not at a person. */
const CLUSTER_PEOPLE = 3;

export type WatchVisit = { date: string; groups: { id: HealthGroupId; label: string }[]; items: string[]; reasons: string[] };
export type WatchPerson = {
  key: string; name: string; code: string; department: string;
  /** visits in each rule's window, in the order of WATCH_RULES */
  counts: number[]; level: 'watch' | 'near';
  lastVisit: string; visits: WatchVisit[];
  /** complaints over the long window, most frequent first */
  groups: { id: HealthGroupId; label: string; visits: number }[];
  items: { name: string; visits: number }[];
};
export type WatchCluster = { department: string; group: string; people: number; visits: number };
export type HealthWatch = { from: string; to: string; people: WatchPerson[]; clusters: WatchCluster[]; /** illness tickets in the window that name nobody, so they cannot be followed */ unnamedTickets: number; namedTickets: number };

const shiftDate = (date: string, days: number) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

export function healthWatch(events: FaEvent[], items: FaItem[], today: string): HealthWatch {
  const from = shiftDate(today, -(WATCH_DAYS - 1));
  const windowStart = WATCH_RULES.map(r => shiftDate(today, -(r.days - 1)));
  const label = new Map(HEALTH_GROUPS.map(g => [g.id, g.label])); const illness = new Set(HEALTH_GROUPS.filter(g => g.illness).map(g => g.id));
  const live = events.filter(e => e.kind === 'issue' && !e.voided && e.datePrecision === 'day' && e.date >= from && e.date <= today);
  const who = new Map<string, FaEvent>(); for (const e of live) if (!who.has(e.documentId)) who.set(e.documentId, e);
  const rows = healthRows(live, items, []).filter(r => illness.has(r.group));

  type Draft = { name: string; code: string; department: string; days: Map<string, WatchVisit> };
  const people = new Map<string, Draft>(); const unnamed = new Set<string>(); const named = new Set<string>();
  for (const row of rows) {
    const e = who.get(row.documentId); if (!e) continue;
    const key = eventPersonKey(e);
    if (!key) { unnamed.add(row.documentId); continue; }
    named.add(row.documentId);
    const p = e.recipientPerson || e.requester!;
    const draft = people.get(key) || { name: p.name || '', code: p.code || '', department: (p.department || '').trim(), days: new Map<string, WatchVisit>() };
    const visit = draft.days.get(row.date) || { date: row.date, groups: [], items: [], reasons: [] };
    if (!visit.groups.some(g => g.id === row.group)) visit.groups.push({ id: row.group, label: label.get(row.group) || row.group });
    if (!visit.items.includes(row.item)) visit.items.push(row.item);
    if (row.reason && !visit.reasons.includes(row.reason)) visit.reasons.push(row.reason);
    draft.days.set(row.date, visit); people.set(key, draft);
  }

  const listed: WatchPerson[] = [];
  for (const [key, draft] of people) {
    const visits = [...draft.days.values()].sort((a, b) => b.date.localeCompare(a.date));
    const counts = windowStart.map(start => visits.filter(v => v.date >= start).length);
    const met = WATCH_RULES.some((r, i) => counts[i] >= r.visits);
    // One visit short of a rule (two short of the long one): not listed as "watch", but worth a glance.
    const near = !met && WATCH_RULES.some((r, i) => counts[i] >= r.visits - (r.days > 30 ? 2 : 1));
    if (!met && !near) continue;
    const tally = <K extends string>(keys: K[]) => { const m = new Map<K, number>(); for (const k of keys) m.set(k, (m.get(k) || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]); };
    listed.push({
      key, name: draft.name, code: draft.code, department: draft.department, counts, level: met ? 'watch' : 'near', lastVisit: visits[0].date, visits,
      groups: tally(visits.flatMap(v => v.groups.map(g => g.id))).map(([id, n]) => ({ id, label: label.get(id) || id, visits: n })),
      items: tally(visits.flatMap(v => v.items)).slice(0, 5).map(([name, n]) => ({ name, visits: n })),
    });
  }
  listed.sort((a, b) => Number(b.level === 'watch') - Number(a.level === 'watch') || b.counts[0] - a.counts[0] || b.counts[b.counts.length - 1] - a.counts[a.counts.length - 1] || b.lastVisit.localeCompare(a.lastVisit));

  // Departments where several different people had the same complaint in the short window — counts only.
  const short = windowStart[0]; const cluster = new Map<string, { people: Set<string>; visits: number }>();
  for (const [key, draft] of people) {
    if (!draft.department) continue;
    for (const visit of draft.days.values()) { if (visit.date < short) continue; for (const g of visit.groups) { if (g.id === 'other') continue; const k = `${draft.department}\u0000${g.label}`; const c = cluster.get(k) || { people: new Set<string>(), visits: 0 }; c.people.add(key); c.visits += 1; cluster.set(k, c); } }
  }
  const clusters = [...cluster.entries()].filter(([, c]) => c.people.size >= CLUSTER_PEOPLE).map(([k, c]) => { const [department, group] = k.split('\u0000'); return { department, group, people: c.people.size, visits: c.visits }; }).sort((a, b) => b.people - a.people || b.visits - a.visits);
  return { from, to: today, people: listed, clusters, unnamedTickets: unnamed.size, namedTickets: named.size };
}
