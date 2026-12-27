import type { Database } from "@/types/database.types";
import type { CancelReason } from "./cancel-reason";
import { SPOT_CHECK_RULES as RULES } from "./rules";

type SessionStatus = Database["public"]["Enums"]["session_status"];

/** The eight emails a spot check can send. */
export type SpotCheckEmailType =
  | "did_not_happen"
  | "too_short"
  | "revoke_marked_complete"
  | "revoke_no_wait"
  | "tutor_no_show"
  | "late_cancel_warning"
  | "late_cancel_strike"
  | "emergency";

export type ZoomOutcome =
  | "skipped"
  | "ops_review"
  | "held"
  | "too_short"
  | "tutor_no_show"
  | "valid_no_show"
  | "revoke_marked_complete"
  | "revoke_no_wait"
  | "did_not_happen";

export type CancelOutcome =
  | "not_checked"
  | "cancel_on_time"
  | "late_cancel_warning"
  | "late_cancel_strike"
  | "emergency"
  | "emergency_ticket";

export type Decision<O extends string> = {
  outcome: O;
  /** Why, in a sentence, for the spot-check log and operations. */
  reason: string;
  email: SpotCheckEmailType | null;
  /** Who the email goes to. The tutor alone unless the student needs to know too. */
  recipients: "tutor" | "tutor_and_student" | null;
  revokeHour: boolean;
  strike: boolean;
  /** Open an operations ticket (3 active strikes, or repeated emergencies). */
  ticket: "strikes" | "emergencies" | null;
};

const none = <O extends string>(outcome: O, reason: string): Decision<O> => ({
  outcome,
  reason,
  email: null,
  recipients: null,
  revokeHour: false,
  strike: false,
  ticket: null,
});

/**
 * Minutes together a session needs to count: 30, or half the scheduled time for sessions
 * shorter than an hour (enrollments can be 30 or 45 minutes).
 */
export function heldMinutesFor(scheduledMinutes: number): number {
  if (!(scheduledMinutes > 0)) return RULES.heldMinutes;
  return Math.min(
    RULES.heldMinutes,
    Math.max(RULES.tooShortMinutes, Math.round(scheduledMinutes * RULES.heldShareOfShortSession)),
  );
}

/** Exit-form statuses that give the tutor a volunteer hour. */
export const HOUR_STATUSES: readonly SessionStatus[] = ["Complete", "Student Did Not Attend"];

/** Statuses the Zoom check never looks at (cancellations go through decideCancel). */
const NOT_ZOOM_CHECKED: readonly SessionStatus[] = [
  "Cancelled",
  "Rescheduled",
  "Sub-Request",
  "Expired",
  "Standalone",
  "Hour Revoked",
];

export type ZoomCheckInput = {
  status: SessionStatus;
  /** Zoom recorded anyone in this session's meeting. */
  hasZoomData: boolean;
  /** The session has a Zoom meeting attached in the portal. */
  meetingLinked: boolean;
  /** Zoom data came in for other sessions on the same day, so the webhook was working. */
  zoomWorkingThatDay: boolean;
  tutorMinutes: number;
  studentMinutes: number;
  togetherMinutes: number;
  tutorJoined: boolean;
  unknownPresent: boolean;
  /** The tutor's active strikes before this session. */
  activeStrikes: number;
  /** Scheduled length of the session in minutes (60 when unknown). */
  scheduledMinutes?: number;
};

