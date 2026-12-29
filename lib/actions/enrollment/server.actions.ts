"use server";
import { Availability, Enrollment, Profile, Session } from "@/types";
import { createAdminClient, createClient } from "../../supabase/server";
import {
  DestructiveActivityContext,
  logDestructiveActivities,
  logDestructiveActivity,
  logError,
} from "@/lib/posthog";
import { Table } from "../../supabase/tables";
import {
  tableToInterfaceEnrollments,
  tableToInterfaceMeetings,
  tableToInterfaceProfiles,
} from "../../utils/type-utils";
import { cache } from "react";
import { handleCalculateDuration, isValidUUID } from "../../utils";
import { addDays, format, subDays, subWeeks } from "date-fns";
import { addStandaloneSession } from "../session/server.actions";
import { getMeeting } from "../meeting/server.actions";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import {
  EASTERN_TIMEZONE,
  computeSessionDateForSchedule,
  getEasternWeekBounds,
} from "../../utils/timezone";
import { ROOM_TAKEN_MESSAGE, assertRoomFreeForEnrollment } from "../meeting/room-conflicts.server";
import { sendMail } from "@/lib/email/mailer";
import InactiveEnrollmentWarning from "@/components/emails/enrollments/inactve-enrollment-warning";
import InactiveEnrollmentEarlyWarning from "@/components/emails/enrollments/inactive-enrollment-early-warning";
import InactiveEnrollmentDeletion from "@/components/emails/enrollments/inactive-enrollment-deletion";
import TutorProbationEmail from "@/components/emails/tutor-probation-email";
import { getEnrollmentSchedule } from "../../enrollment-schedule";
import {
  requireAdmin,
  requireAuthenticatedProfile,
  requireEnrollmentAccess,
  requireTutorProfileAccess,
} from "../auth/authz.server";
import {
  buildEnrollmentDeletionSnapshot,
  buildSessionDeletionSnapshot,
  ENROLLMENT_DELETION_AUDIT_SELECT,
  enrollmentDeletionProperties,
  SESSION_DELETION_AUDIT_SELECT,
  type EnrollmentDeletionSnapshot,
} from "@/lib/audit/deletion-audit";

/* ENROLLMENTS */
export async function getAllActiveEnrollmentsServer(endOfWeek: string): Promise<Enrollment[]> {
  try {
    await requireAdmin();
    const supabase = await createClient();
    // Fetch meeting details from Supabase
    const { data, error } = await supabase
      .from(Table.Enrollments)
      .select(
        `
        id,
        created_at,
        summary,
        student_id,
        tutor_id,
        start_date,
        end_date,
        day,
        start_time,
        end_time,
        meetingId,
        paused,
        duration,
        frequency,
        student:Profiles!student_id(*),
        tutor:Profiles!tutor_id(*)
      `,
      )
      .eq("paused", false)
      .lte("start_date", endOfWeek);

    // Check for errors and log them
    if (error) {
      console.error("Error fetching event details:", error.message);
      await logError(
        error,
        { function: "getAllActiveEnrollmentsServer", end_of_week: endOfWeek },
        "enrollment_error",
      );
      throw error;
    }

    // Check if data exists
    if (!data) {
      throw new Error("No data fetched");
    }

    // Mapping the fetched data to the Notification object
    const enrollments: Enrollment[] = data.map((enrollment) =>
      tableToInterfaceEnrollments(enrollment),
    );

    return enrollments; // Return the array of enrollments
  } catch (error) {
    console.error("Error getting needed enrollment information:", error);
    await logError(
      error,
      { function: "getAllActiveEnrollmentsServer", end_of_week: endOfWeek },
      "enrollment_error",
    );
    throw error;
  }
}

export async function getAllEnrollments(): Promise<Enrollment[] | null> {
  await requireAdmin();
  const supabase = await createClient();
  try {
    // Fetch meeting details from Supabase
    const { data, error } = await supabase.from(Table.Enrollments).select(`
        id,
        created_at,
        summary,
        student_id,
        tutor_id,
        start_date,
        end_date,
        day,
        start_time,
        end_time,
        meetingId,
        paused,
        duration,
        frequency,
        student:Profiles!student_id(*),
        tutor:Profiles!tutor_id(*)
      `);

    // Check for errors and log them
    if (error) {
      console.error("Error fetching event details:", error.message);
      await logError(error, { function: "getAllEnrollments" }, "enrollment_error");
      return null; // Returning null here is valid since the function returns Promise<Notification[] | null>
    }

    // Check if data exists
    if (!data) {
      return null; // Valid return
    }

    // Mapping the fetched data to the Notification object
    const enrollments: Enrollment[] = data
      .filter((enrollment) => enrollment.student && enrollment.tutor)
      .map((enrollment) => tableToInterfaceEnrollments(enrollment));

    return enrollments; // Return the array of enrollments
  } catch (error) {
    console.error("Unexpected error in getMeeting:", error);
    await logError(error, { function: "getAllEnrollments" }, "enrollment_error");
    return null;
  }
}

