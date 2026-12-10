import { describe, expect, it } from "vitest";
import {
  sessionDayLabel,
  sessionTimeLabel,
  sessionWeekday,
  spotCheckSubject,
} from "./email-content";

describe("spotCheckSubject", () => {
  it("ends with the session's date and weekday in Eastern time", () => {
    const start = new Date("2026-12-01T21:00:00.000Z"); // Tue 4:00 PM ET
    expect(spotCheckSubject("did_not_happen", start)).toBe(
      "Tutoring Session Did Not Happen - 12/01/26 - Tuesday",
    );
    expect(spotCheckSubject("late_cancel_strike", start)).toBe(
      "Late Cancellation Strike - 12/01/26 - Tuesday",
    );
  });

  it("uses the Eastern date for a late-evening session that's already tomorrow in UTC", () => {
    const start = new Date("2026-12-02T03:30:00.000Z"); // Tue 10:30 PM ET
    expect(spotCheckSubject("too_short", start)).toBe(
      "Tutoring Session Too Short - 12/01/26 - Tuesday",
    );
    expect(sessionWeekday(start)).toBe(2);
  });

  it("handles daylight saving time", () => {
    const start = new Date("2026-07-05T20:00:00.000Z"); // Sun 4:00 PM EDT
    expect(spotCheckSubject("emergency", start)).toBe(
      "Emergency Session Cancellation - 07/05/26 - Sunday",
    );
    expect(sessionWeekday(start)).toBe(0);
    expect(sessionTimeLabel(start)).toBe("4:00 PM ET");
  });
});

describe("labels", () => {
  it("formats the day and time for the email body", () => {
    const start = new Date("2026-12-01T21:00:00.000Z");
    expect(sessionDayLabel(start)).toBe("Tuesday, 12/01");
    expect(sessionTimeLabel(start)).toBe("4:00 PM ET");
  });
});
