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

/** Sends one email, retrying once on failure. Returns the error, or null once sent. */
async function sendWithRetry(email: AuthEmail): Promise<unknown> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { error } = await sendMail({
        from: FROM,
        ...email,
        omitContentFromLog: true,
        deferLog: true,
      });
      if (!error) return null;
      lastError = error;
    } catch (error) {
      lastError = error;
    }
  }
  return lastError;
}

function hookError(status: number, message: string) {
  return NextResponse.json({ error: { http_code: status, message } }, { status });
}

export async function POST(request: NextRequest) {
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

  const results = await Promise.all(emails.map(sendWithRetry));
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
