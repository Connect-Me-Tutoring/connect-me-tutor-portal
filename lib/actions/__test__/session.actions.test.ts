import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Session } from "@/types";
import { logEvent } from "@/lib/posthog";

const mockSelect = vi.fn();
const mockUpdate = vi.fn();
const mockUpsert = vi.fn();
const mockFrom = vi.fn((_table?: string): any => ({
  select: mockSelect,
  update: mockUpdate,
  upsert: mockUpsert,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({ from: mockFrom }),
  createAdminClient: vi.fn().mockResolvedValue({ from: mockFrom }),
  createServerClient: vi.fn().mockResolvedValue({ from: mockFrom }),
}));

const requireAdmin = vi.fn().mockResolvedValue({});
const logDestructiveActivity = vi.fn().mockResolvedValue(undefined);
const requireSessionAccessById = vi.fn().mockImplementation(async () => ({ from: mockFrom }));
const requireSessionAccess = vi.fn().mockResolvedValue({});
vi.mock("../auth/authz.server", () => ({
  requireAdmin: (...args: unknown[]) => requireAdmin(...args),
  requireAuthenticatedProfile: vi.fn(),
  requireEnrollmentAccess: vi.fn(),
  requireSessionAccess: (...args: unknown[]) => requireSessionAccess(...args),
  requireSessionAccessById: (...args: unknown[]) => requireSessionAccessById(...args),
  requireStudentProfileAccess: vi.fn(),
  requireTutorProfileAccess: vi.fn(),
  applySessionScope: vi.fn(),
}));

vi.mock("@/lib/posthog", () => ({
  logError: vi.fn().mockResolvedValue(undefined),
  logEvent: vi.fn().mockResolvedValue(undefined),
  logDestructiveActivity: (...args: unknown[]) => logDestructiveActivity(...args),
}));

const updateScheduledEmailBeforeSessions = vi.fn().mockResolvedValue(undefined);
vi.mock("../email/server.actions", () => ({
  updateScheduledEmailBeforeSessions: (...args: unknown[]) =>
    updateScheduledEmailBeforeSessions(...args),
}));

const emailFamilySessionMoved = vi.fn().mockResolvedValue(true);
vi.mock("@/lib/email/schedule-change", () => ({
  emailFamilySessionMoved: (...args: unknown[]) => emailFamilySessionMoved(...args),
}));

const assertRoomFreeForSession = vi.fn().mockResolvedValue(undefined);
const loadRoomBookings = vi.fn();
vi.mock("../meeting/room-conflicts.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../meeting/room-conflicts.server")>()),
  assertRoomFreeForSession: (...args: unknown[]) => assertRoomFreeForSession(...args),
  loadRoomBookings: (...args: unknown[]) => loadRoomBookings(...args),
}));

const { addSessionsForCron } = await import("../session/generate-sessions.server");
const {
  getCompletedSessionsCount,
  markUnconfirmedSEFCron,
  updateSession,
  editSession,
  removeSessionServer,
} = await import("../session/server.actions");

const START = "2026-08-02T04:00:00.000Z";
const END = "2026-08-09T03:59:59.999Z";

/** Mirrors the PostgREST builder chain the action walks, capturing the filters it applies. */
const mockCountQuery = (result: { count: number | null; error: unknown }) => {
  const filters: Record<string, unknown[]> = {};
  const builder: Record<string, any> = {};

  for (const method of ["eq", "gte", "lte"]) {
    builder[method] = vi.fn((...args: unknown[]) => {
      filters[method] = args;
      return builder;
    });
  }
  // awaiting the builder resolves the query
  builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);

  mockSelect.mockReturnValue(builder);
  return filters;
};

