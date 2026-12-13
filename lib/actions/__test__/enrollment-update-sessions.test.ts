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

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({ from: mockFrom }),
  createAdminClient: vi.fn().mockResolvedValue({ from: mockFrom }),
}));
const assertRoomFreeForSession = vi.fn().mockResolvedValue(undefined);
vi.mock("../meeting/room-conflicts.server", () => ({
  RoomConflictError: class extends Error {},
  assertRoomFreeForSession: (...args: unknown[]) => assertRoomFreeForSession(...args),
}));

const { getEnrollmentSessionUpdates } = await import("../meeting/enrollment-sessions.server");

const queue = (table: string, ...data: unknown[]) => {
  results[table] = [...(results[table] ?? []), ...data.map((d) => ({ data: d, error: null }))];
};

// Enrollment moving from Monday 4–5pm ET in room-1 to Wednesday 5–6pm ET in room-2.
const next = {
  meetingId: "room-2",
  day: "Wednesday",
  startTime: "17:00",
  endTime: "18:00",
  startDate: "2026-09-01T04:00:00.000Z",
  endDate: null,
  frequency: "weekly",
};

beforeEach(() => {
  vi.clearAllMocks();
  for (const table of Object.keys(results)) delete results[table];
  calls.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-02T12:00:00.000Z"));
});
afterEach(() => vi.useRealTimers());

describe("getEnrollmentSessionUpdates", () => {
  it("re-anchors sessions on the old slot; rescheduled ones keep their time but follow the room", async () => {
    queue("Enrollments", {
      day: "Monday",
      start_time: "16:00:00",
      meetingId: "room-1",
      duration: 1,
    });
    queue("Sessions", [
      // Mon Nov 9, 4pm ET: on the old weekly slot.
      { id: "regular", date: "2026-11-09T21:00:00.000Z", meeting_id: "room-1", duration: 1 },
      // Thu Nov 5, 7pm ET in room-3: rescheduled off the slot.
      { id: "moved", date: "2026-11-06T00:00:00.000Z", meeting_id: "room-3", duration: 1.5 },
    ]);

    const updates = await getEnrollmentSessionUpdates("e1", next);

    expect(updates).toEqual([
      expect.objectContaining({
        id: "regular",
        meeting_id: "room-2",
        duration: 1,
        // Wed Nov 11, 5pm ET.
        date: "2026-11-11T22:00:00.000Z",
        previous_date: "2026-11-09T21:00:00.000Z",
        previous_meeting_id: "room-1",
      }),
      expect.objectContaining({
        id: "moved",
        // The old room may now belong to someone else, so the session follows the enrollment.
        meeting_id: "room-2",
        duration: 1.5,
        date: "2026-11-06T00:00:00.000Z",
      }),
    ]);
    // Every moved booking is checked against the new room, ignoring the sessions moving with it.
    expect(assertRoomFreeForSession).toHaveBeenCalledTimes(2);
    expect(assertRoomFreeForSession).toHaveBeenCalledWith(
      { meetingId: "room-2", date: "2026-11-06T00:00:00.000Z", durationHours: 1.5 },
      { enrollmentId: "e1", movingSessionIds: new Set(["regular", "moved"]) },
    );
  });

  it("does not snap a rescheduled session back on an edit that leaves the schedule alone", async () => {
    queue("Enrollments", {
      day: "Wednesday",
      start_time: "17:00:00",
      meetingId: "room-2",
      duration: 1,
    });

    await expect(getEnrollmentSessionUpdates("e1", next)).resolves.toEqual([]);
    expect(calls.some((c) => c.table === "Sessions")).toBe(false);
    expect(assertRoomFreeForSession).not.toHaveBeenCalled();
  });
});
