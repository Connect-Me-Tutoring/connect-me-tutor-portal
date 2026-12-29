import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  lookup: vi.fn(),
  insert: vi.fn(),
  remove: vi.fn(),
  latestMessage: vi.fn(),
  oldest: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  // Only the admin client may create conversations; RLS rejects it for tutors and students.
  createAdminClient: vi.fn(async () => ({
    from: (table: string) => ({
      insert: (rows: unknown) => mocks.insert(table, rows),
      delete: () => ({ eq: (column: string, id: string) => mocks.remove(table, column, id) }),
    }),
  })),
  createClient: vi.fn(async () => ({
    rpc: mocks.lookup,
    from: () => ({
      select: () => ({
        in: () => ({
          order: () => ({
            limit: () => ({ maybeSingle: mocks.latestMessage, single: mocks.oldest }),
          }),
        }),
      }),
    }),
  })),
}));
vi.mock("@/lib/actions/profile/server.actions", () => ({
  getProfileFromUserSettings: vi.fn(async () => ({ id: "profile-1" })),
}));
vi.mock("@/lib/actions/user/server.actions", () => ({ getUserFromAction: vi.fn() }));
vi.mock("@/lib/actions/auth/authz.server", () => ({
  isActiveAdmin: vi.fn(),
  requireAuthenticatedUser: vi.fn(),
  requireSelfOrAdmin: vi.fn(),
}));
vi.mock("@/lib/posthog", () => ({ logError: vi.fn() }));
vi.mock("@/lib/chat/dispatch-chat-message-emails", () => ({ dispatchChatMessageEmails: vi.fn() }));

import { fetchUserAdminConversation } from "@/lib/actions/chat/server.actions";

describe("fetchUserAdminConversation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.lookup.mockResolvedValue({ data: [], error: null });
    mocks.insert.mockResolvedValue({ error: null });
  });

  it("returns the existing conversation", async () => {
    mocks.lookup.mockResolvedValue({ data: [{ conversation_id: "c1" }], error: null });
    await expect(fetchUserAdminConversation("user-1")).resolves.toBe("c1");
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("opens the duplicate with the latest message", async () => {
    mocks.lookup.mockResolvedValue({
      data: [{ conversation_id: "c1" }, { conversation_id: "c2" }],
      error: null,
    });
    mocks.latestMessage.mockResolvedValue({ data: { room_id: "c2" }, error: null });
    await expect(fetchUserAdminConversation("user-1")).resolves.toBe("c2");
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("opens the oldest duplicate when none has messages", async () => {
    mocks.lookup.mockResolvedValue({
      data: [{ conversation_id: "c1" }, { conversation_id: "c2" }],
      error: null,
    });
    mocks.latestMessage.mockResolvedValue({ data: null, error: null });
    mocks.oldest.mockResolvedValue({ data: { id: "c1" }, error: null });
    await expect(fetchUserAdminConversation("user-1")).resolves.toBe("c1");
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("returns the new conversation on the first visit", async () => {
    const id = await fetchUserAdminConversation("user-1");
    expect(id).toEqual(expect.any(String));
    expect(mocks.insert).toHaveBeenCalledWith("conversations", [{ id, admin_conversation: true }]);
    expect(mocks.insert).toHaveBeenCalledWith("conversation_participant", [
      { conversation_id: id, profile_id: "profile-1" },
    ]);
  });

  it("doesn't create a conversation when the lookup fails", async () => {
    mocks.lookup.mockResolvedValue({ data: null, error: new Error("db down") });
    await expect(fetchUserAdminConversation("user-1")).rejects.toThrow("db down");
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("returns null and removes the new conversation when the user can't be added", async () => {
    mocks.insert.mockImplementation(async (table: string) => ({
      error: table === "conversation_participant" ? new Error("denied") : null,
    }));
    await expect(fetchUserAdminConversation("user-1")).resolves.toBeNull();
    const [{ id }] = mocks.insert.mock.calls[0][1];
    expect(mocks.remove).toHaveBeenCalledWith("conversations", "id", id);
  });
});
