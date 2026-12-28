"use server";

import React from "react";
import { z } from "zod";
import { requireAdmin } from "@/lib/actions/auth/authz.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { Table } from "@/lib/supabase/tables";
import { logError } from "@/lib/posthog";
import SpotCheckEmail from "@/components/emails/spot-check/spot-check-email";
import type { SpotCheckEmailType } from "@/lib/spot-check/decide";
import { spotCheckSubject } from "@/lib/spot-check/email-content";
import { MAX_CC_EMAILS_PER_DAY } from "@/lib/spot-check/rules";
import { SPOT_CHECK_FROM, sendMailWithRetry } from "@/lib/spot-check/send-email";

export type SpotCheckCcRow = { weekday: number; emails: string[] };

/** Who is CC'd on spot-check emails for each weekday (0 = Sunday, Eastern time). */
export async function getSpotCheckCcSettings(): Promise<SpotCheckCcRow[]> {
  await requireAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("spot_check_cc")
    .select("weekday, emails")
    .order("weekday");
  if (error) {
    await logError(error, {}, "spot_check_error");
    throw new Error("Unable to load spot-check CC settings");
  }
  return (data ?? []).map((row) => ({ weekday: row.weekday, emails: row.emails ?? [] }));
}

const ccSettingsSchema = z
  .array(
    z.object({
      weekday: z.number().int().min(0).max(6),
      emails: z.array(z.string().trim().toLowerCase().email()).max(MAX_CC_EMAILS_PER_DAY),
    }),
  )
  .length(7);

export async function updateSpotCheckCcSettings(rows: SpotCheckCcRow[]): Promise<void> {
  const { profile } = await requireAdmin();
  const parsed = ccSettingsSchema.parse(rows);
  const supabase = await createClient();
  const now = new Date().toISOString();
  const { error } = await supabase.from("spot_check_cc").upsert(
    parsed.map((row) => ({
      weekday: row.weekday,
      emails: [...new Set(row.emails)],
      updated_at: now,
      updated_by: profile.id,
    })),
  );
  if (error) {
    await logError(error, {}, "spot_check_error");
    throw new Error("Unable to save spot-check CC settings");
  }
}

const PREVIEW_TYPES: SpotCheckEmailType[] = [
  "did_not_happen",
  "too_short",
  "revoke_marked_complete",
  "revoke_no_wait",
  "tutor_no_show",
  "late_cancel_warning",
  "late_cancel_strike",
  "emergency",
];

/**
 * Sends one sample of every spot-check email to the signed-in admin, with sample names and
 * no CC, so the wording can be reviewed in a real inbox before go-live. Failures come back
 * in `error`: production hides the message of an error thrown from a server action.
 */
export async function sendSpotCheckPreviewEmails(): Promise<{
  sent: number;
  to: string;
  error?: string;
}> {
  const { profile } = await requireAdmin();
  const to = profile.email?.trim();
  if (!to) return { sent: 0, to: "", error: "Your profile has no email address." };

  const sessionStart = new Date("2026-12-01T21:00:00.000Z");
  let sent = 0;
  for (const type of PREVIEW_TYPES) {
    const { error } = await sendMailWithRetry({
      from: SPOT_CHECK_FROM,
      to,
      subject: `[Preview] ${spotCheckSubject(type, sessionStart)}`,
      react: React.createElement(SpotCheckEmail, {
        type,
        tutorFirstName: "Sam",
        studentFirstName: "Jamie",
        sessionDay: "Tuesday, 12/01",
        sessionTime: "4:00 PM ET",
        minutesTogether: 18,
        minutesNeeded: 30,
        activeStrikes: 1,
        earlierLateCancel: "Tuesday, 11/17 with Jamie",
      }),
    });
    if (error) {
      await logError(error, { type }, "spot_check_error");
      return {
        sent,
        to,
        error: `Couldn't send the ${type.replaceAll("_", " ")} preview (${sent} of ${PREVIEW_TYPES.length} sent).`,
      };
    }
    sent += 1;
  }
  return { sent, to };
}

