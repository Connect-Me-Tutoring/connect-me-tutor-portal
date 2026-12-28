import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/server";
import { logError, logEvent } from "@/lib/posthog";
import { downloadZoomTranscript } from "@/lib/zoom/transcript-download";
import { getZoomTranscriptFiles } from "@/lib/zoom/transcript-files";
import { resolveTranscriptSession } from "@/lib/zoom/resolve-transcript-session.server";

export const TRANSCRIPT_BUCKET = "session-transcripts";
export const TRANSCRIPT_TABLE = "session_transcripts";
const MAX_ATTEMPTS = 8;
/** Longer than the function's 60s limit, so a live download is never claimed twice. */
const CLAIM_MS = 10 * 60 * 1000;
/** How long Zoom's download token works */
const TOKEN_LIFETIME_MS = 24 * 60 * 60 * 1000;
const BATCH = 10;
const EVENT = "zoom_transcript_error";

export const transcriptPath = (id: string) => `${id}.vtt`;

/** Untyped until `types/database.types.ts` is regenerated with `session_transcripts`. */
export const transcriptDb = async () => (await createAdminClient()) as unknown as SupabaseClient;

const iso = (ms = Date.now()) => new Date(ms).toISOString();

function check(error: unknown) {
  if (error) throw error;
}

/** Zoom gives each file its own times; fall back to the meeting's. */
function meetingTimes(object: Record<string, unknown>) {
  const start = typeof object.start_time === "string" ? object.start_time : "";
  const end = Date.parse(start) + Number(object.duration) * 60 * 1000;
  return { start, end: Number.isNaN(end) ? "" : iso(end) };
}

/**
 * Save a `recording.transcript_completed` notification as rows to download. Repeat
 * notifications add nothing. Throws on database errors so Zoom sends it again.
 */
export async function recordZoomTranscripts(body: {
  download_token?: unknown;
  payload?: { object?: Record<string, unknown> };
}): Promise<number> {
  const object = body.payload?.object;
  const files = getZoomTranscriptFiles(object);
  const token = typeof body.download_token === "string" ? body.download_token : "";
  if (!object?.uuid || !object.id || !token || !files.length) {
    await logError(
      new Error("Transcript notification is missing details"),
      { has_token: !!token, file_count: files.length },
      EVENT,
    );
    return 0;
  }

  const supabase = await transcriptDb();
  const meeting = meetingTimes(object);
  let saved = 0;
  for (const file of files) {
    const start = file.recordingStart ?? meeting.start;
    const end = file.recordingEnd ?? meeting.end;
    const match = await resolveTranscriptSession(String(object.id), start, end);
    if (match.status === "unknown_room") {
      await logEvent("zoom_transcript_ignored_unknown_room", { zoom_meeting_number: object.id });
      continue;
    }
    const credentials = { download_url: file.downloadUrl, download_token: token };
    const { error } = await supabase.from(TRANSCRIPT_TABLE).upsert(
      {
        zoom_file_id: file.id,
        zoom_meeting_uuid: String(object.uuid),
        zoom_meeting_number: String(object.id),
        recording_start: Number.isNaN(Date.parse(start)) ? null : start,
        recording_end: Number.isNaN(Date.parse(end)) ? null : end,
        session_id: match.status === "matched" ? match.sessionId : null,
        candidate_session_ids: match.status === "needs_review" ? match.candidateSessionIds : [],
        match_status: match.status,
        ...credentials,
      },
      { onConflict: "zoom_file_id", ignoreDuplicates: true },
    );
    check(error);
    // A repeat for a download that hasn't succeeded brings fresh credentials.
    const { error: refreshError } = await supabase
      .from(TRANSCRIPT_TABLE)
      .update({
        ...credentials,
        processing_status: "pending",
        attempts: 0,
        next_attempt_at: iso(),
        updated_at: iso(),
      })
      .eq("zoom_file_id", file.id)
      .eq("processing_status", "failed");
    check(refreshError);
    saved += 1;
  }
  return saved;
}

type DueRow = {
  id: string;
  attempts: number;
  download_url: string;
  download_token: string;
};

