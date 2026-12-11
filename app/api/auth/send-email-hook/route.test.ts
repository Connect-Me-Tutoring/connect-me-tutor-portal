import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { signHookPayload } from "@/lib/auth/send-email-hook/verify-signature";

const { sendMail, logError } = vi.hoisted(() => ({ sendMail: vi.fn(), logError: vi.fn() }));

vi.mock("@/lib/email/mailer", () => ({ sendMail }));
vi.mock("@/lib/posthog", () => ({ logError }));

const { POST } = await import("./route");

const SECRET = `v1,whsec_${Buffer.from("route-test-secret").toString("base64")}`;

const PAYLOAD = {
  user: { id: "user-1", email: "ada@example.com", user_metadata: {} },
  email_data: {
    email_action_type: "magiclink",
    token: "123456",
    token_hash: "hash-a",
    token_new: "",
    token_hash_new: "",
    redirect_to: "",
    site_url: "",
  },
};

function hookRequest(body: string, { sign = true } = {}) {
  const id = "msg_1";
  const timestamp = String(Math.floor(Date.now() / 1000));
  return new NextRequest("https://portal.example.com/api/auth/send-email-hook", {
    method: "POST",
    body,
    headers: {
      "content-type": "application/json",
      "webhook-id": id,
      "webhook-timestamp": timestamp,
      "webhook-signature": sign ? `v1,${signHookPayload(SECRET, id, timestamp, body)}` : "v1,bad",
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("SEND_EMAIL_HOOK_SECRET", SECRET);
  sendMail.mockResolvedValue({ data: { id: "email-1" }, error: null });
});

describe("POST /api/auth/send-email-hook", () => {
  it("sends the email and keeps its body out of the email log", async () => {
    const res = await POST(hookRequest(JSON.stringify(PAYLOAD)));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({});
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "ada@example.com",
        subject: "Your Verification Code",
        omitContentFromLog: true,
        deferLog: true,
        idempotencyKey: "auth-hook:msg_1:ada@example.com",
      }),
    );
  });

  it("refuses a request that isn't signed with the hook secret", async () => {
    const res = await POST(hookRequest(JSON.stringify(PAYLOAD), { sign: false }));
    expect(res.status).toBe(401);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("fails closed when the secret isn't configured", async () => {
    vi.stubEnv("SEND_EMAIL_HOOK_SECRET", "");
    const res = await POST(hookRequest(JSON.stringify(PAYLOAD)));
    expect(res.status).toBe(500);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("rejects a signed but malformed payload", async () => {
    const res = await POST(hookRequest(JSON.stringify({ user: {} })));
    expect(res.status).toBe(400);
  });

  it("retries a failed send once", async () => {
    sendMail
      .mockResolvedValueOnce({ data: null, error: new Error("blip") })
      .mockResolvedValueOnce({ data: { id: "email-1" }, error: null });
    const res = await POST(hookRequest(JSON.stringify(PAYLOAD)));

    expect(res.status).toBe(200);
    expect(sendMail).toHaveBeenCalledTimes(2);
  });

  it("uses the same idempotency key for the retry, so Resend can drop a duplicate", async () => {
    sendMail
      .mockResolvedValueOnce({ data: null, error: new Error("blip") })
      .mockResolvedValueOnce({ data: { id: "email-1" }, error: null });
    await POST(hookRequest(JSON.stringify(PAYLOAD)));

    const keys = sendMail.mock.calls.map(([params]) => params.idempotencyKey);
    expect(keys).toEqual(["auth-hook:msg_1:ada@example.com", "auth-hook:msg_1:ada@example.com"]);
  });

  it("gives up on an attempt that hangs and doesn't retry past the cutoff", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    try {
      sendMail.mockImplementation(() => new Promise(() => {}));
      const pending = POST(hookRequest(JSON.stringify(PAYLOAD)));
      // First attempt times out at 2 s; the retry starts then and times out at 4 s.
      await vi.advanceTimersByTimeAsync(4_100);
      const res = await pending;

      expect(res.status).toBe(500);
      expect(sendMail).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("skips the retry once too much of Auth's window has passed", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    try {
      sendMail.mockImplementationOnce(
        () =>
          new Promise((resolve) =>
            setTimeout(() => resolve({ data: null, error: new Error("slow fail") }), 1_900),
          ),
      );
      // Push the clock past the cutoff before the first attempt settles.
      const pending = POST(hookRequest(JSON.stringify(PAYLOAD)));
      vi.setSystemTime(Date.now() + 1_500);
      await vi.advanceTimersByTimeAsync(2_000);
      const res = await pending;

      expect(res.status).toBe(500);
      expect(sendMail).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns Auth's error shape when sending keeps failing, so the person sees a message", async () => {
    sendMail.mockResolvedValue({ data: null, error: new Error("Resend is down") });
    const res = await POST(hookRequest(JSON.stringify(PAYLOAD)));

    expect(res.status).toBe(500);
    expect(sendMail).toHaveBeenCalledTimes(2);
    const json = await res.json();
    expect(json.error.http_code).toBe(500);
    expect(json.error.message).toMatch(/couldn't send/);
    expect(logError).toHaveBeenCalled();
  });

  it("records which address got its email when only one of an email change's two sends", async () => {
    sendMail.mockImplementation(async ({ to }: { to: string }) =>
      to === "new@example.com"
        ? { data: null, error: new Error("bounced") }
        : { data: { id: "email-1" }, error: null },
    );
    const body = JSON.stringify({
      user: { id: "user-1", email: "old@example.com", new_email: "new@example.com" },
      email_data: {
        ...PAYLOAD.email_data,
        email_action_type: "email_change",
        token_hash: "for-new",
        token_hash_new: "for-current",
      },
    });
    const res = await POST(hookRequest(body));

    expect(res.status).toBe(500);
    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ sent_to: ["old@example.com"], failed_to: ["new@example.com"] }),
      "auth_send_email_hook_error",
    );
  });
});
