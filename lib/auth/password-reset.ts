import { isAuthError, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/types/database.types";
import { resendInviteForUnconfirmedLogin } from "@/lib/actions/auth/resend-invite";
import { classifyOtpSendError, otpSendErrorMessage, type OtpSendOutcome } from "./otp-send-error";

export const resetEmailSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address."),
});

// Must match "Email OTP Length" in each Supabase project (Authentication → Providers →
// Email) and otp_length under [auth.email] in supabase/config.toml.
export const resetCodeSchema = z.object({
  token: z
    .string()
    .transform((value) => value.replace(/\s/g, ""))
    .pipe(z.string().regex(/^\d{8}$/, "Enter the 8-digit code from your email.")),
});

// Bound UI waits even if the network or the auth client's session lock stalls.
// The underlying SDK call can still settle; callers must only act on this result.
export async function withAuthTimeout<T>(request: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error("The request timed out. Check your connection and try again."));
        }, 20_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function sendPasswordResetCode(
  client: SupabaseClient<Database>,
  email: string,
): Promise<OtpSendOutcome> {
  const { error } = await withAuthTimeout(
    client.auth.signInWithOtp({
      email,
      // Keep the deployed login-code templates and support admin-created accounts.
      options: { shouldCreateUser: false },
    }),
  );
  // Auth answers signup_disabled only for a login that exists but was never
  // confirmed (an invite never accepted): it treats the code request as a signup
  // and, with signups off, sends nothing. Send a fresh invite, with a code, instead.
  if (error?.code === "signup_disabled") return resendInvite(email);
  // Unknown emails count as sent so the page doesn't reveal which emails have accounts.
  const outcome = classifyOtpSendError(error);
  if (outcome.kind === "rate_limited" || outcome.kind === "failed") throw error;
  return outcome;
}

/** Thrown when a code can't be sent, with a message that is safe to show. */
export class SendCodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SendCodeError";
  }
}

async function resendInvite(email: string): Promise<OtpSendOutcome> {
  let result: Awaited<ReturnType<typeof resendInviteForUnconfirmedLogin>>;
  try {
    result = await withAuthTimeout(resendInviteForUnconfirmedLogin(email));
  } catch (error) {
    if (error instanceof Error && error.message.includes("timed out")) throw error;
    throw new SendCodeError(otpSendErrorMessage({ kind: "failed" })!);
  }
  switch (result.kind) {
    case "sent":
      return { kind: "sent" };
    case "recently_sent":
      return { kind: "recently_sent", waitSeconds: null };
    case "daily_limit":
      throw new SendCodeError(
        "We've already sent several emails to this address today. Use the code or link in the latest one (check spam too), or contact Connect Me if you can't find it.",
      );
    case "busy":
      throw new SendCodeError(otpSendErrorMessage({ kind: "rate_limited" })!);
    case "failed":
      throw new SendCodeError(otpSendErrorMessage({ kind: "failed" })!);
  }
}

export function sendCodeErrorMessage(error: unknown): string {
  if (error instanceof SendCodeError) return error.message;
  if (isAuthError(error) && classifyOtpSendError(error).kind === "rate_limited") {
    return otpSendErrorMessage({ kind: "rate_limited" })!;
  }
  return passwordResetError(error, otpSendErrorMessage({ kind: "failed" })!);
}

export async function verifyPasswordResetCode(
  client: SupabaseClient<Database>,
  email: string,
  token: string,
) {
  const { data, error } = await withAuthTimeout(
    client.auth.verifyOtp({ email, token, type: "email" }),
  );
  if (error) throw error;
  if (!data.session) {
    throw new Error("We couldn't start your password reset. Request a new code and try again.");
  }
}

export function passwordResetError(error: unknown, fallback: string): string {
  if (isAuthError(error)) {
    if (error.code === "otp_expired") {
      return "This code is invalid or has expired. Use the latest email, or request a new code.";
    }
    if (error.status === 429) {
      return "Too many attempts. Please wait a minute before trying again.";
    }
    if (error.name === "AuthRetryableFetchError") {
      return "We couldn't connect. Check your connection and try again.";
    }
    return fallback;
  }
  return error instanceof Error && error.message.includes("timed out") ? error.message : fallback;
}
