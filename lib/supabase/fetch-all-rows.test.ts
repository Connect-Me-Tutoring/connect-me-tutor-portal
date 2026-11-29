import { describe, expect, it, vi } from "vitest";
import type { PostgrestError } from "@supabase/supabase-js";
import { fetchAllRows } from "./fetch-all-rows";

/** Fake query builder over `rows` that, like the Data API, never returns more than `maxRows`. */
function fakeTable(rows: number[], maxRows = 2000) {
  const range = vi.fn((from: number, to: number) => {
    const end = Math.min(to + 1, from + maxRows);
    return Promise.resolve({ data: rows.slice(from, end), error: null });
  });
  return { buildQuery: () => ({ range }), range };
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("fetchAllRows", () => {
  it("returns rows beyond the Data API max-rows cap", async () => {
    const { buildQuery, range } = fakeTable(ids(2007));
    const { data, error } = await fetchAllRows(buildQuery);

    expect(error).toBeNull();
    expect(data).toEqual(ids(2007));
    expect(range.mock.calls).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it("makes one extra request when the total is an exact multiple of the page size", async () => {
    const { buildQuery, range } = fakeTable(ids(20));
    const { data } = await fetchAllRows(buildQuery, 10);

    expect(data).toEqual(ids(20));
    expect(range).toHaveBeenCalledTimes(3);
  });

  it("returns an empty array for an empty table", async () => {
    const { buildQuery } = fakeTable([]);
    expect(await fetchAllRows(buildQuery)).toEqual({ data: [], error: null });
  });

  it("stops and surfaces the error when a page fails", async () => {
    const error = { message: "boom" } as PostgrestError;
    const range = vi
      .fn()
      .mockResolvedValueOnce({ data: ids(10), error: null })
      .mockResolvedValueOnce({ data: null, error });

    const result = await fetchAllRows(() => ({ range }), 10);
    expect(result.error).toBe(error);
    expect(range).toHaveBeenCalledTimes(2);
  });
});
