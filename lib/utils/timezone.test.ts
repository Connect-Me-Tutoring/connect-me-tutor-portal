import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  isSameTimeZone,
  formatSessionDate,
  getEasternWeekBounds,
  getEasternWeekDays,
  isInEasternWeek,
} from "./timezone";

// The result must not depend on the timezone the code runs in (UTC on Vercel, local in browsers).
describe.each(["UTC", "America/New_York", "America/Los_Angeles", "Asia/Tokyo"])(
  "Eastern week (process TZ %s)",
  (tz) => {
    const originalTZ = process.env.TZ;
    beforeAll(() => {
      process.env.TZ = tz;
    });
    afterAll(() => {
      process.env.TZ = originalTZ;
    });

    const iso = (d: Date) => d.toISOString();

    describe("getEasternWeekBounds", () => {
      it("spans Sunday 00:00 to Saturday 23:59:59.999 Eastern (EST week)", () => {
        const { weekStart, weekEnd } = getEasternWeekBounds(new Date("2026-12-09T17:00:00Z"));
        expect(iso(weekStart)).toBe("2026-12-06T05:00:00.000Z");
        expect(iso(weekEnd)).toBe("2026-12-13T04:59:59.999Z");
      });

      it("handles the fall-back DST week of 2026-11-01", () => {
        const { weekStart, weekEnd } = getEasternWeekBounds(new Date("2026-11-04T12:00:00Z"));
        // Starts at midnight EDT (UTC-4), ends at midnight EST (UTC-5)
        expect(iso(weekStart)).toBe("2026-11-01T04:00:00.000Z");
        expect(iso(weekEnd)).toBe("2026-11-08T04:59:59.999Z");
      });

      it("handles the spring-forward DST week of 2026-03-08", () => {
        const { weekStart, weekEnd } = getEasternWeekBounds(new Date("2026-03-11T12:00:00Z"));
        // Starts at midnight EST (UTC-5), ends at midnight EDT (UTC-4)
        expect(iso(weekStart)).toBe("2026-03-08T05:00:00.000Z");
        expect(iso(weekEnd)).toBe("2026-03-15T03:59:59.999Z");
      });

      it("treats UTC Sunday 02:00 as still Saturday in Eastern", () => {
        // 2026-12-13T02:00Z is Saturday 2026-12-12 9pm EST
        const { weekStart, weekEnd } = getEasternWeekBounds(new Date("2026-12-13T02:00:00Z"));
        expect(iso(weekStart)).toBe("2026-12-06T05:00:00.000Z");
        expect(iso(weekEnd)).toBe("2026-12-13T04:59:59.999Z");
      });
    });

    describe("getEasternWeekDays", () => {
      it("lists Sunday to Saturday of the Eastern week", () => {
        const { weekStart } = getEasternWeekBounds(new Date("2026-12-09T17:00:00Z"));
        const days = getEasternWeekDays(weekStart);
        expect(days[0]).toEqual({ date: "2026-12-06", day: "sunday" });
        expect(days[6]).toEqual({ date: "2026-12-12", day: "saturday" });
        expect(days).toHaveLength(7);
      });

      it("spans a DST change", () => {
        const { weekStart } = getEasternWeekBounds(new Date("2026-11-04T12:00:00Z"));
        expect(getEasternWeekDays(weekStart).map((d) => d.date)).toEqual([
          "2026-11-01",
          "2026-11-02",
          "2026-11-03",
          "2026-11-04",
          "2026-11-05",
          "2026-11-06",
          "2026-11-07",
        ]);
      });
    });

    describe("isInEasternWeek", () => {
      const midweek = new Date("2026-12-09T17:00:00Z");

      it("includes a Saturday 10pm Eastern session", () => {
        // Saturday 2026-12-12 10pm EST = 2026-12-13T03:00Z (past UTC Saturday)
        expect(isInEasternWeek("2026-12-13T03:00:00+00:00", midweek)).toBe(true);
        // Saturday 11:59pm EST
        expect(isInEasternWeek("2026-12-13T04:59:00Z", midweek)).toBe(true);
      });

      it("includes Sunday just after midnight Eastern and excludes the Saturday before", () => {
        expect(isInEasternWeek("2026-12-06T05:30:00Z", midweek)).toBe(true); // Sun 12:30am EST
        expect(isInEasternWeek("2026-12-06T04:30:00Z", midweek)).toBe(false); // Sat 11:30pm EST
      });

      it("excludes the next Sunday Eastern", () => {
        expect(isInEasternWeek("2026-12-13T05:00:00Z", midweek)).toBe(false); // Sun 12am EST
        expect(isInEasternWeek("2026-12-13T15:00:00Z", midweek)).toBe(false); // Sun 10am EST
      });

      it("keeps Saturday-night sessions when evaluated at UTC Sunday 02:00", () => {
        const now = new Date("2026-12-13T02:00:00Z"); // Saturday 9pm EST
        expect(isInEasternWeek("2026-12-13T03:00:00Z", now)).toBe(true); // Sat 10pm EST
        expect(isInEasternWeek("2026-12-07T23:00:00Z", now)).toBe(true); // Mon 6pm EST
        expect(isInEasternWeek("2026-12-13T15:00:00Z", now)).toBe(false); // next Sun 10am EST
      });

      it("handles sessions on DST transition days", () => {
        const fallWeek = new Date("2026-11-04T12:00:00Z");
        expect(isInEasternWeek("2026-11-01T05:30:00Z", fallWeek)).toBe(true); // Sun 1:30am EST
        expect(isInEasternWeek("2026-11-08T03:00:00Z", fallWeek)).toBe(true); // Sat 10pm EST
        expect(isInEasternWeek("2026-11-01T03:30:00Z", fallWeek)).toBe(false); // Sat 11:30pm EDT

        const springWeek = new Date("2026-03-11T12:00:00Z");
        expect(isInEasternWeek("2026-03-08T07:30:00Z", springWeek)).toBe(true); // Sun 3:30am EDT
        expect(isInEasternWeek("2026-03-15T02:00:00Z", springWeek)).toBe(true); // Sat 10pm EDT
        expect(isInEasternWeek("2026-03-15T04:00:00Z", springWeek)).toBe(false); // Sun 12am EDT
      });

      it("accepts Date inputs", () => {
        expect(isInEasternWeek(new Date("2026-12-13T03:00:00Z"), midweek)).toBe(true);
      });
    });
  },
);

describe("formatSessionDate", () => {
  // Mon Dec 14 2026, 3:00 PM in New York.
  const date = "2026-12-14T20:00:00Z";

  it("defaults to Eastern time", () => {
    expect(formatSessionDate(date)).toMatch(/December 14, 2026.*3:00\sPM EST/);
  });

  it("shows the given zone, including a change of day", () => {
    expect(formatSessionDate(date, "Europe/London")).toMatch(/December 14, 2026.*8:00\sPM GMT/);
    expect(formatSessionDate(date, "Asia/Kolkata")).toMatch(
      /December 15, 2026.*1:30\sAM GMT\+5:30/,
    );
  });
});

describe("isSameTimeZone", () => {
  it("matches aliases and tells apart zones that only differ in summer", () => {
    expect(isSameTimeZone("Asia/Kolkata", "Asia/Calcutta")).toBe(true);
    expect(isSameTimeZone("America/New_York", "America/Bogota")).toBe(false);
  });
});