export async function getAllActiveEnrollments(endOfWeek?: string): Promise<Enrollment[]> {
  try {
    await requireAdmin();
    const supabase = await createClient();
    // Fetch meeting details from Supabase
    let query = supabase
      .from(Table.Enrollments)
      .select(
        `
        id,
        created_at,
        summary,
        student_id,
        tutor_id,
        start_date,
        end_date,
        day,
        start_time,
        end_time,
        meetingId,
        paused,
        duration,
        frequency,
        student:Profiles!student_id(*),
        tutor:Profiles!tutor_id(*)
      `,
      )
      .eq("paused", false);

    if (endOfWeek) query = query.lte("start_date", endOfWeek);

    const { data, error } = await query;

    // Check for errors and log them
    if (error) {
      console.error("Error fetching event details:", error.message);
      await logError(
        error,
        { function: "getAllActiveEnrollments", end_of_week: endOfWeek },
        "enrollment_error",
      );
      throw error;
    }

    // Check if data exists
    if (!data) {
      throw new Error("No data fetched");
    }

    // Mapping the fetched data to the Notification object
    const enrollments: Enrollment[] = data.map((enrollment) =>
      tableToInterfaceEnrollments(enrollment),
    );

    return enrollments; // Return the array of enrollments
  } catch (error) {
    console.error("Error getting needed enrollment information:", error);
    await logError(
      error,
      { function: "getAllActiveEnrollments", end_of_week: endOfWeek },
      "enrollment_error",
    );
    throw error;
  }
}

export async function getAllActiveEnrollmentsForCron(
  startDateOnOrBefore?: string,
): Promise<Enrollment[]> {
  try {
    const supabase = await createAdminClient();
    let query = supabase
      .from(Table.Enrollments)
      .select(
        `
        id,
        created_at,
        summary,
        student_id,
        tutor_id,
        start_date,
        end_date,
        day,
        start_time,
        end_time,
        meetingId,
        paused,
        duration,
        frequency,
        student:Profiles!student_id(*),
        tutor:Profiles!tutor_id(*)
      `,
      )
      .eq("paused", false);

    if (startDateOnOrBefore) {
      query = query.lte("start_date", startDateOnOrBefore);
    }

    const { data, error } = await query;

    if (error) {
      console.error("Error fetching active enrollments for cron:", error.message);
      await logError(error, { function: "getAllActiveEnrollmentsForCron" }, "enrollment_error");
      throw error;
    }

    if (!data) {
      throw new Error("No data fetched");
    }

    return data
      .filter((enrollment) => enrollment.student && enrollment.tutor)
      .map((enrollment: any) => tableToInterfaceEnrollments(enrollment));
  } catch (error) {
    console.error("Error getting active enrollments for cron:", error);
    await logError(error, { function: "getAllActiveEnrollmentsForCron" }, "enrollment_error");
    throw error;
  }
}

export async function getEnrollments(tutorId: string): Promise<Enrollment[] | null> {
  try {
    await requireTutorProfileAccess(tutorId);
    const supabase = await createClient();
    // Fetch meeting details from Supabase
    const { data, error } = await supabase
      .from(Table.Enrollments)
      .select(
        `
        id,
        created_at,
        summary,
        student_id,
        tutor_id,
        start_date,
        end_date,
        day,
        start_time,
        end_time,
        meetingId,
        paused,
        duration,
        student:Profiles!student_id(*),
        tutor:Profiles!tutor_id(*)
      `,
      )
      .eq("tutor_id", tutorId);

    // Check for errors and log them
    if (error) {
      console.error("Error fetching event details:", error.message);
      await logError(error, { function: "getEnrollments", tutor_id: tutorId }, "enrollment_error");
      return null; // Returning null here is valid since the function returns Promise<Notification[] | null>
    }

    // Check if data exists

    // Mapping the fetched data to the Notification object
    const enrollments: Enrollment[] = data.map((enrollment) =>
      tableToInterfaceEnrollments(enrollment),
    );

    return enrollments; // Return the array of enrollments
  } catch (error) {
    console.error("Unexpected error in getMeeting:", error);
    await logError(error, { function: "getEnrollments", tutor_id: tutorId }, "enrollment_error");
    return null;
  }
}

export const cachedGetEnrollments = cache(getEnrollments);

// Call before deleting enrollments. Sessions.enrollment_id is ON DELETE SET NULL, so
// skipping this leaves the future sessions Active with no enrollment: they keep their
// Zoom room, send reminders and turn Unconfirmed.
export const removeFutureSessions = async (
  enrollmentIds: string | string[],
  supabase: any,
  auditContext: DestructiveActivityContext,
  pairs: { tutorId: string; studentId: string }[] = [],
) => {
  const ids = Array.isArray(enrollmentIds) ? enrollmentIds : [enrollmentIds];
  if (ids.length === 0 && pairs.length === 0) return;
  try {
    const now: string = new Date().toISOString();
    const sessionIdSet = new Set<string>();

    if (ids.length > 0) {
      const { data: sessions } = await supabase
        .from(Table.Sessions)
        .select("id")
        .in("enrollment_id", ids)
        .not("status", "in", '(Complete,"Student Did Not Attend")')
        .gte("date", now)
        .throwOnError();

      (sessions ?? []).forEach((session: { id: string }) => sessionIdSet.add(session.id));
    }

    for (const pair of pairs) {
      const { data: pairSessions } = await supabase
        .from(Table.Sessions)
        .select("id")
        .eq("tutor_id", pair.tutorId)
        .eq("student_id", pair.studentId)
        .not("status", "in", '(Complete,"Student Did Not Attend")')
        .gte("date", now)
        .throwOnError();

      (pairSessions ?? []).forEach((session: { id: string }) => sessionIdSet.add(session.id));
    }

    const sessionIds: string[] = Array.from(sessionIdSet);
    if (sessionIds.length === 0) return;

    // zoom_participant_events.session_id has no ON DELETE action, so an early Zoom join
    // would block the delete. Keep the events, as removeSessionServer does.
    await supabase
      .from("zoom_participant_events")
      .update({ session_id: null })
      .in("session_id", sessionIds)
      .throwOnError();

    const { data: deletedSessions } = await supabase
      .from(Table.Sessions)
      .delete()
      .in("id", sessionIds)
      .select(SESSION_DELETION_AUDIT_SELECT)
      .throwOnError();

    await logDestructiveActivities({
      ...auditContext,
      resourceType: "session",
      deletedObjects: (deletedSessions ?? []).map(buildSessionDeletionSnapshot),
      relatedResourceType: "enrollment",
      relatedResourceIds: ids,
    });
  } catch (error) {
    console.error("Unable to remove future sessions", error);
    await logError(
      error,
      { function: "removeFutureSessions", enrollment_ids: ids },
      "enrollment_error",
    );
    throw error;
  }
};
// before, it used createClient() which respects Supabase RLS
// now tho it uses createAdminCLient() to bypass RLS and guarentee deletion succeeds
export const endRelationshipIfNoEnrollments = async (
  tutorId: string,
  studentId: string,
  supabase: any,
  auditContext: DestructiveActivityContext,
) => {
  const { data: remaining } = await supabase
    .from(Table.Enrollments)
    .select("id")
    .eq("tutor_id", tutorId)
    .eq("student_id", studentId);

  if (Array.isArray(remaining) && remaining.length > 0) return;

  await removeFutureSessions([], supabase, auditContext, [{ tutorId, studentId }]);

  const { error } = await supabase
    .from(Table.Pairings)
    .delete()
    .eq("tutor_id", tutorId)
    .eq("student_id", studentId);

  if (error) {
    console.error("Error deleting pairing:", error);
    await logError(
      error,
      { function: "endRelationshipIfNoEnrollments", tutor_id: tutorId, student_id: studentId },
      "enrollment_error",
    );
  }
};

