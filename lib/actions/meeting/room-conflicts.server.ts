import "server-only";
import { addHours } from "date-fns";
import { createAdminClient } from "@/lib/supabase/server";
import { Table } from "@/lib/supabase/tables";
import { SHAREABLE_MEETING_NAME } from "@/constants/meetings";
import { getEasternWeekBounds } from "@/lib/utils/timezone";
import {
  SESSION_LOOKBACK_HOURS,
  queryEnrollmentMeetingSlots,
  querySessionMeetingSlots,
  sessionsOverlap,
  recurringSlotOverlap,
  overlappingOccurrences,
  type RecurringSlot,
  type WeeklySlot,
} from "./occupancy.server";

export const ROOM_TAKEN_MESSAGE =
  "That Zoom link is already booked at this time. Please choose another link.";

export class RoomConflictError extends Error {
  constructor() {
    super(ROOM_TAKEN_MESSAGE);
  }
}

export type RecurringRoomSlot = RecurringSlot & { meetingId: string };
export type SessionRoomSlot = { meetingId: string; date: string; durationHours: number };

async function isShareableMeeting(supabase: any, meetingId: string) {
  const { data } = await supabase
    .from(Table.Meetings)
    .select("name")
    .eq("id", meetingId)
    .maybeSingle()
    .throwOnError();
  return data?.name === SHAREABLE_MEETING_NAME;
}

async function getWeeklyMeetingSchedules(
  supabase: any,
  meetingId: string,
): Promise<Array<WeeklySlot & { id: string }>> {
  const { data } = await supabase
    .from("weekly_meeting_schedules")
    .select("id, day_of_week, start_time, end_time")
    .eq("meeting_id", meetingId)
    .throwOnError();
  return (data ?? []).map((row: any) => ({
    id: row.id as string,
    day: row.day_of_week as string,
    startTime: row.start_time as string,
    endTime: row.end_time as string,
  }));
}

export async function assertRoomFreeForEnrollment(
  slot: RecurringRoomSlot,
  excludeEnrollmentId?: string,
  excludeScheduleId?: string,
) {
  if (slot.paused) return;
  const supabase = await createAdminClient();
  if (await isShareableMeeting(supabase, slot.meetingId)) return;

  const now = new Date();
  const from = addHours(now, -SESSION_LOOKBACK_HOURS);
  const [enrollments, schedules, sessions] = await Promise.all([
    queryEnrollmentMeetingSlots(supabase, { meetingId: slot.meetingId, at: from }),
    getWeeklyMeetingSchedules(supabase, slot.meetingId),
    querySessionMeetingSlots(
      supabase,
      { from, to: slot.endDate ? addHours(new Date(slot.endDate), 24) : undefined },
      slot.meetingId,
    ),
  ]);

  if (
    enrollments.some((e) => e.id !== excludeEnrollmentId && recurringSlotOverlap(slot, e, now)) ||
    schedules.some(
      (s) =>
        (!excludeScheduleId || s.id !== excludeScheduleId) && recurringSlotOverlap(slot, s, now),
    ) ||
    sessions.some(
      (s) =>
        (!excludeEnrollmentId || s.enrollmentId !== excludeEnrollmentId) &&
        addHours(new Date(s.date), s.duration || 1) > now &&
        overlappingOccurrences(slot, { date: new Date(s.date), duration: s.duration || 1 }).length,
    )
  )
    throw new RoomConflictError();
}

export async function assertRoomFreeForSession(
  slot: SessionRoomSlot,
  exclude: {
    sessionId?: string;
    enrollmentId?: string | null;
    movingSessionIds?: Set<string>;
  } = {},
) {
  const start = new Date(slot.date);
  if (!Number.isFinite(+start) || !(slot.durationHours > 0 && slot.durationHours <= 24)) {
    throw new Error("Invalid session date or duration");
  }
  const supabase = await createAdminClient();
  if (await isShareableMeeting(supabase, slot.meetingId)) return;

  const end = addHours(start, slot.durationHours);
  const from = addHours(start, -SESSION_LOOKBACK_HOURS);
  const [sessions, schedules, enrollments] = await Promise.all([
    querySessionMeetingSlots(supabase, { from, to: end }, slot.meetingId),
    getWeeklyMeetingSchedules(supabase, slot.meetingId),
    queryEnrollmentMeetingSlots(supabase, { meetingId: slot.meetingId, at: from }),
  ]);

  const requested = { date: start, duration: slot.durationHours };
  if (
    sessions.some(
      (s) =>
        s.id !== exclude.sessionId &&
        !exclude.movingSessionIds?.has(s.id) &&
        sessionsOverlap(requested, s),
    ) ||
    schedules.some((schedule) => overlappingOccurrences(schedule, requested).length)
  )
    throw new RoomConflictError();

  // A generated week's concrete session (including cancellation or reschedule) supersedes
  // that week's recurring reservation. Use the week of each occurrence, even across Sunday.
  const candidates = new Map<string, { from: Date; to: Date; ids: Set<string> }>();
  for (const enrollment of enrollments) {
    if (enrollment.id === exclude.enrollmentId) continue;
    for (const occurrence of overlappingOccurrences(enrollment, requested)) {
      const { weekStart, weekEnd } = getEasternWeekBounds(occurrence);
      const key = weekStart.toISOString();
      if (!candidates.has(key))
        candidates.set(key, { from: weekStart, to: weekEnd, ids: new Set() });
      candidates.get(key)!.ids.add(enrollment.id);
    }
  }

  await Promise.all(
    [...candidates.values()].map(async ({ from, to, ids }) => {
      const { data } = await supabase
        .from(Table.Sessions)
        .select("enrollment_id")
        .in("enrollment_id", [...ids])
        .gte("date", from.toISOString())
        .lte("date", to.toISOString())
        .throwOnError();
      const generated = new Set((data ?? []).map((row: any) => row.enrollment_id));
      if ([...ids].some((id) => !generated.has(id))) throw new RoomConflictError();
    }),
  );
}
