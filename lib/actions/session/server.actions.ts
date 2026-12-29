"use server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Enrollment, Meeting, Session } from "@/types";
import type { Database } from "@/types/database.types";

type SessionStatus = Database["public"]["Enums"]["session_status"];
import { Client } from "@upstash/qstash";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import {
  applySessionScope,
  requireAdmin,
  requireAuthenticatedProfile,
  requireEnrollmentAccess,
  requireSessionAccess,
  requireSessionAccessById,
  requireStudentProfileAccess,
  requireTutorProfileAccess,
} from "../auth/authz.server";
import { Profile } from "@/types";
import { getMeeting } from "../meeting/server.actions";
import { createServerClient } from "../../supabase/server";
import { Table } from "../../supabase/tables";
import {
  getParticipationBySessionId,
  getParticipantEventCountsBySessionIds,
} from "../zoom.server.actions";
import { normalizeZoomParticipationEvents } from "@/lib/zoom/participation-normalize";
import { tableToInterfaceEnrollments, tableToInterfaceSessions } from "../../utils/type-utils";
import {
  deleteScheduledEmailBeforeSessions,
  sendStudentSessionCancellationEmail,
  sendTutorSessionCancellationEmail,
  updateScheduledEmailBeforeSessions,
} from "../email/server.actions";
import { logDestructiveActivity, logError, logEvent } from "@/lib/posthog";
import { isEnrollmentSessionDate } from "@/lib/enrollment-schedule";
import {
  buildSessionDeletionSnapshot,
  SESSION_DELETION_AUDIT_SELECT,
} from "@/lib/audit/deletion-audit";

import { startOfWeek, endOfWeek, subDays, parseISO, format, addDays } from "date-fns"; // Only use date-fns

import * as DateFNS from "date-fns-tz";
import { ZoomSessionResolution } from "./actions";
import { assertRoomFreeForSession } from "../meeting/room-conflicts.server";
import { getErrorMessage } from "@/lib/utils/error";
import { getEasternWeekDays } from "@/lib/utils/timezone";
const { fromZonedTime } = DateFNS;

async function isSessioninPastWeek(enrollmentId: string, midWeek: Date) {
  const supabase = await createClient();

  const midLastWeek = subDays(midWeek, 7);

  const startOfLastWeek: Date = startOfWeek(midLastWeek);
  const endOfLastWeek: Date = endOfWeek(midLastWeek);

  const { data, error } = await supabase
    .from("Sessions")
    .select("*")
    .gte("date", startOfLastWeek.toISOString())
    .lte("date", endOfLastWeek.toISOString())
    .eq("enrollment_id", enrollmentId);

  if (error) throw error;

  return Object.keys(data).length > 0;
}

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

    const sessionsToCreate: any[] = [];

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

          if (sessionStartTime < startDate_asDate) {
            throw new Error("Session occurs before start date");
          }

          const sessionKey = `${student.id}-${tutor.id}-${format(
            sessionStartTime,
            "yyyy-MM-dd-HH:mm",
          )}`;

          if (!scheduledSessions.has(sessionKey)) {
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
      }
    }

    if (sessionsToCreate.length > 0) {
      // A single slot that already has a row (unique_sessions: tutor_id, student_id, date)
      // used to fail the whole batch with a 409, so the week got no sessions at all (seen on
      // the 2026-11-01 run). Skip existing slots instead; only new rows are returned.
      const { data, error } = await supabase.from(Table.Sessions).upsert(sessionsToCreate, {
        onConflict: "tutor_id,student_id,date",
        ignoreDuplicates: true,
      }).select(`
          *,
          student:Profiles!student_id(*),
          tutor:Profiles!tutor_id(*),
          meeting:Meetings!meeting_id(*)
          `);

      if (error) throw error;

      if (data) {
        const createdSessions: Session[] = data.map((session: any) =>
          tableToInterfaceSessions(session),
        );
        return createdSessions;
      }
    }

    return [];
  } catch (error) {
    console.error("Error creating sessions:", error);
    await logError(error, { weekStartString, weekEndString }, "session_error");
    throw error;
  }
}

/**
 * Normalize meeting ID by keeping only digits for comparison.
 * Handles stored or incoming formats with spaces, dashes, etc.
 * @param meetingId - Meeting ID in any human-formatted style
 * @returns Digits-only meeting ID
 */
function normalizeMeetingId(meetingId: string): string {
  return meetingId.replace(/\D+/g, "");
}

/**
 * Format a normalized Zoom meeting number into spaced storage format.
 * Example: "93034287023" -> "930 3428 7023"
 */
function formatMeetingIdForStorage(normalizedMeetingId: string): string {
  if (!normalizedMeetingId) return "";
  if (normalizedMeetingId.length <= 3) return normalizedMeetingId;
  if (normalizedMeetingId.length <= 7) {
    return `${normalizedMeetingId.slice(0, 3)} ${normalizedMeetingId.slice(3)}`;
  }

  return `${normalizedMeetingId.slice(0, 3)} ${normalizedMeetingId.slice(3, 7)} ${normalizedMeetingId.slice(7)}`;
}

/**
 * Resolve `Meetings` row where the stored Zoom numeric id matches `normalizedSearch`
 * after applying the spaced storage format used in the Meetings table.
 */
async function findMeetingRecordByNormalizedZoomNumber(
  supabase: SupabaseClient,
  normalizedSearch: string,
): Promise<{ id: string; meeting_id: string } | null> {
  const formattedSearch = formatMeetingIdForStorage(normalizedSearch);
  const { data: meetingRecord, error } = await supabase
    .from(Table.Meetings)
    .select("id, meeting_id")
    .eq("meeting_id", formattedSearch)
    .maybeSingle();

  if (error) {
    console.error("Error fetching meeting for Zoom webhook:", error);
    await logError(error, { normalized_search: normalizedSearch }, "session_error");
    return null;
  }

  return meetingRecord ?? null;
}

