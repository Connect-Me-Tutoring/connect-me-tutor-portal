"use server";

import React from "react";
import { z } from "zod";
import { requireAdmin } from "@/lib/actions/auth/authz.server";
import { createClient } from "@/lib/supabase/server";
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
