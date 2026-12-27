import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

const sendMail = vi.fn();
vi.mock("@/lib/posthog", () => ({ logError: vi.fn() }));
vi.mock("@/lib/email/mailer", () => ({ sendMail: (...a: unknown[]) => sendMail(...a) }));

const { sendSpotCheckEmail, spotCheckCc } = await import("./send-email");

/** A fake client whose spot_check_cc lookup returns `emails` and records the weekday. */
function fakeSupabase(emails: string[] | null) {
  const asked: unknown[] = [];
  const query = {
    select: () => query,
    eq: (_col: string, value: unknown) => {
      asked.push(value);
      return query;
    },
    maybeSingle: async () => ({ data: emails ? { emails } : null, error: null }),
  };
  return { client: { from: () => query } as unknown as SupabaseClient, asked };
}

const start = new Date("2026-12-01T21:00:00.000Z"); // Tuesday ET
const content = {
  tutorFirstName: "Sam",
  studentFirstName: "Jamie",
  sessionDay: "Tuesday, 12/01",
  sessionTime: "4:00 PM ET",
};

describe("spot-check email sending", () => {
  beforeEach(() => {
    vi.stubEnv("OPERATIONS_EMAIL", "operations@connectmego.org");
    sendMail.mockReset();
    sendMail.mockResolvedValue({ data: { id: "msg-1" }, error: null });
  });
  afterEach(() => vi.unstubAllEnvs());

  it("retries a rate-limited send and records the eventual success", async () => {
    sendMail
      .mockResolvedValueOnce({
        data: null,
        error: { name: "rate_limit_exceeded", statusCode: 429 },
      })
      .mockResolvedValueOnce({ data: { id: "msg-2" }, error: null });
    const { client } = fakeSupabase([]);
    const result = await sendSpotCheckEmail({
      supabase: client,
      type: "too_short",
      to: ["sam@x.org"],
      sessionStart: start,
      content,
      retryDelayMs: 0,
    });
    expect(sendMail).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ messageId: "msg-2", error: null });
  });

  it("doesn't retry other errors", async () => {
    sendMail.mockResolvedValue({
      data: null,
      error: { name: "validation_error", statusCode: 422 },
    });
    const { client } = fakeSupabase([]);
    const result = await sendSpotCheckEmail({
      supabase: client,
      type: "too_short",
      to: ["sam@x.org"],
      sessionStart: start,
      content,
      retryDelayMs: 0,
    });
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(result.error).toMatchObject({ statusCode: 422 });
  });

  it("CCs operations plus the session weekday's spot checkers", async () => {
    const { client, asked } = fakeSupabase(["Tuesday.Checker@connectmego.org"]);
    expect(await spotCheckCc(client, start)).toEqual([
      "operations@connectmego.org",
      "tuesday.checker@connectmego.org",
    ]);
    expect(asked).toEqual([2]);
  });

  it("still emails, CC'ing operations alone, when the CC list can't be read", async () => {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({ data: null, error: { message: "spot_check_cc down" } }),
    };
    const result = await sendSpotCheckEmail({
      supabase: { from: () => query } as unknown as SupabaseClient,
      type: "too_short",
      to: ["sam@x.org"],
      sessionStart: start,
      content,
    });
    expect(result).toMatchObject({
      cc: ["operations@connectmego.org"],
      messageId: "msg-1",
      error: null,
    });
  });

  it("sends with the subject, CC and reply-to operations", async () => {
    const { client } = fakeSupabase(["tue@connectmego.org"]);
    const result = await sendSpotCheckEmail({
      supabase: client,
      type: "did_not_happen",
      to: ["SAM@x.org", "jamie@x.org", null],
      sessionStart: start,
      content,
    });
    expect(result).toEqual({
      subject: "Tutoring Session Did Not Happen - 12/01/26 - Tuesday",
      to: ["sam@x.org", "jamie@x.org"],
      cc: ["operations@connectmego.org", "tue@connectmego.org"],
      messageId: "msg-1",
      error: null,
    });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ["sam@x.org", "jamie@x.org"],
        cc: ["operations@connectmego.org", "tue@connectmego.org"],
        replyTo: "operations@connectmego.org",
        subject: "Tutoring Session Did Not Happen - 12/01/26 - Tuesday",
      }),
    );
  });

  it("returns an error instead of sending when nobody has an email address", async () => {
    const { client } = fakeSupabase(null);
    const result = await sendSpotCheckEmail({
      supabase: client,
      type: "tutor_no_show",
      to: [null, ""],
      sessionStart: start,
      content,
    });
    expect(sendMail).not.toHaveBeenCalled();
    expect(String(result.error)).toContain("No recipient");
  });

  it("returns Resend's error rather than throwing", async () => {
    sendMail.mockResolvedValue({ data: null, error: new Error("rate limited") });
    const { client } = fakeSupabase(null);
    const result = await sendSpotCheckEmail({
      supabase: client,
      type: "emergency",
      to: ["sam@x.org"],
      sessionStart: start,
      content,
    });
    expect(result.messageId).toBeNull();
    expect(String(result.error)).toContain("rate limited");
  });
});
