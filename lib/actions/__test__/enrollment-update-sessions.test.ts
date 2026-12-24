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

const { updateEnrollment } = await import("../enrollment/server.actions");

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
  mockRpc.mockResolvedValue({ data: { id: "e1" }, error: null });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-02T12:00:00.000Z"));
});
afterEach(() => vi.useRealTimers());

describe("updateEnrollment → upcoming sessions", () => {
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
