"use server";

import { createAdminClient } from "@/lib/supabase/server";
import { Table } from "@/lib/supabase/tables";
import {
  requireAuthenticatedProfile,
  requireEnrollmentAccess,
  requireSessionAccessById,
} from "../auth/authz.server";
import { getEnrollmentSessionUpdates } from "./enrollment-sessions.server";
import {
  assertRoomFreeForEnrollment,
  assertRoomFreeForSession,
  RoomConflictError,
  type RecurringRoomSlot,
  type SessionRoomSlot,
} from "./room-conflicts.server";

async function checkRooms(ids: string[], check: (id: string) => Promise<void>) {
  // The ids come from the client and each one costs several queries, so check only real rooms.
  const supabase = await createAdminClient();
  const { data: meetings } = await supabase.from(Table.Meetings).select("id").throwOnError();
  const requested = new Set(ids);
  const rooms = (meetings ?? []).map(({ id }) => id).filter((id) => requested.has(id));
  return Object.fromEntries(
    await Promise.all(
      rooms.map(async (id) => {
        try {
          await check(id);
          return [id, true];
        } catch (error) {
          if (!(error instanceof RoomConflictError)) throw error;
          return [id, false];
        }
      }),
    ),
  );
}

export async function getAvailableEnrollmentRooms(
  slot: Omit<RecurringRoomSlot, "meetingId">,
  ids: string[],
  exclude?: { enrollmentId?: string; scheduleId?: string },
) {
  const { profile } = await requireAuthenticatedProfile();
  if (profile.role !== "Admin" && (profile.role !== "Tutor" || exclude?.scheduleId)) {
    throw new Error("Tutor or admin access required");
  }
  if (exclude?.enrollmentId) await requireEnrollmentAccess(exclude.enrollmentId);
  return checkRooms(ids, async (meetingId) => {
    const roomSlot = { ...slot, meetingId };
    await assertRoomFreeForEnrollment(roomSlot, exclude?.enrollmentId, {
      excludeScheduleId: exclude?.scheduleId,
    });
    if (exclude?.enrollmentId) await getEnrollmentSessionUpdates(exclude.enrollmentId, roomSlot);
  });
}

export async function getAvailableSessionRooms(
  slot: Omit<SessionRoomSlot, "meetingId">,
  ids: string[],
  sessionId?: string,
) {
  const { profile } = await requireAuthenticatedProfile();
  let enrollmentId: string | null = null;
  if (sessionId) {
    const supabase = await requireSessionAccessById(sessionId);
    const { data } = await supabase
      .from("Sessions")
      .select("enrollment_id")
      .eq("id", sessionId)
      .single()
      .throwOnError();
    enrollmentId = data?.enrollment_id ?? null;
  } else if (profile.role !== "Admin" && profile.role !== "Tutor") {
    throw new Error("Tutor or admin access required");
  }
  return checkRooms(ids, (meetingId) =>
    assertRoomFreeForSession({ ...slot, meetingId }, { sessionId, enrollmentId }),
  );
}
