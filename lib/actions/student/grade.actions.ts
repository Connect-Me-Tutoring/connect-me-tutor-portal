import "server-only";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import { createAdminClient } from "@/lib/supabase/server";
import { logError } from "@/lib/posthog";
import { EASTERN_TIMEZONE } from "@/lib/utils/timezone";
import type { StudentGrade } from "@/types/grade";

export interface UpdateStudentGradeLevelsOptions {
  testStudentId?: string;
  dryRun?: boolean;
  now?: Date;
}

export interface GradeUpdateRecord {
  id: string;
  previousGrade: string;
  newGrade: StudentGrade;
}

export interface UpdateStudentGradeLevelsResult {
  success: boolean;
  dryRun: boolean;
  schoolYear: number;
  alreadyPromoted: boolean;
  updatedCount: number;
  graduatedCount: number;
  updates: GradeUpdateRecord[];
  errors: { error: string }[];
}

interface PromoteStudentGradesResponse {
  already_promoted: boolean;
  promoted: { id: string; previous_grade: string; new_grade: StudentGrade }[];
}

/**
 * The school year starting this fall, and the sign-up cutoff for promotion. Students who
 * joined on or after June 1 most likely entered the grade they are starting in the fall,
 * so they are not moved up again.
 */
export function getPromotionWindow(now: Date = new Date()) {
  const schoolYear = toZonedTime(now, EASTERN_TIMEZONE).getFullYear();
  const createdBefore = fromZonedTime(`${schoolYear}-06-01T00:00:00`, EASTERN_TIMEZONE);
  return { schoolYear, createdBefore };
}

/**
 * Moves every student up one grade (12th grade becomes "Graduated"). The work happens in
 * the promote_student_grades database function: one transaction for all students, and at
 * most once per school year, so retries and re-runs can't promote anyone twice.
 */
export async function updateStudentGradeLevels(
  options: UpdateStudentGradeLevelsOptions = {},
): Promise<UpdateStudentGradeLevelsResult> {
  const { testStudentId, dryRun = false, now } = options;
  const { schoolYear, createdBefore } = getPromotionWindow(now);

  const result: UpdateStudentGradeLevelsResult = {
    success: false,
    dryRun,
    schoolYear,
    alreadyPromoted: false,
    updatedCount: 0,
    graduatedCount: 0,
    updates: [],
    errors: [],
  };

  if (testStudentId && !dryRun) {
    result.errors.push({ error: "A single-student run must be a dry run" });
    return result;
  }

  try {
    const supabase = await createAdminClient();
    const { data, error } = await supabase.rpc("promote_student_grades", {
      p_school_year: schoolYear,
      p_created_before: createdBefore.toISOString(),
      p_dry_run: dryRun,
      p_student_id: testStudentId,
    });

    if (error) throw error;

    const response = data as unknown as PromoteStudentGradesResponse;
    result.alreadyPromoted = response.already_promoted;
    result.updates = response.promoted.map((row) => ({
      id: row.id,
      previousGrade: row.previous_grade,
      newGrade: row.new_grade,
    }));
    result.updatedCount = result.updates.length;
    result.graduatedCount = result.updates.filter((u) => u.newGrade === "Graduated").length;
    result.success = true;
    return result;
  } catch (error: any) {
    console.error("Error promoting student grades:", error);
    await logError(error, { options }, "cron_update_student_grade_levels_error");
    result.errors.push({ error: error?.message || String(error) });
    return result;
  }
}
