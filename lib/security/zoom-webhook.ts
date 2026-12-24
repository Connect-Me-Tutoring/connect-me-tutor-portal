import crypto from "crypto";

/**
 * Constant-time string comparison. A plain `===` short-circuits on the first
 * mismatching character, which leaks timing information an attacker can use to
 * recover the secret byte by byte.
 */
export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

// Zoom's plainToken is a short base64-style string.
const PLAIN_TOKEN_PATTERN = /^[A-Za-z0-9+/=_-]{1,128}$/;

/**
 * Answers Zoom's `endpoint.url_validation` challenge, or returns null if the token is invalid.
 *
 * The challenge is unauthenticated and uses the same secret and HMAC as `x-zm-signature`,
 * which signs `v0:{timestamp}:{body}`. Signing arbitrary text here would let anyone obtain a
 * valid signature for a forged event, so only token-shaped values (never a `:`) are signed.
 */
export function answerZoomUrlValidation(plainToken: unknown, secret: string) {
  if (typeof plainToken !== "string" || !PLAIN_TOKEN_PATTERN.test(plainToken)) {
    return null;
  }
  return {
    plainToken,
    encryptedToken: crypto.createHmac("sha256", secret).update(plainToken).digest("hex"),
  };
}
