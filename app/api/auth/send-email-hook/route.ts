import { NextRequest, NextResponse } from "next/server";
import { sendMail } from "@/lib/email/mailer";
import { logError } from "@/lib/posthog";
import {
  type AuthEmail,
  buildAuthEmails,
  sendEmailHookPayloadSchema,
  UnsendableAuthEmailError,
} from "@/lib/auth/send-email-hook/build-emails";
import { verifyHookSignature } from "@/lib/auth/send-email-hook/verify-signature";

/**
 * Supabase Auth's Send Email Hook: Auth POSTs here instead of sending its own email
 * templates, and we render and send them like every other app email. Turned on per
 * project in the dashboard (Authentication → Hooks → Send Email, HTTPS), pointing at
 * this deployment's /api/auth/send-email-hook with SEND_EMAIL_HOOK_SECRET as its secret.
 *
 * Auth waits about 5 seconds for an answer. Anything other than a 200 fails the
 * request that triggered the email (a login code, an invite, ...), and Auth shows
 * the person the `error.message` we return.
 */

const FROM = "Connect Me Free Tutoring & Mentoring <confirmation@connectmego.app>";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.connectmego.app").replace(
  /\/+$/,
  "",
);

/** Hook payloads are a few KB; refuse anything far bigger before reading it. */
const MAX_BODY_BYTES = 64 * 1024;

/**
 * All sending must finish within this much of the request. Auth gives up after
 * about 5 s and drops the token, so a later email could only carry a dead code.
 */
const SEND_BUDGET_MS = 4_500;
/** A retry only starts this early in the request, so it still has time to finish. */
const RETRY_CUTOFF_MS = 3_000;

class SendTimeoutError extends Error {}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new SendTimeoutError(`Email send timed out after ${ms} ms`)),
        Math.max(ms, 0),
      );
    }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * Sends one email, retrying once if the first attempt failed quickly. Returns the
 * error, or null once sent. The idempotency key ties every attempt (and any retry
 * of the whole hook by Auth, which reuses webhook-id) to one email per recipient,
 * so a send whose response was lost isn't delivered twice.
 *
 * A timed-out attempt is never retried: its request to Resend is still in flight,
 * and a second request with the same key would be refused (409
 * concurrent_idempotent_requests) while it may still deliver.
 */
async function sendWithRetry(
  email: AuthEmail,
  webhookId: string,
  startedAt: number,
): Promise<unknown> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const elapsed = Date.now() - startedAt;
    if (attempt > 0 && elapsed > RETRY_CUTOFF_MS) break;
    try {
      const { error } = await withTimeout(
        sendMail({
          from: FROM,
          ...email,
          omitContentFromLog: true,
          deferLog: true,
          idempotencyKey: `auth-hook:${webhookId}:${email.to}`,
        }),
        SEND_BUDGET_MS - elapsed,
      );
      if (!error) return null;
      lastError = error;
    } catch (error) {
      lastError = error;
      if (error instanceof SendTimeoutError) break;
    }
  }
  return lastError;
}

function hookError(status: number, message: string) {
  return NextResponse.json({ error: { http_code: status, message } }, { status });
}

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  const secret = process.env.SEND_EMAIL_HOOK_SECRET;
  if (!secret) {
    await logError(
      new Error("SEND_EMAIL_HOOK_SECRET is not set"),
      {},
      "auth_send_email_hook_error",
    );
    return hookError(500, "Email sending isn't set up. Please try again later.");
  }

  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
    return hookError(413, "Payload too large");
  }
  const body = await request.text();
  if (Buffer.byteLength(body) > MAX_BODY_BYTES) return hookError(413, "Payload too large");
  let signed: boolean;
  try {
    signed = verifyHookSignature(
      secret,
      {
        id: request.headers.get("webhook-id"),
        timestamp: request.headers.get("webhook-timestamp"),
        signature: request.headers.get("webhook-signature"),
      },
      body,
    );
  } catch (error) {
    // A malformed secret (not "v1,whsec_<base64>").
    await logError(error, {}, "auth_send_email_hook_error");
    return hookError(500, "Email sending isn't set up. Please try again later.");
  }
  if (!signed) return hookError(401, "Invalid signature");

  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return hookError(400, "Invalid JSON");
  }
  const parsed = sendEmailHookPayloadSchema.safeParse(json);
  if (!parsed.success) return hookError(400, "Invalid send email hook payload");

  const payload = parsed.data;
  const context = {
    email_action_type: payload.email_data.email_action_type,
    user_id: payload.user.id,
  };

  let emails: AuthEmail[];
  try {
    emails = buildAuthEmails(payload, SITE_URL);
  } catch (error) {
    await logError(error, context, "auth_send_email_hook_error");
    if (error instanceof UnsendableAuthEmailError) {
      return hookError(400, "We couldn't send this email.");
    }
    return hookError(500, "We couldn't send the email right now. Please try again in a minute.");
  }

  // Signature verification above guarantees webhook-id is present.
  const webhookId = request.headers.get("webhook-id")!;
  const results = await Promise.all(
    emails.map((email) => sendWithRetry(email, webhookId, startedAt)),
  );
  const failed = results.flatMap((error, i) => (error ? [{ to: emails[i].to, error }] : []));
  if (failed.length > 0) {
    // A secure email change sends two emails. If only one goes out, Auth still fails
    // the request and discards both tokens, so record who got a now-dead link.
    await logError(
      failed[0].error,
      {
        ...context,
        sent_to: emails.filter((_, i) => !results[i]).map((email) => email.to),
        failed_to: failed.map((f) => f.to),
      },
      "auth_send_email_hook_error",
    );
    return hookError(500, "We couldn't send the email right now. Please try again in a minute.");
  }

  return NextResponse.json({});
}