// ---------------------------------------------------------------------------------------
// Spot Check tab (Tickets page)
// ---------------------------------------------------------------------------------------

export type SpotCheckReviewStatus = "open" | "in_progress" | "resolved" | "closed";

export type SpotCheckItem = {
  id: string;
  createdAt: string;
  sessionId: string;
  sessionDate: string | null;
  tutorName: string;
  studentName: string;
  checkpoint: "zoom" | "revoke" | "cancel";
  outcome: string;
  reason: string;
  details: Record<string, unknown>;
  emailType: string | null;
  emailSubject: string | null;
  emailTo: string[];
  emailCc: string[];
  emailSentAt: string | null;
  emailError: string | null;
  hourRevoked: boolean;
  hourRestoredAt: string | null;
  strikeGiven: boolean;
  strikeRemovedAt: string | null;
  locked: boolean;
  reviewStatus: SpotCheckReviewStatus;
  dryRun: boolean;
  ticketId: string | null;
};

type NameRow = { first_name: string | null; last_name: string | null } | null;
const fullName = (p: NameRow) => `${p?.first_name ?? ""} ${p?.last_name ?? ""}`.trim() || "Unknown";

/** How far back the tab looks. */
const TAB_WINDOW_DAYS = 90;
/** Supabase returns at most 1,000 rows per request. */
const PAGE_SIZE = 1000;

/** Every row of a query, a page at a time (order by a unique column). */
async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ;) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    if (!data || data.length === 0) return rows;
    rows.push(...(data as T[]));
    from += data.length;
  }
}

/**
 * Spot checks that need a person: every email sent (or that dry run would send), every
 * removed hour (including ones removed later, when an exit form came in after the first
 * check), and sessions sent to operations review. Sessions that passed aren't listed.
 * Admin only.
 */
export async function getSpotCheckItems(): Promise<SpotCheckItem[]> {
  await requireAdmin();
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const since = new Date(Date.now() - TAB_WINDOW_DAYS * 86_400_000).toISOString();
  let data: unknown[];
  try {
    data = await fetchAllRows((from, to) =>
      supabase
        .from("spot_checks")
        .select(
          `id, created_at, session_id, checkpoint, outcome, details, email_type, email_subject,
           email_to, email_cc, email_sent_at, email_error, hour_revoked, hour_restored_at,
           strike_given, strike_removed_at, locked, review_status, dry_run, ticket_id,
           session:Sessions!spot_checks_session_id_fkey(date),
           tutor:Profiles!spot_checks_tutor_id_fkey(first_name, last_name),
           student:Profiles!spot_checks_student_id_fkey(first_name, last_name)`,
        )
        .or(
          "email_type.not.is.null,hour_revoked.eq.true,outcome.eq.ops_review,ticket_id.not.is.null",
        )
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to),
    );
  } catch (error) {
    await logError(error, {}, "spot_check_error");
    throw new Error("Unable to load spot checks");
  }

  type RawItem = {
    id: string;
    created_at: string;
    session_id: string;
    checkpoint: SpotCheckItem["checkpoint"];
    outcome: string;
    details: Record<string, unknown> | null;
    email_type: string | null;
    email_subject: string | null;
    email_to: string[] | null;
    email_cc: string[] | null;
    email_sent_at: string | null;
    email_error: string | null;
    hour_revoked: boolean;
    hour_restored_at: string | null;
    strike_given: boolean;
    strike_removed_at: string | null;
    locked: boolean;
    review_status: SpotCheckReviewStatus;
    dry_run: boolean;
    ticket_id: string | null;
    session: { date: string | null } | null;
    tutor: NameRow;
    student: NameRow;
  };
  return (data as RawItem[]).map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    sessionId: row.session_id,
    sessionDate: row.session?.date ?? null,
    tutorName: fullName(row.tutor),
    studentName: fullName(row.student),
    checkpoint: row.checkpoint,
    outcome: row.outcome,
    reason: String(row.details?.reason ?? ""),
    details: row.details ?? {},
    emailType: row.email_type,
    emailSubject: row.email_subject,
    emailTo: row.email_to ?? [],
    emailCc: row.email_cc ?? [],
    emailSentAt: row.email_sent_at,
    emailError: row.email_error,
    hourRevoked: row.hour_revoked,
    hourRestoredAt: row.hour_restored_at,
    strikeGiven: row.strike_given,
    strikeRemovedAt: row.strike_removed_at,
    locked: row.locked,
    reviewStatus: row.review_status,
    dryRun: row.dry_run,
    ticketId: row.ticket_id,
  }));
}