describe("getCompletedSessionsCount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdmin.mockResolvedValue({});
  });

  it("counts only Complete sessions inside the requested timeframe", async () => {
    const filters = mockCountQuery({ count: 12, error: null });

    const count = await getCompletedSessionsCount(START, END);

    expect(count).toBe(12);
    expect(mockFrom).toHaveBeenCalledWith("Sessions");
    expect(filters.eq).toEqual(["status", "Complete"]);
    expect(filters.gte).toEqual(["date", START]);
    expect(filters.lte).toEqual(["date", END]);
  });

  it("asks the database for a head-only exact count", async () => {
    mockCountQuery({ count: 3, error: null });

    await getCompletedSessionsCount(START, END);

    const [selection, options] = mockSelect.mock.calls[0];
    expect(options).toEqual({ count: "exact", head: true });
    // inner joins keep orphaned sessions out, matching the schedule's own session list
    expect(selection).toContain("student:Profiles!student_id!inner(id)");
    expect(selection).toContain("tutor:Profiles!tutor_id!inner(id)");
  });

  it("returns 0 when the range has no completed sessions", async () => {
    mockCountQuery({ count: null, error: null });

    await expect(getCompletedSessionsCount(START, END)).resolves.toBe(0);
  });

  it("requires an admin before querying", async () => {
    mockCountQuery({ count: 5, error: null });
    requireAdmin.mockRejectedValue(new Error("Admin access required"));

    await expect(getCompletedSessionsCount(START, END)).rejects.toThrow("Admin access required");
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("propagates query errors instead of reporting a wrong count", async () => {
    mockCountQuery({ count: null, error: new Error("connection reset") });

    await expect(getCompletedSessionsCount(START, END)).rejects.toThrow("connection reset");
  });
});

/** Records every filter the action chains onto a builder, in order. */
const mockChain = (result: unknown) => {
  const calls: Array<[string, unknown[]]> = [];
  const builder: Record<string, any> = {};

  for (const method of ["eq", "lt", "gte", "lte", "in"]) {
    builder[method] = vi.fn((...args: unknown[]) => {
      calls.push([method, args]);
      return builder;
    });
  }
  builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);

  return { builder, calls };
};

describe("markUnconfirmedSEFCron", () => {
  const NOW = new Date("2026-08-20T12:00:00.000Z");
  const FORTY_EIGHT_HOURS_AGO = "2026-08-18T12:00:00.000Z";

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("marks stale sessions Unconfirmed instead of cancelling them", async () => {
    const fetch = mockChain({ data: [{ id: "s1" }, { id: "s2" }], error: null });
    const update = mockChain({ error: null });
    mockSelect.mockReturnValue(fetch.builder);
    mockUpdate.mockReturnValue(update.builder);

    const result = await markUnconfirmedSEFCron();

    expect(mockUpdate).toHaveBeenCalledWith({ status: "Unconfirmed" });
    expect(result).toEqual({ success: true, error: undefined, unconfirmed: 2 });
  });

  it("only touches non-standalone Active sessions past the 48-hour cutoff", async () => {
    const fetch = mockChain({ data: [{ id: "s1" }], error: null });
    const update = mockChain({ error: null });
    mockSelect.mockReturnValue(fetch.builder);
    mockUpdate.mockReturnValue(update.builder);

    await markUnconfirmedSEFCron();

    expect(update.calls).toEqual([
      ["eq", ["status", "Active"]],
      ["eq", ["is_standalone", false]],
      ["lt", ["date", FORTY_EIGHT_HOURS_AGO]],
    ]);
    expect(fetch.calls).toEqual([
      ["eq", ["status", "Active"]],
      ["lt", ["date", FORTY_EIGHT_HOURS_AGO]],
    ]);
  });

  it("skips the update entirely when nothing is stale", async () => {
    mockSelect.mockReturnValue(mockChain({ data: [], error: null }).builder);

    const result = await markUnconfirmedSEFCron();

    expect(mockUpdate).not.toHaveBeenCalled();
    expect(result).toEqual({ success: true, error: undefined, unconfirmed: 0 });
  });

  it("reports failure without updating when the fetch fails", async () => {
    mockSelect.mockReturnValue(
      mockChain({ data: null, error: { message: "connection reset" } }).builder,
    );

    const result = await markUnconfirmedSEFCron();

    expect(mockUpdate).not.toHaveBeenCalled();
    expect(result).toEqual({ success: false, error: "connection reset", unconfirmed: 0 });
  });

  it("reports failure when the update fails", async () => {
    mockSelect.mockReturnValue(mockChain({ data: [{ id: "s1" }], error: null }).builder);
    mockUpdate.mockReturnValue(mockChain({ error: { message: "deadlock detected" } }).builder);

    const result = await markUnconfirmedSEFCron();

    expect(result).toEqual({ success: false, error: "deadlock detected", unconfirmed: 0 });
  });
});

