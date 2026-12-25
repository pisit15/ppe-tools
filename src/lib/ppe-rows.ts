// Supabase caps each response at 1000 rows (PostgREST max-rows).
const PAGE_SIZE = 1000;

type Page = PromiseLike<{ data: unknown[] | null; count: number | null; error: unknown }>;

/**
 * Reads up to `limit` rows. The first page also returns the total, so the remaining pages are read
 * together. `page` must ask for an exact count and sort by a unique column last: otherwise rows that
 * tie can move between pages and be skipped or repeated.
 */
export async function readRows<T>(limit: number, page: (from: number, to: number) => Page): Promise<T[]> {
  const read = async (from: number) => {
    const { data, count, error } = await page(from, Math.min(from + PAGE_SIZE, limit) - 1);
    if (error) throw error;
    if (!data || count === null) throw new Error('Incomplete response from the database');
    return { rows: data as T[], total: count };
  };
  const first = await read(0);
  const starts: number[] = [];
  for (let from = PAGE_SIZE; from < Math.min(first.total, limit); from += PAGE_SIZE) starts.push(from);
  const rest = await Promise.all(starts.map(from => read(from)));
  return [first, ...rest].flatMap(result => result.rows);
}
