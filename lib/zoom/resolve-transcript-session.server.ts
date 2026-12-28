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
const storedMeetingNumber = (value: string) => {
  const digits = value.replace(/\D+/g, "");
  return digits.length === 11
    ? `${digits.slice(0, 3)} ${digits.slice(3, 7)} ${digits.slice(7)}`
    : digits;
};

/**
 * Find the session for one transcript file. Query errors throw, so the caller can retry
 * rather than record the transcript as unmatched.
 */
export async function resolveTranscriptSession(
  zoomMeetingNumber: string,
  recordingStart: string,
  recordingEnd: string,
): Promise<TranscriptSessionMatch> {
  const startMs = Date.parse(recordingStart);
  const endMs = Date.parse(recordingEnd);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return { status: "unmatched" };

  const supabase = await createAdminClient();
  const { data: meeting, error: meetingError } = await supabase
    .from(Table.Meetings)
    .select("id")
    .eq("meeting_id", storedMeetingNumber(zoomMeetingNumber))
    .maybeSingle();
  if (meetingError) throw meetingError;
  if (!meeting) return { status: "unmatched" };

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
