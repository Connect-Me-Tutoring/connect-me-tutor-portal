import { describe, expect, it } from "vitest";
import { getZoomTranscriptFiles } from "./transcript-files";

describe("getZoomTranscriptFiles", () => {
  it("selects completed audio transcripts and deduplicates file IDs", () => {
    const transcript = {
      id: "transcript-1",
      recording_type: "audio_transcript",
      download_url: "https://example.test/transcript",
      status: "completed",
      recording_start: "2026-01-05T16:00:00Z",
      recording_end: "2026-01-05T17:00:00Z",
    };
    expect(
      getZoomTranscriptFiles({
        recording_files: [
          { id: "video", recording_type: "audio_only", download_url: "https://example.test/audio" },
          transcript,
          transcript,
          { ...transcript, id: "pending", status: "processing" },
        ],
      }),
    ).toEqual([
      {
        id: "transcript-1",
        downloadUrl: "https://example.test/transcript",
        recordingStart: "2026-01-05T16:00:00Z",
        recordingEnd: "2026-01-05T17:00:00Z",
      },
    ]);
  });

  it("ignores missing or malformed file lists", () => {
    expect(getZoomTranscriptFiles(null)).toEqual([]);
    expect(getZoomTranscriptFiles({ recording_files: "invalid" })).toEqual([]);
    expect(getZoomTranscriptFiles({ recording_files: [null, {}, { id: "missing-url" }] })).toEqual(
      [],
    );
  });
});
