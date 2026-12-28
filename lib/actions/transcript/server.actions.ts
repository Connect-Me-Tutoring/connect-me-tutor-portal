"use server";

import { z } from "zod";
import { requireAdmin } from "@/lib/actions/auth/authz.server";
import { logError, logEvent } from "@/lib/posthog";
import { Table } from "@/lib/supabase/tables";
import {
  purgeDeletedTranscripts,
  TRANSCRIPT_BUCKET,
  TRANSCRIPT_TABLE,
  transcriptDb,
} from "@/lib/zoom/session-transcripts.server";
import { storedMeetingNumber } from "@/lib/zoom/resolve-transcript-session.server";

const id = z.string().uuid();
const EVENT = "zoom_transcript_error";

export type TranscriptSessionOption = { id: string; label: string };

export type TranscriptListRow = {
  id: string;
  recordingStart: string | null;
  matchStatus: "matched" | "needs_review" | "unmatched";
  processingStatus: "pending" | "processing" | "completed" | "failed";
  lastError: string | null;
  session: TranscriptSessionOption | null;
  /** Sessions an admin can assign an unmatched or flagged transcript to */
  options: TranscriptSessionOption[];
};

type Person = { first_name: string | null; last_name: string | null } | null;
type SessionRow = {
  id: string;
  date: string | null;
  meeting_id: string | null;
  tutor: Person;
  student: Person;
};
type Row = {
  id: string;
  recording_start: string | null;
  zoom_meeting_number: string;
  session_id: string | null;
  candidate_session_ids: string[];
  match_status: TranscriptListRow["matchStatus"];
  processing_status: TranscriptListRow["processingStatus"];
  last_error: string | null;
};

const SESSION_SELECT = `id, date, meeting_id,
  tutor:Profiles!tutor_id(first_name, last_name),
  student:Profiles!student_id(first_name, last_name)`;
const DAY_MS = 24 * 60 * 60 * 1000;

const name = (person: Person) =>
  [person?.first_name, person?.last_name].filter(Boolean).join(" ") || "Unknown";

function option(session: SessionRow): TranscriptSessionOption {
  const when = session.date
    ? new Date(session.date).toLocaleString("en-US", {
        timeZone: "America/New_York",
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "No date";
  return {
    id: session.id,
    label: `${when} ET · ${name(session.tutor)} with ${name(session.student)}`,
  };
}

/** The newest 100 transcripts, or only those waiting for an admin to assign them. */
export async function getTranscripts(onlyUnassigned = false): Promise<TranscriptListRow[]> {
  await requireAdmin();
  const supabase = await transcriptDb();
  let query = supabase
    .from(TRANSCRIPT_TABLE)
    .select(
      "id, recording_start, zoom_meeting_number, session_id, candidate_session_ids, match_status, processing_status, last_error",
    )
    .is("delete_requested_at", null)
    .order("created_at", { ascending: false })
    .limit(100);
  if (onlyUnassigned) query = query.neq("match_status", "matched");
  const { data, error } = await query;
  if (error) {
    await logError(error, {}, EVENT);
    throw new Error("Unable to load transcripts");
  }
  const rows = (data ?? []) as Row[];

  const sessionsById = async (ids: string[]) => {
    if (!ids.length) return [];
    const result = await supabase.from(Table.Sessions).select(SESSION_SELECT).in("id", ids);
    if (result.error) throw new Error("Unable to load sessions");
    return result.data as unknown as SessionRow[];
  };
  const known = new Map(
    (
      await sessionsById(
        rows.flatMap((row) => [
          ...(row.session_id ? [row.session_id] : []),
          ...row.candidate_session_ids,
        ]),
      )
    ).map((session) => [session.id, option(session)]),
  );

  return Promise.all(
    rows.map(async (row) => {
      let options = row.candidate_session_ids.flatMap((key) => known.get(key) ?? []);
      // Nothing overlapped: offer the room's sessions from a day either side.
      if (row.match_status !== "matched" && !options.length && row.recording_start) {
        const at = Date.parse(row.recording_start);
        const { data: nearby, error: nearbyError } = await supabase
          .from(Table.Sessions)
          .select(`${SESSION_SELECT}, meeting:Meetings!meeting_id!inner(meeting_id)`)
          .eq("meeting.meeting_id", storedMeetingNumber(row.zoom_meeting_number))
          .gte("date", new Date(at - DAY_MS).toISOString())
          .lte("date", new Date(at + DAY_MS).toISOString())
          .order("date");
        if (nearbyError) throw new Error("Unable to load sessions");
        options = (nearby as unknown as SessionRow[]).map(option);
      }
      return {
        id: row.id,
        recordingStart: row.recording_start,
        matchStatus: row.match_status,
        processingStatus: row.processing_status,
        lastError: row.last_error,
        session: (row.session_id && known.get(row.session_id)) || null,
        options,
      };
    }),
  );
}

export async function getTranscriptText(transcriptId: string): Promise<string> {
  const { profile } = await requireAdmin();
  const supabase = await transcriptDb();
  const { data: row, error } = await supabase
    .from(TRANSCRIPT_TABLE)
    .select("storage_path")
    .eq("id", id.parse(transcriptId))
    .is("delete_requested_at", null)
    .maybeSingle();
  if (error || !row?.storage_path) throw new Error("Transcript is not available");
  const file = await supabase.storage.from(TRANSCRIPT_BUCKET).download(row.storage_path);
  if (file.error) {
    await logError(file.error, { transcript_id: transcriptId }, EVENT);
    throw new Error("Unable to open the transcript");
  }
  // Who read a minor's conversation is worth knowing.
  await logEvent("zoom_transcript_viewed", { transcript_id: transcriptId }, profile.id);
  return file.data.text();
}

export async function assignTranscript(transcriptId: string, sessionId: string) {
  const { profile } = await requireAdmin();
  const supabase = await transcriptDb();
  const { data, error } = await supabase
    .from(TRANSCRIPT_TABLE)
    .update({
      session_id: id.parse(sessionId),
      candidate_session_ids: [],
      match_status: "matched",
      updated_at: new Date().toISOString(),
    })
    .eq("id", id.parse(transcriptId))
    .is("delete_requested_at", null)
    .select("id");
  if (error || !data?.length) throw new Error("Unable to assign the transcript");
  await logEvent(
    "zoom_transcript_assigned",
    { transcript_id: transcriptId, session_id: sessionId },
    profile.id,
  );
}

export async function deleteTranscript(transcriptId: string) {
  const { profile } = await requireAdmin();
  const supabase = await transcriptDb();
  const { error } = await supabase
    .from(TRANSCRIPT_TABLE)
    .update({ delete_requested_at: new Date().toISOString() })
    .eq("id", id.parse(transcriptId));
  if (error) throw new Error("Unable to delete the transcript");
  await logEvent("zoom_transcript_deleted", { transcript_id: transcriptId }, profile.id);
  // The cron finishes the job if this fails or a download is still running.
  try {
    await purgeDeletedTranscripts();
  } catch (purgeError) {
    await logError(purgeError, { transcript_id: transcriptId }, EVENT);
  }
}
