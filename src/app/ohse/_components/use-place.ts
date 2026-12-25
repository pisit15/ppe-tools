'use client';

import { useMemo, useState } from 'react';
import { resultDocs, resultListing, searchListing, sectionListing, type Listing, type Sort } from '@/lib/ohse/listing';
import { PAGE_SIZE } from '@/lib/ohse/listing';
import { isInside, isMonitoringTop, monitorRows, searchDocs, type DocView, type MonitorRow, type OhseModel, type SearchResult, type SectionNode } from '@/lib/ohse/model';
import { norm } from '@/lib/ohse/search';
import type { View } from './view';

/** What the address means for the data at hand. */
export interface Place {
  kind: 'home' | 'search' | 'section';
  /** Section picked, its category, and the sub-category in between */
  section: SectionNode | null;
  top: SectionNode | null;
  /** Shows the monitoring table for this category */
  results: boolean;
  licences: boolean;
  year: number;
  rows: MonitorRow[];
  found: SearchResult | null;
  doc: DocView | null;
  /** The monitoring round shown in the panel */
  round: MonitorRow | null;
}

export function usePlace(model: OhseModel, view: View): Place {
  const query = norm(view.query).length >= 2 ? view.query : '';
  const found = useMemo(() => (query ? searchDocs(model, query) : null), [model, query]);
  const doc = useMemo(() => (view.doc ? model.docs.find(d => d.id === view.doc) || model.old.find(d => d.id === view.doc) || null : null), [model, view.doc]);
  // a link to one document carries only its id: the page around it is the category it is in
  const measured = doc?.section.kind === 'monitoring', docHome = doc && (measured ? model.byId.get(doc.section.path[0])! : doc.section);
  const section = (view.section ? model.byCode.get(view.section) : undefined) || (view.section ? null : docHome) || null;
  const top = section ? model.byId.get(section.path[0]) || null : null;
  const kind: Place['kind'] = found ? 'search' : section ? 'section' : 'home';
  const results = kind === 'section' && !!top && isMonitoringTop(top) && view.mode !== 'plan' && view.mode !== 'old';
  const year = view.year || (measured && doc?.date ? Number(doc.date.slice(0, 4)) : model.planYear ?? Number(model.today.slice(0, 4)));
  const rows = useMemo(() => (results && section ? (year === model.planYear ? model.rows : monitorRows(model, year)).filter(r => isInside(r.item.section, section.id)) : []), [model, results, section, year]);
  const round = view.round && view.item && view.month ? rows.find(r => r.item.key === view.item) || null : null;
  return { kind, section, top, results, licences: kind === 'section' && top?.kind === 'licenses' && view.mode !== 'old', year, rows, found, doc, round };
}

interface ListState { key: string; sort: Sort; page: number; failedOnly: boolean }
/** The rows on screen with their order, page and filter. Those start afresh whenever the list becomes another list. */
export function useListing(model: OhseModel, view: View, place: Place, perGroup = 5) {
  const { kind, section, results, year, rows, found, doc } = place;
  const key = [kind, section?.id, view.mode, found ? view.query : '', view.facet, results ? year : '', view.item, view.month].join('|');
  const [state, setState] = useState<ListState>({ key: '', sort: { key: '', dir: 1 }, page: -1, failedOnly: false });
  const now = state.key === key ? state : { key, sort: { key: '' as const, dir: 1 as const }, page: -1, failedOnly: false };
  const { sort, failedOnly } = now;

  const build = useMemo(() => (page: number): Listing => {
    if (kind === 'search' && found) return searchListing(model, found, view.facet, sort, page, perGroup);
    if (!section) return { groups: [], docs: [], pages: 0 };
    if (results) return resultListing(model, resultDocs(rows, { year, item: view.item, month: view.month, failedOnly, latestFailed: view.mode === 'failed' }), sort, page);
    return sectionListing(model, view.mode === 'old' ? model.old : model.docs, section.id, view.mode === 'plan', sort, page);
  }, [model, kind, found, view.facet, view.item, view.month, view.mode, section, results, rows, year, failedOnly, sort, perGroup]);
  const all = useMemo(() => build(0), [build]);
  // until a page is chosen, show the one that holds the open document
  const at = doc ? all.docs.findIndex(d => d.id === doc.id) : -1, page = Math.min(now.page >= 0 ? now.page : all.pages > 1 && at > 0 ? Math.floor(at / PAGE_SIZE) : 0, Math.max(0, all.pages - 1));
  const listing = useMemo(() => (page ? build(page) : all), [build, all, page]);
  return {
    listing, sort, page, at, failedOnly,
    setSort: (s: Sort) => setState({ ...now, sort: s, page: 0 }), setPage: (p: number) => setState({ ...now, page: p }), setFailedOnly: (on: boolean) => setState({ ...now, failedOnly: on, page: 0 }),
  };
}