/**
 * Find a meeting by normalized meeting_id (handles spaces in stored format)
 * @param zoomMeetingNumber - Zoom meeting number (e.g., "96691315547")
 * @returns Meeting record or null if not found
 */
export async function findMeetingByNormalizedId(
  zoomMeetingNumber: string,
): Promise<{ id: string; meeting_id: string } | null> {
  try {
    const supabase = await createClient();
    const normalizedSearch = normalizeMeetingId(zoomMeetingNumber);

    // Fetch all meetings and filter by normalized meeting_id
    const { data: meetings, error } = await supabase.from(Table.Meetings).select("id, meeting_id");

    if (error) {
      console.error("Error fetching meetings:", error);
      await logError(error, { zoom_meeting_number: zoomMeetingNumber }, "session_error");
      return null;
    }

    if (!meetings || meetings.length === 0) {
      return null;
    }

    // Find meeting where normalized meeting_id matches
    const matchingMeeting = meetings.find((meeting) => {
      const normalizedStored = normalizeMeetingId(meeting.meeting_id || "");
      return normalizedStored === normalizedSearch;
    });

    return matchingMeeting || null;
  } catch (error) {
    console.error("Error finding meeting by normalized ID:", error);
    await logError(error, { zoom_meeting_number: zoomMeetingNumber }, "session_error");
    return null;
  }
}

/**
 * Get active session by meeting ID (UUID from Meetings table)
 * Finds the closest active session to the current time that is in the past
 * @param meetingID - Meeting UUID (from Meetings.id)
 * @returns Array of active sessions (closest to current time, in the past) or empty array if not found
 */
export async function getActiveSessionFromMeetingID(meetingID: string) {
  const supabase = await createServerClient();
  const now = new Date().toISOString();

  const { data, error } = await supabase
    .from(Table.Sessions)
    .select("*")
    .eq("meeting_id", meetingID)
    .eq("status", "Active")
    .lte("date", now) // Only sessions in the past (date <= current time)
    .order("date", { ascending: false }) // Most recent first
    .limit(1); // Get the closest one to now

  if (error) {
    console.error("Error fetching session:", error);
    await logError(error, { meeting_id: meetingID }, "session_error");
    return [];
  }

  return data || [];
}

export async function cancelSession(session: Session, actor: "tutor" | "student") {
  const authSupabase = await createClient();
  const adminSupabase = await createAdminClient();

  const { data: existingSession, error: existingSessionError } = await authSupabase
    .from(Table.Sessions)
    .select("id, tutor_id, student_id")
    .eq("id", session.id)
    .single();

  if (existingSessionError || !existingSession) {
    console.error("Error loading session before cancellation:", existingSessionError);
    await logError(
      existingSessionError ?? new Error("Session not found before cancellation"),
      {
        session_id: session.id,
      },
      "session_error",
    );
    throw existingSessionError ?? new Error("Session not found");
  }

  await requireSessionAccess(existingSession);

  const { error } = await adminSupabase
    .from(Table.Sessions)
    .update({
      status: "Cancelled",
      session_exit_form: session.session_exit_form ?? null,
    })
    .eq("id", session.id);

  if (error) {
    console.error("Error cancelling session:", error);
    await logError(error, { session_id: session.id, actor }, "session_error");
    throw error;
  }

  try {
    const sessionDate = session.date ? format(new Date(session.date), "MMMM d, yyyy") : "";
    const sessionTime = session.date ? format(new Date(session.date), "h:mm a") : "";
    const studentName =
      `${session.student?.firstName ?? ""} ${session.student?.lastName ?? ""}`.trim() || "Student";
    const tutorName =
      `${session.tutor?.firstName ?? ""} ${session.tutor?.lastName ?? ""}`.trim() || "Your Tutor";
    const reason = session.session_exit_form || undefined;

    if (actor === "tutor" && session.student?.email) {
      await sendStudentSessionCancellationEmail(
        { studentName, tutorName, sessionDate, sessionTime, reason },
        session.student.email,
      );
    } else if (actor === "student" && session.tutor?.email) {
      // Student cancelled -> notify the tutor.
      await sendTutorSessionCancellationEmail(
        { tutorName, studentName, sessionDate, sessionTime, reason },
        session.tutor.email,
      );
    }
  } catch (emailError) {
    console.error("Failed to send cancellation email:", emailError);
    await logError(emailError, { session_id: session.id, actor }, "session_error");
  }

  return { ...session, status: "Cancelled" as const };
}

export async function removeSessionServer(sessionId: string, updateEmail: boolean = true) {
  const auth = await requireAdmin();
  const supabase = await createAdminClient();

  const { error: notificationError } = await supabase
    .from(Table.Notifications)
    .delete()
    .eq("session_id", sessionId);

  if (notificationError) throw notificationError;

  const { error: participantEventError } = await supabase
    .from("zoom_participant_events")
    .update({ session_id: null })
    .eq("session_id", sessionId);

  if (participantEventError) throw participantEventError;

  const { data: deletedSession, error: sessionError } = await supabase
    .from(Table.Sessions)
    .delete()
    .eq("id", sessionId)
    .select(SESSION_DELETION_AUDIT_SELECT)
    .maybeSingle();

  if (sessionError) throw sessionError;

  // Already deleted (e.g. another admin got there first): nothing new to audit, but the
  // scheduled reminder cleanup below is still safe to run.
  if (deletedSession) {
    await logDestructiveActivity({
      actor: {
        type: "user",
        userId: auth.user.id,
        profileId: auth.profile.id,
        role: auth.profile.role,
      },
      source: "removeSessionServer",
      reason: "manual_session_deletion",
      resourceType: "session",
      resourceId: sessionId,
      deletedObject: buildSessionDeletionSnapshot(deletedSession),
    });
  }

  if (updateEmail) {
    await deleteScheduledEmailBeforeSessions(sessionId);
  }
}

