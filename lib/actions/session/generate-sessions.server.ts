import "server-only";
import { format, parseISO } from "date-fns";
import { fromZonedTime } from "date-fns-tz";
import { isEnrollmentSessionDate } from "@/lib/enrollment-schedule";
import { logError } from "@/lib/posthog";
import { createAdminClient } from "@/lib/supabase/server";
import { Table } from "@/lib/supabase/tables";
import { getEasternWeekDays } from "@/lib/utils/timezone";
import { tableToInterfaceSessions } from "@/lib/utils/type-utils";
import type { Enrollment, Session } from "@/types";
import type { Database } from "@/types/database.types";
import { isRoomFree, loadRoomBookings } from "../meeting/room-conflicts.server";

type SessionInsert = Database["public"]["Tables"]["Sessions"]["Insert"] & { date: string };

/**
 * Records a session saved without its enrollment's Zoom link because the room was taken.
 * The session still exists, so the tutor and student see it and can be given another link.
 */
async function logMissingRoom(row: SessionInsert, meetingId: string | null | undefined) {
  await logError(
    new Error("Session created without a Zoom link: its room is already booked"),
    { enrollment_id: row.enrollment_id, meeting_id: meetingId, date: row.date },
    "session_error",
  );
}

/**
 * Add sessions for enrollments within the specified week range
 * @param weekStartString - ISO string (UTC instant) of the Eastern-time week start,
 *   e.g. from `getEasternWeekBounds()` — must already be a correct absolute instant.
 * @param weekEndString - ISO string (UTC instant) of the Eastern-time week end
 * @param enrollments - List of enrollments to create sessions for
 * @param sessions - Existing sessions to avoid duplicates
 * @returns Newly created sessions. When a room is already booked, the session is created with
 *   no meeting instead of being skipped.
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
    const weekStart = parseISO(weekStartString);
    const weekEnd = parseISO(weekEndString);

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

    const sessionsToCreate: SessionInsert[] = [];
    const bookings = await loadRoomBookings({ from: weekStart, to: weekEnd });

    // When enrollments share a room and time, the oldest keeps the link.
    const byAge = [...enrollments].sort((a, b) =>
      (a.createdAt ?? "").localeCompare(b.createdAt ?? ""),
    );
    for (const enrollment of byAge) {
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
      const dayLower = day.toLowerCase();

      for (const { date: sessionDay, day: weekday } of getEasternWeekDays(weekStart)) {
        if (weekday !== dayLower) continue;

        try {
          const [startHour, startMinute] = startTime.split(":").map(Number);
          const [endHour, endMinute] = endTime.split(":").map(Number);

          if (isNaN(startHour) || isNaN(startMinute) || isNaN(endHour) || isNaN(endMinute)) {
            throw new Error(`Invalid time format: start=${startTime}, end=${endTime}`);
          }

          if (!isEnrollmentSessionDate(enrollment, sessionDay)) {
            continue;
          }

          const dateString = `${sessionDay}T${startTime}:00`;
          const sessionStartTime = fromZonedTime(dateString, "America/New_York");

          // Never backfill: a session created after its slot has passed is flipped to
          // Unconfirmed by markUnconfirmedSEFCron and counts as a missed exit form.
          if (sessionStartTime < now) {
            continue;
          }

          if (
            sessionStartTime < startDate_asDate ||
            (enrollment.endDate && sessionStartTime > new Date(enrollment.endDate))
          ) {
            continue;
          }

          const sessionKey = `${student.id}-${tutor.id}-${format(
            sessionStartTime,
            "yyyy-MM-dd-HH:mm",
          )}`;

          if (!scheduledSessions.has(sessionKey)) {
            const roomFree =
              !meetingId ||
              isRoomFree(bookings, meetingId, { date: sessionStartTime, duration: duration || 1 });
            const row: SessionInsert = {
              enrollment_id: id,
              date: sessionStartTime.toISOString(),
              student_id: student.id,
              tutor_id: tutor.id,
              status: "Active",
              summary: summary || "",
              meeting_id: roomFree ? meetingId || null : null,
              duration: duration,
            };
            sessionsToCreate.push(row);
            if (row.meeting_id) {
              bookings.sessions.push({
                id: "",
                meetingId: row.meeting_id,
                date: row.date,
                duration: duration || 1,
                enrollmentId: id,
              });
            }
            if (!roomFree) await logMissingRoom(row, meetingId);

            scheduledSessions.add(sessionKey);
          }
        } catch (err) {
          console.error("Error processing time for %s %s-%s:", day, startTime, endTime, err);
          await logError(err, { enrollment_id: id, day, startTime, endTime }, "session_error");
        }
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

      // A room was taken between loading the bookings and saving. Save rows one by one so a
      // single conflict costs one session its link rather than failing the whole week.
      // Rows without a link go first: until an enrollment's session exists, the database still
      // reserves its weekly slot, which would cost the enrollment sharing its room the link too.
      const rows = [
        ...sessionsToCreate.filter((row) => !row.meeting_id),
        ...sessionsToCreate.filter((row) => row.meeting_id),
      ];
      const created: Session[] = [];
      for (const row of rows) {
        let result = await save([row]);
        if (result.error?.code === "23P01") {
          await logMissingRoom(row, row.meeting_id);
          result = await save([{ ...row, meeting_id: null }]);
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
