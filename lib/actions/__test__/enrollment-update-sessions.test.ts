import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/** Thenable PostgREST builder: records chained calls and resolves to the next result queued for its table. */
const results: Record<string, unknown[]> = {};
const calls: Array<{ table: string; chain: Array<[string, unknown[]]> }> = [];

const mockFrom = vi.fn((table: string) => {
  const chain: Array<[string, unknown[]]> = [];
  calls.push({ table, chain });
  const result = results[table]?.shift() ?? { data: [], error: null };
  const builder: Record<string, any> = new Proxy(
    {},
    {
      get(_, method: string) {
        if (method === "then") {
          return (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
        }
        return (...args: unknown[]) => {
          chain.push([method, args]);
          return builder;
        };
      },
    },
  );
  return builder;
});

const mockRpc = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({ from: mockFrom }),
  createAdminClient: vi
    .fn()
    .mockResolvedValue({ from: mockFrom, rpc: (...args: unknown[]) => mockRpc(...args) }),
}));
vi.mock("../auth/authz.server", () => ({
  requireAdmin: vi.fn().mockResolvedValue({}),
  requireAuthenticatedProfile: vi.fn(),
  requireEnrollmentAccess: vi.fn(async () => ({ profile: { role: "Tutor" } })),
  isActiveAdmin: () => false,
  requireTutorProfileAccess: vi.fn(),
}));
const assertRoomFreeForEnrollment = vi.fn();
vi.mock("../meeting/room-conflicts.server", () => ({
  assertRoomFreeForEnrollment: (...args: unknown[]) => assertRoomFreeForEnrollment(...args),
  assertRoomFreeForSession: vi.fn().mockResolvedValue(undefined),
  RoomConflictError: class extends Error {},
}));
vi.mock("@/lib/posthog", () => ({
  logError: vi.fn().mockResolvedValue(undefined),
  logEvent: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/email/mailer", () => ({ sendMail: vi.fn() }));

const emailFamilyScheduleChanged = vi.fn();
vi.mock("@/lib/email/schedule-change", () => ({
  emailFamilyScheduleChanged: (...args: unknown[]) => emailFamilyScheduleChanged(...args),
}));

const { getEnrollments, updateEnrollment, previewEnrollmentScheduleChange } =
  await import("../enrollment/server.actions");

const queue = (table: string, ...data: unknown[]) => {
  results[table] = [...(results[table] ?? []), ...data.map((d) => ({ data: d, error: null }))];
};
const savedSessions = () => mockRpc.mock.calls[0][1].session_updates;

// Enrollment moving from Monday 4–5pm ET in room-1 to Wednesday 5–6pm ET in room-2.
const enrollment = {
  id: "e1",
  createdAt: "",
  student: { id: "student" },
  tutor: { id: "tutor" },
  summary: "",
  startDate: "2026-09-01T04:00:00.000Z",
  endDate: null,
  day: "Wednesday",
  startTime: "17:00",
  endTime: "18:00",
  meetingId: "room-2",
  paused: false,
  duration: 1,
  frequency: "weekly",
} as any;

beforeEach(() => {
  vi.clearAllMocks();
  for (const table of Object.keys(results)) delete results[table];
  calls.length = 0;
  emailFamilyScheduleChanged.mockResolvedValue(true);
  mockRpc.mockResolvedValue({ data: { id: "e1" }, error: null });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-02T12:00:00.000Z"));
});
afterEach(() => vi.useRealTimers());

const stored = (overrides: Record<string, unknown> = {}) => ({
  meetingId: "room-1",
  day: "Monday",
  start_time: "16:00:00",
  end_time: "17:00:00",
  // PostgREST's format for the same instant as the form's startDate.
  start_date: "2026-09-01T04:00:00+00:00",
  end_date: null,
  frequency: "weekly",
  paused: false,
  student_id: "student",
  tutor_id: "tutor",
  summary: "",
  duration: 1,
  ...overrides,
});
describe("updateEnrollment → upcoming sessions", () => {
  // Reads: duplicate check, the current row, then the session plan's own read of it.
  const queueReads = (row: unknown) => queue("Enrollments", [], row, row);

  it("moves sessions on the old slot, and gives rescheduled ones only the new room", async () => {
    queueReads(stored());
    queue("Sessions", [
      // Mon Nov 9, 4pm ET: on the old weekly slot.
      { id: "regular", date: "2026-11-09T21:00:00.000Z", meeting_id: "room-1", duration: 1 },
      // Thu Nov 5, 7pm ET: rescheduled off the slot.
      { id: "moved", date: "2026-11-06T00:00:00.000Z", meeting_id: "room-1", duration: 1.5 },
    ]);

    await updateEnrollment(enrollment);

    expect(savedSessions()).toEqual([
      // Wed Nov 11, 5pm ET.
      expect.objectContaining({
        id: "regular",
        meeting_id: "room-2",
        duration: 1,
        date: "2026-11-11T22:00:00.000Z",
      }),
      expect.objectContaining({
        id: "moved",
        meeting_id: "room-2",
        duration: 1.5,
        date: "2026-11-06T00:00:00.000Z",
      }),
    ]);
  });

  it("leaves sessions alone and skips the room check when the booking is unchanged", async () => {
    queueReads(
      stored({
        meetingId: "room-2",
        day: "Wednesday",
        start_time: "17:00:00",
        end_time: "18:00:00",
      }),
    );

    await updateEnrollment({ ...enrollment, summary: "New notes" });

    expect(savedSessions()).toEqual([]);
    expect(assertRoomFreeForEnrollment).not.toHaveBeenCalled();
  });
});

describe("updateEnrollment → emailing the family", () => {
  const save = async (row: unknown, changes: Record<string, unknown> = {}) => {
    queue("Enrollments", [], row, row);
    queue("Sessions", [
      { id: "regular", date: "2026-11-09T21:00:00.000Z", meeting_id: "room-1", duration: 1 },
    ]);
    return updateEnrollment({ ...enrollment, ...changes });
  };

  it("emails the family the old time", async () => {
    await expect(save(stored())).resolves.toMatchObject({ id: "e1", familyEmailed: true });
    expect(emailFamilyScheduleChanged).toHaveBeenCalledExactlyOnceWith(
      "e1",
      "Every Monday, 4:00 PM - 5:00 PM ET",
    );
  });

  it("reports a failed email without failing the save", async () => {
    emailFamilyScheduleChanged.mockResolvedValue(false);
    await expect(save(stored())).resolves.toMatchObject({ id: "e1", familyEmailed: false });
  });

  it.each([
    [
      "the time is unchanged",
      stored({ day: "Wednesday", start_time: "17:00:00", end_time: "18:00:00" }),
      {},
    ],
    ["the enrollment is paused", stored({ paused: true }), {}],
    ["the enrollment has ended", stored(), { endDate: "2026-10-01T04:00:00.000Z" }],
  ])("sends nothing when %s", async (_, row, changes) => {
    await expect(save(row, changes)).resolves.not.toHaveProperty("familyEmailed");
    expect(emailFamilyScheduleChanged).not.toHaveBeenCalled();
  });
});

describe("updateEnrollment → checking the day", () => {
  it.each(["Call 555-0100", "constructor"])("refuses %s as a day", async (day) => {
    queue("Enrollments", [], stored(), stored());
    queue("Sessions", []);
    await expect(updateEnrollment({ ...enrollment, day })).rejects.toThrow(
      "Please choose a day of the week",
    );
    expect(mockRpc).not.toHaveBeenCalled();
    expect(emailFamilyScheduleChanged).not.toHaveBeenCalled();
  });
});

describe("getEnrollments", () => {
  it("keeps a biweekly enrollment biweekly, so editing its link isn't a schedule change", async () => {
    const biweekly = stored({ frequency: "biweekly" });
    queue("Enrollments", [{ id: "e1", ...biweekly, created_at: "" }]);
    const [loaded] = (await getEnrollments("tutor"))!;
    const [, columns] = calls[0].chain.find(([method]) => method === "select")!;
    expect(columns[0]).toMatch(/\bfrequency\b/);

    queue("Enrollments", [], biweekly, biweekly);
    const saved = await updateEnrollment({ ...loaded, meetingId: "room-2" });
    expect(saved).not.toHaveProperty("familyEmailed");
    expect(emailFamilyScheduleChanged).not.toHaveBeenCalled();
    expect(mockRpc.mock.calls[0][1].next.frequency).toBe("biweekly");
  });
});

describe("previewEnrollmentScheduleChange", () => {
  it("lists the sessions that would move and saves nothing", async () => {
    queue("Enrollments", stored(), stored());
    queue("Sessions", [
      { id: "regular", date: "2026-11-09T21:00:00.000Z", meeting_id: "room-1", duration: 1 },
      { id: "moved", date: "2026-11-06T00:00:00.000Z", meeting_id: "room-1", duration: 1 },
    ]);

    await expect(previewEnrollmentScheduleChange(enrollment)).resolves.toEqual({
      from: "Every Monday, 4:00 PM - 5:00 PM ET",
      to: "Every Wednesday, 5:00 PM - 6:00 PM ET",
      sessions: [
        { id: "regular", from: "2026-11-09T21:00:00.000Z", to: "2026-11-11T22:00:00.000Z" },
      ],
      changesSessions: true,
      emailsFamily: true,
    });
    expect(mockRpc).not.toHaveBeenCalled();
    expect(emailFamilyScheduleChanged).not.toHaveBeenCalled();
  });

  it("doesn't promise an email for a paused enrollment", async () => {
    queue("Enrollments", stored({ paused: true }), stored({ paused: true }));
    await expect(previewEnrollmentScheduleChange(enrollment)).resolves.toMatchObject({
      emailsFamily: false,
    });
  });

  it("says a session changes when only its length does", async () => {
    const paused = stored({ paused: true });
    queue("Enrollments", paused, paused);
    queue("Sessions", [
      { id: "regular", date: "2026-11-09T21:00:00.000Z", meeting_id: "room-1", duration: 1 },
    ]);

    const longer = { ...enrollment, day: "Monday", startTime: "16:00", endTime: "18:00" };
    await expect(
      previewEnrollmentScheduleChange({ ...longer, meetingId: "room-1" }),
    ).resolves.toMatchObject({ sessions: [], changesSessions: true, emailsFamily: false });
  });

  it("says no session changes when there are none coming up", async () => {
    queue("Enrollments", stored(), stored());
    queue("Sessions", []);
    await expect(previewEnrollmentScheduleChange(enrollment)).resolves.toMatchObject({
      sessions: [],
      changesSessions: false,
    });
  });

  it("returns null when the regular time stays the same", async () => {
    queue(
      "Enrollments",
      stored({ day: "Wednesday", start_time: "17:00:00", end_time: "18:00:00" }),
    );
    await expect(previewEnrollmentScheduleChange(enrollment)).resolves.toBeNull();
  });
});