export const removeEnrollment = async (enrollmentId: string) => {
  const auth = await requireEnrollmentAccess(enrollmentId);
  const adminSupabase = await createAdminClient();
  const { data: enrollmentWithProfiles, error: fetchEnrollmentError } = await adminSupabase
    .from(Table.Enrollments)
    .select(ENROLLMENT_DELETION_AUDIT_SELECT)
    .eq("id", enrollmentId)
    .maybeSingle();

  if (fetchEnrollmentError) {
    console.error("Error loading enrollment to remove:", fetchEnrollmentError);
    await logError(
      fetchEnrollmentError,
      { function: "removeEnrollment", enrollment_id: enrollmentId },
      "enrollment_error",
    );
    throw fetchEnrollmentError;
  }

  // Already deleted (e.g. a repeated click, another admin, or the inactivity cron).
  // Admins skip requireEnrollmentAccess's existence check, so treat this as a no-op
  // like the delete itself used to be.
  if (!enrollmentWithProfiles) return;

  const auditContext: DestructiveActivityContext = {
    actor: {
      type: "user",
      userId: auth.user.id,
      profileId: auth.profile.id,
      role: auth.profile.role,
    },
    source: "removeEnrollment",
    reason: "manual_enrollment_deletion",
  };

  await removeFutureSessions(enrollmentId, adminSupabase, auditContext);

  const { data: deletedEnrollment, error: deleteEnrollmentError } = await adminSupabase
    .from("Enrollments")
    .delete()
    .eq("id", enrollmentId)
    .select("id")
    .maybeSingle();

  if (deleteEnrollmentError) {
    console.error("Error removing enrollment:", deleteEnrollmentError);
    await logError(
      deleteEnrollmentError,
      { function: "removeEnrollment", enrollment_id: enrollmentId },
      "enrollment_error",
    );
    throw deleteEnrollmentError;
  }

  if (!deletedEnrollment) return;

  const enrollmentSnapshot = buildEnrollmentDeletionSnapshot(
    enrollmentWithProfiles,
    enrollmentWithProfiles.student,
    enrollmentWithProfiles.tutor,
  );

  await logDestructiveActivity({
    ...auditContext,
    resourceType: "enrollment",
    resourceId: enrollmentId,
    deletedObject: enrollmentSnapshot,
    resourceProperties: enrollmentDeletionProperties(enrollmentSnapshot),
  });

  if (enrollmentWithProfiles.tutor?.id && enrollmentWithProfiles.student?.id) {
    await endRelationshipIfNoEnrollments(
      enrollmentWithProfiles.tutor.id,
      enrollmentWithProfiles.student.id,
      adminSupabase,
      auditContext,
    );
  }
};

const DUPLICATE_ENROLLMENT_MESSAGE =
  "An enrollment already exists for this student and tutor at the same day and time. Please edit the existing enrollment instead.";

/**
 * Rejects a second enrollment for the same student, tutor, day and start time. The
 * enrollments_unique_slot index enforces this too (it also catches concurrent requests
 * that both pass this check); this check just gives the friendly message up front.
 */
async function assertNoDuplicateEnrollment(
  supabase: any,
  slot: { studentId: string; tutorId: string; day: string; startTime: string },
  excludeEnrollmentId?: string,
) {
  let query = supabase
    .from(Table.Enrollments)
    .select("id")
    .eq("student_id", slot.studentId)
    .eq("tutor_id", slot.tutorId)
    .eq("day", slot.day)
    .eq("start_time", slot.startTime)
    .limit(1);
  if (excludeEnrollmentId) query = query.neq("id", excludeEnrollmentId);

  const { data: existing, error } = await query;

  if (error) {
    console.error("Error checking for duplicate enrollment:", error);
    await logError(error, { function: "assertNoDuplicateEnrollment" }, "enrollment_error");
    throw error;
  }

  if (existing && existing.length > 0) {
    throw new Error(DUPLICATE_ENROLLMENT_MESSAGE);
  }
}

