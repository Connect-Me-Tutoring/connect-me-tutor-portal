import crypto from "crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = "test-zoom-webhook-secret";
const { logZoomMetadata, recordZoomTranscripts } = vi.hoisted(() => ({
  logZoomMetadata: vi.fn(),
  recordZoomTranscripts: vi.fn(),
}));

vi.mock("next/server", async (load) => ({ ...(await load<object>()), after: vi.fn() }));
vi.mock("@/lib/zoom/session-transcripts.server", () => ({
  recordZoomTranscripts,
  processPendingTranscripts: vi.fn(),
}));

vi.mock("@/config", () => ({
  config: { zoom: { ZOOM_WEBHOOK_SECRET: "test-zoom-webhook-secret" } },
}));
vi.mock("@/lib/actions/zoom.server.actions", () => ({
  logZoomMetadata,
  updateParticipantLeaveTime: vi.fn(),
}));
vi.mock("@/lib/actions/session/server.actions", () => ({
  resolveAppSessionFromZoomWebhookObject: vi.fn().mockResolvedValue({
    zoomMeetingNumber: "123",
    zoomMeetingUuid: "uuid",
    meetingsRowId: "meeting",
    storedMeetingId: "123",
    appSessionId: "session",
  }),
}));
vi.mock("@/lib/actions/session/actions", () => ({
  zoomSessionResolutionStatus: () => "resolved",
}));
vi.mock("@/lib/posthog", () => ({
  logEvent: vi.fn(),
  logError: vi.fn(),
  serializeForPosthog: JSON.stringify,
}));

const { POST: webhooksPost } = await import("./webhooks/route");
const { POST: legacyPost } = await import("./route");

const hmac = (text: string) => crypto.createHmac("sha256", SECRET).update(text).digest("hex");
const request = (body: string, headers: Record<string, string> = {}) =>
  new NextRequest("http://localhost/api/zoom", { method: "POST", body, headers });
const validation = (plainToken: unknown) =>
  request(JSON.stringify({ event: "endpoint.url_validation", payload: { plainToken } }));

const joinedEvent = JSON.stringify({
  event: "meeting.participant_joined",
  payload: { object: { id: "123", participant: { user_id: "p1", user_name: "Someone" } } },
});
const timestamp = "1790000000";

let consoleError: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.clearAllMocks();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe.each([
  ["/api/zoom/webhooks", webhooksPost],
  ["/api/zoom", legacyPost],
])("%s URL validation", (_path, post) => {
  it("answers Zoom's challenge", async () => {
    const plainToken = "qgg8vlvZRS6UYooatFL8Aw";
    const response = await post(validation(plainToken));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ plainToken, encryptedToken: hmac(plainToken) });
  });

  it.each([
    ["a webhook signature message", `v0:${timestamp}:${joinedEvent}`],
    ["a missing token", undefined],
    ["a non-string token", ["abc"]],
    ["an overlong token", "a".repeat(129)],
  ])("refuses to sign %s", async (_label, plainToken) => {
    const response = await post(validation(plainToken));
    expect(response.status).toBe(400);
    expect(await response.json()).not.toHaveProperty("encryptedToken");
  });
});

describe("/api/zoom/webhooks authorization", () => {
  it("accepts an event signed by Zoom", async () => {
    const response = await webhooksPost(
      request(joinedEvent, {
        "x-zm-request-timestamp": timestamp,
        "x-zm-signature": `v0=${hmac(`v0:${timestamp}:${joinedEvent}`)}`,
      }),
    );
    expect(response.status).toBe(200);
    expect(logZoomMetadata).toHaveBeenCalledOnce();
  });

  it("rejects a bad signature without logging any of the secret", async () => {
    const response = await webhooksPost(
      request(joinedEvent, {
        "x-zm-request-timestamp": timestamp,
        "x-zm-signature": `v0=${"0".repeat(64)}`,
      }),
    );
    expect(response.status).toBe(401);
    expect(logZoomMetadata).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalled();
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain(SECRET.slice(0, 10));
  });
});

describe("/api/zoom/webhooks transcripts", () => {
  const body = JSON.stringify({
    event: "recording.transcript_completed",
    payload: { object: { id: "123", uuid: "uuid" } },
  });
  const signed = () =>
    request(body, {
      "x-zm-request-timestamp": timestamp,
      "x-zm-signature": `v0=${hmac(`v0:${timestamp}:${body}`)}`,
    });

  it("saves a signed notification", async () => {
    recordZoomTranscripts.mockResolvedValue(1);
    expect((await webhooksPost(signed())).status).toBe(200);
    expect(recordZoomTranscripts).toHaveBeenCalledOnce();
  });

  it("asks Zoom to retry when it can't be saved", async () => {
    recordZoomTranscripts.mockRejectedValue(new Error("timeout"));
    expect((await webhooksPost(signed())).status).toBe(500);
  });

  it("ignores an unsigned notification", async () => {
    expect((await webhooksPost(request(body))).status).toBe(401);
    expect(recordZoomTranscripts).not.toHaveBeenCalled();
  });
});

describe("/api/zoom authorization", () => {
  it.each([
    ["accepts the secret", `Bearer ${SECRET}`, 200],
    ["rejects a wrong secret", "Bearer wrong", 401],
    ["rejects a missing header", undefined, 401],
  ])("%s", async (_label, authorization, status) => {
    const response = await legacyPost(
      request(joinedEvent, authorization ? { authorization } : undefined),
    );
    expect(response.status).toBe(status);
    expect(logZoomMetadata).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
  });
});