/**
 * Map Zoom webhook `payload.object` to app session: meeting number → normalized match on
 * `Meetings.meeting_id` → `Sessions.meeting_id` = `Meetings.id`.
 */
export async function resolveAppSessionFromZoomWebhookObject(
  payloadObject: Record<string, unknown> | null | undefined,
): Promise<ZoomSessionResolution> {
  const raw = payloadObject?.id ?? payloadObject?.meeting_number;
  const meetingNumber = raw !== undefined && raw !== null ? String(raw) : undefined;
  const uuidRaw = payloadObject?.uuid;
  const zoomMeetingUuid = uuidRaw !== undefined && uuidRaw !== null ? String(uuidRaw) : undefined;

  if (!meetingNumber) {
    return {
      zoomMeetingNumber: undefined,
      zoomMeetingUuid,
      meetingsRowId: null,
      storedMeetingId: null,
      appSessionId: null,
    };
  }

  const resolved = await resolvePortalSessionForZoomMeetingNumber(meetingNumber);
  if (!resolved) {
    return {
      zoomMeetingNumber: meetingNumber,
      zoomMeetingUuid,
      meetingsRowId: null,
      storedMeetingId: null,
      appSessionId: null,
    };
  }

  return {
    zoomMeetingNumber: meetingNumber,
    zoomMeetingUuid,
    meetingsRowId: resolved.meetingRecord.id,
    storedMeetingId: resolved.meetingRecord.meeting_id,
    appSessionId: resolved.sessionId,
  };
}

/** Zoom sends join/leave before the scheduled start; allow attribution slightly early */
const ZOOM_WEBHOOK_EARLY_JOIN_MS = 45 * 60 * 1000;
/** Only consider portal sessions whose start time is within this lookback (hours) */
const ZOOM_WEBHOOK_SESSION_LOOKBACK_HOURS = 24;

export type ZoomWebhookMeetingResolution = {
  meetingRecord: { id: string; meeting_id: string };
  sessionId: string | null;
};

/**
 * For Zoom webhooks: resolve the portal `Meetings` row by numeric Zoom meeting id
 * (`payload.object.id`) using normalized `Meetings.meeting_id`, then find an
 * `Active` `Sessions` row for `Meetings.id` = `Sessions.meeting_id` whose scheduled
 * window contains the current instant. Sessions are loaded with an inner join to
 * `Meetings` so rows always match the FK relationship.
 * Uses the service role so this works without a logged-in user (webhook context).
 */
export async function resolvePortalSessionForZoomMeetingNumber(
  zoomMeetingNumber: string,
): Promise<ZoomWebhookMeetingResolution | null> {
  const supabase = await createAdminClient();
  const normalizedSearch = normalizeMeetingId(zoomMeetingNumber);

  const meetingRecord = await findMeetingRecordByNormalizedZoomNumber(supabase, normalizedSearch);

  if (!meetingRecord) {
    return null;
  }

  const nowMs = Date.now();
  const lookbackIso = new Date(
    nowMs - ZOOM_WEBHOOK_SESSION_LOOKBACK_HOURS * 60 * 60 * 1000,
  ).toISOString();
  // Zoom meeting links are reused across many enrollments, so a single meeting_id
  // can have far more than `limit(40)` sessions scheduled weeks/months out. Without
  // this upper bound, ordering by date DESC returns the furthest-future sessions,
  // crowding out the one actually happening now.
  const upperBoundIso = new Date(nowMs + ZOOM_WEBHOOK_EARLY_JOIN_MS).toISOString();

  const { data: sessions, error: sessionError } = await supabase
    .from(Table.Sessions)
    .select(
      `
      id,
      date,
      duration,
      meeting_id,
      status,
      meeting:Meetings!meeting_id!inner(id, meeting_id)
    `,
    )
    .eq("meeting_id", meetingRecord.id)
    .eq("status", "Active")
    .not("date", "is", null)
    .gte("date", lookbackIso)
    .lte("date", upperBoundIso)
    .order("date", { ascending: false })
    .limit(40);

  if (sessionError) {
    console.error("Error fetching sessions for Zoom webhook:", sessionError);
    await logError(
      sessionError,
      {
        zoom_meeting_number: zoomMeetingNumber,
        meetings_row_id: meetingRecord.id,
      },
      "session_error",
    );
    return { meetingRecord, sessionId: null };
  }

  if (!sessions?.length) {
    return { meetingRecord, sessionId: null };
  }

  const durationMs = (durationHours: number) =>
    Math.max(0, Number(durationHours) || 0) * 60 * 60 * 1000;

  for (const s of sessions) {
    const startMs = new Date(s.date as string).getTime();
    const endMs = startMs + durationMs(s.duration as number);
    const effectiveStart = startMs - ZOOM_WEBHOOK_EARLY_JOIN_MS;
    if (nowMs >= effectiveStart && nowMs <= endMs) {
      return { meetingRecord, sessionId: s.id as string };
    }
  }

  return { meetingRecord, sessionId: null };
}