/** Maps a unique-violation from enrollments_unique_slot to the duplicate message. */
const duplicateSlotError = (error: { code?: string }) =>
  error.code === "23505" ? new Error(DUPLICATE_ENROLLMENT_MESSAGE) : error;

export const updateEnrollment = async (enrollment: Enrollment) => {
  await requireEnrollmentAccess(enrollment.id);
  const supabase = await createClient();
  try {
    const schedule = getEnrollmentSchedule(enrollment);

    if (!schedule.day || !schedule.startTime || !schedule.endTime) {
      throw new Error("Please add an enrollment schedule");
    }

    if (enrollment.student?.id && enrollment.tutor?.id) {
      await assertNoDuplicateEnrollment(
        supabase,
        {
          studentId: enrollment.student.id,
          tutorId: enrollment.tutor.id,
          day: schedule.day,
          startTime: schedule.startTime,
        },
        enrollment.id,
      );
    }

    // Only a changed booking (room, day or time) needs a free room. Re-checking an unchanged
    // one would lock admins out of editing enrollments that were double-booked before the
    // guard existed.
    const { data: current } = await supabase
      .from(Table.Enrollments)
      .select("meetingId, day, start_time, end_time")
      .eq("id", enrollment.id)
      .maybeSingle()
      .throwOnError();
    const currentSchedule = getEnrollmentSchedule({
      day: current?.day,
      startTime: current?.start_time,
      endTime: current?.end_time,
    });
    const bookingChanged =
      !current ||
      current.meetingId !== enrollment.meetingId ||
      currentSchedule.day !== schedule.day ||
      currentSchedule.startTime !== schedule.startTime ||
      currentSchedule.endTime !== schedule.endTime;

    if (enrollment.meetingId && bookingChanged) {
      await assertRoomFreeForEnrollment(
        {
          meetingId: enrollment.meetingId,
          day: schedule.day,
          startTime: schedule.startTime,
          endTime: schedule.endTime,
          startDate: enrollment.startDate,
          endDate: enrollment.endDate,
          frequency: enrollment.frequency,
        },
        enrollment.id,
      );
    }

    enrollment.duration = await handleCalculateDuration(schedule.startTime, schedule.endTime);

    const { data: updateEnrollmentData, error: updateEnrollmentError } = await supabase
      .from(Table.Enrollments)
      .update({
        student_id: enrollment.student?.id,
        tutor_id: enrollment.tutor?.id,
        summary: enrollment.summary,
        start_date: enrollment.startDate,
        end_date: enrollment.endDate,
        day: schedule.day,
        start_time: schedule.startTime,
        end_time: schedule.endTime,
        meetingId: enrollment.meetingId,
        duration: enrollment.duration,
        frequency: enrollment.frequency,
      })
      .eq("id", enrollment.id)
      .select("*")
      .single();

    if (updateEnrollmentError) {
      console.error("Error updating enrollment: ", updateEnrollmentError);
      await logError(
        updateEnrollmentError,
        { function: "updateEnrollment", enrollment_id: enrollment.id },
        "enrollment_error",
      );
      throw duplicateSlotError(updateEnrollmentError);
    }

    await updateFutureSessions(enrollment, current ? currentSchedule : null);
    return updateEnrollmentData;
  } catch (error) {
    console.error("Unable to update Enrollment", error);
    await logError(
      error,
      { function: "updateEnrollment", enrollment_id: enrollment.id },
      "enrollment_error",
    );
    throw error;
  }
};

/**
 * Admin pause/resume for an enrollment. Paused enrollments get no new sessions, and the
 * session room guard ignores them, so a one-off session can take their Zoom room and time
 * while they are paused (as can a double-booking from before the guards existed). Resuming
 * therefore re-checks the room first, ignoring other paused enrollments, which won't meet.
 * A taken room is returned rather than thrown, since Next.js hides thrown server action
 * messages in production.
 */
export async function setEnrollmentPaused(
  enrollmentId: string,
  paused: boolean,
): Promise<{ error: string | null }> {
  await requireAdmin();
  const supabase = await createClient();
  try {
    if (!paused) {
      const { data: current } = await supabase
        .from(Table.Enrollments)
        .select("paused, meetingId, day, start_time, end_time, start_date, end_date, frequency")
        .eq("id", enrollmentId)
        .single()
        .throwOnError();
      const schedule = getEnrollmentSchedule({
        day: current.day,
        startTime: current.start_time,
        endTime: current.end_time,
      });

      if (
        current.paused &&
        current.meetingId &&
        schedule.day &&
        schedule.startTime &&
        schedule.endTime
      ) {
        try {
          await assertRoomFreeForEnrollment(
            {
              meetingId: current.meetingId,
              day: schedule.day,
              startTime: schedule.startTime,
              endTime: schedule.endTime,
              startDate: current.start_date,
              endDate: current.end_date,
              frequency: current.frequency,
            },
            enrollmentId,
            { ignorePausedEnrollments: true },
          );
        } catch (error) {
          if (error instanceof Error && error.message === ROOM_TAKEN_MESSAGE) {
            return {
              error:
                "Can't resume: its Zoom link is now booked at this time. Edit the enrollment to choose another link, then resume.",
            };
          }
          throw error;
        }
      }
    }

    await supabase
      .from(Table.Enrollments)
      .update({ paused })
      .eq("id", enrollmentId)
      .select("id")
      .single()
      .throwOnError();
    return { error: null };
  } catch (error) {
    console.error("Unable to pause/resume enrollment", error);
    await logError(
      error,
      { function: "setEnrollmentPaused", enrollment_id: enrollmentId, paused },
      "enrollment_error",
    );
    throw error;
  }
}