const reviewStatusSchema = z.enum(["open", "in_progress", "resolved", "closed"]);

export async function updateSpotCheckReviewStatus(
  id: string,
  status: SpotCheckReviewStatus,
): Promise<void> {
  const { profile } = await requireAdmin();
  const spotCheckId = z.string().uuid().parse(id);
  const reviewStatus = reviewStatusSchema.parse(status);
  const done = reviewStatus === "resolved" || reviewStatus === "closed";
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const { error } = await supabase
    .from("spot_checks")
    .update({
      review_status: reviewStatus,
      resolved_by: done ? profile.id : null,
      resolved_at: done ? new Date().toISOString() : null,
    })
    .eq("id", spotCheckId);
  if (error) {
    await logError(error, { spotCheckId }, "spot_check_error");
    throw new Error("Unable to update the spot check");
  }
}

export type SpotCheckActionResult = { error?: string };

/** A failure whose message is written for the admin who clicked the button. */
class SpotCheckActionError extends Error {}

/** Returns those failures: production hides the message of an error a server action throws. */
async function asResult(action: () => Promise<void>): Promise<SpotCheckActionResult> {
  try {
    await action();
    return {};
  } catch (error) {
    if (error instanceof SpotCheckActionError) return { error: error.message };
    throw error;
  }
}

/** Locks every spot-check row for the session so the daily job never acts on it again. */
async function lockSession(supabase: SupabaseClient, sessionId: string) {
  const { error } = await supabase
    .from("spot_checks")
    .update({ locked: true })
    .eq("session_id", sessionId);
  if (error) {
    await logError(error, { sessionId }, "spot_check_error");
    throw new SpotCheckActionError("Unable to lock the session");
  }
}

async function loadSpotCheck(supabase: SupabaseClient, id: string) {
  const { data, error } = await supabase
    .from("spot_checks")
    .select(
      "id, session_id, prior_status, hour_revoked, hour_restored_at, strike_given, strike_removed_at, locked, dry_run",
    )
    .eq("id", z.string().uuid().parse(id))
    .single();
  if (error || !data) throw new SpotCheckActionError("Spot check not found");
  return data as {
    id: string;
    session_id: string;
    prior_status: string | null;
    hour_revoked: boolean;
    hour_restored_at: string | null;
    strike_given: boolean;
    strike_removed_at: string | null;
    locked: boolean;
    dry_run: boolean;
  };
}

/**
 * Gives back a revoked volunteer hour: the session returns to the status the tutor's exit
 * form gave it, and the session is locked so the job never revokes it again. Works on a
 * session that's already locked (its strike was removed first). Admin only.
 */
export async function restoreSpotCheckHour(id: string): Promise<SpotCheckActionResult> {
  const { profile } = await requireAdmin();
  return asResult(() => restoreHour(id, profile.id));
}

async function restoreHour(id: string, adminId: string): Promise<void> {
  const supabase = (await createAdminClient()) as unknown as SupabaseClient;
  const row = await loadSpotCheck(supabase, id);
  if (!row.hour_revoked || !row.prior_status || row.hour_restored_at) {
    throw new SpotCheckActionError("This spot check has no revoked hour to restore");
  }

  const { data: restored, error } = await supabase
    .from(Table.Sessions)
    .update({ status: row.prior_status })
    .eq("id", row.session_id)
    .eq("status", "Hour Revoked")
    .select("id");
  if (error) {
    await logError(error, { spotCheckId: row.id }, "spot_check_error");
    throw new SpotCheckActionError("Unable to restore the hour");
  }
  if ((restored ?? []).length === 0) {
    throw new SpotCheckActionError(
      "The session's status has changed since. Check it on the Schedule page.",
    );
  }

  await lockSession(supabase, row.session_id);
  const now = new Date().toISOString();
  const { error: resolveError } = await supabase
    .from("spot_checks")
    .update({
      hour_restored_at: now,
      review_status: "resolved",
      resolved_by: adminId,
      resolved_at: now,
    })
    .eq("id", row.id);
  if (resolveError) await logError(resolveError, { spotCheckId: row.id }, "spot_check_error");
}

