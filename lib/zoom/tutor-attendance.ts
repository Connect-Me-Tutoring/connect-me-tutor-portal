/**
 * Decides whether a session's tutor was in its Zoom meeting while the session was on.
 *
 * Zoom only reports an email for signed-in participants, and display names are whatever
 * the person typed ("Alex", "Alex R.", "Alex Rivera (Tutor)"). So a participant counts as
 * the tutor when their email matches, or their display name contains the tutor's first
 * name as a whole word. The first name alone isn't trusted when it also appears in the
 * student's name; then the last name must appear too. A participant signed in with the
 * student's or parent's email is never the tutor. When unsure this returns false: a
 * missed reminder is better than one sent to a tutor who wasn't there.
 */

export type ZoomParticipantEvent = {
  name: string | null;
  email: string | null;
  action: string;
  timestamp: string;
};

export type TutorIdentity = {
  firstName: string | null;
  lastName: string | null;
  email: string | null;
};

export type StudentIdentity = {
  firstName: string | null;
  lastName: string | null;
  /** The student's and parent's emails. */
  emails: (string | null)[];
};

/** The Zoom webhook credits joins up to 45 minutes before a session's start to that session. */
export const EARLY_JOIN_GRACE_MS = 45 * 60 * 1000;
/** Sessions often run over; a leave this long after the scheduled end still counts. */
export const LATE_LEAVE_GRACE_MS = 2 * 60 * 60 * 1000;

const normalizeEmail = (email: string | null | undefined) => (email ?? "").trim().toLowerCase();

/** Lowercase words with accents removed: "José-Luis O'Neil" -> ["jose", "luis", "o", "neil"]. */
const nameTokens = (value: string | null | undefined): string[] =>
  (value ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Every token of `part` appears in `tokens` (so "Mary Ann" needs both words). */
const containsAll = (tokens: Set<string>, part: string[]) =>
  part.length > 0 && part.every((token) => tokens.has(token));

export function isTutorParticipant(
  participant: Pick<ZoomParticipantEvent, "name" | "email">,
  tutor: TutorIdentity,
  student: StudentIdentity | null,
): boolean {
  const participantEmail = normalizeEmail(participant.email);
  const tutorEmail = normalizeEmail(tutor.email);
  if (participantEmail && participantEmail === tutorEmail) return true;
  if (participantEmail && student?.emails.some((e) => normalizeEmail(e) === participantEmail)) {
    return false;
  }

  const first = nameTokens(tutor.firstName);
  const last = nameTokens(tutor.lastName);
  const displayed = new Set(nameTokens(participant.name));
  if (!containsAll(displayed, first)) return false;

  const studentName = new Set([
    ...nameTokens(student?.firstName),
    ...nameTokens(student?.lastName),
  ]);
  const firstIsDistinctive = first.join("").length >= 2 && !containsAll(studentName, first);
  return firstIsDistinctive || containsAll(displayed, last);
}

/**
 * Whether the tutor was in the meeting at some point between the session's start and end.
 * Events are judged by their own timestamps, so events left on a session that has since
 * been rescheduled don't count, and neither does a tutor who joined early and left
 * before the start.
 */
export function tutorAttended(
  events: ZoomParticipantEvent[],
  tutor: TutorIdentity,
  student: StudentIdentity | null,
  window: { start: Date; end: Date },
): boolean {
  const start = window.start.getTime();
  const end = window.end.getTime();
  const tutorEvents = events
    .filter((event) => isTutorParticipant(event, tutor, student))
    .map((event) => ({ action: event.action, at: new Date(event.timestamp).getTime() }))
    .filter(
      ({ at }) =>
        Number.isFinite(at) && at >= start - EARLY_JOIN_GRACE_MS && at <= end + LATE_LEAVE_GRACE_MS,
    )
    .sort((a, b) => a.at - b.at);

  // In the meeting at the start: their last event before it was a join.
  const beforeStart = tutorEvents.filter(({ at }) => at < start);
  if (beforeStart.at(-1)?.action === "joined") return true;

  // Joined during the session, or left after it started (so was there after the start).
  return tutorEvents.some(({ action, at }) => at >= start && (action === "left" || at <= end));
}
