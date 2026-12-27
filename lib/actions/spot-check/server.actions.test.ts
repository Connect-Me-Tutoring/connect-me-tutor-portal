import { beforeEach, describe, expect, it, vi } from "vitest";

// In-memory tables for the Restore hour / Remove strike actions.
type Row = Record<string, unknown>;
let db: Record<string, Row[]>;
/** Updates that set this column fail the way Supabase reports errors. */
let failUpdateOf: string | null = null;

function query(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let patch: Row | null = null;
  let single = false;
  const run = () => {
    const matched = (db[table] ?? []).filter((r) => filters.every((f) => f(r)));
    if (patch && failUpdateOf && failUpdateOf in patch) {
      return { data: null, error: { message: "down" } };
    }
    if (patch) {
      matched.forEach((r) => Object.assign(r, patch));
      return { data: matched.map((r) => ({ id: r.id })), error: null };
    }
    if (single)
      return matched[0]
        ? { data: matched[0], error: null }
        : { data: null, error: { message: "none" } };
    return { data: matched, error: null };
  };
  const b: Record<string, unknown> = {
    select: () => b,
    eq: (col: string, v: unknown) => (filters.push((r) => r[col] === v), b),
    update: (p: Row) => ((patch = p), b),
    single: () => ((single = true), b),
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(run()).then(resolve),
  };
  return b;
}

const client = { from: (t: string) => query(t) };
vi.mock("@/lib/supabase/server", () => ({
  createAdminClient: async () => client,
  createClient: async () => client,
}));
vi.mock("@/lib/actions/auth/authz.server", () => ({
  requireAdmin: vi.fn(async () => ({
    user: { id: "u" },
    profile: { id: "admin-1", email: "ops@x.org" },
  })),
}));
vi.mock("@/lib/posthog", () => ({ logError: vi.fn() }));
vi.mock("@/lib/email/mailer", () => ({ sendMail: vi.fn() }));

const { restoreSpotCheckHour, removeSpotCheckStrike } = await import("./server.actions");
const { requireAdmin } = await import("@/lib/actions/auth/authz.server");

const ROW = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  failUpdateOf = null;
  db = {
    Sessions: [{ id: "s1", status: "Hour Revoked" }],
    spot_checks: [
      {
        id: ROW,
        session_id: "s1",
        checkpoint: "zoom",
        prior_status: "Complete",
        hour_revoked: true,
        hour_restored_at: null,
        strike_given: true,
        strike_removed_at: null,
        locked: false,
        review_status: "open",
      },
      { id: OTHER, session_id: "s1", checkpoint: "revoke", locked: false },
    ],
  };
});

describe("restoreSpotCheckHour", () => {
  it("puts the exit form's status back and locks every check on the session", async () => {
    await restoreSpotCheckHour(ROW);
    expect(db.Sessions[0].status).toBe("Complete");
    expect(db.spot_checks.every((r) => r.locked)).toBe(true);
    expect(db.spot_checks[0]).toMatchObject({
      review_status: "resolved",
      resolved_by: "admin-1",
      hour_restored_at: expect.any(String),
    });
  });

  it("still works after the strike on the same session was removed (which locks it)", async () => {
    await removeSpotCheckStrike(ROW);
    expect(db.spot_checks[0].locked).toBe(true);
    await restoreSpotCheckHour(ROW);
    expect(db.Sessions[0].status).toBe("Complete");
  });

  it("refuses when the session's status changed since the revoke", async () => {
    db.Sessions[0].status = "Cancelled";
    expect((await restoreSpotCheckHour(ROW)).error).toContain("status has changed");
    expect(db.Sessions[0].status).toBe("Cancelled");
    expect(db.spot_checks[0].locked).toBe(false);
  });

  it("refuses a check that never revoked an hour", async () => {
    db.spot_checks[0].hour_revoked = false;
    expect((await restoreSpotCheckHour(ROW)).error).toContain("no revoked hour");
  });

  it("refuses an hour that was already restored", async () => {
    db.spot_checks[0].hour_restored_at = "2026-12-05T00:00:00.000Z";
    expect((await restoreSpotCheckHour(ROW)).error).toContain("no revoked hour");
  });

  it("is admin-only", async () => {
    vi.mocked(requireAdmin).mockRejectedValueOnce(new Error("Admin access required"));
    await expect(restoreSpotCheckHour(ROW)).rejects.toThrow("Admin access required");
    expect(db.Sessions[0].status).toBe("Hour Revoked");
  });
});

describe("removeSpotCheckStrike", () => {
  it("marks the strike removed and locks the session", async () => {
    await removeSpotCheckStrike(ROW);
    expect(db.spot_checks[0].strike_removed_at).toEqual(expect.any(String));
    expect(db.spot_checks.every((r) => r.locked)).toBe(true);
  });

  it("refuses a dry-run strike, without locking the session out of the real run", async () => {
    db.spot_checks[0].dry_run = true;
    expect((await removeSpotCheckStrike(ROW)).error).toContain("no strike");
    expect(db.spot_checks.some((r) => r.locked)).toBe(false);
  });

  it("keeps the strike when the session can't be locked, so trying again works", async () => {
    failUpdateOf = "locked";
    expect((await removeSpotCheckStrike(ROW)).error).toContain("Unable to lock the session");
    expect(db.spot_checks[0].strike_removed_at).toBeNull();
    failUpdateOf = null;
    await removeSpotCheckStrike(ROW);
    expect(db.spot_checks[0].strike_removed_at).toEqual(expect.any(String));
  });

  it("refuses when there's no strike, or it was already removed", async () => {
    db.spot_checks[0].strike_removed_at = "2026-12-01T00:00:00.000Z";
    expect((await removeSpotCheckStrike(ROW)).error).toContain("no strike");
  });
});
