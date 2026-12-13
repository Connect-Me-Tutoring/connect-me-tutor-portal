import { NextRequest, NextResponse } from "next/server";
import { updateStudentGradeLevels } from "@/lib/actions/student/grade.actions";
import { isCronRequestAuthorized } from "@/lib/security/cron";
import { logUnauthorizedAccess } from "@/lib/security/log-unauthorized-access";

export const dynamic = "force-dynamic";

// vercel.json fires this once a year on Aug 1. Add ?dryRun=true to see who would be
// promoted without changing anything; testStudentId limits a dry run to one student.
export async function GET(req: NextRequest) {
  if (!isCronRequestAuthorized(req)) {
    await logUnauthorizedAccess(req, "cron/update-student-grade-levels");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const testStudentId = searchParams.get("testStudentId") || undefined;
  const dryRun = searchParams.get("dryRun") === "true";

  if (testStudentId && !dryRun) {
    return NextResponse.json(
      { error: "testStudentId only works with dryRun=true" },
      { status: 400 },
    );
  }

  const result = await updateStudentGradeLevels({ testStudentId, dryRun });

  if (!result.success) {
    return NextResponse.json(
      { message: "Student grade promotion failed", result },
      { status: 500 },
    );
  }

  const message = result.alreadyPromoted
    ? `Grades were already promoted for the ${result.schoolYear} school year`
    : dryRun
      ? `Dry run: ${result.updatedCount} students would be promoted`
      : `Promoted ${result.updatedCount} students`;

  return NextResponse.json({ message, result });
}
