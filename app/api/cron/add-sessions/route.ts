import { NextResponse } from "next/server";
import { addDays } from "date-fns";
import { addSessionsForCron, getAllSessionsForCron } from "@/lib/actions/session/server.actions";
import { getAllActiveEnrollmentsForCron } from "@/lib/actions/enrollment/server.actions";
import { isCronRequestAuthorized } from "@/lib/security/cron";
import { getEasternWeekBounds } from "@/lib/utils";
import { logError } from "@/lib/posthog";
import { logUnauthorizedAccess } from "@/lib/security/log-unauthorized-access";
import type { Session } from "@/types";

const POSTPONED_LOOKAHEAD_DAYS = 21;

/**
 * Creates the week's missing sessions. Enrollments with a session in the week, or in
 * `alsoScheduled`, are skipped.
 */
async function buildWeek(
  { weekStart, weekEnd }: { weekStart: Date; weekEnd: Date },
  alsoScheduled: Session[] = [],
) {
  const start = weekStart.toISOString();
  const end = weekEnd.toISOString();
  const enrollments = await getAllActiveEnrollmentsForCron(end);
  const sessions = await getAllSessionsForCron(start, end);
  return addSessionsForCron(start, end, enrollments, [...sessions, ...alsoScheduled]);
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
    const comingWeek = getEasternWeekBounds(addDays(now, 1));
    const followingWeek = getEasternWeekBounds(addDays(now, 8));

    // The previous run already built the coming week, so this pass only fills in enrollments
    // added or resumed since. The following week isn't built yet, so a generated session
    // dated after the coming week was most likely postponed out of it: don't recreate it.
    const laterSessions = await getAllSessionsForCron(
      followingWeek.weekStart.toISOString(),
      addDays(followingWeek.weekEnd, POSTPONED_LOOKAHEAD_DAYS).toISOString(),
    );
    const postponedSessions = laterSessions.filter((session) => !session.isStandalone);

    const createdSessions = [
      ...(await buildWeek(comingWeek, postponedSessions)),
      ...(await buildWeek(followingWeek)),
    ];

    return NextResponse.json({
      success: true,
      createdCount: createdSessions.length,
    });
  } catch (error) {
    console.error("Cron job add-sessions failed:", error);
    await logError(error, {}, "cron_add_sessions_error");
    return NextResponse.json({ success: false, error: "Internal Server Error" }, { status: 500 });
  }
}
