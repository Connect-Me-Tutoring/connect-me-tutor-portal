import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { getPairingChatTitle } from "@/lib/chat/chat-title";
import type { SharedPairing } from "@/types/pairing";
import { ChatList } from "./pairing-conversations";

vi.mock("@/lib/chat/chat-pages.server", () => ({}));

const id = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;
const pairing = (n: number, student: string) =>
  ({
    id: id(n),
    student_id: `s${n}`,
    tutor_id: "t1",
    student: { id: `s${n}`, first_name: student, last_name: "Park" },
    tutor: { id: "t1", first_name: "Maya", last_name: "Chen" },
  }) as unknown as SharedPairing;
const message = (content: string | null, user_id: string, hoursAgo: number) => ({
  content,
  user_id,
  created_at: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(),
});

describe("ChatList", () => {
  it("labels a tutor's contacts as students and lists the newest chat first", () => {
    const markup = renderToStaticMarkup(
      <ChatList
        profile={{ id: "t1", role: "Tutor" }}
        pairings={[pairing(1, "Leo"), pairing(2, "Sofia"), pairing(3, "Ana")]}
        latestMessages={{
          [id(1)]: message("See you then", "t1", 5),
          [id(2)]: message(null, "s2", 1),
          [id(3)]: null,
        }}
      />,
    );
    expect(markup).toContain(">Student<");
    expect(markup).not.toContain(">Tutor<");
    expect(markup).toContain("You: See you then");
    expect(markup).toContain("5 hours ago");
    expect(markup).toContain("Sent a file");
    expect(markup).toContain("No messages yet");
    expect(markup.indexOf("Sofia")).toBeLessThan(markup.indexOf("Leo"));
    expect(markup.indexOf("Leo")).toBeLessThan(markup.indexOf("Ana"));
  });

  it("labels a student's contact as their tutor", () => {
    const markup = renderToStaticMarkup(
      <ChatList
        profile={{ id: "s1", role: "Student" }}
        pairings={[pairing(1, "Leo")]}
        latestMessages={{}}
      />,
    );
    expect(markup).toContain("Maya Chen");
    expect(markup).toContain(">Tutor<");
    // The lookup failed, so don't claim the chat is empty.
    expect(markup).not.toContain("No messages yet");
  });

  it("says so when the chats couldn't load, instead of showing none", () => {
    const markup = renderToStaticMarkup(
      <ChatList profile={{ id: "t1", role: "Tutor" }} pairings={null} latestMessages={{}} />,
    );
    expect(markup).toContain("load your chats");
    expect(markup).not.toContain("No chats yet");
  });
});

describe("getPairingChatTitle", () => {
  it("names the other person, or both for someone outside the pairing", () => {
    expect(getPairingChatTitle("t1", pairing(1, "Leo"))).toBe("Leo Park");
    expect(getPairingChatTitle("s1", pairing(1, "Leo"))).toBe("Maya Chen");
    expect(getPairingChatTitle("admin", pairing(1, "Leo"))).toBe("Maya Chen & Leo Park");
    expect(getPairingChatTitle("t1", null)).toBe("Chat");
  });
});
