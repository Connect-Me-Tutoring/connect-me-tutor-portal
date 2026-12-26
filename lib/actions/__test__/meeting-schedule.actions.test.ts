import { describe, it, expect, vi, beforeEach } from "vitest";
import type { WeeklyMeetingSchedule } from "@/types/meeting";

const upsert = vi.fn().mockResolvedValue({ error: null });
const stored = {
  meeting_id: "room-1",
  day_of_week: "Monday",
  start_time: "16:00:00",
  end_time: "17:00:00",
};
const query: Record<string, unknown> = {
  throwOnError: vi.fn().mockResolvedValue({ data: stored, error: null }),
};
for (const method of ["select", "eq", "maybeSingle"]) query[method] = vi.fn(() => query);

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({ from: () => ({ ...query, upsert }) }),
}));
vi.mock("../auth/authz.server", () => ({ requireAdmin: vi.fn() }));
const assertRoomFreeForEnrollment = vi.fn();
vi.mock("../meeting/room-conflicts.server", () => ({
  assertRoomFreeForEnrollment: (...args: unknown[]) => assertRoomFreeForEnrollment(...args),
}));

const { updateWeeklyMeetingSchedule } = await import("../meeting-schedule/server.actions");

const slot = {
  id: "w1",
  meetingId: "room-1",
  title: "Renamed",
  dayOfWeek: "Monday",
  startTime: "16:00",
  endTime: "17:00",
} as WeeklyMeetingSchedule;

describe("updateWeeklyMeetingSchedule", () => {
  beforeEach(() => {
    assertRoomFreeForEnrollment.mockReset().mockRejectedValue(new Error("Room taken"));
    upsert.mockClear();
  });

  it("lets a meeting that already overlaps something be renamed", async () => {
    await updateWeeklyMeetingSchedule(slot);
    expect(assertRoomFreeForEnrollment).not.toHaveBeenCalled();
    expect(upsert).toHaveBeenCalled();
  });

  it("checks the room when the time changes", async () => {
    await expect(updateWeeklyMeetingSchedule({ ...slot, endTime: "17:30" })).rejects.toThrow(
      "Room taken",
    );
    expect(upsert).not.toHaveBeenCalled();
  });
});
