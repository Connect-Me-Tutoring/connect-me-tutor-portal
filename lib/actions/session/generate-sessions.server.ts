import "server-only";
import { addDays, format, parseISO } from "date-fns";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import { SHAREABLE_MEETING_NAME } from "@/constants/meetings";
import { isEnrollmentSessionDate } from "@/lib/enrollment-schedule";
import { logError } from "@/lib/posthog";
import { createAdminClient } from "@/lib/supabase/server";
import { Table } from "@/lib/supabase/tables";
import { EASTERN_TIMEZONE } from "@/lib/utils/timezone";
import { tableToInterfaceSessions } from "@/lib/utils/type-utils";
import type { Enrollment, Session } from "@/types";
import type { Database } from "@/types/database.types";
import { sessionsOverlap } from "../meeting/occupancy.server";
import { assertRoomFreeForSession, RoomConflictError } from "../meeting/room-conflicts.server";

/**
 * Add sessions for enrollments within the specified week range
 * @param weekStartString - ISO string (UTC instant) of the Eastern-time week start,
 *   e.g. from `getEasternWeekBounds()` — must already be a correct absolute instant.
 * @param weekEndString - ISO string (UTC instant) of the Eastern-time week end
 * @param enrollments - List of enrollments to create sessions for
 * @param sessions - Existing sessions to avoid duplicates
 * @returns Newly created sessions
 */
