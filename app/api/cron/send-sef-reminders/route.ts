import { NextRequest, NextResponse } from "next/server";
import { sendSefReminderEmails } from "@/lib/email/sef-reminders";
import { isCronRequestAuthorized } from "@/lib/security/cron";
import { logError, logEvent } from "@/lib/posthog";
import { logUnauthorizedAccess } from "@/lib/security/log-unauthorized-access";

export const dynamic = "force-dynamic";

/**
 * Hourly: emails tutors (cc operations) who attended a session that ended 24+ hours ago
 * and still haven't submitted its Session Exit Form.
 */
export async function GET(request: NextRequest) {
  if (!isCronRequestAuthorized(request)) {
    await logUnauthorizedAccess(request, "cron/send-sef-reminders");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await sendSefReminderEmails();
    await logEvent("sef_reminder_emails_run", result);
    return NextResponse.json({ message: "SEF reminder emails processed", ...result });
  } catch (error) {
    console.error("Unable to process SEF reminder emails:", error);
    await logError(error, {}, "cron_sef_reminder_emails_error");
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
