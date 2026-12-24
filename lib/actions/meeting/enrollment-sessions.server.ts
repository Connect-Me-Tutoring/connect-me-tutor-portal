import "server-only";

import { SHAREABLE_MEETING_NAME } from "@/constants/meetings";
import { getEnrollmentSchedule } from "@/lib/enrollment-schedule";
import { createAdminClient } from "@/lib/supabase/server";
import { Table } from "@/lib/supabase/tables";
import { handleCalculateDuration } from "@/lib/utils";
import { computeSessionDateForSchedule } from "@/lib/utils/timezone";
import type { Database } from "@/types/database.types";
import { sessionsOverlap, type RecurringSlot } from "./occupancy.server";
import { assertRoomFreeForSession, RoomConflictError } from "./room-conflicts.server";

type SessionUpdate = {
  previous_date: string;
  previous_meeting_id: string | null;
  previous_duration: number;
} & Pick<
  Database["public"]["Tables"]["Sessions"]["Row"],
  "id" | "date" | "duration" | "meeting_id"
>;

/** Prepare and check every affected booking before writing the enrollment. */
export async function getEnrollmentSessionUpdates(
  id: string,
  slot: RecurringSlot & { meetingId: string },
) {
  const next = getEnrollmentSchedule(slot);
  if (!next.day || !next.startTime || !next.endTime) return [];
  const supabase = await createAdminClient();
  const { data: current } = await supabase
    .from(Table.Enrollments)
    .select("day, start_time, meetingId, duration")
    .eq("id", id)
    .single()
    .throwOnError();
  const { day, startTime, endTime } = next;
  const duration = await handleCalculateDuration(startTime, endTime);
  const previous = getEnrollmentSchedule({ day: current.day, startTime: current.start_time });
  const scheduleChanged = previous.day !== day || previous.startTime !== startTime;
  // The form sends "" for an enrollment with no link, which the database stores as null.
  const roomChanged = (current.meetingId || null) !== (slot.meetingId || null);
  if (!roomChanged && !scheduleChanged && Math.fround(current.duration) === Math.fround(duration))
    return [];

  const { data: sessions } = await supabase
    .from(Table.Sessions)
    .select("id, date, duration, meeting_id")
    .eq("enrollment_id", id)
    .gte("date", new Date().toISOString())
    .eq("status", "Active")
    .throwOnError();

  const updates: Array<SessionUpdate & { date: string }> = [];
  for (const session of sessions ?? []) {
    if (!session.date) continue;
    const followsSchedule =
      previous.day &&
      previous.startTime &&
      +new Date(computeSessionDateForSchedule(session.date, previous.day, previous.startTime)) ===
        +new Date(session.date);
    // A rescheduled session still on the old link moves too, since that link is being given up.
    // One moved to a link of its own keeps it.
    const followsRoom =
      followsSchedule || !session.meeting_id || session.meeting_id === current.meetingId;
    const update = {
      id: session.id,
      previous_date: session.date,
      previous_meeting_id: session.meeting_id,
      previous_duration: session.duration,
      date:
        scheduleChanged && followsSchedule
          ? computeSessionDateForSchedule(session.date, day, startTime)
          : session.date,
      duration: followsSchedule ? duration : session.duration,
      meeting_id: roomChanged && followsRoom ? slot.meetingId || null : session.meeting_id,
    };
    if (
      update.meeting_id !== session.meeting_id ||
      update.date !== session.date ||
      Math.fround(update.duration) !== Math.fround(session.duration)
    ) {
      updates.push(update);
    }
  }

  const movingSessionIds = new Set(updates.map(({ id }) => id));
  for (const [index, update] of updates.entries()) {
    if (!update.meeting_id) continue;
    await assertRoomFreeForSession(
      { meetingId: update.meeting_id, date: update.date, durationHours: update.duration || 1 },
      { enrollmentId: id, movingSessionIds },
    );
    if (
      updates
        .slice(0, index)
        .some((other) => other.meeting_id === update.meeting_id && sessionsOverlap(update, other))
    ) {
      const { data: meeting } = await supabase
        .from(Table.Meetings)
        .select("name")
        .eq("id", update.meeting_id)
        .single()
        .throwOnError();
      if (meeting.name !== SHAREABLE_MEETING_NAME) throw new RoomConflictError();
    }
  }
  return updates;
}
