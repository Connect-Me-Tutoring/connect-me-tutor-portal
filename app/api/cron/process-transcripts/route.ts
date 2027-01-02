import { NextRequest, NextResponse } from "next/server";
import { isCronRequestAuthorized } from "@/lib/security/cron";
import { logError, logEvent } from "@/lib/posthog";
import { logUnauthorizedAccess } from "@/lib/security/log-unauthorized-access";
import {
  expireTranscriptDownloads,
  processPendingTranscripts,
  purgeDeletedTranscripts,
  queueExpiredTranscripts,
} from "@/lib/zoom/session-transcripts.server";

export const dynamic = "force-dynamic";

/** Retries transcript downloads and removes deleted or expired transcripts. */
export async function GET(request: NextRequest) {
  if (!isCronRequestAuthorized(request)) {
    await logUnauthorizedAccess(request, "cron/process-transcripts");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    await expireTranscriptDownloads();
    await queueExpiredTranscripts();
    const purged = await purgeDeletedTranscripts();
    const result = { purged, ...(await processPendingTranscripts()) };
    await logEvent("zoom_transcript_run", result);
    return NextResponse.json(result);
  } catch (error) {
    console.error("Unable to process transcripts:", error);
    await logError(error, {}, "cron_transcripts_error");
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
