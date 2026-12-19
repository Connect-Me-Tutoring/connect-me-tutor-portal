import "server-only";
import React from "react";
import { formatInTimeZone } from "date-fns-tz";
import { createAdminClient } from "@/lib/supabase/server";
import { Table } from "@/lib/supabase/tables";
import { sendMail } from "@/lib/email/mailer";
import { logError } from "@/lib/posthog";
import { EASTERN_TIMEZONE } from "@/lib/utils/timezone";
import { tutorAttended, type ZoomParticipantEvent } from "@/lib/zoom/tutor-attendance";
import SessionExitFormReminderEmail, {
  SESSION_EXIT_FORM_REMINDER_SUBJECT,
} from "@/components/emails/sef/session-exit-form-reminder-email";

const HOUR_MS = 60 * 60 * 1000;

/** A session becomes due this many hours after it ends. */
export const SEF_REMINDER_DELAY_HOURS = 24;
/**
 * Sessions that started longer ago than this are never reminded. The gap after the delay
 * lets later hourly runs pick up a session a failed run missed, and keeps the first deploy
 * from emailing about every old session that never got a form.
 */
export const SEF_REMINDER_MAX_AGE_HOURS = 48;

/** session_reminders.description for these rows; a partial unique index allows one per session. */
export const SEF_REMINDER_DESCRIPTION = "SEF Reminder";

/**
 * A claim with no message id is a send in progress, or one whose run died before it
 * finished. After this long it is taken to be the latter and retried; the Resend
 * idempotency key stops a retry from delivering an email that did go out.
 */
const STALE_CLAIM_MS = 15 * 60 * 1000;

/**
 * Stop starting new sends after this long, well inside the route's 60 s limit. Sessions
 * not reached are picked up by the next hourly run.
 */
const RUN_BUDGET_MS = 40 * 1000;

/** Rows per request; the API returns at most 1,000. */
const PAGE_SIZE = 1000;

/** Statuses that still need an exit form (Unconfirmed is Active after the 48 h cleanup). */
const AWAITING_SEF_STATUSES = ["Active", "Unconfirmed"] as const;

type SefReminderRunResult = { checked: number; sent: number; skipped: number; failed: number };

const fullName = (person: { first_name: string | null; last_name: string | null }) =>
  [person.first_name, person.last_name]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");

/**
 * Emails each tutor whose session ended at least 24 hours ago, who was in the session's
 * Zoom meeting during it, and who still hasn't submitted its Session Exit Form.
 * Operations (OPERATIONS_EMAIL) is copied and receives replies. At most one reminder per
 * session.
 *
 * For crons only: uses the admin client and performs no auth check, so it must not be
 * exported from a "use server" module.
 */
