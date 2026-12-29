import "server-only";
import React from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendMail } from "@/lib/email/mailer";
import { logError } from "@/lib/posthog";
import SpotCheckEmail, {
  type SpotCheckEmailProps,
} from "@/components/emails/spot-check/spot-check-email";
import type { SpotCheckEmailType } from "./decide";
import { sessionWeekday, spotCheckSubject } from "./email-content";

export const SPOT_CHECK_FROM = "Connect Me Free Tutoring & Mentoring <reminder@connectmego.app>";

const clean = (emails: (string | null | undefined)[]) => [
  ...new Set(emails.map((e) => e?.trim().toLowerCase()).filter((e): e is string => Boolean(e))),
];

/**
 * Operations plus whoever is set for the session's weekday on the CC settings page. If that
 * list can't be read, operations alone: a missing CC must not stop the tutor's email.
 */
export async function spotCheckCc(supabase: SupabaseClient, sessionStart: Date): Promise<string[]> {
  const { data, error } = await supabase
    .from("spot_check_cc")
    .select("emails")
    .eq("weekday", sessionWeekday(sessionStart))
    .maybeSingle();
  if (error) await logError(error, {}, "spot_check_error");
  return clean([process.env.OPERATIONS_EMAIL, ...((data?.emails as string[] | null) ?? [])]);
}

const RATE_LIMIT_RETRIES = 3;

/** Resend allows a few requests a second; a 429 is worth waiting out, anything else isn't. */
function isRateLimited(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { name?: string; statusCode?: number; status?: number };
  return e.name === "rate_limit_exceeded" || e.statusCode === 429 || e.status === 429;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * sendMail, retried with a short backoff when Resend rate-limits us. A daily run sends dozens
 * of emails back to back, and other crons send at the same time.
 */
export async function sendMailWithRetry(
  params: Parameters<typeof sendMail>[0],
  retryDelayMs = 1000,
): ReturnType<typeof sendMail> {
  for (let attempt = 0; ; attempt++) {
    const result = await sendMail(params);
    if (!isRateLimited(result.error) || attempt >= RATE_LIMIT_RETRIES) return result;
    await wait(retryDelayMs * (attempt + 1));
  }
}

export type SpotCheckSendResult = {
  subject: string;
  to: string[];
  cc: string[];
  messageId: string | null;
  error: unknown;
};

/**
 * Sends one spot-check email. Replies go to operations, since the sending address isn't
 * monitored. Resend reports failures in the result, so this returns them instead of
 * throwing; the caller records them on the spot-check row.
 */
export async function sendSpotCheckEmail(params: {
  supabase: SupabaseClient;
  type: SpotCheckEmailType;
  to: (string | null | undefined)[];
  sessionStart: Date;
  content: Omit<SpotCheckEmailProps, "type" | "isPreview">;
  /** Resend drops a repeat with the same key, so a retry can't deliver twice. */
  idempotencyKey?: string;
  /** Test hook: how long to wait before retrying a rate-limited send. */
  retryDelayMs?: number;
}): Promise<SpotCheckSendResult> {
  const subject = spotCheckSubject(params.type, params.sessionStart);
  const to = clean(params.to);
  const cc = (await spotCheckCc(params.supabase, params.sessionStart)).filter(
    (email) => !to.includes(email),
  );
  if (to.length === 0) {
    return { subject, to, cc, messageId: null, error: new Error("No recipient email address") };
  }
  try {
    const { data, error } = await sendMailWithRetry(
      {
        from: SPOT_CHECK_FROM,
        to,
        cc: cc.length ? cc : undefined,
        replyTo: process.env.OPERATIONS_EMAIL || undefined,
        subject,
        idempotencyKey: params.idempotencyKey,
        react: React.createElement(SpotCheckEmail, { type: params.type, ...params.content }),
      },
      params.retryDelayMs,
    );
    return { subject, to, cc, messageId: data?.id ?? null, error: error ?? null };
  } catch (error) {
    return { subject, to, cc, messageId: null, error };
  }
}
