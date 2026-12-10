import { describe, expect, it } from "vitest";
import {
  normalizeZoomParticipationEvents,
  type RawZoomParticipantEvent,
} from "@/lib/zoom/participation-normalize";
import type { ParticipantRole } from "./identify";
import { computeZoomMinutes } from "./overlap";

const start = new Date("2026-12-01T21:00:00.000Z"); // 4:00 PM ET
const end = new Date("2026-12-01T22:00:00.000Z");
const at = (minute: number) => new Date(start.getTime() + minute * 60_000).toISOString();

let n = 0;
const row = (
  participant: string,
  action: "joined" | "left",
  minute: number,
): RawZoomParticipantEvent => ({
  id: `row-${n++}`,
  participant_id: participant,
  name: participant,
  email: null,
  action,
  timestamp: at(minute),
});

function minutes(rows: RawZoomParticipantEvent[], roles: Record<string, ParticipantRole>) {
  const { events } = normalizeZoomParticipationEvents(rows, {
    sessionStart: start,
    sessionEnd: end,
    now: new Date(end.getTime() + 24 * 3600_000),
  });
  return computeZoomMinutes(events, new Map(Object.entries(roles)), { start, end });
}

describe("computeZoomMinutes", () => {
  it("measures time together, not each person's total", () => {
    const result = minutes(
      [row("t", "joined", 0), row("t", "left", 60), row("s", "joined", 50), row("s", "left", 90)],
      { t: "tutor", s: "student" },
    );
    expect(result).toMatchObject({ tutorMinutes: 60, studentMinutes: 10, togetherMinutes: 10 });
  });

  it("doesn't count time before the scheduled start", () => {
    const result = minutes([row("t", "joined", -30), row("t", "left", 10)], { t: "tutor" });
    expect(result.tutorMinutes).toBe(10);
  });

  it("counts a late tutor's wait only from when they arrived", () => {
    const result = minutes([row("t", "joined", 40), row("t", "left", 55)], { t: "tutor" });
    expect(result.tutorMinutes).toBe(15);
    expect(result.tutorJoined).toBe(true);
  });

  it("adds up repeat joins without double counting", () => {
    const result = minutes(
      [
        row("t", "joined", 0),
        row("t", "left", 10),
        row("t", "joined", 20),
        row("t", "left", 40),
        row("s", "joined", 5),
        row("s", "left", 35),
      ],
      { t: "tutor", s: "student" },
    );
    expect(result).toMatchObject({ tutorMinutes: 30, studentMinutes: 30, togetherMinutes: 20 });
  });

  it("merges two devices for the same person", () => {
    const result = minutes(
      [
        row("s1", "joined", 0),
        row("s1", "left", 30),
        row("s2", "joined", 20),
        row("s2", "left", 45),
      ],
      { s1: "student", s2: "student" },
    );
    expect(result.studentMinutes).toBe(45);
  });

  it("counts someone still in the meeting to the scheduled end", () => {
    const result = minutes([row("t", "joined", 10), row("s", "joined", 15)], {
      t: "tutor",
      s: "student",
    });
    expect(result).toMatchObject({ tutorMinutes: 50, togetherMinutes: 45 });
  });

  it("infers the join when only a leave was logged", () => {
    const result = minutes([row("s", "left", 20)], { s: "student" });
    expect(result.studentMinutes).toBe(20);
  });

  it("flags anyone who isn't the tutor or student", () => {
    const result = minutes([row("x", "joined", 0), row("x", "left", 30)], { x: "unknown" });
    expect(result).toMatchObject({ unknownPresent: true, tutorJoined: false, togetherMinutes: 0 });
  });
});
