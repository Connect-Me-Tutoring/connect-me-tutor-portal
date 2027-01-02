import { describe, expect, it } from "vitest";
import { matchTranscriptSession } from "./transcript-session-match";

const at = (time: string) => `2026-01-05T${time}:00Z`;
const first = { id: "first", date: at("16:00"), durationHours: 1 };
const second = { id: "second", date: at("17:00"), durationHours: 1 };
const match = (start: string, end: string) =>
  matchTranscriptSession(at(start), at(end), [first, second]);

describe("matchTranscriptSession", () => {
  it("matches a session that starts early and runs slightly over", () => {
    expect(match("15:50", "17:05")).toEqual({ status: "matched", sessionId: "first" });
  });

  it("matches the later of two back-to-back sessions", () => {
    expect(match("16:58", "18:00")).toEqual({ status: "matched", sessionId: "second" });
  });

  it("holds a recording that spans two sessions", () => {
    expect(match("16:00", "18:00")).toEqual({
      status: "needs_review",
      candidateSessionIds: ["first", "second"],
    });
  });

  it("holds a recording that is mostly outside the session", () => {
    expect(match("14:00", "16:20")).toEqual({
      status: "needs_review",
      candidateSessionIds: ["first"],
    });
  });

  it("leaves off-schedule and unreadable times unmatched", () => {
    expect(match("12:00", "13:00")).toEqual({ status: "unmatched" });
    expect(matchTranscriptSession("", at("17:00"), [first])).toEqual({ status: "unmatched" });
    expect(match("17:00", "16:00")).toEqual({ status: "unmatched" });
  });
});