/** The Zoom decision tree (Logic Spec, "Time together in Zoom decides the outcome"). */
export function decideZoom(input: ZoomCheckInput): Decision<ZoomOutcome> {
  const { status } = input;
  if (NOT_ZOOM_CHECKED.includes(status)) {
    return none("skipped", `Status ${status} isn't Zoom-checked.`);
  }

  if (!input.hasZoomData && !(input.meetingLinked && input.zoomWorkingThatDay)) {
    return none(
      "ops_review",
      input.meetingLinked
        ? "No Zoom data, and Zoom recorded no other sessions that day."
        : "No Zoom data, and the session has no Zoom meeting linked.",
    );
  }

  const claimsHour = HOUR_STATUSES.includes(status);
  // Zoom events only attach to a session while it's active and inside its scheduled time, so
  // a session held at another time has none. That isn't proof enough to take an hour away.
  if (!input.hasZoomData && claimsHour) {
    return none("ops_review", "The exit form claims the hour, but there's no Zoom data to check.");
  }

  // With no exit form either, no data while Zoom was working counts as nobody joining.
  const zoom = input.hasZoomData
    ? input
    : { ...input, tutorMinutes: 0, studentMinutes: 0, togetherMinutes: 0, tutorJoined: false };
  const heldMinutes = heldMinutesFor(input.scheduledMinutes ?? 60);

  if (zoom.togetherMinutes >= heldMinutes) {
    return none("held", `Together ${zoom.togetherMinutes} minutes.`);
  }

  // Someone unidentified was there: it may be the tutor or student under another name (for
  // example, rejoining from a phone), which makes every count below too low. A person checks
  // instead of the rules punishing anyone.
  if (zoom.unknownPresent) {
    return none(
      "ops_review",
      "Someone in the meeting couldn't be matched to the tutor or student.",
    );
  }

  if (zoom.togetherMinutes >= RULES.tooShortMinutes) {
    return {
      outcome: "too_short",
      reason: `Together only ${zoom.togetherMinutes} minutes; this session needed ${heldMinutes}.`,
      email: "too_short",
      recipients: "tutor_and_student",
      revokeHour: claimsHour,
      strike: false,
      ticket: null,
    };
  }

  if (zoom.studentMinutes >= RULES.waitMinutes && !zoom.tutorJoined) {
    const strikes = input.activeStrikes + 1;
    return {
      outcome: "tutor_no_show",
      reason: `The student waited ${zoom.studentMinutes} minutes and the tutor never joined.`,
      email: "tutor_no_show",
      recipients: "tutor",
      revokeHour: claimsHour,
      strike: true,
      ticket: strikes >= RULES.strikesForTicket ? "strikes" : null,
    };
  }

  // Both were there, but not together: likely a late tutor whose student had left. The
  // student did come, so neither "no-show" nor "the student never joined" would be true. If
  // both were there only briefly, the hour isn't earned either way (revoke_no_wait below).
  if (
    claimsHour &&
    zoom.tutorJoined &&
    zoom.studentMinutes > 0 &&
    Math.max(zoom.studentMinutes, zoom.tutorMinutes) >= RULES.waitMinutes
  ) {
    return none(
      "ops_review",
      `The student was there ${zoom.studentMinutes} minutes, but barely overlapped with the tutor.`,
    );
  }

  if (status === "Student Did Not Attend" && zoom.tutorMinutes >= RULES.waitMinutes) {
    return none("valid_no_show", `Student no-show; the tutor waited ${zoom.tutorMinutes} minutes.`);
  }

  if (status === "Complete" && zoom.tutorMinutes >= RULES.waitMinutes) {
    return {
      outcome: "revoke_marked_complete",
      reason: "Marked Complete, but the student never joined.",
      email: "revoke_marked_complete",
      recipients: "tutor",
      revokeHour: true,
      strike: false,
      ticket: null,
    };
  }

  if (claimsHour) {
    return {
      outcome: "revoke_no_wait",
      reason: `The exit form claims the hour, but the tutor waited only ${zoom.tutorMinutes} minutes.`,
      email: "revoke_no_wait",
      recipients: "tutor",
      revokeHour: true,
      strike: false,
      ticket: null,
    };
  }

  return {
    outcome: "did_not_happen",
    reason: "No real time together and no exit form yet.",
    email: "did_not_happen",
    recipients: "tutor_and_student",
    revokeHour: false,
    strike: false,
    ticket: null,
  };
}

export type CancelCheckInput = {
  reason: CancelReason;
  cancelledAt: Date;
  sessionStart: Date;
  /** Late cancels counted since the tutor's last late-cancel strike, within the window. */
  lateCancels: number;
  /** Emergency cancels counted since the last emergency ticket, within the window. */
  emergencies: number;
  activeStrikes: number;
};

/** The cancellation tree (Logic Spec, "Every late cancel gets an email"). */
export function decideCancel(input: CancelCheckInput): Decision<CancelOutcome> {
  const { reason } = input;
  if (reason === "student_portal" || reason === "no_show") {
    return none("not_checked", "Cancelled by the student, or a student no-show.");
  }

  const start = input.sessionStart.getTime();
  const at = input.cancelledAt.getTime();

  if (reason === "emergency" && at >= start - RULES.emergencyWindowMinutes * 60_000) {
    const count = input.emergencies + 1;
    const ticket = count >= RULES.emergenciesForTicket;
    return {
      outcome: ticket ? "emergency_ticket" : "emergency",
      reason: ticket
        ? `Emergency cancellation ${count} in ${RULES.counterWindowDays} days: operations checks in.`
        : `Emergency cancellation ${count} of ${RULES.emergenciesForTicket}.`,
      email: "emergency",
      recipients: "tutor",
      revokeHour: false,
      strike: false,
      ticket: ticket ? "emergencies" : null,
    };
  }

  if (at < start) return none("cancel_on_time", "Cancelled before the session started.");

  const count = input.lateCancels + 1;
  if (count >= RULES.lateCancelsForStrike) {
    const strikes = input.activeStrikes + 1;
    return {
      outcome: "late_cancel_strike",
      reason: `Late cancellation ${count} in ${RULES.counterWindowDays} days: strike.`,
      email: "late_cancel_strike",
      recipients: "tutor",
      revokeHour: false,
      strike: true,
      ticket: strikes >= RULES.strikesForTicket ? "strikes" : null,
    };
  }
  return {
    outcome: "late_cancel_warning",
    reason: "First late cancellation: warning, no strike.",
    email: "late_cancel_warning",
    recipients: "tutor",
    revokeHour: false,
    strike: false,
    ticket: null,
  };
}

/**
 * The later re-check of a session that failed its first Zoom check, once its exit form
 * claims an hour. Only acts when the form now claims an hour the Zoom data doesn't support.
 * A too-short session already told both people there's no hour, so its revoke sends no
 * second email.
 */
export function decideRevokeRecheck(input: ZoomCheckInput): Decision<ZoomOutcome> {
  if (!HOUR_STATUSES.includes(input.status)) {
    return none("skipped", "The exit form doesn't claim an hour.");
  }
  const decision = decideZoom(input);
  switch (decision.outcome) {
    case "revoke_marked_complete":
    case "revoke_no_wait":
      return decision;
    case "too_short":
    case "tutor_no_show":
      // Already emailed (and, for a no-show, struck) at the first check.
      return { ...decision, email: null, recipients: null, strike: false, ticket: null };
    default:
      return {
        ...decision,
        email: null,
        recipients: null,
        revokeHour: false,
        strike: false,
        ticket: null,
      };
  }
}
