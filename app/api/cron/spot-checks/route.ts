import { NextRequest, NextResponse } from "next/server";
import { isCronRequestAuthorized } from "@/lib/security/cron";
import { logUnauthorizedAccess } from "@/lib/security/log-unauthorized-access";
import { logError } from "@/lib/posthog";
import { runSpotChecks } from "@/lib/spot-check/run";

export const dynamic = "force-dynamic";

/**
 * Daily automated spot checks (lib/spot-check/run.ts).
 *
 * - SPOT_CHECK_ENABLED=TRUE turns the job on; anything else is the kill switch.
 * - SPOT_CHECK_DRY_RUN=FALSE makes it real. Any other value (or none) is dry run: every
 *   decision is logged to spot_checks, but no email is sent, no hour is revoked and no
 *   ticket is opened.
 * - SPOT_CHECK_SINCE (a date such as 2027-01-05) skips sessions before it. Set it to the
 *   go-live day when turning dry run off, or the first real run emails about every session
 *   from the past two weeks.
 */
export async function GET(req: NextRequest) {
  if (!isCronRequestAuthorized(req)) {
    await logUnauthorizedAccess(req, "cron/spot-checks");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (process.env.SPOT_CHECK_ENABLED !== "TRUE") {
    return NextResponse.json({ message: "Spot checks disabled" }, { status: 200 });
  }

  const dryRun = process.env.SPOT_CHECK_DRY_RUN !== "FALSE";
  const sinceText = process.env.SPOT_CHECK_SINCE?.trim();
  const since = sinceText ? new Date(sinceText) : null;
  if (since && Number.isNaN(since.getTime())) {
    await logError(new Error(`Invalid SPOT_CHECK_SINCE: ${sinceText}`), {}, "spot_check_error");
    return NextResponse.json({ error: "Invalid SPOT_CHECK_SINCE" }, { status: 500 });
  }
  try {
    const summary = await runSpotChecks({ dryRun, since });
    return NextResponse.json(summary, { status: 200 });
  } catch (error) {
    await logError(error, { dryRun }, "spot_check_error");
    return NextResponse.json({ error: "Spot checks failed" }, { status: 500 });
  }
}
