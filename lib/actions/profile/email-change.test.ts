import { describe, it, expect, vi, beforeEach } from "vitest";

const { requireAuthenticatedProfile, createClient, createAdminClient, logError, sendMail } =
  vi.hoisted(() => ({
    requireAuthenticatedProfile: vi.fn(),
    createClient: vi.fn(),
    createAdminClient: vi.fn(),
    logError: vi.fn(),
    sendMail: vi.fn(),
  }));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/posthog", () => ({ logError }));
vi.mock("@/lib/supabase/server", () => ({ createClient, createAdminClient }));
vi.mock("@/lib/email/mailer", () => ({ sendMail }));
vi.mock("../auth/authz.server", () => ({
  requireAdmin: vi.fn(),
  requireAuthenticatedProfile,
  requireSelfOrAdmin: vi.fn(),
  requireTutorProfileAccess: vi.fn(),
  assertProfileBelongsToUser: vi.fn(),
}));

const { editProfile, requestEmailChange } = await import("./server.actions");

type Result = { data?: unknown; error: unknown };

/** A PostgREST-style builder: every filter returns itself and awaiting it yields `result`. */
function builder(result: Result) {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "update", "eq", "single"]) b[m] = vi.fn(() => b);
  b.throwOnError = vi.fn(() => Promise.resolve(result));
  b.then = (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return b as Record<string, ReturnType<typeof vi.fn>>;
}

const ADMIN_USER_ID = "aaaaaaaa-0000-0000-0000-000000000001";
const TUTOR_USER_ID = "aaaaaaaa-0000-0000-0000-000000000002";
const TUTOR_PROFILE_ID = "bbbbbbbb-0000-0000-0000-000000000002";

const tutorProfile = {
  id: TUTOR_PROFILE_ID,
  role: "Tutor",
  firstName: "Tom",
  lastName: "Tutor",
  email: "new@example.com",
} as never;

let cookieBuilders: ReturnType<typeof builder>[];
let cookieClient: {
  from: ReturnType<typeof vi.fn>;
  auth: { updateUser: ReturnType<typeof vi.fn> };
};
let adminBuilder: ReturnType<typeof builder>;
let adminClient: {
  from: ReturnType<typeof vi.fn>;
  rpc: ReturnType<typeof vi.fn>;
  auth: {
    admin: {
      updateUserById: ReturnType<typeof vi.fn>;
      generateLink: ReturnType<typeof vi.fn>;
    };
  };
};

beforeEach(() => {
  vi.clearAllMocks();
  // 1st cookie-client query reads the current row, 2nd writes the edit.
  cookieBuilders = [
    builder({ data: { email: "old@example.com", user_id: TUTOR_USER_ID }, error: null }),
    builder({ data: {}, error: null }),
  ];
  let call = 0;
  cookieClient = {
    from: vi.fn(() => cookieBuilders[call++]),
    auth: { updateUser: vi.fn().mockResolvedValue({ error: null }) },
  };
  adminBuilder = builder({ error: null });
  adminClient = {
    from: vi.fn(() => adminBuilder),
    // get_user_by_email: address is free; claim_email_change_slot: slot claimed.
    rpc: vi.fn(async (fn: string) =>
      fn === "claim_email_change_slot" ? { data: "ok", error: null } : { data: null, error: null },
    ),
    auth: {
      admin: {
        updateUserById: vi.fn().mockResolvedValue({ error: null }),
        // Mirrors GoTrue: for email_change_new, hashed_token doesn't match the stored
        // token, but the action_link's token does.
        generateLink: vi.fn(async ({ type }: { type: string }) => ({
          data: {
            properties: {
              hashed_token: type === "email_change_new" ? "wrong-hash" : `hash-${type}`,
              action_link: `https://auth.example.com/verify?token=hash-${type}&type=${type}`,
            },
          },
          error: null,
        })),
      },
    },
  };
  sendMail.mockResolvedValue({ data: { id: "mail" }, error: null });
  createClient.mockResolvedValue(cookieClient);
  createAdminClient.mockResolvedValue(adminClient);
});

const actAs = (
  role: string,
  userId: string,
  profileId: string,
  email: string,
  userExtra: Record<string, unknown> = {},
) =>
  requireAuthenticatedProfile.mockResolvedValue({
    user: { id: userId, email, ...userExtra },
    profile: { id: profileId, role, firstName: "Tom" },
  });

