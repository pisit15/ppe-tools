/**
 * Health watch: people who come for medicine often, so the person who looks after the cabinet can ask how they are.
 * This is the one report that names people. It is for care only — never for appraisal or attendance — and it stays
 * inside the company's own report: the cross-company overview and the paper report carry counts, not names.
 *
 * What counts here is the DAY on which a person came because of a symptom or a wound. Two tickets on the same day are
 * one day (a second ticket minutes later is the same complaint); team-box refills, masks and other supplies do not count.
 */
import type { HealthGroupId } from './health';
import type { Register } from './register';
import { countedAs, similarPeople, type Visit } from './visits';

/** Listed when either rule is met. Chosen by the owner on 11 Dec 2026; not a medical standard. */
export const WATCH_RULES = [{ days: 30, visits: 4 }, { days: 90, visits: 8 }] as const;
/** The longest window any rule looks back over. */
export const WATCH_DAYS = Math.max(...WATCH_RULES.map(r => r.days));
/** Several people of one department with the same complaint in the short window points at the work, not at a person. */
export const CLUSTER_PEOPLE = 3;

export type WatchPerson = {
  key: string; name: string; department: string;
  /** days in each rule's window, in the order of WATCH_RULES */ counts: number[]; level: 'watch' | 'near';
  /** illness and wound visits of the long window, oldest first */ visits: Visit[];
};
export type WatchCluster = { department: string; group: HealthGroupId; people: number; visits: Visit[] };
export type HealthWatch = {
  from: string; to: string; /** first day of each rule's window */ starts: string[];
  people: WatchPerson[]; clusters: WatchCluster[];
  /** illness and wound visits that name somebody, and those that name nobody and so cannot be followed */ named: number; unnamed: number;
  /** pairs of names one letter apart: probably one person, for somebody who knows them to check */ similar: { key: string; name: string; department: string; visits: Visit[] }[][];
  /** names on the tickets that are counted as somebody in the register (one letter off, or a code) */ merged: { typed: string; name: string }[];
};

const shiftDate = (date: string, days: number) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
export const daysOf = (visits: Visit[]) => [...new Set(visits.map(v => v.date))];
/** One person can be written in several ways: the register's spelling (it carries the employee code) wins, then the latest; the latest department that was given. */
function identity(visits: Visit[]) {
  const latest = [...visits].reverse(); const who = (v: Visit) => v.events[0].recipientPerson || v.events[0].requester;
  return { name: (latest.find(v => who(v)?.code) || latest[0]).name, department: latest.find(v => v.department)?.department || '' };
}

/** `visits` = every point of the company together: a person who uses two cabinets is still one person. */
export function healthWatch(visits: Visit[], today: string, register: Register | null = null): HealthWatch {
  const starts = WATCH_RULES.map(r => shiftDate(today, -(r.days - 1))); const from = shiftDate(today, -(WATCH_DAYS - 1));
  const recent = visits.filter(v => v.dayKnown && v.date >= from && v.date <= today);
  const sick = recent.filter(v => v.pile !== 'supply');
  const byPerson = (list: Visit[]) => { const m = new Map<string, Visit[]>(); for (const v of list) if (v.person) { const mine = m.get(v.person); if (mine) mine.push(v); else m.set(v.person, [v]); } return m; };

  const people: WatchPerson[] = [];
  for (const [key, mine] of byPerson(sick)) {
    const days = daysOf(mine); const counts = starts.map(start => days.filter(d => d >= start).length);
    const met = WATCH_RULES.some((r, i) => counts[i] >= r.visits);
    // One day short of a rule (two short of the long one): not listed as "watch", but worth a glance.
    const near = !met && WATCH_RULES.some((r, i) => counts[i] >= r.visits - (r.days > 30 ? 2 : 1));
    if (met || near) people.push({ key, ...identity(mine), counts, level: met ? 'watch' : 'near', visits: mine });
  }
  const last = (p: WatchPerson) => p.visits[p.visits.length - 1].date;
  people.sort((a, b) => Number(b.level === 'watch') - Number(a.level === 'watch') || b.counts[0] - a.counts[0] || b.counts[1] - a.counts[1] || last(b).localeCompare(last(a)));

  const groups = new Map<string, Visit[]>();
  for (const v of sick) if (v.date >= starts[0] && v.person && v.department && v.group !== 'other') { const k = `${v.department}\u0000${v.group}`; const mine = groups.get(k); if (mine) mine.push(v); else groups.set(k, [v]); }
  const clusters = [...groups.values()].map(list => ({ department: list[0].department, group: list[0].group, people: byPerson(list).size, visits: list }))
    .filter(c => c.people >= CLUSTER_PEOPLE).sort((a, b) => b.people - a.people || b.visits.length - a.visits.length);

  const everyone = byPerson(recent);
  const similar = similarPeople(recent, register).map(pair => pair.map(key => ({ key, ...identity(everyone.get(key)!), visits: everyone.get(key)! })));
  return { from, to: today, starts, people, clusters, named: sick.filter(v => v.person).length, unnamed: sick.filter(v => !v.person).length, similar, merged: countedAs(recent) };
}