/** Download and store every transcript that is due. One failure doesn't stop the rest. */
export async function processPendingTranscripts() {
  const supabase = await transcriptDb();
  const result = { completed: 0, failed: 0 };
  const now = iso();
  const due = () => ["pending", "failed", "processing"];

  const { data: rows, error } = await supabase
    .from(TRANSCRIPT_TABLE)
    .select("id, attempts, download_url, download_token")
    .in("processing_status", due())
    .not("download_token", "is", null)
    .is("delete_requested_at", null)
    .lte("next_attempt_at", now)
    .lt("attempts", MAX_ATTEMPTS)
    .order("next_attempt_at")
    .limit(BATCH);
  check(error);

  for (const row of (rows ?? []) as DueRow[]) {
    const attempts = row.attempts + 1;
    try {
      // The conditions repeat so only one worker wins the row.
      const { data: claimed, error: claimError } = await supabase
        .from(TRANSCRIPT_TABLE)
        .update({
          processing_status: "processing",
          attempts,
          next_attempt_at: iso(Date.now() + CLAIM_MS),
          updated_at: iso(),
        })
        .eq("id", row.id)
        .in("processing_status", due())
        .lte("next_attempt_at", now)
        .select("id");
      check(claimError);
      if (!claimed?.length) continue;

      const text = await downloadZoomTranscript(row.download_url, row.download_token);
      const path = transcriptPath(row.id);
      const { error: uploadError } = await supabase.storage
        .from(TRANSCRIPT_BUCKET)
        .upload(path, new Blob([text], { type: "text/vtt" }), {
          contentType: "text/vtt",
          upsert: true,
        });
      check(uploadError);
      const { error: doneError } = await supabase
        .from(TRANSCRIPT_TABLE)
        .update({
          processing_status: "completed",
          storage_path: path,
          download_url: null,
          download_token: null,
          last_error: null,
          updated_at: iso(),
        })
        .eq("id", row.id);
      check(doneError);
      result.completed += 1;
    } catch (failure) {
      result.failed += 1;
      const message = failure instanceof Error ? failure.message : "Storing the transcript failed";
      await logError(failure, { transcript_id: row.id, attempts }, EVENT);
      const backoff = Math.min(5 * 2 ** (attempts - 1), 180) * 60 * 1000;
      const { error: failError } = await supabase
        .from(TRANSCRIPT_TABLE)
        .update({
          processing_status: "failed",
          last_error: message.slice(0, 500),
          next_attempt_at: iso(Date.now() + backoff),
          updated_at: iso(),
        })
        .eq("id", row.id);
      if (failError) await logError(failError, { transcript_id: row.id }, EVENT);
    }
  }
  return result;
}

/** Give up on downloads whose token has expired. */
export async function expireTranscriptDownloads() {
  const supabase = await transcriptDb();
  const { error } = await supabase
    .from(TRANSCRIPT_TABLE)
    .update({
      processing_status: "failed",
      download_url: null,
      download_token: null,
      last_error: "Zoom's download link expired before the transcript was saved",
      updated_at: iso(),
    })
    .in("processing_status", ["pending", "failed", "processing"])
    .not("download_token", "is", null)
    .lt("created_at", iso(Date.now() - TOKEN_LIFETIME_MS));
  check(error);
}

/** Queue transcripts past `TRANSCRIPT_RETENTION_DAYS`. Unset means they're kept. */
export async function queueExpiredTranscripts() {
  const days = Number(process.env.TRANSCRIPT_RETENTION_DAYS);
  if (!Number.isInteger(days) || days <= 0) return;
  const supabase = await transcriptDb();
  const { error } = await supabase
    .from(TRANSCRIPT_TABLE)
    .update({ delete_requested_at: iso(), updated_at: iso() })
    .is("delete_requested_at", null)
    .lt("created_at", iso(Date.now() - days * 24 * 60 * 60 * 1000));
  check(error);
}

/**
 * Remove the files of transcripts queued for deletion. The row stays, emptied, so a repeat
 * notification from Zoom can't bring the transcript back.
 */
export async function purgeDeletedTranscripts() {
  const supabase = await transcriptDb();
  const { data: rows, error } = await supabase
    .from(TRANSCRIPT_TABLE)
    .select("id")
    .not("delete_requested_at", "is", null)
    .neq("processing_status", "deleted")
    // Leave a download in progress alone until it finishes or its claim runs out.
    .or(`processing_status.neq.processing,next_attempt_at.lte."${iso()}"`)
    .limit(100);
  check(error);
  const ids = ((rows ?? []) as { id: string }[]).map(({ id }) => id);
  if (!ids.length) return 0;

  const { error: removeError } = await supabase.storage
    .from(TRANSCRIPT_BUCKET)
    .remove(ids.map(transcriptPath));
  check(removeError);
  const { error: updateError } = await supabase
    .from(TRANSCRIPT_TABLE)
    .update({
      processing_status: "deleted",
      storage_path: null,
      download_url: null,
      download_token: null,
      session_id: null,
      candidate_session_ids: [],
      updated_at: iso(),
    })
    .in("id", ids);
  check(updateError);
  return ids.length;
}