/**
 * Carries an enrollment edit over to its upcoming sessions. Sessions still on the previous
 * weekly slot follow the enrollment to its new day, time, room and length. Sessions that
 * were rescheduled off that slot keep their own date, room and length: re-anchoring them
 * would silently undo the reschedule (on any edit, even an unrelated one) and could drop
 * them onto a time or room that is now taken.
 */
const updateFutureSessions = async (
  enrollment: Enrollment,
  previousSchedule: Availability | null,
) => {
  const now = new Date().toISOString();
  const supabase = await createAdminClient();

  const schedule = getEnrollmentSchedule(enrollment);
  if (!schedule.day || !schedule.startTime) {
    throw new Error("Please add an enrollment schedule");
  }

  const { data: futureSessions, error: fetchError } = await supabase
    .from(Table.Sessions)
    .select("id, date, meeting_id, duration")
    .eq("enrollment_id", enrollment.id)
    .gte("date", now)
    .not("status", "in", '(Cancelled,Rescheduled,"Student Did Not Attend")');

  if (fetchError) throw fetchError;
  if (!futureSessions || futureSessions.length === 0) return;

  const rows = futureSessions
    .filter((session): session is typeof session & { date: string } => Boolean(session.date))
    .map((session) => {
      const base = {
        id: session.id,
        student_id: enrollment.student?.id,
        tutor_id: enrollment.tutor?.id,
      };
      // Every row carries every column: a bulk upsert writes the union of keys, so an
      // omitted column would be nulled rather than left alone.
      if (!isOnWeeklySlot(session.date, previousSchedule)) {
        return {
          ...base,
          meeting_id: session.meeting_id,
          duration: session.duration,
          date: session.date,
        };
      }
      return {
        ...base,
        meeting_id: enrollment.meetingId,
        duration: enrollment.duration,
        date: computeSessionDateForSchedule(session.date, schedule.day!, schedule.startTime!),
      };
    });

  const { error: updateError } = await supabase.from(Table.Sessions).upsert(rows);
  if (updateError) throw updateError;
};

/** Whether a session starts on the given weekly slot (Eastern). No slot means "assume yes". */
const isOnWeeklySlot = (sessionDate: string, slot: Availability | null) => {
  if (!slot?.day || !slot.startTime) return true;
  const zoned = toZonedTime(new Date(sessionDate), EASTERN_TIMEZONE);
  return (
    format(zoned, "EEEE").toLowerCase() === slot.day.toLowerCase() &&
    format(zoned, "HH:mm") === slot.startTime
  );
};

/**
 * Distinct America/New_York weeks that have an Unconfirmed session. The thresholds are in
 * weeks, so a moved or duplicated session in the same week must not count twice.
 */
const countMissedWeeks = (sessions: { date: string | null }[]) =>
  new Set(
    sessions
      .filter((session) => session.date)
      .map((session) => getEasternWeekBounds(new Date(session.date!)).weekStart.toISOString()),
  ).size;

export const getEnrollmentsWithMissingSEF = async (timeProvided: Date, weeksMissingSEF: number) => {
  const supabase = await createAdminClient();
  try {
    const now = new Date().toISOString();
    const { data: enrollments } = await supabase
      .from("Enrollments")
      .select(
        `
        id,
        sessions:Sessions!enrollment_id!inner(
          id,
          date,
          status
        )
        `,
      )
      // Unconfirmed is exactly "the tutor never submitted an exit form", so it is the only
      // status that counts toward inactivity. Cancelled means the session was called off
      // deliberately and must not push an enrollment toward deletion.
      .in("sessions.status", ["Unconfirmed"])
      .gte("sessions.date", timeProvided.toISOString())
      .lte("sessions.date", now)
      .throwOnError();

    const enrollmentsWithTwoMissingSessions = enrollments.filter(
      (enrollment) => countMissedWeeks(enrollment.sessions) >= weeksMissingSEF,
    );

    return enrollmentsWithTwoMissingSessions;
  } catch (error) {
    console.error("Unable to filter ", error);
    await logError(
      error,
      { function: "getEnrollmentsWithMissingSEF", weeks_missing_sef: weeksMissingSEF },
      "enrollment_error",
    );
    throw error;
  }
};

export const getTutorEnrollmentsMissingSEF = async (
  tutorId: string,
  weeksMissingSEF: number = 2,
) => {
  await requireTutorProfileAccess(tutorId);
  const supabase = await createAdminClient();
  const deadline = subWeeks(new Date(), weeksMissingSEF);
  try {
    const now = new Date().toISOString();
    const { data: enrollments } = await supabase
      .from("Enrollments")
      .select(
        `
        id,
        student:Profiles!student_id(first_name, last_name),
        sessions:Sessions!enrollment_id!inner(
          id,
          date,
          status
        )
        `,
      )
      .eq("tutor_id", tutorId)
      .in("sessions.status", ["Unconfirmed"])
      .gte("sessions.date", deadline.toISOString())
      .lte("sessions.date", now)
      .throwOnError();

    return (enrollments ?? []).filter(
      (enrollment) => countMissedWeeks(enrollment.sessions) >= weeksMissingSEF,
    );
  } catch (error) {
    await logError(
      error,
      { function: "getTutorEnrollmentsMissingSEF", tutorId, weeks_missing_sef: weeksMissingSEF },
      "enrollment_error",
    );
    throw error;
  }
};

