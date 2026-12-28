export const MAX_TRANSCRIPT_BYTES = 5 * 1024 * 1024;
const ZOOM_HOST = /(^|\.)(zoom\.us|zoom\.com|zoomgov\.com)$/i;

/**
 * Fetch one VTT transcript with the webhook's download token. The URL comes from a request
 * body, so the token is only ever sent to Zoom. Errors never include the URL or token.
 */
export async function downloadZoomTranscript(url: string, token: string): Promise<string> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || !ZOOM_HOST.test(parsed.hostname)) {
    throw new Error("Transcript URL is not a Zoom address");
  }

  const response = await fetch(parsed, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Zoom returned ${response.status} for the transcript`);
  if (Number(response.headers.get("content-length")) > MAX_TRANSCRIPT_BYTES) {
    throw new Error("Transcript is too large");
  }

  const text = await response.text();
  if (Buffer.byteLength(text) > MAX_TRANSCRIPT_BYTES) throw new Error("Transcript is too large");
  // An error or sign-in page can come back with a 200.
  if (!text.replace(/^\uFEFF/, "").startsWith("WEBVTT")) {
    throw new Error("Zoom did not return a transcript yet");
  }
  return text;
}
