'use client';
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useSearchParams } from 'next/navigation';
import { readView, writeView, type RegisterView } from './register';

/**
 * The register's search, filters, order and open substance, read from and written to the address bar.
 * The native history calls keep useSearchParams in step without asking the server for the page again.
 */
export function useRegisterView() {
  const params = useSearchParams();
  const view = useMemo(() => readView(params), [params]);
  const change = useCallback((patch: Partial<RegisterView>, addToHistory = false) => {
    const next = writeView(window.location.search, patch);
    if (next === window.location.search.slice(1)) return;
    window.history[addToHistory ? 'pushState' : 'replaceState'](null, '', window.location.pathname + (next && `?${next}`));
  }, []);
  return { view, change, query: params.toString() };
}

export function useMediaQuery(query: string) {
  const subscribe = useCallback((notify: () => void) => {
    const media = window.matchMedia(query);
    media.addEventListener('change', notify);
    return () => media.removeEventListener('change', notify);
  }, [query]);
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}
