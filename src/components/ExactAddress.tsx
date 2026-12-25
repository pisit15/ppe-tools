'use client';
/*
 * Next 16.2 keeps the address of the first page load, query included, as the address of that page. When the page is
 * static, every later navigation to it ends on that first query: choosing another company, or coming back from a form,
 * brought the first company back. It shows only in a production build. Fixed in Next 16.3; this file can go then.
 *
 * Until then another query of the page on screen goes through the browser's own history, which Next follows, and an
 * address asked for on another page is kept here and put right as soon as that page arrives.
 */
import { useCallback, useEffect, useLayoutEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

let asked: { url: URL; at: number } | null = null;

/** True when it was only another query of the page on screen: that is done here, without the router. */
function ask(url: URL): boolean {
  asked = null;
  if (url.pathname !== window.location.pathname) { asked = { url, at: Date.now() }; return false; }
  if (url.search === window.location.search) return false;
  window.history.pushState(null, '', url.pathname + url.search + url.hash);
  window.scrollTo(0, 0);
  return true;
}

/** `router.push` that arrives at exactly the address asked for. */
export function useGo() {
  const router = useRouter();
  return useCallback((href: string) => { if (!ask(new URL(href, window.location.href))) router.push(href); }, [router]);
}

/** Once in a module's layout, inside Suspense: does the same for every link on the module's pages. */
export function ExactAddress() {
  const path = usePathname(), query = useSearchParams().toString();
  useLayoutEffect(() => {
    if (!asked || asked.url.pathname !== path) return;
    const { url, at } = asked;
    asked = null;
    if (Date.now() - at < 30_000 && url.search !== window.location.search) window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }, [path, query]);
  useEffect(() => {
    const click = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest('a') : null;
      if (!link?.href || link.target || link.hasAttribute('download') || link.origin !== window.location.origin) return;
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (ask(new URL(link.href))) e.preventDefault(); // Next's Link leaves a click alone that is already dealt with
    };
    const forget = () => { asked = null; }; // Back and Forward know their own address
    document.addEventListener('click', click, true);
    window.addEventListener('popstate', forget);
    return () => { document.removeEventListener('click', click, true); window.removeEventListener('popstate', forget); };
  }, []);
  return null;
}
