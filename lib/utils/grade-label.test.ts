import { describe, expect, it } from "vitest";
import { formatGradeLabel } from "./grade-label";

describe("formatGradeLabel", () => {
  it("formats numbered grades", () => {
    expect(formatGradeLabel("1st-grade")).toBe("1st Grade");
    expect(formatGradeLabel("4th-grade")).toBe("4th Grade");
  });

  it("keeps Kindergarten and Graduated as they are", () => {
    expect(formatGradeLabel("Kindergarten")).toBe("Kindergarten");
    expect(formatGradeLabel("Graduated")).toBe("Graduated");
  });

  it("shows a placeholder for a missing grade", () => {
    expect(formatGradeLabel(null)).toBe("Not set");
    expect(formatGradeLabel("  ")).toBe("Not set");
  });
});
