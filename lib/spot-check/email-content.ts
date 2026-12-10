import { formatInTimeZone } from "date-fns-tz";
import type { SpotCheckEmailType } from "./decide";

/** Spot-check emails are dated in Eastern time so operations' day labels line up. */
export const SPOT_CHECK_TIME_ZONE = "America/New_York";

const SUBJECT_TITLES: Record<SpotCheckEmailType, string> = {
  did_not_happen: "Tutoring Session Did Not Happen",
  too_short: "Tutoring Session Too Short",
  revoke_marked_complete: "Hour Removed: Session Marked Complete",
  revoke_no_wait: "Hour Removed: No Session Detected",
  tutor_no_show: "Tutor No-Show Strike",
  late_cancel_warning: "Late Cancellation Warning",
  late_cancel_strike: "Late Cancellation Strike",
  emergency: "Emergency Session Cancellation",
};

/**
 * "Tutoring Session Did Not Happen - 12/01/26 - Tuesday". The weekday comes last so
 * operations can filter Gmail by day, and it's the session's day, not the send day.
 */
export function spotCheckSubject(type: SpotCheckEmailType, sessionStart: Date): string {
  const date = formatInTimeZone(sessionStart, SPOT_CHECK_TIME_ZONE, "MM/dd/yy");
  const weekday = formatInTimeZone(sessionStart, SPOT_CHECK_TIME_ZONE, "EEEE");
  return `${SUBJECT_TITLES[type]} - ${date} - ${weekday}`;
}

/** "Tuesday, 12/01" */
export function sessionDayLabel(sessionStart: Date): string {
  return formatInTimeZone(sessionStart, SPOT_CHECK_TIME_ZONE, "EEEE, MM/dd");
}

/** "4:00 PM ET" */
export function sessionTimeLabel(sessionStart: Date): string {
  return `${formatInTimeZone(sessionStart, SPOT_CHECK_TIME_ZONE, "h:mm a")} ET`;
}

/** 0 = Sunday … 6 = Saturday, in Eastern time; the key of spot_check_cc. */
export function sessionWeekday(sessionStart: Date): number {
  return Number(formatInTimeZone(sessionStart, SPOT_CHECK_TIME_ZONE, "i")) % 7;
}
