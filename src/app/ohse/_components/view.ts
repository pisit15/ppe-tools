'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

/** Where the person is. Kept in the address so a link opens the same place and the browser's Back button works. */
export interface View {
  /** Section code; '' = overview */
  section: string;
  /** plan = files filed on the monitoring category itself, old = replaced versions, failed = only the latest failed results */
  mode: '' | 'plan' | 'old' | 'failed';
  query: string;
  /** Category code the search is narrowed to */
  facet: string;
  /** 0 = the year the overview counts in */
  year: number;
  /** Monitoring item, and the month picked in its row */
  item: string;
  month: number;
  doc: string;
  /** The panel shows the round of item + month instead of a document */
  round: boolean;
}
export const OVERVIEW: View = { section: '', mode: '', query: '', facet: '', year: 0, item: '', month: 0, doc: '', round: false };

const MODES = ['plan', 'old', 'failed'];
export function readView(search: string): View {
  const p = new URLSearchParams(search), year = Number(p.get('y')), month = Number(p.get('m')), mode = p.get('v') || '';
  return {
    section: p.get('s') || '', mode: (MODES.includes(mode) ? mode : '') as View['mode'], query: p.get('q') || '', facet: p.get('f') || '',
    year: year >= 2000 && year <= 2100 ? year : 0, item: p.get('i') || '', month: month >= 1 && month <= 12 ? month : 0, doc: p.get('d') || '', round: p.get('r') === '1',
  };
}
export function viewHref(v: View) {
  const p = new URLSearchParams();
  const set = (key: string, value: string | number | boolean) => { if (value) p.set(key, value === true ? '1' : String(value)); };
  set('s', v.section); set('v', v.mode); set('q', v.query.trim()); set('f', v.facet); set('y', v.year); set('i', v.item); set('m', v.month); set('d', v.doc); set('r', v.round);
  const text = p.toString();
  return text ? `/ohse?${text}` : '/ohse';
}

type Mark = 'panel' | 'page';
type Go = { replace?: boolean; mark?: Mark; typing?: boolean };
/** Kept with each step of the browser history: how the step was opened, and how far the page was scrolled when it was left. */
interface Step { ohse?: Mark; ohseTop?: number }
const stepNow = () => (window.history.state || {}) as Step;
const sameList = (a: View, b: View) => a.section === b.section && a.mode === b.mode && a.facet === b.facet && !a.query === !b.query;

export function useView() {
  const [view, setView] = useState<View>(() => readView(window.location.search));
  const current = useRef(view);
  const typing = useRef<{ timer: ReturnType<typeof setTimeout>; push: boolean; top: number } | null>(null);
  const scrollTo = useRef<number | null>(null);

  const write = useCallback((push: boolean, mark: Mark | undefined, top: number) => {
    const step: Step = push ? { ohse: mark } : { ohse: stepNow().ohse };
    if (push) window.history.replaceState({ ohse: stepNow().ohse, ohseTop: top } satisfies Step, '');
    window.history[push ? 'pushState' : 'replaceState'](step, '', viewHref(current.current));
  }, []);
  const flush = useCallback(() => {
    if (!typing.current) return;
    const { timer, push, top } = typing.current;
    clearTimeout(timer); typing.current = null;
    write(push, 'page', top);
  }, [write]);

  /** Moves to another place. typing = the address follows a moment later, so each letter is not a step in the history. */
  const go = useCallback((patch: Partial<View>, how: Go = {}) => {
    if (!how.typing) flush();
    const now = current.current, next = { ...now, ...patch }, top = window.scrollY;
    current.current = next; setView(next);
    // another list starts at its top; a panel or a filter leaves the page where it is
    if (!sameList(now, next) || (!how.replace && !how.typing && how.mark !== 'panel')) scrollTo.current = 0;
    if (how.typing) {
      const { push, top: from } = typing.current || { push: !now.query.trim(), top };
      if (typing.current) clearTimeout(typing.current.timer);
      typing.current = { push, top: from, timer: setTimeout(flush, 400) };
    } else write(!how.replace, how.mark || 'page', top);
  }, [flush, write]);

  /** Leaves a panel or page: back when it was opened from here, otherwise straight to the given place. */
  const leave = useCallback((mark: Mark | 'any', patch: Partial<View>) => {
    flush();
    const opened = stepNow().ohse;
    if (mark === 'any' ? opened : opened === mark) window.history.back(); else go(patch, { replace: true });
  }, [flush, go]);

  useEffect(() => {
    const sync = () => {
      if (typing.current) { clearTimeout(typing.current.timer); typing.current = null; }
      const now = current.current, next = readView(window.location.search);
      // back in another list: to where it was left; closing a panel does not move the page
      if (!sameList(now, next) || now.item !== next.item) scrollTo.current = stepNow().ohseTop ?? 0;
      current.current = next; setView(next);
    };
    window.addEventListener('popstate', sync);
    return () => { window.removeEventListener('popstate', sync); if (typing.current) clearTimeout(typing.current.timer); };
  }, []);
  useLayoutEffect(() => {
    if (scrollTo.current === null) return;
    window.scrollTo(0, scrollTo.current); scrollTo.current = null;
  }, [view]);
  return { view, go, leave };
}

/** Below this width the page uses the phone layout. */
const PHONE = '(max-width: 899px)';
export function useIsPhone() {
  return useSyncExternalStore(
    cb => { const m = window.matchMedia(PHONE); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); },
    () => window.matchMedia(PHONE).matches, () => false,
  );
}

export interface Notice { text: string; tone: 'ok' | 'error'; undo?: () => void }
/** Message at the bottom: 3 s, 8 s when it can be undone, 6 s for an error. */
export function useNotice() {
  const [notice, setNotice] = useState<Notice | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), notice.undo ? 8000 : notice.tone === 'error' ? 6000 : 3000);
    return () => clearTimeout(t);
  }, [notice]);
  const say = useCallback((text: string, undo?: () => void) => setNotice({ text, tone: 'ok', undo }), []);
  const fail = useCallback((error: unknown) => setNotice({ text: error instanceof Error ? error.message : 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่', tone: 'error' }), []);
  const clear = useCallback(() => setNotice(null), []);
  return { notice, say, fail, clear };
}

/** Documents opened last on this device, newest first. */
export function useRecent(company: string) {
  const key = `ohse.recent.${company}`;
  const [ids, setIds] = useState<string[]>(() => {
    try { const list: unknown = JSON.parse(window.localStorage.getItem(key) || '[]'); return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []; } catch { return []; }
  });
  const add = useCallback((id: string) => setIds(old => {
    if (old[0] === id) return old;
    const next = [id, ...old.filter(x => x !== id)].slice(0, 6);
    try { window.localStorage.setItem(key, JSON.stringify(next)); } catch { /* private mode */ }
    return next;
  }), [key]);
  return { ids, add };
}
