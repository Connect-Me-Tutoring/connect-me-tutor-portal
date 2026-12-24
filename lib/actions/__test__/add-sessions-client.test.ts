import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const insert = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/client", () => ({ supabase: { from: () => ({ insert }) } }));
vi.mock("@/app/(auth)/set-password/page", () => ({ default: () => null }));
vi.mock("../meeting/occupancy.server.actions", () => ({ getSessionMeetingSlots: vi.fn() }));
vi.mock("../email/server.actions", () => ({}));
vi.mock("../user/client.actions", () => ({}));
vi.mock("../profile/client.actions", () => ({}));
vi.mock("../admin.actions", () => ({}));

const { addSessions } = await import("../session/client.actions");

const WEEK_START = "2026-12-20T05:00:00.000Z";
const WEEK_END = "2026-12-27T04:59:59.999Z";

const enrollment = (id: string, day: string, startTime: string, endTime: string) =>
  ({
    id,
    student: { id: `student-${id}` },
    tutor: { id: "tutor-1" },
    day,
    startTime,
    endTime,
    meetingId: "m1",
    startDate: "2026-10-16T00:00:00.000Z",
    duration: 1,
    paused: false,
  }) as any;

describe("addSessions (admin Update Week)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-21T00:10:07.000Z")); // Sun Dec 20, 7:10pm ET
    insert.mockReturnValue({ select: vi.fn().mockResolvedValue({ data: [], error: null }) });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("skips slots that have already passed and still adds later ones", async () => {
    await addSessions(
      WEEK_START,
      WEEK_END,
      [
        enrollment("past", "Sunday", "10:00", "11:00"),
        enrollment("future", "Friday", "18:00", "19:00"),
      ],
      [],
    );

    expect(insert.mock.calls[0][0]).toEqual([
      expect.objectContaining({ enrollment_id: "future", date: "2026-12-25T23:00:00.000Z" }),
    ]);
  });

  it("inserts nothing when every slot has passed", async () => {
    const result = await addSessions(
      WEEK_START,
      WEEK_END,
      [enrollment("past", "Sunday", "10:00", "11:00")],
      [],
    );

    expect(insert).not.toHaveBeenCalled();
    expect(result).toEqual([]);
  });
});
