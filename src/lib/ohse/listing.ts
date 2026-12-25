// Rows of the list on screen: filter, order, groups and pages.
import { docName, isInside, type DocView, type MonitorRow, type OhseModel, type SearchResult, type SectionNode } from './model';

export const PAGE_SIZE = 30;
export type SortKey = 'first' | 'name' | 'third' | 'fourth' | 'file' | 'expires';
export interface Sort { key: SortKey | ''; dir: 1 | -1 }
export interface ListGroup { key: string; section: SectionNode | null; total: number; docs: DocView[]; hidden: number }
export interface Listing { groups: ListGroup[]; /** Every row in order, for previous / next. */ docs: DocView[]; pages: number }

const RESULT_ORDER = { not_pass: '1', pass: '2', '': '' } as const;
function sortValue(m: OhseModel, d: DocView, key: SortKey, results: boolean): string | number {
  const monitoring = d.section.kind === 'monitoring';
  switch (key) {
    case 'first': return monitoring ? d.date : d.number;
    case 'name': return monitoring ? `${docName(m, d)} ${d.date}` : d.name;
    case 'third': return monitoring ? RESULT_ORDER[d.result] : d.revision;
    case 'fourth': return results ? d.remark : d.date;
    case 'file': return Number(d.row.file_size) || 0;
    case 'expires': return d.expires;
  }
}
/** Rows without a value stay at the end in both directions. */
export function sortDocs(m: OhseModel, docs: DocView[], sort: Sort, results = false) {
  if (!sort.key) return docs;
  const key = sort.key;
  return [...docs].sort((a, b) => {
    const x = sortValue(m, a, key, results), y = sortValue(m, b, key, results);
    if (!x !== !y) return x ? -1 : 1;
    const by = typeof x === 'string' ? x.localeCompare(String(y), 'th', { numeric: true }) : x - Number(y);
    return by * sort.dir || a.order - b.order;
  });
}
const cut = (docs: DocView[], page: number) => docs.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
const pagesOf = (n: number) => Math.ceil(n / PAGE_SIZE);

/** Documents of a category, one group per sub-category. */
export function sectionListing(m: OhseModel, source: DocView[], sectionId: string, direct: boolean, sort: Sort, page: number): Listing {
  const groups = new Map<string, DocView[]>();
  for (const d of source) if (direct ? d.section.id === sectionId : isInside(d.section, sectionId)) groups.set(d.section.id, [...(groups.get(d.section.id) || []), d]);
  const docs = [...groups.values()].flatMap(list => sortDocs(m, list, sort)), out: ListGroup[] = [];
  for (const d of cut(docs, page)) {
    const last = out[out.length - 1];
    if (last?.key === d.section.id) last.docs.push(d); else out.push({ key: d.section.id, section: d.section, total: groups.get(d.section.id)!.length, docs: [d], hidden: 0 });
  }
  return { groups: out, docs, pages: pagesOf(docs.length) };
}

/** Search hits: five per category, or everything of one category in pages. */
export function searchListing(m: OhseModel, found: SearchResult, facet: string, sort: Sort, page: number, perGroup = 5): Listing {
  const tops = found.tops.filter(t => !facet || t.code === facet).map(section => ({ section, docs: sortDocs(m, found.docs.filter(d => isInside(d.section, section.id)), sort) }));
  if (tops.length === 1) {
    const { section, docs } = tops[0];
    return { groups: [{ key: section.id, section, total: docs.length, docs: cut(docs, page), hidden: 0 }], docs, pages: pagesOf(docs.length) };
  }
  const groups = tops.map(t => ({ key: t.section.id, section: t.section, total: t.docs.length, docs: t.docs.slice(0, perGroup), hidden: Math.max(0, t.docs.length - perGroup) }));
  return { groups, docs: groups.flatMap(g => g.docs), pages: 0 };
}

export interface ResultFilter { year: number; item: string; month: number; failedOnly: boolean; latestFailed: boolean }
/** Monitoring results of a year, newest first. */
export function resultDocs(rows: MonitorRow[], f: ResultFilter): DocView[] {
  const docs = f.latestFailed ? rows.flatMap(r => r.failed) : rows.filter(r => !f.item || r.item.key === f.item).flatMap(r => r.docs)
    .filter(d => Number(d.date.slice(0, 4)) === f.year && (!f.month || Number(d.date.slice(5, 7)) === f.month) && (!f.failedOnly || d.result === 'not_pass'));
  return docs.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.order - b.order));
}
export function resultListing(m: OhseModel, docs: DocView[], sort: Sort, page: number): Listing {
  const all = sortDocs(m, docs, sort, true);
  return { groups: all.length ? [{ key: 'results', section: null, total: all.length, docs: cut(all, page), hidden: 0 }] : [], docs: all, pages: pagesOf(all.length) };
}