/** Takes a strike back off a tutor's tally and locks the session. Admin only. */
export async function removeSpotCheckStrike(id: string): Promise<SpotCheckActionResult> {
  const { profile } = await requireAdmin();
  return asResult(() => removeStrike(id, profile.id));
}

async function removeStrike(id: string, adminId: string): Promise<void> {
  const supabase = (await createAdminClient()) as unknown as SupabaseClient;
  const row = await loadSpotCheck(supabase, id);
  // A dry-run strike was never given, and locking its session would skip the real check.
  if (!row.strike_given || row.strike_removed_at || row.dry_run) {
    throw new SpotCheckActionError("This spot check has no strike to remove");
  }
  // Locked first: if removing the strike then fails, trying again still works.
  await lockSession(supabase, row.session_id);
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("spot_checks")
    .update({
      strike_removed_at: now,
      review_status: "resolved",
      resolved_by: adminId,
      resolved_at: now,
    })
    .eq("id", row.id);
  if (error) {
    await logError(error, { spotCheckId: row.id }, "spot_check_error");
    throw new SpotCheckActionError("Unable to remove the strike");
  }
}

export type TutorTallyRow = {
  tutorId: string;
  name: string;
  activeStrikes: number;
  tutorNoShows: number;
  lateCancelStrikes: number;
  lateCancelCounter: number;
  emergencyCounter: number;
  hoursRemoved: number;
};

export type StudentTallyRow = {
  studentId: string;
  name: string;
  noShows: number;
  lateCancels: number;
  tooShort: number;
  didNotHappen: number;
};

/** Strike tally for operations (spot_check_tutor_tally / spot_check_student_tally views). */
export async function getSpotCheckTally(): Promise<{
  tutors: TutorTallyRow[];
  students: StudentTallyRow[];
}> {
  await requireAdmin();
  const supabase = (await createClient()) as unknown as SupabaseClient;
  type RawTally = Record<string, number | string | null> & {
    first_name: string | null;
    last_name: string | null;
  };
  let tutors: RawTally[];
  let students: RawTally[];
  try {
    // Every tutor and student with a checked session has a row, so these pass 1,000 rows.
    [tutors, students] = await Promise.all([
      fetchAllRows<RawTally>((from, to) =>
        supabase.from("spot_check_tutor_tally").select("*").order("tutor_id").range(from, to),
      ),
      fetchAllRows<RawTally>((from, to) =>
        supabase.from("spot_check_student_tally").select("*").order("student_id").range(from, to),
      ),
    ]);
  } catch (error) {
    await logError(error, {}, "spot_check_error");
    throw new Error("Unable to load the strike tally");
  }
  const n = (v: unknown) => Number(v ?? 0);
  return {
    tutors: tutors.map((r) => ({
      tutorId: String(r.tutor_id),
      name: fullName(r),
      activeStrikes: n(r.active_strikes),
      tutorNoShows: n(r.tutor_no_shows),
      lateCancelStrikes: n(r.late_cancel_strikes),
      lateCancelCounter: n(r.late_cancel_counter),
      emergencyCounter: n(r.emergency_counter),
      hoursRemoved: n(r.hours_removed),
    })),
    students: students.map((r) => ({
      studentId: String(r.student_id),
      name: fullName(r),
      noShows: n(r.no_shows),
      lateCancels: n(r.late_cancels),
      tooShort: n(r.too_short),
      didNotHappen: n(r.did_not_happen),
    })),
  };
}
