'use client';
/**
 * Register data kept in memory while the tab is open. Coming back from the form, a label or a poster shows the list at
 * once and refreshes it behind the scenes; every change made on the page goes through here so the list, the detail
 * panel and the counters always agree. Nothing is written to disk: a reload starts from the server again.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ChemBulkAreaItem, ChemRegisterRow, ChemStorageArea, ChemSubstance, CreateChemSubstanceInput } from '@/lib/types';
import type { LegalCheck } from './legal/types';
import { sameName, toRegisterRow } from './register';

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export async function api<T>(url: string, init?: { method: string; body?: unknown }): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, init ? { method: init.method, headers: { 'Content-Type': 'application/json' }, body: init.body === undefined ? undefined : JSON.stringify(init.body) } : { cache: 'no-store' });
  } catch { throw new ApiError('ติดต่อระบบไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่', 0); }
  const data = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok || !data) throw new ApiError(data?.error || 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่', response.status);
  return data;
}
const root = '/api/chemical/substances';
const newer = (a: string, b: string) => Date.parse(a) > Date.parse(b);

export type RegisterState = { rows: ChemRegisterRow[] | null; demoCount: number; loading: boolean; error: string; loadedAt: number };
type SubstancePatch = Partial<CreateChemSubstanceInput>;

class RegisterStore {
  private state: RegisterState = { rows: null, demoCount: 0, loading: true, error: '', loadedAt: 0 };
  private listeners = new Set<() => void>();
  private run = 0;
  /** Changes confirmed while a list request is on its way: that response is older than they are. */
  private touched = new Map<string, ChemRegisterRow | null>();
  private queue = new Map<string, Promise<unknown>>();
  constructor(private companyId: string, private demo: boolean) {}

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  snapshot = () => this.state;
  private set(change: Partial<RegisterState>) { this.state = { ...this.state, ...change }; this.listeners.forEach(l => l()); }

  async load() {
    const run = ++this.run;
    this.touched.clear();
    this.set({ loading: true, error: '' });
    try {
      const { data, demo_count } = await api<{ data: ChemRegisterRow[]; demo_count: number }>(`${root}?company_id=${encodeURIComponent(this.companyId)}&view=register&demo=${this.demo ? 1 : 0}`);
      if (run !== this.run) return;
      const rows = new Map(data.map(r => [r.id, r]));
      this.touched.forEach((row, id) => { if (!row) rows.delete(id); else if (!rows.has(id) || newer(row.updated_at, rows.get(id)!.updated_at)) rows.set(id, row); });
      this.set({ rows: [...rows.values()], demoCount: demo_count || 0, loading: false, loadedAt: Date.now() });
    } catch (e) {
      if (run === this.run) this.set({ loading: false, error: e instanceof Error ? e.message : 'โหลดข้อมูลไม่สำเร็จ' });
    }
  }
  /** Rows confirmed by the server. `null` takes one out of this list. */
  put(changes: [string, ChemRegisterRow | null][]) {
    changes.forEach(([id, row]) => this.touched.set(id, row));
    if (!this.state.rows) return;
    const next = new Map(this.state.rows.map(r => [r.id, r]));
    changes.forEach(([id, row]) => { if (row) next.set(id, row); else next.delete(id); });
    this.set({ rows: [...next.values()] });
  }
  row(id: string) { return this.state.rows?.find(r => r.id === id); }

  /** Changes to one record are sent one after another, each with the version the previous one returned. */
  save(id: string, patch: SubstancePatch): Promise<ChemRegisterRow> {
    const send = async () => {
      const current = this.row(id);
      if (!current) throw new ApiError('ไม่พบรายการนี้ในทะเบียนแล้ว', 404);
      try {
        const { data } = await api<{ data: ChemSubstance }>(`${root}/${id}`, { method: 'PUT', body: { ...patch, expected_updated_at: current.updated_at } });
        details.set(id, data);
        const row = toRegisterRow(data);
        this.put([[id, row]]);
        return row;
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          await this.reload(id);
          throw new ApiError('มีคนแก้รายการนี้ไปก่อน โหลดข้อมูลล่าสุดให้แล้ว ตรวจแล้วบันทึกอีกครั้ง', 409);
        }
        throw e;
      }
    };
    const result = (this.queue.get(id) || Promise.resolve()).then(send, send);
    this.queue.set(id, result.catch(() => {}));
    return result;
  }
  private async reload(id: string) {
    const { data } = await api<{ data: ChemSubstance }>(`${root}/${id}`);
    details.set(id, data);
    this.put([[id, data.is_active && data.is_demo === this.demo ? toRegisterRow(data) : null]]);
  }

  /** Storage area of many substances at once. Returns what was there before, so the same call can undo it. */
  async saveAreas(target: { id: string; storage_area_id: string | null }[]) {
    const before = target.flatMap(t => { const row = this.row(t.id); return row ? [{ id: t.id, storage_area_id: row.storage_area_id }] : []; });
    const items: ChemBulkAreaItem[] = target.flatMap(t => { const row = this.row(t.id); return row ? [{ ...t, expected_updated_at: row.updated_at }] : []; });
    const done = new Set<string>();
    let conflicts = 0;
    for (let from = 0; from < items.length; from += 500) { // the most the server takes at once
      const result = await api<{ data: ChemRegisterRow[]; conflicts: ChemRegisterRow[] }>(root, { method: 'PUT', body: { company_id: this.companyId, items: items.slice(from, from + 500) } });
      this.put([...result.data, ...result.conflicts].map(r => [r.id, r]));
      result.data.forEach(r => done.add(r.id));
      conflicts += result.conflicts.length;
    }
    return { saved: done.size, conflicts, before: before.filter(b => done.has(b.id)) };
  }

  async remove(id: string) {
    const { updated_at } = await api<{ updated_at: string }>(`${root}/${id}`, { method: 'DELETE' });
    this.put([[id, null]]);
    return async () => {
      const { data } = await api<{ data: ChemSubstance }>(`${root}/${id}`, { method: 'PUT', body: { restore: true, expected_updated_at: updated_at } });
      details.set(id, data);
      this.put([[id, toRegisterRow(data)]]);
    };
  }
  /** Moves a record between the working register and the demo records (administrators). */
  async setDemo(id: string, demo: boolean): Promise<() => Promise<void>> {
    const move = async (to: boolean, updated_at: string) => {
      const { data } = await api<{ data: ChemSubstance }>(`${root}/${id}`, { method: 'PUT', body: { demo_action: to ? 'mark' : 'restore', expected_updated_at: updated_at } });
      details.set(id, data);
      this.put([[id, to === this.demo ? toRegisterRow(data) : null]]);
      this.set({ demoCount: Math.max(0, this.state.demoCount + (to ? 1 : -1)) });
      registerStore(this.companyId, !this.demo).forget();
      return data.updated_at;
    };
    const row = this.row(id);
    if (!row) throw new ApiError('ไม่พบรายการนี้ในทะเบียนแล้ว', 404);
    const updated = await move(demo, row.updated_at);
    return async () => { await move(!demo, updated); };
  }
  /** Drops the copy in memory: the next visit reads from the server. */
  forget() { if (!this.listeners.size) { this.run++; this.touched.clear(); this.state = { rows: null, demoCount: 0, loading: true, error: '', loadedAt: 0 }; } }
}

