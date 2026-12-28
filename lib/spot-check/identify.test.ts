import { describe, expect, it } from "vitest";
import { identifyParticipants, type ExpectedPerson } from "./identify";

const tutor: ExpectedPerson = {
  profileId: "tutor-1",
  firstName: "Mitanshi",
  lastName: "Kumar",
  email: "mitanshi@connectme.org",
};
const student: ExpectedPerson = {
  profileId: "student-1",
  firstName: "Dinesh",
  lastName: "A/L Nagarathanam",
  email: "dinesh@school.org",
};
const people = { tutor, student };
const noIdentities = new Map<string, string>();

const roles = (participants: { id: string; name: string; email: string }[], known = noIdentities) =>
  identifyParticipants(people, participants, known).map((m) => [m.id, m.role, m.matchedBy]);

describe("identifyParticipants", () => {
  it("matches portal emails, case-insensitively, and offers to remember them", () => {
    const matches = identifyParticipants(
      people,
      [
        { id: "a", name: "whatever", email: "Mitanshi@ConnectMe.org" },
        { id: "b", name: "x", email: "dinesh@school.org" },
      ],
      noIdentities,
    );
    expect(matches).toEqual([
      { id: "a", role: "tutor", matchedBy: "email", learnEmail: "mitanshi@connectme.org" },
      { id: "b", role: "student", matchedBy: "email", learnEmail: "dinesh@school.org" },
    ]);
  });

  it("uses a Zoom email already linked to the person", () => {
    const known = new Map([["parent.account@gmail.com", "student-1"]]);
    expect(
      roles([{ id: "a", name: "Mom's laptop", email: "parent.account@gmail.com" }], known),
    ).toEqual([["a", "student", "identity"]]);
  });

  it("falls back to the name when the Zoom email is someone else's", () => {
    expect(
      roles([
        { id: "a", name: "Mitanshi K", email: "personal@gmail.com" },
        { id: "b", name: "Dinesh N", email: "" },
      ]),
    ).toEqual([
      ["a", "tutor", "name_first_initial"],
      ["b", "student", "name_first_initial"],
    ]);
  });

  it("needs a first and last name match when the Zoom email is linked to someone else", () => {
    const known = new Map([["family@gmail.com", "sibling-1"]]);
    const as = (name: string) => roles([{ id: "a", name, email: "family@gmail.com" }], known);
    expect(as("Dinesh")).toEqual([["a", "unknown", null]]);
    expect(as("Dinesh Nagarathanam")).toEqual([["a", "student", "name_first_last"]]);
  });

  it("never matches device names", () => {
    expect(roles([{ id: "a", name: "iPhone (7)", email: "" }])).toEqual([["a", "unknown", null]]);
  });

  it("leaves a first name both people share as unknown", () => {
    const sameFirst = { tutor, student: { ...student, firstName: "Mitanshi", lastName: "Rao" } };
    const matches = identifyParticipants(
      sameFirst,
      [{ id: "a", name: "Mitanshi", email: "" }],
      noIdentities,
    );
    expect(matches[0].role).toBe("unknown");
  });

  it("prefers the stronger name match", () => {
    const sameFirst = { tutor, student: { ...student, firstName: "Mitanshi", lastName: "Rao" } };
    const matches = identifyParticipants(
      sameFirst,
      [{ id: "a", name: "Mitanshi Rao", email: "" }],
      noIdentities,
    );
    expect(matches[0].role).toBe("student");
  });

  it("treats a stranger as unknown", () => {
    expect(roles([{ id: "a", name: "Priya Shah", email: "priya@x.org" }])).toEqual([
      ["a", "unknown", null],
    ]);
  });
});