describe("updateSession SEF persistence", () => {
  const session = {
    id: "session-1",
    date: "2020-01-01T12:00:00Z",
    status: "Complete",
    session_exit_form: "We covered fractions.",
    isQuestionOrConcern: false,
    isFirstSession: false,
    duration: 60,
    summary: "",
    tutor: null,
    student: null,
    createdAt: "2020-01-01T00:00:00Z",
    enrollmentId: null,
    isStandalone: false,
  } satisfies Session;
  const row = {
    ...session,
    session_exit_form: session.session_exit_form,
    is_question_or_concern: false,
    is_first_session: false,
  };

  function mockSave(result: { data: unknown; error: unknown }) {
    const builder = { eq: vi.fn(), select: vi.fn(), single: vi.fn().mockResolvedValue(result) };
    builder.eq.mockReturnValue(builder);
    builder.select.mockReturnValue(builder);
    mockUpdate.mockReturnValue(builder);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    requireSessionAccessById.mockResolvedValue({ from: mockFrom });
    updateScheduledEmailBeforeSessions.mockResolvedValue(undefined);
    vi.mocked(logEvent).mockResolvedValue(undefined);
  });

  it("rejects a database failure rather than returning null or reporting a save", async () => {
    mockSave({ data: null, error: new Error("database unavailable") });
    await expect(updateSession(session)).rejects.toThrow("database unavailable");
    expect(updateScheduledEmailBeforeSessions).not.toHaveBeenCalled();
    expect(logEvent).not.toHaveBeenCalled();
  });

  it("rejects a write that returned no saved row", async () => {
    mockSave({ data: null, error: null });
    await expect(updateSession(session)).rejects.toThrow("No data returned");
    expect(updateScheduledEmailBeforeSessions).not.toHaveBeenCalled();
  });

  it("authorizes the stored session before attempting to save", async () => {
    requireSessionAccessById.mockRejectedValue(new Error("Access denied"));
    await expect(updateSession(session)).rejects.toThrow("Access denied");
    expect(requireSessionAccessById).toHaveBeenCalledWith(session.id);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("saves notes and completion together and returns the database record", async () => {
    mockSave({ data: row, error: null });
    await expect(updateSession(session)).resolves.toMatchObject({
      id: session.id,
      status: "Complete",
      session_exit_form: "We covered fractions.",
    });
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "Complete",
        session_exit_form: "We covered fractions.",
      }),
    );
    expect(logEvent).toHaveBeenCalledWith(
      "session_exit_form_saved",
      expect.objectContaining({
        session_id: session.id,
        late: true,
      }),
    );
  });

  it("does not turn an audit logging outage into a failed save", async () => {
    mockSave({ data: row, error: null });
    vi.mocked(logEvent).mockRejectedValueOnce(new Error("audit unavailable"));
    await expect(updateSession(session)).resolves.toMatchObject({ status: "Complete" });
  });

  it("still returns the saved SEF if reminder cleanup fails after commit", async () => {
    mockSave({ data: row, error: null });
    updateScheduledEmailBeforeSessions.mockRejectedValue(new Error("reminder service down"));
    await expect(updateSession(session)).resolves.toMatchObject({ status: "Complete" });
  });
});

