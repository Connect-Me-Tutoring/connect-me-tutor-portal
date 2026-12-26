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
  type SessionMeetingSlotRow,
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

type WeeklyMeetingSlot = WeeklySlot & { id: string; meetingId: string | null };

async function getWeeklyMeetingSchedules(
  supabase: any,
  meetingId?: string,
): Promise<WeeklyMeetingSlot[]> {
  let query = supabase
    .from("weekly_meeting_schedules")
    .select("id, meeting_id, day_of_week, start_time, end_time");
  if (meetingId) query = query.eq("meeting_id", meetingId);
  const { data } = await query.throwOnError();
  return (data ?? []).map((row: any) => ({
    id: row.id as string,
    meetingId: row.meeting_id as string | null,
    day: row.day_of_week as string,
    startTime: row.start_time as string,
    endTime: row.end_time as string,
  }));
}

export interface RoomBookings {
  sessions: SessionMeetingSlotRow[];
  schedules: WeeklyMeetingSlot[];
  shareableRoomIds: Set<string>;
}

/**
 * Every room's sessions and weekly meetings for a period, loaded once so that generating a
 * week doesn't query per enrollment. `range` is widened to catch sessions running into it.
 */
export async function loadRoomBookings(range: { from: Date; to: Date }): Promise<RoomBookings> {
  const supabase = await createAdminClient();
  const [sessions, schedules, { data: shareable }] = await Promise.all([
    querySessionMeetingSlots(supabase, {
      from: addHours(range.from, -SESSION_LOOKBACK_HOURS),
      to: addHours(range.to, SESSION_LOOKBACK_HOURS),
    }),
    getWeeklyMeetingSchedules(supabase),
    supabase.from(Table.Meetings).select("id").eq("name", SHAREABLE_MEETING_NAME).throwOnError(),
  ]);
  return {
    sessions,
    schedules,
    shareableRoomIds: new Set((shareable ?? []).map(({ id }) => id)),
  };
}

/** Whether the room is free according to bookings from `loadRoomBookings`. */
export function isRoomFree(
  bookings: RoomBookings,
  meetingId: string,
  requested: { date: Date; duration: number },
) {
  if (bookings.shareableRoomIds.has(meetingId)) return true;
  return (
    !bookings.sessions.some((s) => s.meetingId === meetingId && sessionsOverlap(requested, s)) &&
    !bookings.schedules.some(
      (s) => s.meetingId === meetingId && overlappingOccurrences(s, requested).length,
    )
  );
}

/**
 * Rejects a weekly slot that overlaps another enrollment, a weekly meeting, or an upcoming
 * session in the room on a date the slot meets.
 *
 * Paused enrollments count as bookings by default, so a new or moved enrollment can't take a
 * paused pairing's slot. Resuming passes `ignorePausedEnrollments`: another paused pairing
 * won't meet, and it gets this same check when it is resumed.
 */
export async function assertRoomFreeForEnrollment(
  slot: RecurringRoomSlot,
  excludeEnrollmentId?: string,
  options: { ignorePausedEnrollments?: boolean; excludeScheduleId?: string } = {},
) {
  const supabase = await createAdminClient();
  if (await isShareableMeeting(supabase, slot.meetingId)) return;

  const now = new Date();
  const termStart = slot.startDate ? new Date(slot.startDate) : null;
  const from = addHours(termStart && termStart > now ? termStart : now, -SESSION_LOOKBACK_HOURS);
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
    enrollments.some(
      (e) =>
        e.id !== excludeEnrollmentId &&
        !(options.ignorePausedEnrollments && e.paused) &&
        recurringSlotOverlap(slot, e, now),
    ) ||
    schedules.some(
      (s) =>
        (!options.excludeScheduleId || s.id !== options.excludeScheduleId) &&
        recurringSlotOverlap(slot, s, now),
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

/**
 * Rejects a session time that overlaps another live session, a weekly meeting, or an active
 * enrollment's weekly slot whose session for that week has not been generated yet.
 */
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
    // Paused enrollments generate no sessions, so one-off sessions may use their slot.
    if (enrollment.id === exclude.enrollmentId || enrollment.paused) continue;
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
