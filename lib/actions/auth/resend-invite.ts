"use server";

import React from "react";
import { z } from "zod";
import SignupInviteEmail from "@/components/emails/auth/signup-invite-email";
import { sendMail } from "@/lib/email/mailer";
import { logError } from "@/lib/posthog";
import { createAdminClient } from "@/lib/supabase/server";

const INVITE_RESEND_SECONDS = 60;
/** Our emails skip Auth's project-wide email limit, so cap each account per day. */
const INVITE_RESEND_MAX_PER_DAY = 5;
/** Across all accounts, so a script looping over many addresses can't flood our domain. */
const INVITE_RESEND_MAX_PER_HOUR = 30;

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.connectmego.app").replace(
  /\/+$/,
  "",
);

export type ResendInviteOutcome =
  /** Sent, or hidden as sent: the email has no login, or its login is already confirmed. */
  | { kind: "sent" }
  /** An invite went to this address within the last minute and still works. */
  | { kind: "recently_sent" }
  | { kind: "daily_limit" }
  /** The overall hourly cap across all accounts was reached. */
  | { kind: "busy" }
  | { kind: "failed" };

/*
 * Sends a fresh invite to a login that was invited but never confirmed.
 *
 * The login and forgot-password pages ask Auth for a sign-in code with
 * signInWithOtp. For an unconfirmed login Auth treats that as a signup, and with
 * signups off it refuses (422 signup_disabled) and sends nothing, so invited
 * people whose link expired had no way in. Those pages call this when Auth
 * refuses that way.
 *
 * The invite email carries the link and an 8-digit code. The code works on the
 * page that asked for it: verifyOtp with type "email" checks the confirmation
 * token that generateLink sets.
 *
 * No sign-in required: the caller is someone who can't sign in. The claim only
 * passes for an existing, unconfirmed, unbanned login and is rate limited per
 * login and overall, so this can't email an address that has no account or one that can
 * already sign in. Returns outcomes instead of throwing because Next.js hides
 * thrown server-action messages in production.
 */
export async function resendInviteForUnconfirmedLogin(
  rawEmail: string,
): Promise<ResendInviteOutcome> {
  const parsed = z.string().trim().toLowerCase().email().safeParse(rawEmail);
  // The page already validated the address; anything else gets the same answer
  // as an unknown email.
  if (!parsed.success) return { kind: "sent" };
  const email = parsed.data;

  const admin = await createAdminClient();

  // generateLink skips Auth's own rate limit, and each call replaces the previous
  // invite token. Claim the slot atomically so a double submit can't leave the
  // first email's link and code dead.
  const { data: claim, error: claimError } = await admin.rpc("claim_invite_resend_slot", {
    p_email: email,
    p_min_interval_seconds: INVITE_RESEND_SECONDS,
    p_max_per_day: INVITE_RESEND_MAX_PER_DAY,
    p_max_per_hour_global: INVITE_RESEND_MAX_PER_HOUR,
  });
  if (claimError) {
    await logError(claimError, { action: "resendInvite", step: "claim" }, "auth_error");
    return { kind: "failed" };
  }
  if (claim === "not_eligible") return { kind: "sent" };
  if (claim === "daily_limit") return { kind: "daily_limit" };
  if (claim === "busy") {
    // A cap that stays full means real invitees are locked out too (or someone
    // is looping over addresses), so make it visible.
    await logError(
      new Error("Invite resend hourly cap reached"),
      { action: "resendInvite", step: "claim", cap: INVITE_RESEND_MAX_PER_HOUR },
      "auth_error",
    );
    return { kind: "busy" };
  }
  if (claim !== "ok") return { kind: "recently_sent" };

  // Nothing went out, so let them retry right away instead of hitting the limit.
  const releaseSlot = async () => {
    const { error } = await admin.rpc("release_invite_resend_slot", { p_email: email });
    if (error) await logError(error, { action: "resendInvite", step: "release" }, "auth_error");
  };

  const { data, error: linkError } = await admin.auth.admin.generateLink({
    type: "invite",
    email,
    options: { redirectTo: SITE_URL },
  });
  const tokenHash = data?.properties?.hashed_token;
  const code = data?.properties?.email_otp;
  if (linkError || !tokenHash || !code) {
    await logError(
      linkError ?? new Error("generateLink returned no invite token"),
      { action: "resendInvite", step: "generateLink" },
      "auth_error",
    );
    await releaseSlot();
    return { kind: "failed" };
  }

  const confirmUrl = new URL("/auth/confirm", SITE_URL);
  confirmUrl.searchParams.set("token_hash", tokenHash);
  confirmUrl.searchParams.set("type", "invite");
  confirmUrl.searchParams.set("next", "/set-password");

  const firstName = data.user?.user_metadata?.first_name;

  try {
    const { error: sendError } = await sendMail({
      from: "Connect Me Free Tutoring & Mentoring <confirmation@connectmego.app>",
      to: email,
      subject: "Finish setting up your Connect Me account",
      // The link and code sign the person in; keep them out of the admin email log.
      omitContentFromLog: true,
      react: React.createElement(SignupInviteEmail, {
        confirmUrl: confirmUrl.toString(),
        resetPasswordUrl: `${SITE_URL}/forgot-password`,
        firstName: typeof firstName === "string" && firstName.trim() ? firstName.trim() : null,
        code,
      }),
    });
    if (sendError) throw sendError;
  } catch (error) {
    await logError(error, { action: "resendInvite", step: "send" }, "auth_error");
    await releaseSlot();
    return { kind: "failed" };
  }

  return { kind: "sent" };
}