describe("addSessionsForCron", () => {
  // Sun Oct 25 – Sat Oct 31 2026 in America/New_York (EDT, UTC-4).
  const WEEK_START = "2026-10-25T04:00:00.000Z";
  const WEEK_END = "2026-11-01T03:59:59.999Z";

  const enrollment = (overrides: Record<string, unknown>) =>
    ({
      id: "e1",
      student: { id: "student-1" },
      tutor: { id: "tutor-1" },
      day: "Monday",
      startTime: "16:00",
      endTime: "17:00",
      meetingId: "m1",
      summary: "Math",
      startDate: "2026-09-01T04:00:00.000Z",
      duration: 1,
      paused: false,
      ...overrides,
    }) as any;

  const captureInsert = () => {
    const select = vi.fn().mockResolvedValue({ data: [], error: null });
    mockUpsert.mockReturnValue({ select });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    loadRoomBookings.mockImplementation(async () => ({
      sessions: [],
      schedules: [],
      shareableRoomIds: new Set(),
    }));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("creates the week's sessions when run before the week starts", async () => {
    vi.setSystemTime(new Date("2026-10-25T00:00:00.000Z")); // Sat Oct 24, 8pm ET
    captureInsert();

    await addSessionsForCron(WEEK_START, WEEK_END, [enrollment({})], []);

    expect(mockUpsert).toHaveBeenCalledWith(
      [expect.objectContaining({ enrollment_id: "e1", date: "2026-10-26T20:00:00.000Z" })],
      // An already-existing slot must be skipped, not fail the whole week's batch.
      { onConflict: "tutor_id,student_id,date", ignoreDuplicates: true },
    );
  });

  it("does not backfill slots that have already passed", async () => {
    vi.setSystemTime(new Date("2026-10-28T12:00:00.000Z")); // Wed Oct 28
    captureInsert();

    await addSessionsForCron(
      WEEK_START,
      WEEK_END,
      [
        enrollment({ id: "past", day: "Monday" }),
        enrollment({ id: "future", day: "Saturday", startTime: "10:00", endTime: "11:00" }),
      ],
      [],
    );

    expect(mockUpsert).toHaveBeenCalledTimes(1);
    expect(mockUpsert.mock.calls[0][0]).toEqual([
      expect.objectContaining({ enrollment_id: "future", date: "2026-10-31T14:00:00.000Z" }),
    ]);
  });

  it("schedules biweekly enrollments every other 7-day block from their start date", async () => {
    vi.setSystemTime(new Date("2026-10-25T00:00:00.000Z")); // Sat Oct 24, 8pm ET
    captureInsert();

    await addSessionsForCron(
      WEEK_START,
      WEEK_END,
      [
        // Tue Sep 22 → Mon Oct 26 is 34 days, block 4: an on week.
        enrollment({ id: "on", frequency: "biweekly", startDate: "2026-09-22T04:00:00.000Z" }),
        // Tue Sep 29 → Mon Oct 26 is 27 days, block 3: an off week.
        enrollment({ id: "off", frequency: "biweekly", startDate: "2026-09-29T04:00:00.000Z" }),
        enrollment({
          id: "weekly",
          frequency: "weekly",
          startDate: "2026-09-08T04:00:00.000Z",
          student: { id: "student-2" },
        }),
      ],
      [],
    );

    expect(mockUpsert.mock.calls[0][0][0]).toEqual(
      expect.objectContaining({ enrollment_id: "on", date: "2026-10-26T20:00:00.000Z" }),
    );
    expect(
      mockUpsert.mock.calls[0][0].map((s: { enrollment_id: string }) => s.enrollment_id),
    ).toEqual(["on", "weekly"]);
  });

  it("keeps Saturday and Sunday sessions in the Eastern week when run west of Eastern", async () => {
    const originalTZ = process.env.TZ;
    process.env.TZ = "America/Los_Angeles"; // e.g. an admin's browser in PST
    try {
      vi.setSystemTime(new Date("2026-10-25T00:00:00.000Z")); // Sat Oct 24, 8pm ET
      captureInsert();

      await addSessionsForCron(
        WEEK_START,
        WEEK_END,
        [
          enrollment({ id: "sun", day: "Sunday", startTime: "10:00", endTime: "11:00" }),
          enrollment({
            id: "sat",
            day: "Saturday",
            startTime: "10:00",
            endTime: "11:00",
            student: { id: "student-2" },
          }),
        ],
        [],
      );

      expect(mockUpsert.mock.calls[0][0]).toEqual([
        expect.objectContaining({ enrollment_id: "sun", date: "2026-10-25T14:00:00.000Z" }),
        // Not Sat Oct 24, the previous week's Saturday.
        expect.objectContaining({ enrollment_id: "sat", date: "2026-10-31T14:00:00.000Z" }),
      ]);
    } finally {
      process.env.TZ = originalTZ;
    }
  });

  it("skips ended enrollments even if they were active earlier in that week", async () => {
    vi.setSystemTime(new Date("2026-10-25T00:00:00.000Z"));
    captureInsert();
    await addSessionsForCron(
      WEEK_START,
      WEEK_END,
      [enrollment({ endDate: "2026-10-26T04:00:00.000Z" })],
      [],
    );
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  describe("when the room is already booked", () => {
    const savedRows = () =>
      mockUpsert.mock.calls.map(([rows]) =>
        rows.map((r: { enrollment_id: string; meeting_id: string | null }) => [
          r.enrollment_id,
          r.meeting_id,
        ]),
      );

    beforeEach(() => vi.setSystemTime(new Date("2026-10-25T00:00:00.000Z")));

    it("gives overlapping enrollments a session each, and the oldest keeps the link", async () => {
      captureInsert();
      await addSessionsForCron(
        WEEK_START,
        WEEK_END,
        [
          enrollment({ id: "newer", createdAt: "2026-10-02", student: { id: "student-2" } }),
          enrollment({ id: "older", createdAt: "2026-09-01" }),
          enrollment({ id: "tuesday", createdAt: "2026-10-03", day: "Tuesday" }),
        ],
        [],
      );
      expect(savedRows()).toEqual([
        [
          ["older", "m1"],
          ["newer", null],
          ["tuesday", "m1"],
        ],
      ]);
    });

    it("drops the link for a one-off session or weekly meeting, but not in the shared room", async () => {
      const oneOff = {
        id: "s",
        meetingId: "m1",
        date: "2026-10-26T20:30:00.000Z",
        duration: 1,
        enrollmentId: null,
      };
      const weekly = {
        id: "w",
        meetingId: "m1",
        day: "Monday",
        startTime: "16:30:00",
        endTime: "17:30:00",
      };
      captureInsert();
      for (const bookings of [
        { sessions: [oneOff], schedules: [], shareableRoomIds: new Set() },
        { sessions: [], schedules: [weekly], shareableRoomIds: new Set() },
        { sessions: [oneOff], schedules: [weekly], shareableRoomIds: new Set(["m1"]) },
      ]) {
        loadRoomBookings.mockResolvedValueOnce(bookings);
        await addSessionsForCron(WEEK_START, WEEK_END, [enrollment({})], []);
      }
      expect(savedRows()).toEqual([[["e1", null]], [["e1", null]], [["e1", "m1"]]]);
      expect(loadRoomBookings).toHaveBeenCalledTimes(3);
    });

    it("keeps every session when a room is taken before the batch commits", async () => {
      const conflict = { data: null, error: { code: "23P01", message: "Room taken" } };
      const saved = { data: [], error: null };
      for (const result of [conflict, saved, conflict, saved, saved]) {
        mockUpsert.mockReturnValueOnce({ select: vi.fn().mockResolvedValue(result) });
      }
      await addSessionsForCron(
        WEEK_START,
        WEEK_END,
        [
          enrollment({ id: "taken" }),
          enrollment({ id: "no-link", student: { id: "student-2" } }),
          enrollment({ id: "unrelated", day: "Tuesday" }),
        ],
        [],
      );
      expect(savedRows().slice(1)).toEqual([
        [["no-link", null]], // saved first, so its weekly slot stops blocking the shared room
        [["taken", "m1"]],
        [["taken", null]],
        [["unrelated", "m1"]],
      ]);
    });
  });

  it("inserts nothing when every slot in the week has passed", async () => {
    vi.setSystemTime(new Date("2026-11-01T00:00:00.000Z")); // Sat Oct 31, 8pm ET

    const result = await addSessionsForCron(WEEK_START, WEEK_END, [enrollment({})], []);

    expect(mockUpsert).not.toHaveBeenCalled();
    expect(result).toEqual([]);
  });
});

describe("removeSessionServer deletion audit", () => {
  const sessionSnapshot = {
    id: "session-1",
    enrollment_id: "enrollment-1",
    tutor_id: "tutor-1",
    student_id: "student-1",
    date: "2026-08-20T15:00:00.000Z",
    duration: 1,
    status: "Active",
    is_first_session: false,
    is_standalone: false,
  };

  const query = (result: unknown, throwResult?: unknown) => {
    const builder: Record<string, any> = {};
    for (const method of ["select", "delete", "update", "eq", "single", "maybeSingle"]) {
      builder[method] = vi.fn(() => builder);
    }
    builder.throwOnError = vi.fn().mockResolvedValue(throwResult ?? result);
    builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
    return builder;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    requireAdmin.mockResolvedValue({
      user: { id: "auth-user-1" },
      profile: { id: "profile-1", role: "Admin" },
    });
  });

  it("logs the deleted row returned by the successful session delete", async () => {
    mockFrom.mockImplementation((table?: string) => {
      if (table === "Sessions") {
        // Even if the row comes back with free-text columns, they must not be logged.
        return query({
          data: { ...sessionSnapshot, session_exit_form: "private notes", summary: "notes" },
          error: null,
        });
      }
      return query({ error: null });
    });

    await removeSessionServer("session-1", false);

    expect(logDestructiveActivity).toHaveBeenCalledWith({
      actor: {
        type: "user",
        userId: "auth-user-1",
        profileId: "profile-1",
        role: "Admin",
      },
      source: "removeSessionServer",
      reason: "manual_session_deletion",
      resourceType: "session",
      resourceId: "session-1",
      deletedObject: sessionSnapshot,
    });
  });

  it("treats an already-deleted session as a no-op without logging", async () => {
    mockFrom.mockImplementation((table?: string) => {
      if (table === "Sessions") {
        return query({ data: null, error: null });
      }
      return query({ error: null });
    });

    await expect(removeSessionServer("session-1", false)).resolves.toBeUndefined();
    expect(logDestructiveActivity).not.toHaveBeenCalled();
  });

  it("does not log a completed deletion when deleting the session fails", async () => {
    mockFrom.mockImplementation((table?: string) => {
      if (table === "Sessions") {
        return query({ data: null, error: new Error("delete failed") });
      }
      return query({ error: null });
    });

    await expect(removeSessionServer("session-1", false)).rejects.toThrow("delete failed");
    expect(logDestructiveActivity).not.toHaveBeenCalled();
  });
});

describe("editSession (tutor edit)", () => {
  const NEW_DATE = "2100-03-01T15:00:00.000Z";
  const existing = {
    id: "session-1",
    tutor_id: "tutor-1",
    enrollment_id: "enrollment-1",
    status: "Active",
    duration: 1.5,
    date: "2100-02-28T15:00:00.000Z",
  };
  const savedRow = {
    ...existing,
    student_id: "student-1",
    date: NEW_DATE,
    meeting_id: "meeting-2",
    meeting: { id: "meeting-2" },
  };

  function mockExisting(result: { data: unknown; error: unknown }) {
    const builder = { eq: vi.fn(), maybeSingle: vi.fn().mockResolvedValue(result) };
    builder.eq.mockReturnValue(builder);
    mockSelect.mockReturnValue(builder);
  }

  function mockSave(result: { data: unknown; error: unknown }) {
    const builder = {
      eq: vi.fn(),
      select: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue(result),
    };
    builder.eq.mockReturnValue(builder);
    builder.select.mockReturnValue(builder);
    mockUpdate.mockReturnValue(builder);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    // Earlier suites swap in their own query builders.
    mockFrom.mockImplementation(() => ({
      select: mockSelect,
      update: mockUpdate,
      upsert: mockUpsert,
    }));
    requireSessionAccess.mockResolvedValue({});
    assertRoomFreeForSession.mockResolvedValue(undefined);
    updateScheduledEmailBeforeSessions.mockResolvedValue(undefined);
  });

  it("writes only the date and meeting, never duration or participants", async () => {
    mockExisting({ data: existing, error: null });
    mockSave({ data: savedRow, error: null });

    const result = await editSession("session-1", NEW_DATE, "meeting-2");

    expect(result).toMatchObject({ ok: true, session: { id: "session-1", date: NEW_DATE } });
    expect(mockUpdate).toHaveBeenCalledExactlyOnceWith({
      date: NEW_DATE,
      meeting_id: "meeting-2",
    });
    expect(updateScheduledEmailBeforeSessions).toHaveBeenCalledWith("session-1");
  });

  it.each([true, false])("reports whether the family was emailed (%s)", async (sent) => {
    mockExisting({ data: existing, error: null });
    mockSave({ data: savedRow, error: null });
    emailFamilySessionMoved.mockResolvedValue(sent);

    await expect(editSession("session-1", NEW_DATE, "meeting-2")).resolves.toMatchObject({
      ok: true,
      familyEmailed: sent,
    });
    expect(emailFamilySessionMoved).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "session-1", date: NEW_DATE }),
      existing.date,
    );
  });

  it("doesn't email the family when only the Zoom link changed", async () => {
    mockExisting({ data: { ...existing, date: "2100-03-01T15:00:00+00:00" }, error: null });
    mockSave({ data: savedRow, error: null });

    const result = await editSession("session-1", NEW_DATE, "meeting-2");

    expect(result).not.toHaveProperty("familyEmailed");
    expect(emailFamilySessionMoved).not.toHaveBeenCalled();
  });

  it("doesn't email the family about a correction to a past time", async () => {
    const past = "2020-03-01T15:00:00.000Z";
    mockExisting({ data: existing, error: null });
    mockSave({ data: { ...savedRow, date: past }, error: null });

    await expect(editSession("session-1", past, "meeting-2")).resolves.toMatchObject({ ok: true });
    expect(emailFamilySessionMoved).not.toHaveBeenCalled();
  });

  it("checks the room server-side with the stored duration, excluding the session itself", async () => {
    mockExisting({ data: existing, error: null });
    mockSave({ data: savedRow, error: null });

    await editSession("session-1", NEW_DATE, "meeting-2");

    expect(assertRoomFreeForSession).toHaveBeenCalledWith(
      { meetingId: "meeting-2", date: NEW_DATE, durationHours: 1.5 },
      { sessionId: "session-1", enrollmentId: "enrollment-1" },
    );
  });

  it("returns the room-taken message instead of throwing, and saves nothing", async () => {
    mockExisting({ data: existing, error: null });
    assertRoomFreeForSession.mockRejectedValue(
      new Error("That Zoom link is already booked at this time. Please choose another link."),
    );

    await expect(editSession("session-1", NEW_DATE, "meeting-2")).resolves.toEqual({
      ok: false,
      error: "That Zoom link is already booked at this time. Please choose another link.",
    });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("only lets the session's tutor (or an admin) edit", async () => {
    mockExisting({ data: existing, error: null });
    requireSessionAccess.mockRejectedValue(new Error("Unauthorized"));

    await expect(editSession("session-1", NEW_DATE, "meeting-2")).resolves.toEqual({
      ok: false,
      error: "Unauthorized",
    });
    // Checked against the tutor only, so the session's student can't edit it.
    expect(requireSessionAccess).toHaveBeenCalledWith({ tutor_id: "tutor-1" });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it.each(["Cancelled", "Complete", "Student Did Not Attend"])(
    "refuses to edit a %s session",
    async (status) => {
      mockExisting({ data: { ...existing, status }, error: null });

      await expect(editSession("session-1", NEW_DATE, "meeting-2")).resolves.toEqual({
        ok: false,
        error: "Only active sessions can be edited.",
      });
      expect(assertRoomFreeForSession).not.toHaveBeenCalled();
      expect(mockUpdate).not.toHaveBeenCalled();
    },
  );

  it("reports a missing session", async () => {
    mockExisting({ data: null, error: null });

    await expect(editSession("session-1", NEW_DATE, "meeting-2")).resolves.toEqual({
      ok: false,
      error: "Session not found.",
    });
  });

  it("rejects an invalid date or missing meeting before touching the database", async () => {
    await expect(editSession("session-1", "not a date", "meeting-2")).resolves.toMatchObject({
      ok: false,
    });
    await expect(editSession("session-1", NEW_DATE, "")).resolves.toMatchObject({ ok: false });
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("hides technical database errors behind a friendly message", async () => {
    mockExisting({ data: existing, error: null });
    mockSave({
      data: null,
      error: { message: "PGRST116: JSON object requested, multiple (or no) rows returned" },
    });

    await expect(editSession("session-1", NEW_DATE, "meeting-2")).resolves.toEqual({
      ok: false,
      error: "Couldn't update the session. Please try again.",
    });
  });

  it("refuses the edit if the session stopped being Active before the save", async () => {
    mockExisting({ data: existing, error: null });
    // The conditional update matches no row: cancelled or completed since it was read.
    mockSave({ data: null, error: null });

    const result = await editSession("session-1", NEW_DATE, "meeting-2");

    expect(result).toEqual({ ok: false, error: "Only active sessions can be edited." });
    const saveBuilder = mockUpdate.mock.results[0].value;
    expect(saveBuilder.eq).toHaveBeenCalledWith("status", "Active");
    expect(updateScheduledEmailBeforeSessions).not.toHaveBeenCalled();
  });

  it("still reports the saved edit if the reminder update fails", async () => {
    mockExisting({ data: existing, error: null });
    mockSave({ data: savedRow, error: null });
    updateScheduledEmailBeforeSessions.mockRejectedValue(new Error("reminder service down"));

    await expect(editSession("session-1", NEW_DATE, "meeting-2")).resolves.toMatchObject({
      ok: true,
    });
  });
});
