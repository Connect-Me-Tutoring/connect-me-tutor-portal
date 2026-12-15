import { describe, expect, it } from "vitest";

import {
  isTutorNavigationRestricted,
  isTutorOrientationRequired,
  TUTOR_ORIENTATION_REQUIRED_FROM,
} from "./navigation";

const cutoff = Date.parse(TUTOR_ORIENTATION_REQUIRED_FROM);
const before = new Date(cutoff - 1000).toISOString();
const after = new Date(cutoff + 1000).toISOString();

const tutor = (createdAt: string | null, orientationCompletedAt: string | null = null) => ({
  role: "Tutor",
  createdAt,
  orientationCompletedAt,
});

describe("tutor orientation gate", () => {
  it("restricts new tutors who haven't completed orientation while it is enabled", () => {
    expect(isTutorNavigationRestricted(true, tutor(after))).toBe(true);
    expect(isTutorNavigationRestricted(true, tutor(TUTOR_ORIENTATION_REQUIRED_FROM))).toBe(true);
  });

  it("never restricts existing tutors, even without a completion date", () => {
    expect(isTutorNavigationRestricted(true, tutor(before))).toBe(false);
    expect(isTutorNavigationRestricted(true, tutor("2025-03-02T00:00:00.000Z"))).toBe(false);
  });

  it("does not lock out a tutor whose creation date is missing or unreadable", () => {
    expect(isTutorNavigationRestricted(true, tutor(null))).toBe(false);
    expect(isTutorNavigationRestricted(true, tutor("not a date"))).toBe(false);
  });

  it("leaves completed tutors, admins, students, and disabled orientation unrestricted", () => {
    expect(isTutorNavigationRestricted(true, tutor(after, "2026-12-05T12:00:00.000Z"))).toBe(false);
    expect(isTutorNavigationRestricted(true, { role: "Admin", createdAt: after })).toBe(false);
    expect(isTutorNavigationRestricted(true, { role: "Student", createdAt: after })).toBe(false);
    expect(isTutorNavigationRestricted(false, tutor(after))).toBe(false);
    expect(isTutorNavigationRestricted(true, null)).toBe(false);
  });

  it("reports whether orientation is required independently of the feature flag", () => {
    expect(isTutorOrientationRequired(tutor(after))).toBe(true);
    expect(isTutorOrientationRequired(tutor(before))).toBe(false);
  });
});
