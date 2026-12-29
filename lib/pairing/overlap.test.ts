import { describe, expect, it } from "vitest";
import {
  computeOverlappingAvailabilitySlots,
  findSharedHours,
  toEasternAvailability,
} from "./overlap";

const WINTER = new Date("2026-12-22T12:00:00Z");
const SUMMER = new Date("2026-07-01T12:00:00Z");

const slot = (day: string, startTime: string, endTime: string) => ({ day, startTime, endTime });

describe("toEasternAvailability", () => {
  it("rolls Monday night Pacific into Tuesday morning Eastern", () => {
    expect(
      toEasternAvailability([slot("Monday", "22:00", "23:00")], "America/Los_Angeles", WINTER),
    ).toEqual([slot("Tuesday", "01:00", "02:00")]);
  });

  it("rolls back a day, across the start of the week, from zones ahead of Eastern", () => {
    expect(
      toEasternAvailability([slot("Monday", "06:00", "08:00")], "Asia/Kolkata", WINTER),
    ).toEqual([slot("Sunday", "19:30", "21:30")]);
  });

  it("rolls forward across the end of the week", () => {
    expect(
      toEasternAvailability([slot("Sunday", "22:00", "23:00")], "America/Los_Angeles", WINTER),
    ).toEqual([slot("Monday", "01:00", "02:00")]);
  });

  it("follows daylight saving", () => {
    const monday = [slot("Monday", "20:00", "21:00")];
    expect(toEasternAvailability(monday, "Asia/Kolkata", WINTER)[0].startTime).toBe("09:30");
    expect(toEasternAvailability(monday, "Asia/Kolkata", SUMMER)[0].startTime).toBe("10:30");
  });

  it("splits a slot that crosses midnight Eastern", () => {
    expect(
      toEasternAvailability([slot("Friday", "19:00", "23:00")], "America/Los_Angeles", WINTER),
    ).toEqual([slot("Friday", "22:00", "23:59"), slot("Saturday", "00:00", "02:00")]);
  });

  it("reads an end before the start as the next day", () => {
    expect(
      toEasternAvailability([slot("Monday", "18:00", "00:00")], "America/New_York", WINTER),
    ).toEqual([slot("Monday", "18:00", "23:59")]);
  });

  it("keeps an all-day week as seven whole days", () => {
    const week = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map(
      (day) => slot(day, "00:00", "23:59"),
    );
    const eastern = toEasternAvailability(week, "America/Los_Angeles", WINTER);
    expect(eastern).toEqual(week);
  });

  it.each([null, undefined, "", "Not/AZone"])("treats zone %s as Eastern", (timeZone) => {
    const slots = [slot("Monday", "09:00", "17:00")];
    expect(toEasternAvailability(slots, timeZone, WINTER)).toEqual(slots);
  });

  it("skips blank, malformed and zero-length slots", () => {
    expect(
      toEasternAvailability(
        [
          slot("Monday", "", ""),
          slot("Someday", "09:00", "10:00"),
          slot("Monday", "abc", "10:00"),
          slot("Monday", "09:00", "09:00"),
          slot("Monday", "09:70", "11:00"),
          slot("constructor", "09:00", "10:00"),
          null,
        ],
        "America/Chicago",
        WINTER,
      ),
    ).toEqual([]);
    expect(toEasternAvailability(null, "America/Chicago", WINTER)).toEqual([]);
  });

  it("finds the real overlap between people in different zones", () => {
    const tutor = toEasternAvailability(
      [slot("Tuesday", "06:00", "08:00")],
      "Asia/Kolkata",
      WINTER,
    );
    const student = toEasternAvailability(
      [slot("Monday", "17:00", "19:00")],
      "America/Los_Angeles",
      WINTER,
    );
    expect(computeOverlappingAvailabilitySlots(tutor, student)).toEqual([
      slot("Monday", "20:00", "21:30"),
    ]);
  });
});

describe("findSharedHours", () => {
  const person = (timeZone: string, ...availability: ReturnType<typeof slot>[]) => ({
    availability,
    timeZone,
  });
  const shared = (timeZone: string, startTime: string, endTime: string, day = "Wednesday") => {
    const both = person(timeZone, slot(day, startTime, endTime));
    return findSharedHours(both, both, WINTER);
  };

  it("picks the hour in the middle of the overlap", () => {
    expect(shared("America/New_York", "09:00", "17:00")).toEqual([
      slot("Wednesday", "13:00", "14:00"),
    ]);
  });

  it("stays inside an overlap that isn't on the hour", () => {
    expect(shared("America/New_York", "09:30", "10:30")).toEqual([
      slot("Wednesday", "09:30", "10:30"),
    ]);
  });

  it("offers one hour per shared day, Monday first", () => {
    const week = person(
      "America/New_York",
      slot("Friday", "00:00", "23:59"),
      slot("Monday", "15:00", "18:00"),
      slot("Thursday", "00:00", "23:59"),
    );
    expect(findSharedHours(week, week, WINTER)).toEqual([
      slot("Monday", "16:00", "17:00"),
      slot("Thursday", "12:00", "13:00"),
      slot("Friday", "12:00", "13:00"),
    ]);
  });

  it.each([
    ["ends at Eastern midnight", "20:00", "21:00", slot("Monday", "23:00", "00:00")],
    ["crosses Eastern midnight", "20:30", "21:30", slot("Monday", "23:30", "00:30")],
    ["starts at Eastern midnight", "21:00", "22:00", slot("Tuesday", "00:00", "01:00")],
  ])("finds a Pacific hour that %s", (_label, startTime, endTime, expected) => {
    expect(shared("America/Los_Angeles", startTime, endTime, "Monday")).toEqual([expected]);
  });

  it("finds an hour across the end of the week", () => {
    expect(shared("America/Los_Angeles", "20:30", "21:30", "Sunday")).toEqual([
      slot("Sunday", "23:30", "00:30"),
    ]);
    const always = person(
      "America/New_York",
      ...["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((day) =>
        slot(day, "00:00", "23:59"),
      ),
    );
    const sunday = person("America/Los_Angeles", slot("Sunday", "20:30", "21:30"));
    const expected = [slot("Sunday", "23:30", "00:30")];
    expect(findSharedHours(always, sunday, WINTER)).toEqual(expected);
    expect(findSharedHours(sunday, always, WINTER)).toEqual(expected);
  });

  it("returns nothing when there is no whole hour in common", () => {
    expect(shared("America/New_York", "09:00", "09:45")).toEqual([]);
    expect(
      findSharedHours(
        person("America/New_York", slot("Monday", "20:00", "21:00")),
        person("America/Los_Angeles", slot("Monday", "20:00", "21:00")),
        WINTER,
      ),
    ).toEqual([]);
  });
});