export const addEnrollment = async (
  enrollment: Omit<Enrollment, "id" | "createdAt">,
  sendEmail?: boolean,
) => {
  const tutorId = enrollment.tutor?.id;
  const auth = tutorId
    ? await requireTutorProfileAccess(tutorId)
    : await requireAuthenticatedProfile();
  const enrollmentTutorId = tutorId || (auth.profile.role === "Tutor" ? auth.profile.id : "");

  if (!enrollmentTutorId) throw new Error("Please select a Tutor");

  const supabase = await createClient();
  try {
    const schedule = getEnrollmentSchedule(enrollment);

    if (!schedule.day || !schedule.startTime || !schedule.endTime) {
      throw new Error("Please add an enrollment schedule");
    }

    const duration = await handleCalculateDuration(schedule.startTime, schedule.endTime);

    const studentId = enrollment.student?.id;
    if (!studentId) {
      throw new Error("Student ID is required to create an enrollment");
    }

    await assertNoDuplicateEnrollment(supabase, {
      studentId,
      tutorId: enrollmentTutorId,
      day: schedule.day,
      startTime: schedule.startTime,
    });

    if (enrollment.duration <= 0) throw new Error("Duration should be a positive amount");

    if (!enrollment.student) throw new Error("Please select a Student");

    if (enrollment.meetingId && !isValidUUID(enrollment.meetingId)) {
      throw new Error("Invalid or no meeting link");
    }

    if (enrollment.meetingId) {
      await assertRoomFreeForEnrollment({
        meetingId: enrollment.meetingId,
        day: schedule.day,
        startTime: schedule.startTime,
        endTime: schedule.endTime,
        startDate: enrollment.startDate,
        endDate: enrollment.endDate,
        frequency: enrollment.frequency,
      });
    }

    const { data, error } = await supabase
      .from(Table.Enrollments)
      .insert({
        student_id: enrollment.student?.id,
        tutor_id: enrollmentTutorId,
        summary: enrollment.summary,
        start_date: enrollment.startDate,
        end_date: enrollment.endDate,
        day: schedule.day,
        start_time: schedule.startTime,
        end_time: schedule.endTime,
        meetingId: enrollment.meetingId,
        duration: duration, //default
        frequency: enrollment.frequency,
      })
      .select(
        `*,
        student:Profiles!student_id(*),
        tutor:Profiles!tutor_id(*),
        meeting:Meetings!meetingId(*)
        `,
      )
      .single();

    if (error) {
      console.error("Error adding enrollment:", error);
      await logError(
        error,
        {
          function: "addEnrollment",
          tutor_id: enrollmentTutorId,
          student_id: enrollment.student?.id,
        },
        "enrollment_error",
      );
      throw duplicateSlotError(error);
    }

    if (data) {
      const tutor = tableToInterfaceProfiles(data.tutor);
      const student = tableToInterfaceProfiles(data.student);
      const meeting = tableToInterfaceMeetings(data.meeting);
      const date = await sessionTimeFromEnrollment(
        schedule,
        data.start_date ?? enrollment.startDate,
      );

      const firstSession: Session = {
        id: "",
        enrollmentId: data.id,
        createdAt: new Date().toISOString(),
        date: date,
        summary: data.summary ?? enrollment.summary,
        student: student,
        tutor: tutor,
        meeting: meeting,
        status: (enrollment as any).status || "Active",
        session_exit_form: "",
        isQuestionOrConcern: false,
        isFirstSession: true,
        isStandalone: false,
        duration: data.duration,
      };

      await addStandaloneSession(firstSession, sendEmail, {
        meeting: meeting,
        tutor: tutor,
        student: student,
      });
    }

    return tableToInterfaceEnrollments(data);
  } catch (error) {
    throw error;
  }
};

export const sessionTimeFromEnrollment = async (
  schedule: Availability,
  start: string,
): Promise<string> => {
  const dayMap: Record<string, number> = {
    sunday: 0,
    monday: 1,
    tuesday: 2,
    wednesday: 3,
    thursday: 4,
    friday: 5,
    saturday: 6,
  };

  try {
    const startDate: Date = new Date(start);
    const startDateWeekDay: number = startDate.getDay();
    const firstSessionWeekDay: number = dayMap[schedule.day.toLowerCase()];

    const additionalDays = firstSessionWeekDay >= startDateWeekDay ? 0 : 7;
    const currentDate: Date = addDays(
      startDate,
      firstSessionWeekDay - startDateWeekDay + additionalDays,
    );
    const dateString = `${format(currentDate, "yyyy-MM-dd")}T${schedule.startTime}:00`;
    return fromZonedTime(dateString, "America/New_York").toISOString();
  } catch (error) {
    console.error("Unable to calculate session from enrollment");
    await logError(
      error,
      { function: "sessionTimeFromEnrollment", day: schedule.day, start },
      "enrollment_error",
    );
    throw error;
  }
};