export async function sendSefReminderEmails(now = new Date()): Promise<SefReminderRunResult> {
  const operationsEmail = process.env.OPERATIONS_EMAIL?.trim();
  if (!operationsEmail) {
    // Operations asked to be copied on every reminder; don't send them without it.
    throw new Error("OPERATIONS_EMAIL is not set; SEF reminders were not sent");
  }

  const runStartedAt = Date.now();
  const supabase = await createAdminClient();
  const dueBy = now.getTime() - SEF_REMINDER_DELAY_HOURS * HOUR_MS;
  const notBefore = new Date(now.getTime() - SEF_REMINDER_MAX_AGE_HOURS * HOUR_MS).toISOString();

  const { data: sessionRows, error: sessionsError } = await supabase
    .from(Table.Sessions)
    .select(
      `id, date, duration,
       tutor:Profiles!tutor_id(id, first_name, last_name, email),
       student:Profiles!student_id!inner(first_name, last_name, email, parent_email)`,
    )
    .in("status", [...AWAITING_SEF_STATUSES])
    .is("session_exit_form", null)
    // The tutor dashboard only lists sessions with a meeting and a student, so a reminder
    // for any other session would point at a form the tutor can't find.
    .not("meeting_id", "is", null)
    .gte("date", notBefore)
    // A session can't have ended 24 hours ago unless it started at least that long ago.
    .lte("date", new Date(dueBy).toISOString())
    .order("date", { ascending: true });
  if (sessionsError) throw sessionsError;

  const checked = sessionRows?.length ?? 0;
  const due = (sessionRows ?? []).flatMap(({ tutor, date, ...session }) => {
    const tutorEmail = tutor?.email?.trim();
    if (!date || !tutor || !tutorEmail) return [];
    const start = new Date(date);
    const end = new Date(start.getTime() + session.duration * HOUR_MS);
    return end.getTime() <= dueBy
      ? [{ ...session, date, start, end, tutor: { ...tutor, email: tutorEmail } }]
      : [];
  });
  if (due.length === 0) return { checked, sent: 0, skipped: checked, failed: 0 };

  const { data: claims, error: claimsError } = await supabase
    .from(Table.SessionReminders)
    .select("id, session_id, message_id, created_at")
    .eq("description", SEF_REMINDER_DESCRIPTION)
    .in(
      "session_id",
      due.map((session) => session.id),
    );
  if (claimsError) throw claimsError;

  // Sessions already reminded, or being reminded by a run still in progress.
  const settled = new Set<string>();
  // Claims a run left behind without sending; released just before retrying.
  const staleClaims = new Map<string, number>();
  for (const claim of claims ?? []) {
    if (!claim.session_id) continue;
    const pendingTooLong =
      !claim.message_id && now.getTime() - new Date(claim.created_at).getTime() > STALE_CLAIM_MS;
    if (pendingTooLong) staleClaims.set(claim.session_id, claim.id);
    else settled.add(claim.session_id);
  }

  const candidates = due.filter((session) => !settled.has(session.id));
  const eventsBySession = await getParticipantEvents(
    supabase,
    candidates.map((session) => session.id),
  );

  let sent = 0;
  let failed = 0;

  for (const session of candidates) {
    if (Date.now() - runStartedAt > RUN_BUDGET_MS) break;

    const { tutor, student, start, end } = session;
    const attended = tutorAttended(
      eventsBySession.get(session.id) ?? [],
      { firstName: tutor.first_name, lastName: tutor.last_name, email: tutor.email },
      {
        firstName: student.first_name,
        lastName: student.last_name,
        emails: [student.email, student.parent_email],
      },
      { start, end },
    );
    if (!attended) continue;

    const staleClaimId = staleClaims.get(session.id);
    if (staleClaimId !== undefined) {
      // Only while still unsent, so a run that finishes this send meanwhile keeps its row.
      const { error } = await supabase
        .from(Table.SessionReminders)
        .delete()
        .eq("id", staleClaimId)
        .is("message_id", null);
      if (error) {
        failed += 1;
        await logError(error, { session_id: session.id }, "sef_reminder_email_error");
        continue;
      }
    }

    // Claim before sending so a send that succeeds is never repeated by a later run just
    // because recording it afterwards failed. The unique index turns a concurrent run's
    // claim into 23505.
    const { data: claim, error: claimError } = await supabase
      .from(Table.SessionReminders)
      .insert({
        recipient_id: tutor.id,
        session_id: session.id,
        message_id: null,
        description: SEF_REMINDER_DESCRIPTION,
      })
      .select("id")
      .single();
    if (claimError?.code === "23505") continue;
    if (claimError) {
      failed += 1;
      await logError(claimError, { session_id: session.id }, "sef_reminder_email_error");
      continue;
    }

    const releaseClaim = async () => {
      const { error } = await supabase.from(Table.SessionReminders).delete().eq("id", claim.id);
      // Until it is released (or goes stale) this claim holds the session back from later runs.
      if (error) {
        await logError(
          error,
          { session_id: session.id, claim_id: claim.id, step: "release_claim" },
          "sef_reminder_email_error",
        );
      }
    };

    try {
      // The batch was read up front; the tutor may have submitted the form, or the
      // session moved, since then.
      const { data: stillDue, error: recheckError } = await supabase
        .from(Table.Sessions)
        .select("id")
        .eq("id", session.id)
        .eq("tutor_id", tutor.id)
        .eq("date", session.date)
        .in("status", [...AWAITING_SEF_STATUSES])
        .is("session_exit_form", null)
        .maybeSingle();
      if (recheckError) throw recheckError;
      if (!stillDue) {
        await releaseClaim();
        continue;
      }

      const { data, error } = await sendMail({
        from: "Connect Me Free Tutoring & Mentoring <reminder@connectmego.app>",
        to: tutor.email,
        cc: [operationsEmail],
        // Sent from an unmonitored address; route replies to operations.
        replyTo: operationsEmail,
        subject: SESSION_EXIT_FORM_REMINDER_SUBJECT,
        react: React.createElement(SessionExitFormReminderEmail, {
          tutorFirstName: tutor.first_name?.trim() || "there",
          studentName: fullName(student) || "your student",
          sessionDate: formatInTimeZone(start, EASTERN_TIMEZONE, "EEEE, MMMM d, yyyy"),
          sessionTime: formatInTimeZone(start, EASTERN_TIMEZONE, "h:mm a zzz"),
        }),
        idempotencyKey: `sef-reminder/${session.id}`,
      });
      // Resend reports failures in the result rather than throwing.
      if (error) throw error;
      sent += 1;

      // The email is out: from here on a failure must not release the claim.
      const { error: recordError } = await supabase
        .from(Table.SessionReminders)
        .update({ message_id: data?.id ?? "sent" })
        .eq("id", claim.id);
      if (recordError) {
        await logError(
          recordError,
          { session_id: session.id, claim_id: claim.id, step: "record_message_id" },
          "sef_reminder_email_error",
        );
      }
    } catch (error) {
      failed += 1;
      // Release the claim so the next hourly run retries this session.
      await releaseClaim();
      await logError(error, { session_id: session.id }, "sef_reminder_email_error");
    }
  }

  return { checked, sent, skipped: checked - sent - failed, failed };
}

/** Zoom join/leave events for the given sessions, every page of them. */
async function getParticipantEvents(
  supabase: Awaited<ReturnType<typeof createAdminClient>>,
  sessionIds: string[],
): Promise<Map<string, ZoomParticipantEvent[]>> {
  const bySession = new Map<string, ZoomParticipantEvent[]>();
  if (sessionIds.length === 0) return bySession;

  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("zoom_participant_events")
      .select("id, session_id, name, email, action, timestamp")
      .in("session_id", sessionIds)
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;

    for (const event of data ?? []) {
      if (!event.session_id) continue;
      const list = bySession.get(event.session_id) ?? [];
      list.push(event);
      bySession.set(event.session_id, list);
    }
    if (!data || data.length < PAGE_SIZE) return bySession;
  }
}