export async function addSessionsForCron(
  weekStartString: string,
  weekEndString: string,
  enrollments: Enrollment[],
  sessions: Session[],
) {
  try {
    // Cron context has no user session; callers must gate with isCronRequestAuthorized.
    const supabase = await createAdminClient();
    const now = new Date();
    const weekStart = toZonedTime(parseISO(weekStartString), EASTERN_TIMEZONE);
    const weekEnd = toZonedTime(parseISO(weekEndString), EASTERN_TIMEZONE);

    if (Number.isNaN(weekStart.getTime()) || Number.isNaN(weekEnd.getTime())) {
      throw new Error(
        `Invalid week range: weekStartString=${weekStartString}, weekEndString=${weekEndString}`,
      );
    }

    const scheduledSessions: Set<string> = new Set();
    sessions.forEach((session) => {
      if (session.date) {
        const sessionDate = new Date(session.date);
        const key = `${session.student?.id}-${session.tutor?.id}-${format(
          sessionDate,
          "yyyy-MM-dd-HH:mm",
        )}`;
        scheduledSessions.add(key);
      }
    });

    const enrollmentsWithSessions: Set<string> = new Set(
      sessions.filter((s) => s.enrollmentId).map((s) => s.enrollmentId as string),
    );

    const sessionsToCreate: Array<
      Database["public"]["Tables"]["Sessions"]["Insert"] & { date: string }
    > = [];
    const { data: meetings } = await supabase
      .from(Table.Meetings)
      .select("id, name")
      .throwOnError();
    const meetingNames = new Map((meetings ?? []).map(({ id, name }) => [id, name]));

    for (const enrollment of enrollments) {
      const {
        id,
        student,
        tutor,
        day,
        startTime,
        endTime,
        meetingId,
        summary,
        startDate,
        duration,
      } = enrollment;

      if (enrollment.paused) {
        continue;
      }

      if (enrollmentsWithSessions.has(id)) {
        continue;
      }

      if (!student?.id || !tutor?.id || !day) {
        continue;
      }

      if (!startTime || !endTime) {
        console.error(`Invalid time format in schedule:`, {
          day,
          startTime,
          endTime,
        });
        await logError(
          new Error("Invalid time format in availability"),
          {
            day: day,
            startTime: startTime,
            endTime: endTime,
          },
          "session_error",
        );
        continue;
      }

      const startDate_asDate = new Date(startDate);
      let currentDate = new Date(weekStart);
      const dayLower = day.toLowerCase();

      while (currentDate <= weekEnd) {
        const currentDay = format(currentDate, "EEEE").toLowerCase();

        if (currentDay !== dayLower) {
          currentDate = addDays(currentDate, 1);
          continue;
        }

        if (currentDate < weekStart) {
          currentDate = addDays(currentDate, 7);
        }

        if (currentDate > weekEnd) {
          currentDate = addDays(currentDate, -7);
        }

        try {
          const [startHour, startMinute] = startTime.split(":").map(Number);
          const [endHour, endMinute] = endTime.split(":").map(Number);

          if (isNaN(startHour) || isNaN(startMinute) || isNaN(endHour) || isNaN(endMinute)) {
            throw new Error(`Invalid time format: start=${startTime}, end=${endTime}`);
          }

          if (!isEnrollmentSessionDate(enrollment, format(currentDate, "yyyy-MM-dd"))) {
            currentDate = addDays(currentDate, 1);
            continue;
          }

          const dateString = `${format(currentDate, "yyyy-MM-dd")}T${startTime}:00`;
          const sessionStartTime = fromZonedTime(dateString, "America/New_York");

          // Never backfill: a session created after its slot has passed is flipped to
          // Unconfirmed by markUnconfirmedSEFCron and counts as a missed exit form.
          if (sessionStartTime < now) {
            currentDate = addDays(currentDate, 1);
            continue;
          }

          if (
            sessionStartTime < startDate_asDate ||
            (enrollment.endDate && sessionStartTime > new Date(enrollment.endDate))
          ) {
            currentDate = addDays(currentDate, 1);
            continue;
          }

          const sessionKey = `${student.id}-${tutor.id}-${format(
            sessionStartTime,
            "yyyy-MM-dd-HH:mm",
          )}`;

          if (!scheduledSessions.has(sessionKey)) {
            if (meetingId) {
              await assertRoomFreeForSession(
                { meetingId, date: sessionStartTime.toISOString(), durationHours: duration || 1 },
                { enrollmentId: id },
              );
              if (
                sessionsToCreate.some(
                  (pending) =>
                    pending.meeting_id === meetingId &&
                    sessionsOverlap({ date: sessionStartTime, duration }, pending),
                ) &&
                meetingNames.get(meetingId) !== SHAREABLE_MEETING_NAME
              ) {
                throw new RoomConflictError();
              }
            }
            sessionsToCreate.push({
              enrollment_id: id,
              date: sessionStartTime.toISOString(),
              student_id: student.id,
              tutor_id: tutor.id,
              status: "Active",
              summary: summary || "",
              meeting_id: meetingId || null,
              duration: duration,
            });

            scheduledSessions.add(sessionKey);
          }
        } catch (err) {
          console.error("Error processing time for %s %s-%s:", day, startTime, endTime, err);
          await logError(err, { enrollment_id: id, day, startTime, endTime }, "session_error");
        }

        currentDate = addDays(currentDate, 1);
      }
    }

    if (sessionsToCreate.length > 0) {
      // A single slot that already has a row (unique_sessions: tutor_id, student_id, date)
      // used to fail the whole batch with a 409, so the week got no sessions at all (seen on
      // the 2026-11-01 run). Skip existing slots instead; only new rows are returned.
      const save = (rows: typeof sessionsToCreate) =>
        supabase.from(Table.Sessions).upsert(rows, {
          onConflict: "tutor_id,student_id,date",
          ignoreDuplicates: true,
        }).select(`
          *,
          student:Profiles!student_id(*),
          tutor:Profiles!tutor_id(*),
          meeting:Meetings!meeting_id(*)
        `);
      const { data, error } = await save(sessionsToCreate);
      if (!error) return (data ?? []).map(tableToInterfaceSessions);
      if (error.code !== "23P01") throw error;

      // A room can be taken between preflight and commit. Isolate the conflicting
      // row so one booking does not discard everyone else's sessions.
      const created: Session[] = [];
      for (const row of sessionsToCreate) {
        const result = await save([row]);
        if (result.error?.code === "23P01") {
          await logError(
            result.error,
            { enrollment_id: row.enrollment_id, date: row.date },
            "session_error",
          );
          continue;
        }
        if (result.error) throw result.error;
        created.push(...(result.data ?? []).map(tableToInterfaceSessions));
      }
      return created;
    }

    return [];
  } catch (error) {
    console.error("Error creating sessions:", error);
    await logError(error, { weekStartString, weekEndString }, "session_error");
    throw error;
  }
}
