import { expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ pairings: vi.fn(), latest: vi.fn(async () => ({})) }));

vi.mock("@/lib/actions/user/actions", () => ({ cachedGetUser: async () => ({ id: "login" }) }));
vi.mock("@/lib/actions/cache", () => ({
  cachedGetProfile: async () => ({ id: "tutor-profile", role: "Tutor" }),
}));
vi.mock("@/lib/actions/chat/server.actions", () => ({
  fetchUserAdminConversation: async () => "a",
}));
vi.mock("@/lib/actions/pairing/server.actions", () => ({ getAccountPairings: mocks.pairings }));
vi.mock("@/lib/chat/chat-pages.server", () => ({ getLatestMessages: mocks.latest }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/components/chat/conversations/pairing-conversations", () => ({ ChatList: () => null }));

import ChatPage from "./page";

const listed = async () => {
  const page = await ChatPage();
  return page.props.children.at(-1).props.pairings;
};

it("lists only the active profile's chats when the login also has a student profile", async () => {
  const teaching = { id: "p1", tutor_id: "tutor-profile", student_id: "s1" };
  const learning = { id: "p2", tutor_id: "t2", student_id: "student-profile" };
  mocks.pairings.mockResolvedValue([teaching, learning]);

  expect(await listed()).toEqual([teaching]);
  expect(mocks.latest).toHaveBeenCalledWith(["p1"]);
});

it("passes on that the chats couldn't load", async () => {
  mocks.pairings.mockResolvedValue(null);
  expect(await listed()).toBeNull();
});
