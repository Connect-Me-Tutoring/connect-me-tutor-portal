import { describe, expect, it } from "vitest";
import { signHookPayload, verifyHookSignature } from "./verify-signature";

const SECRET = `v1,whsec_${Buffer.from("a-test-secret-of-some-length").toString("base64")}`;
const NOW = new Date("2026-12-08T12:00:00Z");
const TIMESTAMP = String(Math.floor(NOW.getTime() / 1000));
const BODY = JSON.stringify({ hello: "world" });

function headers(overrides: Partial<Record<"id" | "timestamp" | "signature", string | null>> = {}) {
  const id = "msg_1";
  return {
    id,
    timestamp: TIMESTAMP,
    signature: `v1,${signHookPayload(SECRET, id, TIMESTAMP, BODY)}`,
    ...overrides,
  };
}

describe("verifyHookSignature", () => {
  it("accepts a correctly signed request", () => {
    expect(verifyHookSignature(SECRET, headers(), BODY, NOW)).toBe(true);
  });

  it("accepts the secret with or without the v1,whsec_ prefix", () => {
    const bare = SECRET.replace("v1,whsec_", "");
    expect(verifyHookSignature(bare, headers(), BODY, NOW)).toBe(true);
  });

  it("accepts when any of several signatures matches (secret rotation)", () => {
    const h = headers();
    expect(
      verifyHookSignature(SECRET, { ...h, signature: `v1,bm9wZQ== ${h.signature}` }, BODY, NOW),
    ).toBe(true);
  });

  it("rejects a changed body", () => {
    expect(verifyHookSignature(SECRET, headers(), BODY.replace("world", "there"), NOW)).toBe(false);
  });

  it("rejects a different secret", () => {
    const other = `v1,whsec_${Buffer.from("another-secret").toString("base64")}`;
    expect(verifyHookSignature(other, headers(), BODY, NOW)).toBe(false);
  });

  it("rejects a signature over a different id", () => {
    expect(verifyHookSignature(SECRET, headers({ id: "msg_2" }), BODY, NOW)).toBe(false);
  });

  it("rejects old or future timestamps", () => {
    const later = new Date(NOW.getTime() + 6 * 60 * 1000);
    const earlier = new Date(NOW.getTime() - 6 * 60 * 1000);
    expect(verifyHookSignature(SECRET, headers(), BODY, later)).toBe(false);
    expect(verifyHookSignature(SECRET, headers(), BODY, earlier)).toBe(false);
  });

  it.each([
    ["id", null],
    ["timestamp", null],
    ["signature", null],
    ["timestamp", "not-a-number"],
    ["signature", "v2,abc"],
  ] as const)("rejects when %s is %s", (field, value) => {
    expect(verifyHookSignature(SECRET, headers({ [field]: value }), BODY, NOW)).toBe(false);
  });
});