export async function deleteInactiveEnrollments() {
  const fourWeeksAgo = subWeeks(new Date(), 4);

  // Deletion goes ahead even if a tutor's notice failed to send; the failure is logged.
  const { enrollments } = await inactiveEnrollmentsHelper({
    deadline: fourWeeksAgo,
    weeksMissing: 4,
    emailFn: sendDeleteEnrollmentEmail,
  });

  if (enrollments.length === 0) {
    return { success: true, error: undefined, deleted: 0 };
  }

  const enrollmentIds = enrollments.map((e) => e.id);
  const supabase = await createAdminClient();
  let enrollmentSnapshots: EnrollmentDeletionSnapshot[] = [];
  const auditContext: DestructiveActivityContext = {
    actor: { type: "system" },
    source: "deleteInactiveEnrollments",
    reason: "four_consecutive_weeks_without_session_exit_forms",
  };

  try {
    const { data: enrollmentRows } = await supabase
      .from(Table.Enrollments)
      .select(ENROLLMENT_DELETION_AUDIT_SELECT)
      .in("id", enrollmentIds)
      .throwOnError();
    enrollmentSnapshots = enrollmentRows.map((enrollment) =>
      buildEnrollmentDeletionSnapshot(enrollment, enrollment.student, enrollment.tutor),
    );
    await removeFutureSessions(enrollmentIds, supabase, auditContext);
  } catch (error) {
    return { success: false, error: (error as Error).message, deleted: 0 };
  }

  const { data: deletedEnrollments, error: deleteError } = await supabase
    .from(Table.Enrollments)
    .delete()
    .in("id", enrollmentIds)
    .select("id");

  if (deleteError) {
    return { success: false, error: deleteError.message, deleted: 0 };
  }

  const deletedEnrollmentIds = new Set(
    (deletedEnrollments ?? []).map((enrollment) => enrollment.id),
  );
  const deletedEnrollmentSnapshots = enrollmentSnapshots.filter((enrollment) =>
    deletedEnrollmentIds.has(enrollment.id),
  );

  await logDestructiveActivities({
    ...auditContext,
    resourceType: "enrollment",
    deletedObjects: deletedEnrollmentSnapshots,
    getResourceProperties: (deletedObject) =>
      enrollmentDeletionProperties(deletedObject as EnrollmentDeletionSnapshot),
  });

  const endedPairs = new Map<string, { tutorId: string; studentId: string }>();
  for (const enrollment of deletedEnrollmentSnapshots) {
    if (enrollment.tutor_id && enrollment.student_id) {
      endedPairs.set(`${enrollment.tutor_id}:${enrollment.student_id}`, {
        tutorId: enrollment.tutor_id,
        studentId: enrollment.student_id,
      });
    }
  }
  for (const pair of endedPairs.values()) {
    await endRelationshipIfNoEnrollments(pair.tutorId, pair.studentId, supabase, auditContext);
  }

  const tutors = new Map<string, Profile>();
  enrollments.forEach((e) => {
    if (e.tutor) tutors.set(e.tutor.id, e.tutor);
  });

  await Promise.all(
    Array.from(tutors.values()).map(async (tutor) => {
      try {
        await sendTutorProbationEmail(
          tutor,
          "not submitted Session Exit Forms (SEFs) for 4 consecutive weeks, resulting in the deactivation of your enrollment",
        );
      } catch (error) {
        await logError(
          error,
          { function: "deleteInactiveEnrollments", tutorId: tutor.id },
          "enrollment_error",
        );
      }
    }),
  );

  return { success: true, error: undefined, deleted: enrollmentIds.length };
}

export async function warnInactiveEnrollments() {
  const threeWeeksAgo = subWeeks(new Date(), 3);
  const { notified } = await inactiveEnrollmentsHelper({
    deadline: threeWeeksAgo,
    weeksMissing: 3,
    emailFn: sendInactiveEnrollmentWarning,
    warningLevel: 4,
  });
  return notified;
}

export async function warnInactiveEnrollmentsEarly() {
  const twoWeeksAgo = subWeeks(new Date(), 2);
  const { notified } = await inactiveEnrollmentsHelper({
    deadline: twoWeeksAgo,
    weeksMissing: 2,
    emailFn: sendInactiveEnrollmentEarlyWarning,
    warningLevel: 3,
  });
  return notified;
}

// The same warning is not repeated within this window, which is longer than an enrollment
// stays at one level (a week), so each warning goes out once per stretch of inactivity. A
// higher level is never held back by a lower one: the 3-week warning always follows the
// 2-week one.
const INACTIVITY_WARNING_COOLDOWN_DAYS = 14;

/**
 * Stamps inactivity_warning_sent_at/level on the enrollments that may get this warning now
 * (never warned, last warned outside the cooldown, or last warned at a lower level) and
 * returns only those ids with the stamp used. The conditional UPDATE is the claim, so
 * overlapping or retried cron runs cannot both email the same tutor.
 */
async function claimInactivityWarnings(
  enrollmentIds: string[],
  level: number,
  supabase: any,
): Promise<{ claimedIds: string[]; stamp: string; previous: Map<string, any> }> {
  const now = new Date();
  const stamp = now.toISOString();
  const cooldownStart = subDays(now, INACTIVITY_WARNING_COOLDOWN_DAYS).toISOString();

  // Kept so a failed email can put the enrollment back exactly as it was.
  const { data: before } = await supabase
    .from(Table.Enrollments)
    .select("id, inactivity_warning_sent_at, inactivity_warning_level")
    .in("id", enrollmentIds)
    .throwOnError();
  const previous = new Map<string, any>((before ?? []).map((row: any) => [row.id, row]));

  // No .select() here: PostgREST re-applies .or() filters to the returned rows, which
  // would drop every row this UPDATE just stamped. Read the claim back by its stamp instead.
  await supabase
    .from(Table.Enrollments)
    .update({ inactivity_warning_sent_at: stamp, inactivity_warning_level: level })
    .in("id", enrollmentIds)
    .or(
      `inactivity_warning_sent_at.is.null,inactivity_warning_sent_at.lt.${cooldownStart},inactivity_warning_level.lt.${level}`,
    )
    .throwOnError();

  const { data } = await supabase
    .from(Table.Enrollments)
    .select("id")
    .in("id", enrollmentIds)
    .eq("inactivity_warning_sent_at", stamp)
    .throwOnError();

  return { claimedIds: (data ?? []).map((row: { id: string }) => row.id), stamp, previous };
}

