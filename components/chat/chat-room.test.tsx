// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ROOM = "00000001-0000-4000-8000-000000000000";
const person = (id: string, first_name: string) => ({ id, first_name, last_name: "Test" });
const mocks = vi.hoisted(() => ({ profile: {}, pairing: undefined as unknown, messages: [{}] }));

vi.mock("@/hooks/auth", () => ({ useFetchProfile: () => ({ profile: mocks.profile }) }));
vi.mock("@/hooks/pairings", () => ({ usePairing: () => ({ pairing: mocks.pairing }) }));
vi.mock("@/lib/actions/chat/server.actions", () => ({
  fetchAdmins: async () => [person("a1", "Ada"), person("a2", "Alan")],
  getChatRoomEmailMutedState: async () => ({ muted: false }),
  sendChatMessage: vi.fn(),
  setChatRoomEmailMuted: vi.fn(),
}));
vi.mock("@/lib/supabase/client", () => {
  const channel = { on: () => channel, subscribe: () => channel };
  const client = {
    from: () => ({
      select: () => ({
        eq: () => ({ order: async () => ({ data: mocks.messages, error: null }) }),
      }),
    }),
    channel: () => channel,
    removeChannel: vi.fn(),
  };
  return { createClient: () => client, supabase: client };
});

import { ChatRoom } from "./chat-room";

const message = (user_id: string, content: string) => ({
  id: content,
  user_id,
  content,
  room_id: ROOM,
  created_at: "2026-12-30T12:00:00Z",
});
const sidebar = () => screen.getAllByText("Participants")[0].closest("div.border-r") as HTMLElement;

describe("ChatRoom participants", () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("lists only the tutor and student, but labels an admin's message", async () => {
    mocks.profile = { id: "t1", firstName: "Maya", lastName: "Test", role: "Tutor" };
    mocks.pairing = { tutor: person("t1", "Maya"), student: person("s1", "Leo") };
    mocks.messages = [message("a1", "Hello from the team")];
    render(<ChatRoom type="pairing" roomId={ROOM} />);

    const bubble = (await screen.findByText("Hello from the team")).closest(".items-start")!;
    expect(within(bubble as HTMLElement).getByText("Ada Test")).toBeTruthy();
    expect(within(bubble as HTMLElement).getByText("admin")).toBeTruthy();
    expect(within(sidebar()).getByText("Leo Test")).toBeTruthy();
    expect(within(sidebar()).getByText("Maya Test")).toBeTruthy();
    expect(within(sidebar()).queryByText(/Ada|Alan/)).toBeNull();
    expect(screen.getByText("2 participants")).toBeTruthy();
  });

  it("shows admins the tutor they are talking to, with the tutor's messages", async () => {
    mocks.profile = { id: "a1", firstName: "Ada", lastName: "Test", role: "Admin" };
    mocks.pairing = undefined;
    mocks.messages = [message("t1", "I need help")];
    render(
      <ChatRoom
        type="admin"
        roomId={ROOM}
        initialUsers={[{ id: "t1", name: "Maya Test", role: "tutor" }]}
      />,
    );

    expect(await screen.findByText("I need help")).toBeTruthy();
    expect(within(sidebar()).getByText("Maya Test")).toBeTruthy();
    expect(within(sidebar()).queryByText("Ada Test")).toBeNull();
    expect(screen.getByText("1 participant")).toBeTruthy();
  });
});
