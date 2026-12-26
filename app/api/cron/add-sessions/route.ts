import { NextResponse } from "next/server";
import { addDays } from "date-fns";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { addSessionsForCron } from "@/lib/actions/session/generate-sessions.server";
import { getAllSessionsForCron } from "@/lib/actions/session/server.actions";
import { getAllActiveEnrollmentsForCron } from "@/lib/actions/enrollment/server.actions";
import { isCronRequestAuthorized } from "@/lib/security/cron";
import { getEasternWeekBounds } from "@/lib/utils";
import { logError } from "@/lib/posthog";
import { logUnauthorizedAccess } from "@/lib/security/log-unauthorized-access";
import { getEnrollmentSchedule, isEnrollmentSessionDate } from "@/lib/enrollment-schedule";
import { EASTERN_TIMEZONE, getEasternWeekDays } from "@/lib/utils/timezone";
import type { Enrollment, Session } from "@/types";

/** How many weeks after the coming one to search for sessions postponed out of it. */
const LOOKAHEAD_WEEKS = 4;

/** One Eastern week's sessions. Queried a week at a time to stay under the API's row limit. */
async function loadWeek(referenceDate: Date) {
  const { weekStart, weekEnd } = getEasternWeekBounds(referenceDate);
  const start = weekStart.toISOString();
  const end = weekEnd.toISOString();
  return { start, end, sessions: await getAllSessionsForCron(start, end) };
}
type Week = Awaited<ReturnType<typeof loadWeek>>;

/** Whether the enrollment's schedule has a session in the week (it hasn't ended, isn't off-week). */
function meetsInWeek(enrollment: Enrollment, week: Week) {
  const { day, startTime, endTime } = getEnrollmentSchedule(enrollment);
  const slot = getEasternWeekDays(new Date(week.start)).find((d) => d.day === day.toLowerCase());
  if (!slot || !startTime || !endTime || !enrollment.student?.id || !enrollment.tutor?.id) {
    return false;
  }
  const date = fromZonedTime(`${slot.date}T${startTime}:00`, EASTERN_TIMEZONE);
  return (
    isEnrollmentSessionDate(enrollment, slot.date) &&
    !(date < new Date(enrollment.startDate)) &&
    !(enrollment.endDate && date > new Date(enrollment.endDate))
  );
}

/** Whether a week's sessions were already generated, going by most enrollments having one. */
function isBuilt(week: Week, enrollments: Enrollment[]) {
  const scheduled = new Set(
    week.sessions.filter((session) => !session.isStandalone).map((session) => session.enrollmentId),
  );
  const expected = enrollments.filter((enrollment) => meetsInWeek(enrollment, week));
  const count = expected.filter((enrollment) => scheduled.has(enrollment.id)).length;
  return count > 0 && count * 2 >= expected.length;
}

function isOnRegularSlot(session: Session, enrollment: Enrollment | undefined) {
  if (!enrollment) return false;
  const { day, startTime } = getEnrollmentSchedule(enrollment);
  return (
    isEnrollmentSessionDate(
      enrollment,
      formatInTimeZone(session.date, EASTERN_TIMEZONE, "yyyy-MM-dd"),
    ) &&
    formatInTimeZone(session.date, EASTERN_TIMEZONE, "EEEE HH:mm").toLowerCase() ===
      `${day} ${startTime}`.toLowerCase()
  );
}

/**
 * Sessions that were most likely postponed out of the coming week, so it isn't filled again.
 * Nothing can have been postponed out of a week that isn't built yet. In a later week that is
 * built, a session on its regular slot is that week's own; in one that isn't, it was moved there.
 */
function findPostponedSessions(comingWeek: Week, laterWeeks: Week[], enrollments: Enrollment[]) {
  if (!isBuilt(comingWeek, enrollments)) return [];
  const byId = new Map(enrollments.map((enrollment) => [enrollment.id, enrollment]));
  return laterWeeks.flatMap((week) => {
    const built = isBuilt(week, enrollments);
    return week.sessions.filter(
      (session) =>
        !session.isStandalone &&
        !(built && isOnRegularSlot(session, byId.get(session.enrollmentId ?? ""))),
    );
  });
}

export async function GET(request: Request) {
  if (!isCronRequestAuthorized(request)) {
    await logUnauthorizedAccess(request, "cron/add-sessions");
    return new NextResponse("Unauthorized", { status: 401 });
  }

  try {
    // vercel.json fires this Sunday 00:00 UTC, which is still Saturday evening in
    // New York, so "now" falls in the week that is ending. Build the two weeks after it:
    // with only one, a tutor whose sessions for the week are done sees nothing upcoming
    // until the next run.
    const now = new Date();
    const [comingWeek, ...laterWeeks] = await Promise.all(
      Array.from({ length: 1 + LOOKAHEAD_WEEKS }, (_, i) => loadWeek(addDays(now, 1 + 7 * i))),
    );
    const followingWeek = laterWeeks[0];

    // The previous run normally built the coming week already, so this pass only fills in
    // enrollments added or resumed since.
    const comingEnrollments = await getAllActiveEnrollmentsForCron(comingWeek.end);
    const postponedSessions = findPostponedSessions(comingWeek, laterWeeks, comingEnrollments);
    const createdSessions = [
      ...(await addSessionsForCron(comingWeek.start, comingWeek.end, comingEnrollments, [
        ...comingWeek.sessions,
        ...postponedSessions,
      ])),
      ...(await addSessionsForCron(
        followingWeek.start,
        followingWeek.end,
        await getAllActiveEnrollmentsForCron(followingWeek.end),
        followingWeek.sessions,
      )),
    ];

    return NextResponse.json({
      success: true,
      createdCount: createdSessions.length,
      withoutLinkCount: createdSessions.filter((session) => !session.meeting).length,
    });
  } catch (error) {
    console.error("Cron job add-sessions failed:", error);
    await logError(error, {}, "cron_add_sessions_error");
    return NextResponse.json({ success: false, error: "Internal Server Error" }, { status: 500 });
  }
}