describe("editProfile email changes", () => {
  it("admin editing a tutor changes the tutor's login, never the admin's own", async () => {
    actAs("Admin", ADMIN_USER_ID, "admin-profile", "admin@example.com");
    await editProfile(tutorProfile);

    expect(cookieClient.auth.updateUser).not.toHaveBeenCalled();
    expect(adminClient.auth.admin.updateUserById).toHaveBeenCalledWith(TUTOR_USER_ID, {
      email: "new@example.com",
      email_confirm: true,
    });
    // every profile under that login follows
    expect(adminBuilder.update).toHaveBeenCalledWith({ email: "new@example.com" });
    expect(adminBuilder.eq).toHaveBeenCalledWith("user_id", TUTOR_USER_ID);
    // and the regular edit no longer writes email itself
    expect(cookieBuilders[1].update.mock.calls[0][0]).not.toHaveProperty("email");
  });

  it("does not touch profiles when auth rejects the new address", async () => {
    actAs("Admin", ADMIN_USER_ID, "admin-profile", "admin@example.com");
    adminClient.auth.admin.updateUserById.mockResolvedValue({
      error: { message: "A user with this email address has already been registered" },
    });

    await expect(editProfile(tutorProfile)).rejects.toThrow("Unable to edit User");
    expect(adminClient.from).not.toHaveBeenCalled();
    expect(cookieBuilders[1].update).not.toHaveBeenCalled();
  });

  it("ignores a capitalisation-only change", async () => {
    actAs("Admin", ADMIN_USER_ID, "admin-profile", "admin@example.com");
    await editProfile({ ...(tutorProfile as object), email: "OLD@example.com" } as never);
    expect(adminClient.auth.admin.updateUserById).not.toHaveBeenCalled();
  });

  it("refuses a self-service email change through editProfile", async () => {
    actAs("Tutor", TUTOR_USER_ID, TUTOR_PROFILE_ID, "old@example.com");
    await expect(editProfile(tutorProfile)).rejects.toThrow("Unable to edit User");
    expect(cookieClient.auth.updateUser).not.toHaveBeenCalled();
    expect(adminClient.auth.admin.updateUserById).not.toHaveBeenCalled();
  });
});

