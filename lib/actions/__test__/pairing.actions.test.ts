import { describe, expect, it } from "vitest";
import { timeToMinutes } from "../pairing/client.actions";

describe("timeToMinutes", () => {
  it("converts HH:MM (no seconds) to minutes since midnight", () => {
    // Regression case: enrollment schedule times come back as "HH:MM", and
    // splitting on ":" previously left `seconds` undefined, making the whole
    // sum NaN.
    expect(timeToMinutes("13:00")).toBe(780);
  });

  it("converts HH:MM:SS to minutes since midnight", () => {
    expect(timeToMinutes("13:00:30")).toBe(780.5);
  });

  it("handles midnight", () => {
    expect(timeToMinutes("00:00")).toBe(0);
  });
});
