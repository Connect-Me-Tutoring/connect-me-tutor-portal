import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const generateLink = vi.fn();
const sendMail = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createAdminClient: async () => ({ rpc, auth: { admin: { generateLink } } }),
}));
const logError = vi.hoisted(() => vi.fn());
vi.mock("@/lib/posthog", () => ({ logError }));
vi.mock("@/lib/email/mailer", () => ({ sendMail }));

const { resendInviteForUnconfirmedLogin } = await import("./resend-invite");

const claim = (result: string) =>
  rpc.mockImplementation(async (fn: string) =>
    fn === "claim_invite_resend_slot" ? { data: result, error: null } : { data: true, error: null },
  );

const link = {
  data: {
    user: { id: "user-1", user_metadata: { first_name: "Lily" } },
    properties: { hashed_token: "hash-123", email_otp: "012345", verification_type: "invite" },
  },
  error: null,
};

const rpcCalls = (fn: string) => rpc.mock.calls.filter(([name]) => name === fn);

describe("resendInviteForUnconfirmedLogin", () => {
  beforeEach(() => {
    rpc.mockReset();
    generateLink.mockReset();
    sendMail.mockReset();
    logError.mockReset();
    generateLink.mockResolvedValue(link);
    sendMail.mockResolvedValue({ data: { id: "email-1" }, error: null });
  });

  it("sends a fresh invite with the link and code to an unconfirmed login", async () => {
    claim("ok");
    await expect(resendInviteForUnconfirmedLogin(" Invited@Example.com ")).resolves.toEqual({
      kind: "sent",
    });

    expect(rpcCalls("claim_invite_resend_slot")[0][1]).toEqual({
      p_email: "invited@example.com",
      p_min_interval_seconds: 60,
      p_max_per_day: 5,
      p_max_per_hour_global: 30,
    });
    expect(generateLink).toHaveBeenCalledWith(
      expect.objectContaining({ type: "invite", email: "invited@example.com" }),
    );

    const mail = sendMail.mock.calls[0][0];
    expect(mail).toMatchObject({ to: "invited@example.com", omitContentFromLog: true });
    expect(mail.react.props.code).toBe("012345");
    expect(mail.react.props.firstName).toBe("Lily");
    const confirmUrl = new URL(mail.react.props.confirmUrl);
    expect(confirmUrl.pathname).toBe("/auth/confirm");
    expect(Object.fromEntries(confirmUrl.searchParams)).toEqual({
      token_hash: "hash-123",
      type: "invite",
      next: "/set-password",
    });
    expect(rpcCalls("release_invite_resend_slot")).toHaveLength(0);
  });

  it("answers like an unknown email and sends nothing when the login isn't eligible", async () => {
    claim("not_eligible");
    await expect(resendInviteForUnconfirmedLogin("confirmed@example.com")).resolves.toEqual({
      kind: "sent",
    });
    expect(generateLink).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("sends nothing for an invalid address", async () => {
    await expect(resendInviteForUnconfirmedLogin("not-an-email")).resolves.toEqual({
      kind: "sent",
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["too_soon", "recently_sent"],
    ["daily_limit", "daily_limit"],
    ["busy", "busy"],
  ])("sends nothing when the claim says %s", async (result, kind) => {
    claim(result);
    await expect(resendInviteForUnconfirmedLogin("invited@example.com")).resolves.toEqual({
      kind,
    });
    expect(generateLink).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("logs when the overall hourly cap is reached, so a cap that stays full shows up", async () => {
    claim("busy");
    await resendInviteForUnconfirmedLogin("invited@example.com");
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Invite resend hourly cap reached" }),
      expect.objectContaining({ action: "resendInvite", cap: 30 }),
      "auth_error",
    );
  });

  it("doesn't log the per-account limits, which are expected", async () => {
    claim("too_soon");
    await resendInviteForUnconfirmedLogin("invited@example.com");
    claim("daily_limit");
    await resendInviteForUnconfirmedLogin("invited@example.com");
    expect(logError).not.toHaveBeenCalled();
  });

  it("fails without sending when the claim errors", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "db down" } });
    await expect(resendInviteForUnconfirmedLogin("invited@example.com")).resolves.toEqual({
      kind: "failed",
    });
    expect(generateLink).not.toHaveBeenCalled();
  });

  it("releases the slot when generateLink fails", async () => {
    claim("ok");
    generateLink.mockResolvedValue({ data: null, error: { message: "boom" } });
    await expect(resendInviteForUnconfirmedLogin("invited@example.com")).resolves.toEqual({
      kind: "failed",
    });
    expect(sendMail).not.toHaveBeenCalled();
    expect(rpcCalls("release_invite_resend_slot")[0][1]).toEqual({
      p_email: "invited@example.com",
    });
  });

  it("releases the slot when the email can't be sent", async () => {
    claim("ok");
    sendMail.mockResolvedValue({ data: null, error: { message: "resend down" } });
    await expect(resendInviteForUnconfirmedLogin("invited@example.com")).resolves.toEqual({
      kind: "failed",
    });
    expect(rpcCalls("release_invite_resend_slot")).toHaveLength(1);
  });
});