describe("requestEmailChange", () => {
  beforeEach(() => actAs("Tutor", TUTOR_USER_ID, TUTOR_PROFILE_ID, "old@example.com"));

  const sentTo = () => sendMail.mock.calls.map(([params]) => params.to);
  const linkIn = (call: number) =>
    new URL(sendMail.mock.calls[call][0].react.props.confirmUrl as string);

  it("emails our own confirmation links to both addresses and leaves Profiles alone", async () => {
    const result = await requestEmailChange("  New@Example.com ");
    expect(result).toEqual({ error: null, sentTo: ["current", "new"] });

    const { generateLink } = adminClient.auth.admin;
    expect(generateLink.mock.calls.map(([p]) => p)).toEqual([
      { type: "email_change_current", email: "old@example.com", newEmail: "new@example.com" },
      { type: "email_change_new", email: "old@example.com", newEmail: "new@example.com" },
    ]);
    // Supabase's own email (and its dashboard template) is never used.
    expect(cookieClient.auth.updateUser).not.toHaveBeenCalled();

    expect(sentTo()).toEqual(["old@example.com", "new@example.com"]);
    expect(sendMail.mock.calls[0][0].react.props.recipient).toBe("current");
    expect(sendMail.mock.calls[1][0].react.props.recipient).toBe("new");

    for (const [call, token] of [
      [0, "hash-email_change_current"],
      [1, "hash-email_change_new"],
    ] as const) {
      const url = linkIn(call);
      expect(url.pathname).toBe("/auth/confirm");
      expect(url.searchParams.get("token_hash")).toBe(token);
      expect(url.searchParams.get("type")).toBe("email_change");
      expect(url.searchParams.get("next")).toBe("/dashboard/settings");
    }

    expect(adminClient.from).not.toHaveBeenCalled();
    expect(cookieClient.from).not.toHaveBeenCalled();
  });

  const linkFor = (type: string) => ({
    data: {
      properties: {
        hashed_token: `hash-${type}`,
        action_link: `https://auth.example.com/verify?token=hash-${type}&type=${type}`,
      },
    },
    error: null,
  });

  it("sends only the new-address link when GoTrue has secure email change off", async () => {
    // GoTrue's refusal, as seen from a real v2.180 with secure email change off.
    adminClient.auth.admin.generateLink.mockImplementation(async ({ type }: { type: string }) =>
      type === "email_change_current"
        ? {
            data: { properties: null, user: null },
            error: {
              status: 400,
              code: "validation_failed",
              message: "Enable secure email change to generate link for current email",
            },
          }
        : linkFor(type),
    );
    expect(await requestEmailChange("new@example.com")).toEqual({ error: null, sentTo: ["new"] });
    expect(sentTo()).toEqual(["new@example.com"]);
    expect(sendMail.mock.calls[0][0].react.props.bothConfirm).toBe(false);
    expect(linkIn(0).searchParams.get("token_hash")).toBe("hash-email_change_new");
  });

  it("surfaces any other failure of the current-address link", async () => {
    adminClient.auth.admin.generateLink.mockImplementation(async ({ type }: { type: string }) =>
      type === "email_change_current"
        ? { data: null, error: { status: 500, code: "unexpected_failure", message: "boom" } }
        : linkFor(type),
    );
    expect(await requestEmailChange("new@example.com")).toEqual({
      error: "Unable to start the email change. Please try again.",
    });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("errors instead of emailing a dead link when the new-address token is missing", async () => {
    adminClient.auth.admin.generateLink.mockImplementation(async ({ type }: { type: string }) => ({
      // No action_link: only the (wrong, for the new address) hashed_token.
      data: { properties: { hashed_token: `hash-${type}` } },
      error: null,
    }));
    const result = await requestEmailChange("new@example.com");
    expect(result.error).toBeTruthy();
    expect(sendMail).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalled();
  });

  it("refuses a taken address before claiming the resend slot", async () => {
    adminClient.rpc.mockImplementation(async (fn: string) =>
      fn === "get_user_by_email"
        ? { data: { id: "someone-else" }, error: null }
        : { data: "ok", error: null },
    );
    expect(await requestEmailChange("taken@example.com")).toEqual({
      error: "A user with this email address has already been registered",
    });
    expect(adminClient.rpc).not.toHaveBeenCalledWith("claim_email_change_slot", expect.anything());
    expect(adminClient.auth.admin.generateLink).not.toHaveBeenCalled();
  });

  it("returns auth's error and sends nothing when generateLink refuses", async () => {
    adminClient.auth.admin.generateLink.mockResolvedValue({
      data: null,
      error: {
        status: 422,
        code: "email_exists",
        message: "A user with this email address has already been registered",
      },
    });
    expect(await requestEmailChange("taken@example.com")).toEqual({
      error: "A user with this email address has already been registered",
    });
    expect(sendMail).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalled();
    // Nothing went out, so the retry isn't blocked by the resend limit.
    expect(adminClient.rpc).toHaveBeenCalledWith("release_email_change_slot", {
      p_user_id: TUTOR_USER_ID,
    });
  });

  it("hides other GoTrue messages behind a generic error", async () => {
    adminClient.auth.admin.generateLink.mockResolvedValue({
      data: null,
      error: { status: 500, code: "unexpected_failure", message: "pq: deadlock detected" },
    });
    const result = await requestEmailChange("new@example.com");
    expect(result.error).toBe("Unable to start the email change. Please try again.");
  });

  it("reports a failed send and frees the slot when nothing went out", async () => {
    sendMail.mockResolvedValue({ data: null, error: new Error("resend down") });
    const result = await requestEmailChange("new@example.com");
    expect(result.error).toMatch(/couldn't send/i);
    expect(logError).toHaveBeenCalled();
    expect(adminClient.rpc).toHaveBeenCalledWith("release_email_change_slot", {
      p_user_id: TUTOR_USER_ID,
    });
  });

  it("keeps the slot when one email already went out", async () => {
    sendMail
      .mockResolvedValueOnce({ data: { id: "mail" }, error: null })
      .mockResolvedValueOnce({ data: null, error: new Error("resend down") });
    const result = await requestEmailChange("new@example.com");
    expect(result.error).toMatch(/couldn't send all/i);
    expect(adminClient.rpc).not.toHaveBeenCalledWith(
      "release_email_change_slot",
      expect.anything(),
    );
  });

  it("claims the resend slot atomically and refuses when it's taken", async () => {
    expect((await requestEmailChange("new@example.com")).error).toBeNull();
    expect(adminClient.rpc).not.toHaveBeenCalledWith(
      "release_email_change_slot",
      expect.anything(),
    );
    expect(adminClient.rpc).toHaveBeenCalledWith("claim_email_change_slot", {
      p_user_id: TUTOR_USER_ID,
      p_min_interval_seconds: 60,
      p_max_per_day: 5,
    });

    vi.clearAllMocks();
    sendMail.mockResolvedValue({ data: { id: "mail" }, error: null });
    adminClient.rpc.mockImplementation(async (fn: string) =>
      fn === "claim_email_change_slot"
        ? { data: "too_soon", error: null }
        : { data: null, error: null },
    );
    expect((await requestEmailChange("new@example.com")).error).toMatch(/wait a minute/i);
    expect(adminClient.auth.admin.generateLink).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("refuses once the daily cap is reached", async () => {
    adminClient.rpc.mockImplementation(async (fn: string) =>
      fn === "claim_email_change_slot"
        ? { data: "daily_limit", error: null }
        : { data: null, error: null },
    );
    expect((await requestEmailChange("new@example.com")).error).toMatch(/try again tomorrow/i);
    expect(adminClient.auth.admin.generateLink).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("tells each email whether both addresses must confirm", async () => {
    await requestEmailChange("new@example.com");
    expect(sendMail.mock.calls.map(([p]) => p.react.props.bothConfirm)).toEqual([true, true]);
  });

  it("rejects invalid and unchanged addresses without calling auth", async () => {
    expect((await requestEmailChange("not-an-email")).error).toBeTruthy();
    expect((await requestEmailChange("OLD@example.com")).error).toBeTruthy();
    expect(adminClient.rpc).not.toHaveBeenCalled();
    expect(adminClient.auth.admin.generateLink).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });
});
