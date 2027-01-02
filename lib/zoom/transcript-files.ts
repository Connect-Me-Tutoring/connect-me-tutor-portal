export type ZoomTranscriptFile = {
  id: string;
  downloadUrl: string;
  /** ISO times the recording covers; null when Zoom leaves them out */
  recordingStart: string | null;
  recordingEnd: string | null;
};

/** Select audio transcripts from a Zoom meeting recording notification. */
export function getZoomTranscriptFiles(object: unknown): ZoomTranscriptFile[] {
  if (!object || typeof object !== "object" || !("recording_files" in object)) return [];
  const files = object.recording_files;
  if (!Array.isArray(files)) return [];

  const transcripts = new Map<string, ZoomTranscriptFile>();
  for (const file of files) {
    if (!file || typeof file !== "object") continue;
    if (file.recording_type !== "audio_transcript" && file.file_type !== "TRANSCRIPT") continue;
    if (file.status && file.status !== "completed") continue;
    if (typeof file.id !== "string" || !file.id || typeof file.download_url !== "string") continue;
    if (!file.download_url) continue;
    transcripts.set(file.id, {
      id: file.id,
      downloadUrl: file.download_url,
      recordingStart: typeof file.recording_start === "string" ? file.recording_start : null,
      recordingEnd: typeof file.recording_end === "string" ? file.recording_end : null,
    });
  }
  return [...transcripts.values()];
}