const stores = new Map<string, RegisterStore>();
export function registerStore(companyId: string, demo = false) {
  const key = `${companyId}|${demo}`;
  let store = stores.get(key);
  if (!store) { store = new RegisterStore(companyId, demo); stores.set(key, store); }
  return store;
}
export type { RegisterStore };

const STALE_AFTER = 60_000;
export function useRegister(companyId: string, demo: boolean) {
  const store = registerStore(companyId, demo);
  const state = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  useEffect(() => {
    void store.load();
    // A register left open all day: read it again when the person comes back to the tab.
    const back = () => { if (document.visibilityState === 'visible' && Date.now() - store.snapshot().loadedAt > STALE_AFTER) void store.load(); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [store]);
  return { store, ...state };
}

// ───────────────────────────── one substance: full text and legal counts ─────────────────────────────

const details = new Map<string, ChemSubstance>();
const loadingDetails = new Map<string, Promise<ChemSubstance>>();
const usable = (row: Pick<ChemRegisterRow, 'id' | 'updated_at'>) => { const d = details.get(row.id); return d && !newer(row.updated_at, d.updated_at) ? d : undefined; };
function loadDetail(row: Pick<ChemRegisterRow, 'id' | 'updated_at'>): Promise<ChemSubstance> {
  const cached = usable(row);
  if (cached) return Promise.resolve(cached);
  const key = `${row.id}|${row.updated_at}`;
  let request = loadingDetails.get(key);
  if (!request) {
    request = api<{ data: ChemSubstance }>(`${root}/${row.id}`).then(({ data }) => { details.set(row.id, data); return data; }).finally(() => loadingDetails.delete(key));
    loadingDetails.set(key, request);
  }
  return request;
}
/** Reads the text of a substance the person is about to open. A failure is ignored here and shown when it is opened. */
export function prefetchDetail(row: ChemRegisterRow | undefined) { if (row) loadDetail(row).catch(() => {}); }

export function useDetail(row: ChemRegisterRow | undefined): { detail?: ChemSubstance; error: string; retry: () => void } {
  const [result, setResult] = useState<{ key: string; error: string }>({ key: '', error: '' });
  const [attempt, setAttempt] = useState(0);
  const id = row?.id || '', updated = row?.updated_at || '';
  const key = `${id}|${updated}|${attempt}`;
  useEffect(() => {
    if (!id) return;
    let live = true;
    loadDetail({ id, updated_at: updated }).then(() => { if (live) setResult({ key, error: '' }); }, e => { if (live) setResult({ key, error: e instanceof Error ? e.message : 'โหลดรายละเอียดไม่สำเร็จ' }); });
    return () => { live = false; };
  }, [id, updated, key]);
  // Text loaded before a change made elsewhere on the page stays on screen until the new one arrives.
  return { detail: id ? details.get(id) : undefined, error: result.key === key ? result.error : '', retry: () => setAttempt(n => n + 1) };
}

export type LegalCounts = { counts: LegalCheck['counts']; checked_cas_count: number; missing_cas_count: number };
const legalCounts = new Map<string, LegalCounts>();
/** Which legal lists name an ingredient of this substance. Loaded a moment after opening, so stepping through the list stays light. */
export function useLegalCounts(row: ChemRegisterRow | undefined): { legal?: LegalCounts; failed: boolean } {
  const key = row ? `${row.company_id}|${row.id}|${row.updated_at}` : '';
  const [done, setDone] = useState<{ key: string; failed: boolean }>({ key: '', failed: false });
  useEffect(() => {
    if (!key || legalCounts.has(key)) return;
    const [company, id] = key.split('|');
    let live = true;
    const timer = setTimeout(() => {
      api<LegalCounts>(`/api/chemical/legal?company_id=${encodeURIComponent(company)}&substance_id=${id}&counts=1`)
        .then(value => {
          if (!value.counts) throw new Error('unexpected answer'); // the panel holds the first aid: a side service must never take it down
          legalCounts.set(key, value);
          if (live) setDone({ key, failed: false });
        }).catch(() => { if (live) setDone({ key, failed: true }); });
    }, 350);
    return () => { live = false; clearTimeout(timer); };
  }, [key]);
  return { legal: legalCounts.get(key), failed: done.key === key && done.failed };
}

// ───────────────────────────── storage areas ─────────────────────────────

export function useStorageAreas(companyId: string) {
  const [state, setState] = useState<{ companyId: string; areas: ChemStorageArea[] }>({ companyId: '', areas: [] });
  const known = useRef<Promise<ChemStorageArea[]>>(Promise.resolve([]));
  useEffect(() => {
    let live = true;
    const request = api<{ data: ChemStorageArea[] }>(`/api/chemical/storage-areas?company_id=${encodeURIComponent(companyId)}`).then(({ data }) => data, () => []);
    known.current = request;
    void request.then(data => { if (live) setState({ companyId, areas: data }); });
    return () => { live = false; };
  }, [companyId]);
  const areas = state.companyId === companyId ? state.areas : [];
  return {
    areas,
    /**
     * One at a time and only if there is none of that name, so typing the same new name in two rows makes one area.
     * `created` is false when it turned out to exist, for example because the list had not arrived yet.
     */
    create: async (name: string): Promise<{ area: ChemStorageArea; created: boolean }> => {
      const before = known.current;
      let created = false;
      const after = before.then(async list => {
        if (list.some(a => sameName(a.name, name))) return list;
        const { data } = await api<{ data: ChemStorageArea }>('/api/chemical/storage-areas', { method: 'POST', body: { company_id: companyId, name } });
        created = true;
        setState(s => ({ companyId, areas: [...(s.companyId === companyId ? s.areas : []), data] }));
        return [...list, data];
      });
      known.current = after.catch(() => before);
      return { area: (await after).find(a => sameName(a.name, name))!, created };
    },
    /** Takes back an area that was created by an action the person has just undone. */
    discard: async (id: string) => {
      await api('/api/chemical/storage-areas', { method: 'PUT', body: { id, is_active: false } });
      known.current = known.current.then(list => list.filter(a => a.id !== id));
      setState(s => ({ ...s, areas: s.areas.filter(a => a.id !== id) }));
    },
  };
}

// ───────────────────────────── returning to the same place ─────────────────────────────

const STORAGE_KEY = 'chemical-register-view';
type Views = { last?: string; views?: Record<string, string> };
const readViews = (): Views => { try { return JSON.parse(sessionStorage.getItem(STORAGE_KEY) || '{}') as Views; } catch { return {}; } };
export function rememberRegisterView(companyId: string, query: string) {
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ last: companyId, views: { ...readViews().views, [companyId]: query } })); } catch { /* private window: the list simply opens unfiltered */ }
}
/** Address of the register as the person left it: same search, filters and open substance, and the all-company overview if that is where they came from. */
export function registerHref(companyId: string, options: { open?: string; reset?: boolean } = {}): string {
  const { last, views } = readViews();
  const company = last === 'all' && !options.reset ? 'all' : companyId;
  const params = new URLSearchParams(options.reset ? '' : views?.[company] || '');
  params.set('company_id', company);
  if (options.open) params.set('open', options.open);
  return `/chemical?${params}`;
}
/** A record saved in the form: the list and the panel show it without waiting for the next load. */
export function rememberSaved(saved: ChemSubstance) {
  details.set(saved.id, saved);
  const row = toRegisterRow(saved);
  for (const company of [saved.company_id, 'all']) registerStore(company, !!saved.is_demo).put([[saved.id, row]]);
}
