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
  if (slot.meetingId) {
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