export async function getSessions(start: string, end: string): Promise<Session[]> {
  try {
    await requireAdmin();
    const supabase = await createAdminClient();

    const { data: sessionData, error: sessionError } = await supabase
      .from(Table.Sessions)
      .select(
        `*,
         meeting:Meetings!meeting_id(*),
          student:Profiles!student_id(*),
          tutor:Profiles!tutor_id(*)
        `,
      )
      .gt("date", start)
      .lt("date", end);

    if (sessionError) throw sessionError;

    const sessions: Session[] = sessionData
      .filter((session: any) => session.student && session.tutor)
      .map((session: any) => tableToInterfaceSessions(session));

    return sessions;
  } catch (error) {
    console.error("Error fetching sessions: ", error);
    await logError(error, { start, end }, "session_error");
    throw error;
  }
}

/**
 * Number of sessions marked "Complete" between `startDate` and `endDate` (inclusive ISO
 * timestamps). Counts in the database with `head: true` so no rows come back over the wire.
 *
 * The `!inner` joins mirror the student/tutor filter `getAllSessions` applies when it builds
 * the schedule, so this count can never exceed the session count shown next to it.
 */
export async function getCompletedSessionsCount(
  startDate: string,
  endDate: string,
): Promise<number> {
  await requireAdmin();
  const supabase = await createClient();

  try {
    const { count, error } = await supabase
      .from(Table.Sessions)
      .select("id, student:Profiles!student_id!inner(id), tutor:Profiles!tutor_id!inner(id)", {
        count: "exact",
        head: true,
      })
      .eq("status", "Complete")
      .gte("date", startDate)
      .lte("date", endDate);

    if (error) throw error;

    return count ?? 0;
  } catch (error) {
    console.error("Error counting completed sessions: ", error);
    await logError(error, { startDate, endDate }, "session_error");
    throw error;
  }
}

export async function getAllSessionsServer(
  startDate?: string,
  endDate?: string,
  orderBy?: string,
  ascending?: boolean,
) {
  await requireAdmin();
  const supabase = await createClient();
  try {
    let query = supabase.from(Table.Sessions).select(`
      *,
      meeting:Meetings!meeting_id(*),
      student:Profiles!student_id(*),
      tutor:Profiles!tutor_id(*)
    `);

    if (startDate) {
      query = query.gte("date", startDate);
    }
    if (endDate) {
      query = query.lte("date", endDate);
    }

    if (orderBy && ascending !== undefined) {
      query = query.order(orderBy, { ascending });
    }

    const { data, error } = await query;

    if (error) {
      console.error("Error fetching student sessions:", error.message);
      await logError(error, { startDate, endDate, orderBy, ascending }, "session_error");
      throw error;
    }

    const sessions: Session[] = await Promise.all(
      data
        .filter((session: any) => session.student && session.tutor)
        .map((session: any): Session => tableToInterfaceSessions(session)),
    );

    return sessions;
  } catch (error) {
    console.error("Error fetching sessions", error);
    await logError(error, { startDate, endDate, orderBy, ascending }, "session_error");
    return [];
  }
}

export async function getAllSessionsForCron(
  startDate?: string,
  endDate?: string,
  orderBy?: string,
  ascending?: boolean,
) {
  // Cron context has no user session; callers must gate with isCronRequestAuthorized.
  const supabase = await createAdminClient();
  try {
    let query = supabase.from(Table.Sessions).select(`
      *,
      meeting:Meetings!meeting_id(*),
      student:Profiles!student_id(*),
      tutor:Profiles!tutor_id(*)
    `);

    if (startDate) {
      query = query.gte("date", startDate);
    }
    if (endDate) {
      query = query.lte("date", endDate);
    }

    if (orderBy && ascending !== undefined) {
      query = query.order(orderBy, { ascending });
    }

    const { data, error } = await query;

    if (error) {
      console.error("Error fetching sessions for cron:", error.message);
      throw error;
    }

    const sessions: Session[] = data
      .filter((session: any) => session.student && session.tutor)
      .map((session: any): Session => tableToInterfaceSessions(session));

    return sessions;
  } catch (error) {
    console.error("Error fetching sessions for cron", error);
    throw error;
  }
}

export async function getAllSessions(
  startDate?: string,
  endDate?: string,
  options?: {
    orderBy?: {
      field: string;
      ascending: boolean;
    };
  },
): Promise<Session[]> {
  try {
    const { profile } = await requireAuthenticatedProfile();
    const supabase = await createClient();

    let query = supabase.from(Table.Sessions).select(`
      *,
      meeting:Meetings!meeting_id(*),
      student:Profiles!student_id(*),
      tutor:Profiles!tutor_id(*)
    `);

    query = applySessionScope(query, profile);

    if (startDate) {
      query = query.gte("date", startDate);
    }
    if (endDate) {
      query = query.lte("date", endDate);
    }

    if (options && options.orderBy) {
      query = query.order(options.orderBy.field, {
        ascending: options.orderBy.ascending,
      });
    }

    const { data, error } = await query;

    if (error) {
      console.error("Error fetching student sessions:", error.message);
      await logError(error, { startDate, endDate, profile_id: profile.id }, "session_error");
      throw error;
    }

    const sessions: Session[] = data
      .filter((session: any) => session.student && session.tutor)
      .map((session: any) => tableToInterfaceSessions(session));

    return sessions;
  } catch (error) {
    console.error("Error fetching sessions", error);
    await logError(error, { startDate, endDate }, "session_error");
    return [];
  }
}

export async function updateSessionParticipantion(meetingID: string) {}

