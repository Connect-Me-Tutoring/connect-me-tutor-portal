import { beforeEach, describe, expect, it, vi } from "vitest";

const { from, calls, results } = vi.hoisted(() => {
  const calls: unknown[][] = [];
  const results: Record<string, { data: unknown; error: unknown }> = {};
  const from = vi.fn((table: string) => {
    const query: any = new Proxy(
      {},
      {
        get: (_target, method: string) =>
          method === "then"
            ? (resolve: (value: unknown) => void) => resolve(results[table])
            : (...args: unknown[]) => {
                calls.push([table, method, ...args]);
                return query;
              },
      },
    );
    return query;
  });
  return { from, calls, results };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createAdminClient: async () => ({ from }) }));

const { resolveTranscriptSession } = await import("./resolve-transcript-session.server");
const resolve = () =>
  resolveTranscriptSession("93034287023", "2026-01-05T16:00:00Z", "2026-01-05T17:00:00Z");

beforeEach(() => {
  calls.length = 0;
  results.Meetings = { data: { id: "room" }, error: null };
  results.Sessions = {
    data: [{ id: "s1", date: "2026-01-05T16:00:00+00:00", duration: 1 }],
    error: null,
  };
});

describe("resolveTranscriptSession", () => {
  it("looks up the room and includes completed sessions", async () => {
    expect(await resolve()).toEqual({ status: "matched", sessionId: "s1" });
    expect(calls).toContainEqual(["Meetings", "eq", "meeting_id", "930 3428 7023"]);
    expect(calls).toContainEqual(["Sessions", "in", "status", ["Active", "Complete"]]);
  });

  it("reports a room that isn't a tutoring room", async () => {
    results.Meetings = { data: null, error: null };
    expect(await resolve()).toEqual({ status: "unknown_room" });
  });

  it.each(["Meetings", "Sessions"])("throws when the %s query fails", async (table) => {
    results[table] = { data: null, error: new Error("timeout") };
    await expect(resolve()).rejects.toThrow("timeout");
  });
});
