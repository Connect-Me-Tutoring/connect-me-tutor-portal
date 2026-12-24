"use server";
import { createClient } from "../../supabase/server";
import { requireAdmin } from "../auth/authz.server";
import { assertRoomFreeForEnrollment } from "../meeting/room-conflicts.server";
import { WeeklyMeetingSchedule } from "@/types/meeting";
import {
  interfaceToTableWeeklyMeetingSchedule,
  tableToInterfaceWeeklyMeetingSchedule,
} from "@/lib/utils/type-utils";

export const getWeeklyMeetingSchedules = async (): Promise<WeeklyMeetingSchedule[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("weekly_meeting_schedules").select("*");
  if (error) throw error;
  return (data ?? []).map(tableToInterfaceWeeklyMeetingSchedule);
};

export const updateWeeklyMeetingSchedule = async (slot: WeeklyMeetingSchedule) => {
  const supabase = await createClient();
  await requireAdmin();
  // Only a changed booking needs a free room, so a meeting that already overlaps something can
  // still be renamed.
  const { data: current } = slot.id
    ? await supabase
        .from("weekly_meeting_schedules")
        .select("meeting_id, day_of_week, start_time, end_time")
        .eq("id", slot.id)
        .maybeSingle()
        .throwOnError()
    : { data: null };
  const bookingChanged =
    !current ||
    (current.meeting_id || null) !== (slot.meetingId || null) ||
    current.day_of_week !== slot.dayOfWeek ||
    current.start_time.slice(0, 5) !== slot.startTime.slice(0, 5) ||
    current.end_time.slice(0, 5) !== slot.endTime.slice(0, 5);
  if (slot.meetingId && bookingChanged) {
    await assertRoomFreeForEnrollment(
      {
        meetingId: slot.meetingId,
        day: slot.dayOfWeek,
        startTime: slot.startTime,
        endTime: slot.endTime,
      },
      undefined,
      { excludeScheduleId: slot.id },
    );
  }
  const row = interfaceToTableWeeklyMeetingSchedule(slot);
  const { error } = await supabase
    .from("weekly_meeting_schedules")
    .upsert(row, { onConflict: "id" });
  if (error) throw error;
};
