import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import { Table } from "@/lib/supabase/tables";
import {
  matchTranscriptSession,
  type TranscriptSessionMatch,
} from "@/lib/zoom/transcript-session-match";

/** Sessions that started this long before the recording can still overlap it. */
const SESSION_LOOKBACK_MS = 24 * 60 * 60 * 1000;

/** `93034287023` → `930 3428 7023`, how `Meetings.meeting_id` is stored */
export const storedMeetingNumber = (value: string) => {
  const digits = value.replace(/\D+/g, "");
  if (digits.length <= 3) return digits;
  if (digits.length <= 7) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 7)} ${digits.slice(7)}`;
};

/** `unknown_room`: not one of our tutoring rooms, so its recording isn't kept */
export type TranscriptResolution = TranscriptSessionMatch | { status: "unknown_room" };

/**
 * Find the session for one transcript file. Query errors throw, so the caller can retry
 * rather than record the transcript as unmatched.
 */
export async function resolveTranscriptSession(
  zoomMeetingNumber: string,
  recordingStart: string,
  recordingEnd: string,
): Promise<TranscriptResolution> {
  const supabase = await createAdminClient();
  const { data: meeting, error: meetingError } = await supabase
    .from(Table.Meetings)
    .select("id")
    .eq("meeting_id", storedMeetingNumber(zoomMeetingNumber))
    .maybeSingle();
  if (meetingError) throw meetingError;
  if (!meeting) return { status: "unknown_room" };

  const startMs = Date.parse(recordingStart);
  const endMs = Date.parse(recordingEnd);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return { status: "unmatched" };

  // Not just "Active": the tutor has usually completed the session by now.
  const { data: sessions, error: sessionError } = await supabase
    .from(Table.Sessions)
    .select("id, date, duration")
    .eq("meeting_id", meeting.id)
    .in("status", ["Active", "Complete"])
    .gte("date", new Date(startMs - SESSION_LOOKBACK_MS).toISOString())
    .lte("date", new Date(endMs).toISOString());
  if (sessionError) throw sessionError;

  return matchTranscriptSession(
    recordingStart,
    recordingEnd,
    (sessions ?? []).flatMap(({ id, date, duration }) =>
      date ? [{ id, date, durationHours: Number(duration) || 0 }] : [],
    ),
  );
}
