import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createAdminClient: vi.fn(async () => ({ rpc })),
}));
vi.mock("@/lib/posthog", () => ({ logError: vi.fn() }));

import { getPromotionWindow, updateStudentGradeLevels } from "./grade.actions";

const AUG_1 = new Date("2027-08-01T00:00:00Z"); // when vercel.json fires the cron

beforeEach(() => rpc.mockReset());

describe("getPromotionWindow", () => {
  it("uses the Eastern year and a June 1 Eastern sign-up cutoff", () => {
    // 00:00 UTC on Aug 1 is still Jul 31 in New York; the year is the same.
    expect(getPromotionWindow(AUG_1)).toEqual({
      schoolYear: 2027,
      createdBefore: new Date("2027-06-01T04:00:00Z"),
    });
  });
});

describe("updateStudentGradeLevels", () => {
  it("promotes through the database function and summarizes the result", async () => {
    rpc.mockResolvedValueOnce({
      data: {
        already_promoted: false,
        promoted: [
          { id: "a", previous_grade: "4th-grade", new_grade: "5th-grade" },
          { id: "b", previous_grade: "12th-grade", new_grade: "Graduated" },
        ],
      },
      error: null,
    });

    const result = await updateStudentGradeLevels({ now: AUG_1 });

    expect(rpc).toHaveBeenCalledExactlyOnceWith("promote_student_grades", {
      p_school_year: 2027,
      p_created_before: "2027-06-01T04:00:00.000Z",
      p_dry_run: false,
      p_student_id: undefined,
    });
    expect(result).toMatchObject({
      success: true,
      alreadyPromoted: false,
      updatedCount: 2,
      graduatedCount: 1,
      updates: [
        { id: "a", previousGrade: "4th-grade", newGrade: "5th-grade" },
        { id: "b", previousGrade: "12th-grade", newGrade: "Graduated" },
      ],
    });
  });

  it("reports a repeat run for the same school year without promoting anyone", async () => {
    rpc.mockResolvedValueOnce({ data: { already_promoted: true, promoted: [] }, error: null });

    const result = await updateStudentGradeLevels({ now: AUG_1 });

    expect(result).toMatchObject({ success: true, alreadyPromoted: true, updatedCount: 0 });
  });

  it("refuses a single-student run that isn't a dry run", async () => {
    const result = await updateStudentGradeLevels({ testStudentId: "a", now: AUG_1 });

    expect(rpc).not.toHaveBeenCalled();
    expect(result.success).toBe(false);
  });

  it("reports a database error as a failure", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "boom" } });

    const result = await updateStudentGradeLevels({ now: AUG_1 });

    expect(result).toMatchObject({ success: false, errors: [{ error: "boom" }] });
  });
});
