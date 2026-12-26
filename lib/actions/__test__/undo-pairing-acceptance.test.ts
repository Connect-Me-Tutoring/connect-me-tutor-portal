import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rows: {} as Record<string, unknown>,
  writes: [] as Array<[string, string, unknown?]>,
  requireTutorProfileAccess: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => {
  const from = (table: string) => {
    let single = false;
    let since: string | undefined;
    const query: any = {
      then: (resolve: (value: unknown) => unknown) => {
        const stored = mocks.rows[table] as { created_at?: string } | null | undefined;
        const row = stored && since && stored.created_at! < since ? null : (stored ?? null);
        return Promise.resolve({ data: single ? row : row ? [row] : [], error: null }).then(
          resolve,
        );
      },
      update: (value: unknown) => (mocks.writes.push([table, "update", value]), query),
      delete: () => (mocks.writes.push([table, "delete"]), query),
      gte: (_column: string, value: string) => ((since = value), query),
      single: () => ((single = true), query),
      maybeSingle: () => ((single = true), query),
    };
    for (const method of ["select", "eq", "in", "throwOnError"]) query[method] = () => query;
    return query;
  };
  return {
    createAdminClient: async () => ({ from }),
    createClient: vi.fn(),
    createServerClient: vi.fn(),
  };
});
vi.mock("../auth/authz.server", () => ({
  requireAdmin: vi.fn(),
  requireAuthenticatedProfile: vi.fn(),
  requireEnrollmentAccess: vi.fn(),
  requireSelfOrAdmin: vi.fn(),
  requireTutorProfileAccess: mocks.requireTutorProfileAccess,
}));
vi.mock("../user/server.actions", () => ({ getUserFromAction: async () => ({ id: "user" }) }));
vi.mock("../user/client.actions", () => ({ getProfile: vi.fn() }));
vi.mock("../enrollment/client.actions", () => ({ getOverlappingAvailabilites: vi.fn() }));
vi.mock("../enrollment/server.actions", () => ({ removeFutureSessions: vi.fn() }));
vi.mock("@/lib/posthog", () => ({ logDestructiveActivities: vi.fn(), logError: vi.fn() }));
vi.mock("@/lib/audit/deletion-audit", () => ({
  ENROLLMENT_DELETION_AUDIT_SELECT: "*",
  PAIRING_DELETION_AUDIT_SELECT: "*",
  enrollmentDeletionProperties: vi.fn(),
  pairingDeletionProperties: vi.fn(),
  buildEnrollmentDeletionSnapshot: (row: unknown) => row,
  buildPairingDeletionSnapshot: (row: unknown) => row,
}));

const { undoPairingAcceptance } = await import("../pairing/server.actions");

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireTutorProfileAccess.mockResolvedValue({});
  mocks.writes.length = 0;
  mocks.rows = {
    pairing_matches: { tutor_id: "tutor", student_id: "student", tutor_status: "accepted" },
    Pairings: { id: "pairing", created_at: new Date().toISOString() },
    Profiles: { id: "tutor", role: "Tutor" },
  };
});

describe("undoPairingAcceptance", () => {
  it("removes the pairing and puts the match back to pending", async () => {
    await undoPairingAcceptance("match");
    expect(mocks.requireTutorProfileAccess).toHaveBeenCalledWith("tutor");
    expect(mocks.writes).toEqual([
      ["Pairings", "delete"],
      ["pairing_matches", "update", { tutor_status: "pending" }],
    ]);
  });

  it("refuses another tutor's match", async () => {
    mocks.requireTutorProfileAccess.mockRejectedValue(new Error("Unauthorized"));
    await expect(undoPairingAcceptance("match")).rejects.toThrow("Unauthorized");
    expect(mocks.writes).toEqual([]);
  });

  it.each([
    ["the pairing was already removed", { Pairings: null }],
    [
      "the pairing is not from a recent acceptance",
      { Pairings: { id: "pairing", created_at: new Date(Date.now() - 3_600_000).toISOString() } },
    ],
    [
      "the match was declined",
      {
        pairing_matches: { tutor_id: "tutor", student_id: "student", tutor_status: "rejected" },
      },
    ],
  ])("refuses when %s", async (_label, rows) => {
    Object.assign(mocks.rows, rows);
    await expect(undoPairingAcceptance("match")).rejects.toThrow("no recent pairing to undo");
    expect(mocks.writes).toEqual([]);
  });
});
