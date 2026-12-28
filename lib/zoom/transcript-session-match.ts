/**
 * Decides which session a Zoom recording belongs to, from the times it covers.
 *
 * Transcripts arrive well after the meeting, so the webhook's "what is happening now"
 * lookup doesn't apply. Join/leave rows aren't used either: in a shared room that lookup
 * credits the last 45 minutes of a session to the next one. These are minors'
 * conversations, so anything unclear goes to an admin instead of being guessed.
 */

export type SessionWindow = {
  id: string;
  /** Scheduled start, ISO */
  date: string;
  durationHours: number;
};

export type TranscriptSessionMatch =
  | { status: "matched"; sessionId: string }
  | { status: "needs_review"; candidateSessionIds: string[] }
  | { status: "unmatched" };

/** More of another session than this on the recording means its people may be on it. */
export const SESSION_OVERLAP_TOLERANCE_MS = 5 * 60 * 1000;

export function matchTranscriptSession(
  recordingStart: string,
  recordingEnd: string,
  sessions: SessionWindow[],
): TranscriptSessionMatch {
  const start = Date.parse(recordingStart);
  const end = Date.parse(recordingEnd);
  if (!(end > start)) return { status: "unmatched" };

  const candidates = sessions.flatMap((session) => {
    const sessionStart = Date.parse(session.date);
    const sessionEnd = sessionStart + session.durationHours * 60 * 60 * 1000;
    const overlap = Math.min(end, sessionEnd) - Math.max(start, sessionStart);
    return overlap > SESSION_OVERLAP_TOLERANCE_MS ? [{ id: session.id, overlap }] : [];
  });

  if (candidates.length === 0) return { status: "unmatched" };
  // A recording that is mostly outside the only session it touches may be another meeting.
  if (candidates.length === 1 && candidates[0].overlap >= (end - start) / 2) {
    return { status: "matched", sessionId: candidates[0].id };
  }
  return { status: "needs_review", candidateSessionIds: candidates.map(({ id }) => id) };
}