/**
 * Finds enrollments missing `weeksMissing` weeks of exit forms and emails each tutor. One
 * failed email never stops the others or the caller: failures are logged, and a claimed
 * warning is released so the next nightly run retries it.
 *
 * Returns every enrollment found (`enrollments`) and the ones whose email went out
 * (`notified`).
 */
async function inactiveEnrollmentsHelper(params: {
  deadline: Date;
  weeksMissing: number;
  emailFn: (params: { tutor: Profile; student: Profile; enrollment: Enrollment }) => Promise<void>;
  // Warnings are throttled per enrollment; the deletion notice is not.
  warningLevel?: number;
}): Promise<{ enrollments: Enrollment[]; notified: Enrollment[] }> {
  const supabase = await createAdminClient();
  const { deadline, weeksMissing, emailFn, warningLevel } = params;
  const targetEnrollments = await getEnrollmentsWithMissingSEF(deadline, weeksMissing);

  if (!targetEnrollments || targetEnrollments.length === 0) {
    return { enrollments: [], notified: [] };
  }

  let enrollmentIds = targetEnrollments.map((e) => e.id);
  let claim: Awaited<ReturnType<typeof claimInactivityWarnings>> | undefined;

  if (warningLevel !== undefined) {
    claim = await claimInactivityWarnings(enrollmentIds, warningLevel, supabase);
    enrollmentIds = claim.claimedIds;
    if (enrollmentIds.length === 0) return { enrollments: [], notified: [] };
  }

  const { data } = await supabase
    .from(Table.Enrollments)
    .select(
      `
        id,
        created_at,
        summary,
        student_id,
        tutor_id,
        start_date,
        end_date,
        day,
        start_time,
        end_time,
        meetingId,
        paused,
        duration,
        student:Profiles!student_id(*),
        tutor:Profiles!tutor_id(*)
    `,
    )
    .in("id", enrollmentIds)
    .throwOnError();

  const enrollments: Enrollment[] =
    data?.map((enrollment: any) => tableToInterfaceEnrollments(enrollment)) ?? [];

  const recipients = enrollments.filter((enrollment) => enrollment.tutor && enrollment.student);
  const results = await Promise.allSettled(
    recipients.map((enrollment) =>
      emailFn({
        tutor: enrollment.tutor!,
        student: enrollment.student!,
        enrollment: enrollment,
      }),
    ),
  );

  const notified: Enrollment[] = [];
  await Promise.all(
    results.map(async (result, i) => {
      const enrollment = recipients[i];
      if (result.status === "fulfilled") {
        notified.push(enrollment);
        return;
      }
      console.error("Failed to send inactive enrollment email:", result.reason);
      await logError(
        result.reason,
        { function: "inactiveEnrollmentsHelper", weeksMissing, enrollment_id: enrollment.id },
        "enrollment_error",
      );
      if (claim) {
        // Release the claim so the next nightly run retries this warning. Only if it is
        // still ours: a later run may have stamped it since.
        const prior = claim.previous.get(enrollment.id);
        await supabase
          .from(Table.Enrollments)
          .update({
            inactivity_warning_sent_at: prior?.inactivity_warning_sent_at ?? null,
            inactivity_warning_level: prior?.inactivity_warning_level ?? null,
          })
          .eq("id", enrollment.id)
          .eq("inactivity_warning_sent_at", claim.stamp);
      }
    }),
  );

  return { enrollments, notified };
}

export async function sendInactiveEnrollmentWarning(params: {
  tutor: Profile;
  student: Profile;
  enrollment: Enrollment;
}) {
  await sendEmailHelper(params, InactiveEnrollmentWarning);
}

export async function sendInactiveEnrollmentEarlyWarning(params: {
  tutor: Profile;
  student: Profile;
  enrollment: Enrollment;
}) {
  await sendEmailHelper(params, InactiveEnrollmentEarlyWarning);
}

export async function sendDeleteEnrollmentEmail(params: {
  tutor: Profile;
  student: Profile;
  enrollment: Enrollment;
}) {
  await sendEmailHelper(params, InactiveEnrollmentDeletion);
}

async function sendTutorProbationEmail(tutor: Profile, reason: string) {
  await sendMail({
    from: "Connect Me Free Tutoring & mentoring <reminder@connectmego.app>",
    to: tutor.email,
    cc: [process.env.OPERATIONS_EMAIL!],
    // Sent from an unmonitored address; route replies to operations.
    replyTo: process.env.OPERATIONS_EMAIL!,
    subject: "Connect Me Membership Status: Probation",
    react: TutorProbationEmail({ tutor, reason }),
  });
}

async function sendEmailHelper(
  params: {
    tutor: Profile;
    student: Profile;
    enrollment: Enrollment;
  },
  msgTemplate: (params: { tutor: Profile; student: Profile; enrollment: Enrollment }) => string,
) {
  const { tutor } = params;
  const { error } = await sendMail({
    from: "Connect Me Free Tutoring & mentoring <reminder@connectmego.app>",
    to: tutor.email,
    cc: [process.env.OPERATIONS_EMAIL!],
    // Sent from an unmonitored address; route replies to operations.
    replyTo: process.env.OPERATIONS_EMAIL!,
    subject: "Inactivating Connect Me Enrollment",
    html: msgTemplate(params),
  });
  // Resend reports failures in the result rather than throwing; surface them so a
  // claimed warning is released and retried instead of silently skipped.
  if (error) throw error;
}