function profileLabelForActivity(p: Profile | null): string {
  if (!p) return "Unknown";
  const name = `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim();
  if (name) return name;
  if (p.email) return p.email;
  return "Unknown";
}

export type EnrollmentActivitySessionRow = {
  id: string;
  date: string;
  status: string | null;
  meetingTitle: string;
  meetingId: string;
  zoomEventCount: number;
};

export type EnrollmentSessionsActivityData = {
  enrollment: {
    id: string;
    summary: string;
    frequency: string;
    paused: boolean;
    studentName: string;
    tutorName: string;
  };
  sessions: EnrollmentActivitySessionRow[];
};

/**
 * Enrollment header plus all portal sessions for that enrollment, with Zoom log counts.
 */
export async function getEnrollmentSessionsActivityData(
  enrollmentId: string,
): Promise<EnrollmentSessionsActivityData | null> {
  try {
    if (!enrollmentId) return null;
    await requireEnrollmentAccess(enrollmentId);
    const supabase = await createClient();

    const { data: enRow, error: enErr } = await supabase
      .from(Table.Enrollments)
      .select(
        `
        id,
        summary,
        frequency,
        paused,
        student:Profiles!student_id(*),
        tutor:Profiles!tutor_id(*)
      `,
      )
      .eq("id", enrollmentId)
      .single();

    if (enErr || !enRow) {
      console.error("getEnrollmentSessionsActivityData enrollment:", enErr);
      await logError(
        enErr ?? new Error("Enrollment not found"),
        { enrollment_id: enrollmentId },
        "session_error",
      );
      return null;
    }

    if (!enRow.student || !enRow.tutor) {
      console.error("getEnrollmentSessionsActivityData: enrollment missing student or tutor");
      await logError(
        new Error("Enrollment missing student or tutor"),
        {
          enrollment_id: enrollmentId,
        },
        "session_error",
      );
      return null;
    }

    const en = tableToInterfaceEnrollments(enRow);

    const { data: sessRows, error: sErr } = await supabase
      .from(Table.Sessions)
      .select(
        `
        id,
        date,
        status,
        meeting:Meetings!meeting_id(name, meeting_id)
      `,
      )
      .eq("enrollment_id", enrollmentId)
      .order("date", { ascending: false })
      .limit(150);

    if (sErr) {
      console.error("getEnrollmentSessionsActivityData sessions:", sErr);
      await logError(sErr, { enrollment_id: enrollmentId }, "session_error");
      throw sErr;
    }

    const sessionIds = (sessRows || []).map((r: { id: string }) => r.id);
    const counts = await getParticipantEventCountsBySessionIds(sessionIds);

    const sessions: EnrollmentActivitySessionRow[] = (sessRows || []).map((r: any) => {
      const m = Array.isArray(r.meeting) ? r.meeting[0] : r.meeting;
      return {
        id: r.id,
        date: r.date ?? "",
        status: r.status,
        meetingTitle: m?.name || "Meeting",
        meetingId: m?.meeting_id || "",
        zoomEventCount: counts[r.id] ?? 0,
      };
    });

    return {
      enrollment: {
        id: en.id,
        summary: en.summary,
        frequency: en.frequency,
        paused: en.paused,
        studentName: profileLabelForActivity(en.student),
        tutorName: profileLabelForActivity(en.tutor),
      },
      sessions,
    };
  } catch (error) {
    console.error("getEnrollmentSessionsActivityData:", error);
    await logError(error, { enrollment_id: enrollmentId }, "session_error");
    return null;
  }
}

export interface ParticipationEvent {
  id: string;
  participantId: string;
  name: string;
  email: string;
  action: "joined" | "left";
  timestamp: string;
  /** Present when join was inferred (e.g. first webhook was a leave). */
  inferred?: boolean;
  /** Join timestamp was before the scheduled session start. */
  joinedBeforeScheduledStart?: boolean;
}

export interface ParticipationSummary {
  id: string;
  name: string;
  email: string;
  totalDuration: number;
  joinCount: number;
  currentlyInMeeting: boolean;
  firstJoined: string;
  lastActivity: string;
  hadInferredJoin?: boolean;
  joinedBeforeScheduledStart?: boolean;
}

export interface ParticipationData {
  session: {
    id: string;
    /** Portal enrollment this session belongs to, if any. */
    enrollmentId: string | null;
    meetingTitle: string;
    meetingId: string;
    startTime: string;
    endTime: string | null;
    totalDuration: number;
  };
  events: ParticipationEvent[];
  participantSummaries: ParticipationSummary[];
  /** Present when `?enrollmentId=` matches this session's enrollment. */
  enrollmentBreakdown?: {
    enrollment: {
      id: string;
      summary: string;
      frequency: string;
      studentName: string;
      tutorName: string;
    };
    sessions: EnrollmentActivitySessionRow[];
  };
  /** `?enrollmentId=` was sent but does not match this session (or enrollment missing). */
  enrollmentQueryMismatch?: boolean;
}

export async function getParticipationData(
  sessionId: string,
  enrollmentIdFromSearch?: string | null,
): Promise<ParticipationData | null> {
  try {
    if (!sessionId) {
      return null;
    }

    // Get session details to calculate meeting end time
    const session = await getSessionById(sessionId, { skipAccessCheck: true });

    if (!session) {
      return null;
    }

    await requireSessionAccess(session);

    const participationRecords = await getParticipationBySessionId(sessionId);

    const sessionStartTime = session.date ? new Date(session.date) : new Date();
    const sessionEndTime = session.duration
      ? new Date(sessionStartTime.getTime() + session.duration * 60 * 60 * 1000)
      : null;

    const { events, participantSummaries } = normalizeZoomParticipationEvents(
      participationRecords,
      { sessionStart: sessionStartTime, sessionEnd: sessionEndTime },
    );

    const base: ParticipationData = {
      session: {
        id: session.id,
        enrollmentId: session.enrollmentId,
        meetingTitle: session.meeting?.name || "Tutoring Session",
        meetingId: session.meeting?.meetingId || "",
        startTime: session.date,
        endTime: sessionEndTime?.toISOString() || null,
        totalDuration: Math.round((session.duration || 0) * 60),
      },
      events,
      participantSummaries,
    };

    const q = enrollmentIdFromSearch?.trim();
    if (!q) {
      return base;
    }

    if (!session.enrollmentId || q !== session.enrollmentId) {
      return { ...base, enrollmentQueryMismatch: true };
    }

    const activity = await getEnrollmentSessionsActivityData(session.enrollmentId);
    if (!activity) {
      return { ...base, enrollmentQueryMismatch: true };
    }

    return {
      ...base,
      enrollmentBreakdown: {
        enrollment: {
          id: activity.enrollment.id,
          summary: activity.enrollment.summary,
          frequency: activity.enrollment.frequency,
          studentName: activity.enrollment.studentName,
          tutorName: activity.enrollment.tutorName,
        },
        sessions: activity.sessions,
      },
    };
  } catch (error) {
    console.error("Error fetching participation data:", error);
    await logError(
      error,
      {
        session_id: sessionId,
        enrollment_id_from_search: enrollmentIdFromSearch,
      },
      "session_error",
    );
    return null;
  }
}

export async function getSessionById(
  sessionId: string,
  options?: { skipAccessCheck?: boolean },
): Promise<Session | null> {
  try {
    const supabase = await createClient();

    const { data: sessionData, error: sessionError } = await supabase
      .from(Table.Sessions)
      .select(
        `
        *,
        tutor:Profiles!tutor_id(*),
        student:Profiles!student_id(*),
        meeting:Meetings!meeting_id(*)
      `,
      )
      .eq("id", sessionId)
      .single();

    if (sessionError || !sessionData) {
      console.error("Error fetching session:", sessionError);
      await logError(
        sessionError ?? new Error("Session not found"),
        { session_id: sessionId },
        "session_error",
      );
      return null;
    }

    const session: Session = tableToInterfaceSessions(sessionData);

    if (!options?.skipAccessCheck) {
      await requireSessionAccess(session);
    }

    return session;
  } catch (error) {
    console.error("Error fetching session by ID:", error);
    await logError(error, { session_id: sessionId }, "session_error");
    return null;
  }
}

export async function getTutorSessions(
  profileId: string,
  params: {
    startDate?: string;
    endDate?: string;
    status?: SessionStatus | SessionStatus[];
    orderBy?: string;
    ascending?: boolean;
  },
): Promise<Session[]> {
  await requireTutorProfileAccess(profileId);
  const supabase = await createClient();
  const { startDate, endDate, status, orderBy, ascending } = params ? params : {};

  let query = supabase
    .from(Table.Sessions)
    .select(
      `
     *,
     meeting:Meetings!meeting_id(*),
     student:Profiles!student_id(*),
     tutor:Profiles!tutor_id(*)
    `,
    )
    .eq("tutor_id", profileId);

  if (startDate) {
    query = query.gte("date", startDate);
  }
  if (endDate) {
    query = query.lte("date", endDate);
  }

  if (status) {
    if (Array.isArray(status)) {
      query = query.in("status", status);
    } else {
      query = query.eq("status", status);
    }
  }

  if (orderBy && ascending !== undefined) {
    query = query.order(orderBy, { ascending });
  }

  const [{ data, error }, { data: enrollments }] = await Promise.all([
    query,
    supabase.from(Table.Enrollments).select("id, student_id, end_date").eq("tutor_id", profileId),
  ]);

  if (error) {
    console.error("Error fetching student sessions:", error.message);
    await logError(error, { profile_id: profileId, startDate, endDate, status }, "session_error");
    throw error;
  }

  const now = Date.now();
  const validStudentIds = new Set<string>();
  const enrollmentEndDates = new Map<string, number>();

  for (const e of enrollments ?? []) {
    const endMs = e.end_date ? new Date(e.end_date).getTime() : null;
    if (e.student_id && (endMs === null || endMs >= now)) {
      validStudentIds.add(e.student_id);
    }
    if (e.id && endMs !== null) {
      enrollmentEndDates.set(e.id, endMs);
    }
  }

  const sessions: Session[] = data
    .filter((row: any) => {
      if (!row.student || !row.tutor) return false;
      if (row.student.status !== "Active") return false;
      if (!validStudentIds.has(row.student.id)) return false;
      if (row.enrollment_id && enrollmentEndDates.has(row.enrollment_id) && row.date) {
        if (new Date(row.date).getTime() > enrollmentEndDates.get(row.enrollment_id)!) {
          return false;
        }
      }
      return true;
    })
    .map((session: any) => tableToInterfaceSessions(session));

  return sessions;
}

export async function getStudentSessions(
  profileId: string,
  params?: {
    startDate?: string;
    endDate?: string;
    status?: SessionStatus | SessionStatus[];
    orderBy?: string;
    ascending?: boolean;
  },
): Promise<Session[]> {
  await requireStudentProfileAccess(profileId);
  const supabase = await createClient();
  const { startDate, endDate, status, orderBy, ascending } = params ? params : {};

  let query = supabase
    .from(Table.Sessions)
    .select(
      `
      *,
      student:Profiles!student_id(*),
      tutor:Profiles!tutor_id(*),
      meeting:Meetings!meeting_id(*)
    `,
    )
    .eq("student_id", profileId);

  if (startDate) {
    query = query.gte("date", startDate);
  }
  if (endDate) {
    query = query.lte("date", endDate);
  }

  if (status) {
    if (Array.isArray(status)) {
      query = query.in("status", status);
    } else {
      query = query.eq("status", status);
    }
  }

  if (orderBy && ascending !== undefined) {
    query = query.order(orderBy, { ascending });
  }

  const { data, error } = await query;

  if (error) {
    console.error("Error fetching student sessions:", error.message);
    await logError(error, { profile_id: profileId, startDate, endDate, status }, "session_error");
    throw error;
  }

  const sessions: Session[] = data
    .filter((session) => session.meeting && session.tutor_id && session.student_id)
    .map((session: any) => tableToInterfaceSessions(session));

  return sessions;
}

export async function rescheduleSession(
  sessionId: string,
  newDate: any,
  meetingId: string,
  tutorid?: string,
) {
  const existing = await getSessionById(sessionId);
  if (!existing) {
    throw new Error("Session not found");
  }
  // No meetingId means the session keeps its current room, which still has to be free at
  // the new time.
  const roomId = meetingId || existing.meeting?.id;
  if (roomId) {
    await assertRoomFreeForSession(
      { meetingId: roomId, date: newDate, durationHours: existing.duration || 1 },
      { sessionId, enrollmentId: existing.enrollmentId },
    );
  }
  const supabase = await createClient();
  try {
    const { data: sessionData, error } = await supabase
      .from(Table.Sessions)
      .update({
        date: newDate,
        meeting_id: meetingId,
      })
      .eq("id", sessionId)
      .select(
        `*,
        tutor:Profiles!tutor_id(*),
        student:Profiles!student_id(*),
        meeting:Meetings!meeting_id(*)`,
      )
      .single();

    if (error) throw error;

    // The session has already moved, so a notification failure must not surface as a
    // failed reschedule. previous_date comes from the pre-update row; sessionData.date
    // is already the new date.
    const { error: notificationError } = await supabase.from("Notifications").insert({
      session_id: sessionId,
      previous_date: existing.date,
      suggested_date: newDate,
      tutor_id: sessionData.tutor_id,
      student_id: sessionData.student_id,
      type: "RESCHEDULE_REQUEST",
      status: "Active",
    });

    if (notificationError) {
      await logError(
        notificationError,
        { function: "rescheduleSession", step: "notification", session_id: sessionId },
        "session_error",
      );
    }
    if (sessionData) {
      return tableToInterfaceSessions(sessionData);
    }
  } catch (error) {
    console.error("Unable to reschedule", error);
    await logError(error, { session_id: sessionId, newDate, meetingId, tutorid }, "session_error");
    throw error;
  }
}
export type EditSessionResult = { ok: true; session: Session } | { ok: false; error: string };

const EDIT_SESSION_FALLBACK_ERROR = "Couldn't update the session. Please try again.";

/**
 * Tutor edit of a session's date and Zoom link. Writes only those two columns: duration and
 * participants are admin-only (guard_session_columns), so resending them from a stale client
 * copy made tutor saves fail. Returns the outcome instead of throwing because Next.js redacts
 * thrown server-action errors in production, which would hide e.g. the room-taken message.
 */
export async function editSession(
  sessionId: string,
  date: string,
  meetingId: string,
): Promise<EditSessionResult> {
  try {
    const requestedDate = new Date(date);
    if (!date || Number.isNaN(requestedDate.getTime())) {
      return { ok: false, error: "Please choose a valid date and time." };
    }
    if (!meetingId) {
      return { ok: false, error: "Please choose a Zoom link." };
    }

    const supabase = await createClient();
    const { data: existing, error: existingError } = await supabase
      .from(Table.Sessions)
      .select("id, tutor_id, enrollment_id, status, duration")
      .eq("id", sessionId)
      .maybeSingle();

    if (existingError) throw existingError;
    if (!existing) return { ok: false, error: "Session not found." };

    // Only the session's tutor (or an admin) may edit it, not its student.
    await requireSessionAccess({ tutor_id: existing.tutor_id });

    if (existing.status !== "Active") {
      return { ok: false, error: "Only active sessions can be edited." };
    }

    await assertRoomFreeForSession(
      { meetingId, date: requestedDate.toISOString(), durationHours: existing.duration || 1 },
      { sessionId, enrollmentId: existing.enrollment_id },
    );

    const { data, error } = await supabase
      .from(Table.Sessions)
      .update({ date: requestedDate.toISOString(), meeting_id: meetingId })
      .eq("id", sessionId)
      // Repeat the Active check in the write: the session may have been cancelled or completed
      // (another tab, the SEF) since it was read above.
      .eq("status", "Active")
      .select(
        `*,
        tutor:Profiles!tutor_id(*),
        student:Profiles!student_id(*),
        meeting:Meetings!meeting_id(*)`,
      )
      .maybeSingle();

    if (error) throw error;
    if (!data) return { ok: false, error: "Only active sessions can be edited." };

    const session = tableToInterfaceSessions(data);

    // The edit is saved; a reminder reschedule failure must not report it as failed.
    try {
      await updateScheduledEmailBeforeSessions(session.id);
    } catch (emailError) {
      console.error("Session edited, but reminder update failed:", emailError);
      await logError(emailError, { session_id: sessionId }, "email_error").catch(console.error);
    }

    return { ok: true, session };
  } catch (error) {
    console.error("Unable to edit session:", error);
    await logError(error, { session_id: sessionId, date, meetingId }, "session_error").catch(
      console.error,
    );
    return { ok: false, error: getErrorMessage(error, EDIT_SESSION_FALLBACK_ERROR) };
  }
}

export async function addStandaloneSession(
  session: Session,
  scheduleEmail: boolean = true,
  details?: {
    student?: Profile;
    tutor?: Profile;
    meeting?: Meeting;
  },
): Promise<void> {
  const { profile } = await requireAuthenticatedProfile();
  if (profile.role !== "Admin") {
    const tutorId = session.tutor?.id;
    if (!tutorId || profile.id !== tutorId) {
      throw new Error("Unauthorized");
    }
  }
  if (session.meeting?.id && session.date) {
    await assertRoomFreeForSession(
      {
        meetingId: session.meeting.id,
        date: session.date,
        durationHours: session.duration || 1,
      },
      { enrollmentId: session.enrollmentId },
    );
  }
  const supabase = await createClient();

  try {
    const newSession = {
      date: session.date,
      enrollment_id: session.enrollmentId || null, //omdependent of enrollment date
      student_id: session.student?.id,
      tutor_id: session.tutor?.id,
      status: session.status || "Active",
      summary: session.summary,
      meeting_id: session.meeting?.id,
      duration: session.duration || 1,
      is_standalone: true,
      is_first_session: session.isFirstSession ?? false,
    };

    const { data, error } = await supabase
      .from(Table.Sessions)
      .insert(newSession)
      .select(
        `*,
        tutor:Profiles!tutor_id(*),
        student:Profiles!student_id(*),
        meeting:Meetings!meeting_id(*)`,
      )
      .single();

    if (error) throw error;
    if (!data) throw new Error("Unable to create session");

    // Reminders are sent by the send-session-reminders cron once the session is 20 minutes out.
  } catch (error) {
    console.error("Unable to add one session", error);
    await logError(
      error,
      { session_id: session.id, student_id: session.student?.id, tutor_id: session.tutor?.id },
      "session_error",
    );
    throw error;
  }
}

/**
 * Sessions whose tutor never submitted a session exit form are left Unconfirmed
 * rather than Cancelled, so an unfilled form stays distinguishable from a session
 * the tutor actually called off.
 */
export async function markUnconfirmedSEFCron() {
  const supabase = await createAdminClient();
  const now = new Date();
  const fortyEightHoursAgo = new Date(now.getTime() - 48 * 60 * 60 * 1000).toISOString();

  // First, fetch sessions that are still missing an exit form
  const { data: sessions, error: fetchError } = await supabase
    .from("Sessions")
    .select("id")
    .eq("status", "Active")
    .lt("date", fortyEightHoursAgo);

  if (fetchError) {
    return { success: false, error: fetchError.message, unconfirmed: 0 };
  }

  if (!sessions || sessions.length === 0) {
    return { success: true, error: undefined, unconfirmed: 0 };
  }

  // Then update them
  const { error: updateError } = await supabase
    .from("Sessions")
    .update({ status: "Unconfirmed" })
    .eq("status", "Active")
    .lt("date", fortyEightHoursAgo);

  if (updateError) {
    return { success: false, error: updateError.message, unconfirmed: 0 };
  }

  return { success: true, error: undefined, unconfirmed: sessions.length };
}

export async function updateSessionsStatus(sessionIds: string[], status: SessionStatus) {
  try {
    const supabase = await createClient();
    const { error } = await supabase.from(Table.Sessions).update({ status }).in("id", sessionIds);

    if (error) throw error;
  } catch (error) {
    console.error("Error updating sessions status:", error);
    await logError(error, { session_ids: sessionIds, status }, "session_error");
    throw error;
  }
}

export async function updateSession(updatedSession: Session, updateEmail: boolean = true) {
  try {
    const {
      id,
      status,
      tutor,
      student,
      date,
      duration,
      summary,
      meeting,
      session_exit_form,
      isQuestionOrConcern,
      isFirstSession,
    } = updatedSession;
    const supabase = await requireSessionAccessById(id);
    const { data, error } = await supabase
      .from(Table.Sessions)
      .update({
        status: status,
        student_id: student?.id,
        tutor_id: tutor?.id,
        date: date,
        duration: duration,
        summary: summary,
        meeting_id: meeting?.id,
        session_exit_form: session_exit_form,
        is_question_or_concern: isQuestionOrConcern,
        is_first_session: isFirstSession,
      })
      .eq("id", id)
      .select(
        `*,
        tutor:Profiles!tutor_id(*),
        student:Profiles!student_id(*),
        meeting:Meetings!meeting_id(*)`,
      )
      .single();

    // Throw rather than return null: callers ignore the return value, so a null
    // here showed a success toast for writes the DB rejected (e.g. guard triggers).
    if (error) throw error;
    if (!data) throw new Error("No data returned when updating session");

    const newSession: Session = tableToInterfaceSessions(data);

    // The session is already saved. Reminder cleanup must not turn that into a save failure.
    if (updateEmail) {
      try {
        await updateScheduledEmailBeforeSessions(newSession.id);
      } catch (error) {
        console.error("Session saved, but reminder cleanup failed:", error);
        await logError(error, { session_id: id }, "email_error").catch(console.error);
      }
    }

    if (newSession.status === "Complete") {
      await logEvent("session_exit_form_saved", {
        session_id: newSession.id,
        tutor_id: newSession.tutor?.id,
        late: Date.now() > new Date(newSession.date).getTime() + 48 * 60 * 60 * 1000,
      }).catch(console.error);
    }

    return newSession;
  } catch (error) {
    console.error("Unable to update session");
    await logError(error, { session_id: updatedSession.id }, "session_error");
    throw error;
  }
}
