import { createHmac, timingSafeEqual } from "crypto";

/**
 * Verifies a Supabase Auth hook request, which is signed with the Standard Webhooks
 * scheme (https://www.standardwebhooks.com): an HMAC-SHA256 of
 * `${webhook-id}.${webhook-timestamp}.${body}` keyed with the base64 part of the
 * hook secret (`v1,whsec_<base64>`), sent as one or more space-separated
 * `v1,<base64 signature>` entries in `webhook-signature`.
 */

/** Requests signed further than this from now are refused, so a captured one can't be replayed later. */
const TIMESTAMP_TOLERANCE_SECONDS = 5 * 60;

export type HookSignatureHeaders = {
  id: string | null;
  timestamp: string | null;
  signature: string | null;
};

export function hookSecretKey(secret: string): Buffer {
  const base64 = secret
    .trim()
    .replace(/^v1,/, "")
    .replace(/^whsec_/, "");
  const key = Buffer.from(base64, "base64");
  if (key.length === 0) throw new Error("The send email hook secret is empty or not base64");
  return key;
}

export function signHookPayload(secret: string, id: string, timestamp: string, body: string) {
  return createHmac("sha256", hookSecretKey(secret))
    .update(`${id}.${timestamp}.${body}`)
    .digest("base64");
}

export function verifyHookSignature(
  secret: string,
  headers: HookSignatureHeaders,
  body: string,
  now: Date = new Date(),
): boolean {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature) return false;

  if (!/^\d+$/.test(timestamp)) return false;
  const ageSeconds = Math.abs(now.getTime() / 1000 - Number(timestamp));
  if (ageSeconds > TIMESTAMP_TOLERANCE_SECONDS) return false;

  const expected = Buffer.from(signHookPayload(secret, id, timestamp, body), "base64");

  return signature.split(" ").some((entry) => {
    const [version, value] = entry.split(",", 2);
    if (version !== "v1" || !value) return false;
    const given = Buffer.from(value, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
