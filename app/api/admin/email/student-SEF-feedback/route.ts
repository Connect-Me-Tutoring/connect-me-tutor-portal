import { NextResponse } from "next/server";
import { sendMail } from "@/lib/email/mailer";
import FeedbackEmail from "@/components/emails/feedback/student-feedback-email";
import { requireSelfOrAdmin } from "@/lib/actions/auth/authz.server";
import { logError } from "@/lib/posthog";
import { createAdminClient } from "@/lib/supabase/server";
import { Table } from "@/lib/supabase/tables";
import { formatInTimeZone } from "date-fns-tz";

const EASTERN_TIMEZONE = "America/New_York";

function buildFeedbackDescription(sessionId: string) {
  return `sef-feedback:${sessionId}`;
}

export async function POST(request: Request) {
  try {
    const { studentEmail, studentName, userId, sessionDate, sessionId, studentId } =
      await request.json();

    await requireSelfOrAdmin(userId);

    if (typeof studentEmail !== "string" || !studentEmail.trim()) {
      return NextResponse.json({ error: "Student email is required" }, { status: 400 });
    }

    const recipientEmail = studentEmail.trim();

    let subject = "Please provide feedback for your recent session";
    if (sessionDate) {
      const parsedDate = new Date(sessionDate);
      if (!Number.isNaN(parsedDate.getTime())) {
        subject = `Please provide feedback for your session on ${formatInTimeZone(
          parsedDate,
          EASTERN_TIMEZONE,
          "MMM d, yyyy",
        )}`;
      }
    }

    // De-duplicate per session: one feedback request per session, no matter how many
    // times its SEF is (re)submitted. Separate sessions each get their own request.
    // The claim row is written before sending so that near-simultaneous submissions
    // of the same session don't both send.
    const supabase = await createAdminClient();
    let claimId: number | null = null;

    if (typeof sessionId === "string" && sessionId) {
      const description = buildFeedbackDescription(sessionId);

      const { data: existing, error: checkError } = await supabase
        .from(Table.SessionReminders)
        .select("id")
        .eq("description", description)
        .limit(1);

      if (checkError) {
        console.warn("Could not check for an existing feedback email:", checkError);
      } else if (existing && existing.length > 0) {
        return NextResponse.json({
          success: true,
          skipped: true,
          message: "Feedback email already sent for this session.",
        });
      }

      const { data: claim, error: claimError } = await supabase
        .from(Table.SessionReminders)
        .insert({
          session_id: sessionId,
          recipient_id: typeof studentId === "string" && studentId ? studentId : null,
          description,
        })
        .select("id")
        .single();

      if (claimError) {
        console.warn("Could not record feedback email claim:", claimError);
      } else {
        claimId = claim.id;
      }
    }

    let result: Awaited<ReturnType<typeof sendMail>>;
    try {
      result = await sendMail({
        from: "Connect Me Free Tutoring & Mentoring <notifications@connectmego.app>",
        to: recipientEmail,
        cc: [process.env.OPERATIONS_EMAIL!],
        subject,
        react: FeedbackEmail({ studentName }),
      });
      if (result.error) throw result.error;
    } catch (sendError) {
      // Release the claim so a later submission can retry.
      if (claimId !== null) {
        await supabase.from(Table.SessionReminders).delete().eq("id", claimId);
      }
      throw sendError;
    }

    if (claimId !== null && result.data?.id) {
      await supabase
        .from(Table.SessionReminders)
        .update({ message_id: result.data.id })
        .eq("id", claimId);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error sending email:", error);
    await logError(error, {}, "email_student_sef_feedback_error");
    return NextResponse.json({ error: "Failed to send email" }, { status: 500 });
  }
}
