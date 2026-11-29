import type { PostgrestError } from "@supabase/supabase-js";

/**
 * Page size used when reading a whole table. It must stay at or below the
 * project's Data API "Max rows" setting (currently 2000), or a page would be
 * truncated by the server and the loop below would stop early.
 */
export const FETCH_ALL_PAGE_SIZE = 1000;

type PageResponse<T> = PromiseLike<{ data: T[] | null; error: PostgrestError | null }>;

interface RangeableQuery<T> {
  range(from: number, to: number): PageResponse<T>;
}

/**
 * Reads every row matching a query, working around the Data API's max-rows cap
 * by requesting consecutive `.range()` pages until a short page comes back.
 *
 * `buildQuery` is called once per page and must return a fresh query builder
 * (builders can't be reused once awaited). Give it a deterministic order that
 * ends in a unique column (e.g. `.order("id")`), otherwise rows can be skipped
 * or duplicated across pages.
 */
export async function fetchAllRows<T>(
  buildQuery: () => RangeableQuery<T>,
  pageSize: number = FETCH_ALL_PAGE_SIZE,
): Promise<{ data: T[]; error: PostgrestError | null }> {
  const rows: T[] = [];

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await buildQuery().range(from, from + pageSize - 1);
    if (error) return { data: rows, error };

    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) return { data: rows, error: null };
  }
}
