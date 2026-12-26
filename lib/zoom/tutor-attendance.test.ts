import { describe, expect, it } from "vitest";
import { isTutorParticipant, tutorAttended, type ZoomParticipantEvent } from "./tutor-attendance";

const tutor = { firstName: "Alex", lastName: "Rivera", email: "Alex.Rivera@example.com" };
const student = {
  firstName: "Sam",
  lastName: "Lee",
  emails: ["sam@student.test", "parent@family.test"],
};
const who = (name: string, email: string | null = null) => ({ name, email });

describe("isTutorParticipant", () => {
  it("matches on email regardless of case and whitespace", () => {
    expect(isTutorParticipant(who("Zoom User", " alex.rivera@EXAMPLE.com "), tutor, student)).toBe(
      true,
    );
  });

  it.each(["Alex", "alex r.", "Alex Rivera (Tutor)", "Tutor - ALEX"])(
    "matches the first name as a whole word in %j",
    (name) => {
      expect(isTutorParticipant(who(name), tutor, student)).toBe(true);
    },
  );

  it.each(["Alexandra", "Sam Lee", "iPhone", ""])("does not match %j", (name) => {
    expect(isTutorParticipant(who(name), tutor, student)).toBe(false);
  });

  it("ignores accents and punctuation", () => {
    expect(
      isTutorParticipant(
        who("jose-luis o"),
        { firstName: "José-Luis", lastName: "Ortiz", email: null },
        student,
      ),
    ).toBe(true);
  });

  it("never takes the student's or parent's signed-in account for the tutor", () => {
    expect(isTutorParticipant(who("Alex", "SAM@student.test"), tutor, student)).toBe(false);
    expect(isTutorParticipant(who("Alex Rivera", "parent@family.test"), tutor, student)).toBe(
      false,
    );
  });

  it("requires the last name too when the student shares the tutor's first name", () => {
    const sameName = { firstName: "Alex", lastName: "Chen", emails: [] };
    expect(isTutorParticipant(who("Alex"), tutor, sameName)).toBe(false);
    expect(isTutorParticipant(who("Alex Chen"), tutor, sameName)).toBe(false);
    expect(isTutorParticipant(who("Alex Rivera"), tutor, sameName)).toBe(true);
  });

  it("requires the last name too when the tutor's first name is the student's last name", () => {
    const jordan = { firstName: "Jordan", lastName: "Smith", email: null };
    const taylorJordan = { firstName: "Taylor", lastName: "Jordan", emails: [] };
    expect(isTutorParticipant(who("Taylor Jordan"), jordan, taylorJordan)).toBe(false);
    expect(isTutorParticipant(who("Jordan Smith"), jordan, taylorJordan)).toBe(true);
  });

  it("requires the last name too for a one-letter first name", () => {
    const initial = { firstName: "J", lastName: "Park", email: null };
    expect(isTutorParticipant(who("J"), initial, student)).toBe(false);
    expect(isTutorParticipant(who("J Park"), initial, student)).toBe(true);
  });

  it("never matches a blank email against a blank email", () => {
    expect(
      isTutorParticipant(who("Someone", ""), { firstName: "", lastName: "", email: "" }, null),
    ).toBe(false);
  });
});

describe("tutorAttended", () => {
  const start = new Date("2026-12-07T21:00:00Z");
  const end = new Date("2026-12-07T22:00:00Z");
  const at = (minutesFromStart: number) =>
    new Date(start.getTime() + minutesFromStart * 60_000).toISOString();
  const event = (name: string, action: string, minutes: number): ZoomParticipantEvent => ({
    name,
    email: null,
    action,
    timestamp: at(minutes),
  });
  const attended = (events: ZoomParticipantEvent[]) =>
    tutorAttended(events, tutor, student, { start, end });

  it("counts a tutor who joined during the session", () => {
    expect(attended([event("Sam Lee", "joined", 0), event("Alex", "joined", 5)])).toBe(true);
  });

  it("counts a tutor who joined early and was still there at the start", () => {
    expect(attended([event("Alex", "joined", -10), event("Alex", "left", 60)])).toBe(true);
  });

  it("counts a tutor whose only logged event is leaving during or after the session", () => {
    expect(attended([event("Alex", "left", 70)])).toBe(true);
  });

  it("does not count a tutor who joined early and left before the start", () => {
    expect(attended([event("Alex", "joined", -30), event("Alex", "left", -5)])).toBe(false);
  });

  it("ignores events from before the session was rescheduled", () => {
    expect(
      attended([event("Alex", "joined", -7 * 24 * 60), event("Alex", "left", -7 * 24 * 60 + 60)]),
    ).toBe(false);
  });

  it("ignores events long after the session", () => {
    expect(attended([event("Alex", "left", 5 * 60)])).toBe(false);
  });

  it("ignores a join after the scheduled end", () => {
    expect(attended([event("Alex", "joined", 70)])).toBe(false);
  });

  it("is false with only the student present, or nobody", () => {
    expect(attended([event("Sam Lee", "joined", 0)])).toBe(false);
    expect(attended([])).toBe(false);
  });
});
