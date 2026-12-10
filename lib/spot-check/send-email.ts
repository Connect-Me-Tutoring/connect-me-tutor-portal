import "server-only";
import React from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendMail } from "@/lib/email/mailer";
import SpotCheckEmail, {
  type SpotCheckEmailProps,
} from "@/components/emails/spot-check/spot-check-email";
import type { SpotCheckEmailType } from "./decide";
import { sessionWeekday, spotCheckSubject } from "./email-content";

export const SPOT_CHECK_FROM = "Connect Me Free Tutoring & Mentoring <reminder@connectmego.app>";

const clean = (emails: (string | null | undefined)[]) => [
  ...new Set(emails.map((e) => e?.trim().toLowerCase()).filter((e): e is string => Boolean(e))),
];

/** Operations plus whoever is set for the session's weekday on the CC settings page. */
export async function spotCheckCc(supabase: SupabaseClient, sessionStart: Date): Promise<string[]> {
  const { data, error } = await supabase
    .from("spot_check_cc")
    .select("emails")
    .eq("weekday", sessionWeekday(sessionStart))
    .maybeSingle();
  if (error) throw error;
  return clean([process.env.OPERATIONS_EMAIL, ...((data?.emails as string[] | null) ?? [])]);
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
    const { data, error } = await sendMail({
      from: SPOT_CHECK_FROM,
      to,
      cc: cc.length ? cc : undefined,
      replyTo: process.env.OPERATIONS_EMAIL || undefined,
      subject,
      react: React.createElement(SpotCheckEmail, { type: params.type, ...params.content }),
    });
    return { subject, to, cc, messageId: data?.id ?? null, error: error ?? null };
  } catch (error) {
    return { subject, to, cc, messageId: null, error };
  }
}
