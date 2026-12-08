import { describe, it, expect, vi, beforeEach } from "vitest";

const { requireAdmin, createClient, createAdminClient, logError, chain } = vi.hoisted(() => {
  const chain = {
    from: vi.fn(),
    update: vi.fn(),
    eq: vi.fn(),
    select: vi.fn(),
    single: vi.fn(),
    rpc: vi.fn(),
  };
  return {
    chain,
    requireAdmin: vi.fn(),
    createClient: vi.fn(),
    createAdminClient: vi.fn(),
    logError: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/posthog", () => ({ logError }));
vi.mock("@/lib/supabase/server", () => ({ createClient, createAdminClient }));
vi.mock("../auth/authz.server", () => ({
  requireAdmin,
  requireAuthenticatedProfile: vi.fn(),
  requireSelfOrAdmin: vi.fn(),
  requireTutorProfileAccess: vi.fn(),
  assertProfileBelongsToUser: vi.fn(),
}));

const { setProfileStatus, deactivateProfile, reactivateProfile, banProfileLogin } =
  await import("./server.actions");

const row = {
  id: "11111111-1111-1111-1111-111111111111",
  role: "Tutor",
  first_name: "Ada",
  last_name: "Lovelace",
  email: "ada@example.com",
  status: "Inactive",
};

describe("setProfileStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const fn of ["from", "update", "eq", "select"] as const) {
      chain[fn].mockReturnValue(chain);
    }
    chain.single.mockResolvedValue({ data: row, error: null });
    createClient.mockResolvedValue(chain);
    requireAdmin.mockResolvedValue({ user: {}, profile: { role: "Admin" } });
  });

  it("refuses non-admins before touching the database", async () => {
    requireAdmin.mockRejectedValue(new Error("Forbidden"));
    await expect(deactivateProfile(row.id)).rejects.toThrow("Forbidden");
    expect(createClient).not.toHaveBeenCalled();
    expect(chain.update).not.toHaveBeenCalled();
  });

  it("uses the cookie-bound client, never the service-role client", async () => {
    // guard_profile_columns only lets status change when private.is_admin() is
    // true, which needs auth.uid(). The service-role client has none.
    await deactivateProfile(row.id);
    expect(createClient).toHaveBeenCalledTimes(1);
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("deactivate writes only status=Inactive, scoped to the one profile", async () => {
    await deactivateProfile(row.id);
    expect(chain.update).toHaveBeenCalledWith({ status: "Inactive" });
    expect(chain.eq).toHaveBeenCalledWith("id", row.id);
  });

  it("reactivate writes only status=Active", async () => {
    chain.single.mockResolvedValue({ data: { ...row, status: "Active" }, error: null });
    const result = await reactivateProfile(row.id);
    expect(chain.update).toHaveBeenCalledWith({ status: "Active" });
    expect(result.status).toBe("Active");
  });

  it("logs and throws a generic error on DB failure", async () => {
    chain.single.mockResolvedValue({
      data: null,
      error: { message: "Not allowed to modify privileged Profiles columns" },
    });
    await expect(setProfileStatus(row.id, "Inactive")).rejects.toThrow(
      "Unable to set profile status to Inactive",
    );
    expect(logError).toHaveBeenCalledWith(
      expect.anything(),
      { action: "setProfileStatus", profileId: row.id, status: "Inactive" },
      "profile_error",
    );
  });
});

describe("banProfileLogin (#968)", () => {
  const reason = "Terminated after repeated no-shows.";

  beforeEach(() => {
    vi.clearAllMocks();
    chain.rpc.mockResolvedValue({ data: null, error: null });
    createClient.mockResolvedValue(chain);
    requireAdmin.mockResolvedValue({ user: { id: "admin-user" }, profile: { role: "Admin" } });
  });

  it("refuses non-admins before touching the database", async () => {
    requireAdmin.mockRejectedValue(new Error("Forbidden"));
    await expect(banProfileLogin(row.id, reason)).rejects.toThrow("Forbidden");
    expect(chain.rpc).not.toHaveBeenCalled();
  });

  it("calls ban_profile_login with the admin's own session and a trimmed reason", async () => {
    await expect(banProfileLogin(row.id, `  ${reason}  `)).resolves.toEqual({ success: true });
    expect(createAdminClient).not.toHaveBeenCalled();
    expect(chain.rpc).toHaveBeenCalledWith("ban_profile_login", {
      p_profile_id: row.id,
      p_reason: reason,
    });
  });

  it("checks the id and reason before calling the database", async () => {
    await expect(banProfileLogin("not-a-uuid", reason)).resolves.toEqual({
      success: false,
      message: "Select a tutor or student profile.",
    });
    await expect(banProfileLogin(row.id, "   too short ")).resolves.toEqual({
      success: false,
      message: "Give a reason between 10 and 1000 characters.",
    });
    expect(chain.rpc).not.toHaveBeenCalled();
  });

  it("shows the database's own refusal to the admin", async () => {
    const message = "This login is shared with active profiles: Ben Sibling (Student).";
    chain.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message } });
    await expect(banProfileLogin(row.id, reason)).resolves.toEqual({ success: false, message });
  });

  it("hides any other database error behind a generic message, and logs it", async () => {
    chain.rpc.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "Only admins can ban a login." },
    });
    await expect(banProfileLogin(row.id, reason)).resolves.toEqual({
      success: false,
      message: "Unable to ban this login. Nothing was changed.",
    });
    expect(logError).toHaveBeenCalledWith(
      expect.anything(),
      { action: "banProfileLogin", profileId: row.id, actorId: "admin-user" },
      "profile_error",
    );
  });
});
