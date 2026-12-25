import { getSupabaseServer } from '@/lib/supabase';
import { LEARN_BUCKET, LEARN_LIMITS } from './constants';
import type { OptionRow, QuestionRow, QuestionWithOptions } from './types';

export const db = () => getSupabaseServer();
export type Db = ReturnType<typeof db>;

type PgError = { message?: string; code?: string };
type Result = { data: unknown; error: PgError | null };

export function list<T>(result: Result): T[] {
  if (result.error) throw result.error;
  return (result.data || []) as T[];
}
export function maybe<T>(result: Result): T | null {
  if (result.error) throw result.error;
  return (result.data ?? null) as T | null;
}
export const isUniqueViolation = (error: unknown) => !!error && typeof error === 'object' && (error as PgError).code === '23505';
export const isForeignKeyViolation = (error: unknown) => !!error && typeof error === 'object' && (error as PgError).code === '23503';

const PAGE = 1000;
type Pageable = { range: (from: number, to: number) => PromiseLike<Result> };
/** Reads every row of a query: the API returns at most 1,000 rows a call, so a longer result is read page by page. */
export async function all<T>(build: () => Pageable, max = 50000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += PAGE) {
    const page = list<T>(await build().range(from, from + PAGE - 1));
    out.push(...page);
    if (page.length < PAGE) break;
  }
  return out;
}

/** `column in (ids)` in pieces, because the ids travel in the URL. order must make the rows of one piece stable across pages. */
export async function byIds<T>(client: Db, table: string, column: string, ids: string[], select: string, order: string[]): Promise<T[]> {
  const unique = [...new Set(ids)];
  const out: T[] = [];
  for (let i = 0; i < unique.length; i += 100) {
    const slice = unique.slice(i, i + 100);
    out.push(...await all<T>(() => {
      let query = client.from(table).select(select).in(column, slice);
      for (const key of order) query = query.order(key);
      return query;
    }));
  }
  return out;
}

export async function signPaths(client: Db, paths: (string | null | undefined)[], seconds = LEARN_LIMITS.signedUrlSeconds): Promise<Record<string, string>> {
  const unique = [...new Set(paths.filter((path): path is string => !!path))];
  if (!unique.length) return {};
  const { data, error } = await client.storage.from(LEARN_BUCKET).createSignedUrls(unique, seconds);
  if (error) throw error;
  const out: Record<string, string> = {};
  for (const item of data || []) if (item.path && item.signedUrl) out[item.path] = item.signedUrl;
  return out;
}

export async function questionsWithOptions(client: Db, questions: QuestionRow[]): Promise<QuestionWithOptions[]> {
  const options = await byIds<OptionRow>(client, 'lrn_options', 'question_id', questions.map(question => question.id), '*', ['question_id', 'position', 'id']);
  const grouped = new Map<string, OptionRow[]>();
  for (const option of options) grouped.set(option.question_id, [...(grouped.get(option.question_id) || []), option]);
  return questions.map(question => ({ ...question, options: (grouped.get(question.id) || []).sort((a, b) => a.position - b.position) }));
}
