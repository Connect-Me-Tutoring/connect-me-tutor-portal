import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ role: "Tutor" }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/posthog", () => ({ logError: vi.fn() }));
vi.mock("@/lib/actions/user/actions", () => ({ cachedGetUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/actions/cache", () => ({ cachedGetProfile: async () => ({ role: mocks.role }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
    from: () => ({ select: () => ({ eq: async () => ({ data: [], error: null }) }) }),
  }),
}));

import { getAdminChatHeader, getPairingChatHeader } from "./chat-pages.server";

describe("chat back links", () => {
  beforeEach(() => {
    mocks.role = "Tutor";
  });

  it("sends tutors back to their chat list", async () => {
    expect((await getPairingChatHeader("p1")).back.href).toBe("/dashboard/chats");
    expect((await getAdminChatHeader("c1")).back.href).toBe("/dashboard/chats");
  });

  it("sends admins back to the page each kind of chat is opened from", async () => {
    mocks.role = "Admin";
    expect((await getPairingChatHeader("p1")).back.href).toBe("/dashboard/enrollments");
    expect((await getAdminChatHeader("c1")).back.href).toBe("/dashboard/admin-conversations");
  });
});
