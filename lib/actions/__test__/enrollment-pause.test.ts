import { describe, it, expect, vi, beforeEach } from "vitest";

const updates: unknown[] = [];
let currentRow: Record<string, unknown> = {};

/** A PostgREST-like builder: every filter returns itself, and it resolves to `result`. */
const builder = (result: unknown) => {
  const b: Record<string, any> = {};
  for (const method of ["select", "eq", "single"]) b[method] = vi.fn(() => b);
  b.throwOnError = vi.fn(() => Promise.resolve({ data: result, error: null }));
  return b;
};

const mockFrom = vi.fn(() => ({
  select: () => builder(currentRow),
  update: (values: unknown) => {
    updates.push(values);
    return builder({ id: "e1" });
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({ from: mockFrom }),
  createAdminClient: vi.fn().mockResolvedValue({ from: mockFrom }),
}));

const requireAdmin = vi.fn().mockResolvedValue({});
vi.mock("../auth/authz.server", () => ({
  requireAdmin: () => requireAdmin(),
  requireAuthenticatedProfile: vi.fn(),
  requireEnrollmentAccess: vi.fn(),
  requireTutorProfileAccess: vi.fn(),
}));

const assertRoomFreeForEnrollment = vi.fn();
vi.mock("../meeting/room-conflicts.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../meeting/room-conflicts.server")>()),
  assertRoomFreeForEnrollment: (...args: unknown[]) => assertRoomFreeForEnrollment(...args),
}));

vi.mock("@/lib/posthog", () => ({
  logError: vi.fn().mockResolvedValue(undefined),
  logEvent: vi.fn().mockResolvedValue(undefined),
  logDestructiveActivity: vi.fn(),
  logDestructiveActivities: vi.fn(),
}));

vi.mock("@/lib/email/mailer", () => ({ sendMail: vi.fn() }));

const { setEnrollmentPaused } = await import("../enrollment/server.actions");
const { RoomConflictError } = await import("../meeting/room-conflicts.server");

const pausedRow = {
  paused: true,
  meetingId: "m1",
  day: "Monday",
  start_time: "16:00",
  end_time: "17:00",
  start_date: "2026-09-08",
  end_date: null,
  frequency: "weekly",
};

describe("setEnrollmentPaused", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updates.length = 0;
    currentRow = { ...pausedRow };
    assertRoomFreeForEnrollment.mockResolvedValue(undefined);
  });

  it("requires an admin", async () => {
    requireAdmin.mockRejectedValueOnce(new Error("Forbidden"));

    await expect(setEnrollmentPaused("e1", false)).rejects.toThrow("Forbidden");
    expect(updates).toEqual([]);
  });

  it("pauses without checking the room", async () => {
    const result = await setEnrollmentPaused("e1", true);

    expect(result).toEqual({ error: null });
    expect(assertRoomFreeForEnrollment).not.toHaveBeenCalled();
    expect(updates).toEqual([{ paused: true }]);
  });

  it("checks the room, excluding this enrollment, before resuming", async () => {
    const result = await setEnrollmentPaused("e1", false);

    expect(result).toEqual({ error: null });
    expect(assertRoomFreeForEnrollment).toHaveBeenCalledWith(
      expect.objectContaining({ meetingId: "m1", day: "Monday", frequency: "weekly" }),
      "e1",
    );
    expect(updates).toEqual([{ paused: false }]);
  });

  it("returns an error and leaves the enrollment paused when the room is taken", async () => {
    assertRoomFreeForEnrollment.mockRejectedValueOnce(new RoomConflictError());

    const result = await setEnrollmentPaused("e1", false);

    expect(result.error).toMatch(/Zoom link is now booked/);
    expect(updates).toEqual([]);
  });

  it("skips the room check when the enrollment has no meeting link", async () => {
    currentRow = { ...pausedRow, meetingId: null };

    await setEnrollmentPaused("e1", false);

    expect(assertRoomFreeForEnrollment).not.toHaveBeenCalled();
    expect(updates).toEqual([{ paused: false }]);
  });

  it("rethrows unexpected errors from the room check", async () => {
    assertRoomFreeForEnrollment.mockRejectedValueOnce(new Error("boom"));

    await expect(setEnrollmentPaused("e1", false)).rejects.toThrow("boom");
    expect(updates).toEqual([]);
  });
});
