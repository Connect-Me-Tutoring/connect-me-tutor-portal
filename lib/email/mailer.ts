import "server-only";
import { Resend } from "resend";
import { createTransport, type Transporter } from "nodemailer";
import { render } from "@react-email/components";
import type { ReactElement } from "react";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { Table } from "@/lib/supabase/tables";
import { logError } from "@/lib/posthog";

type MailAddress = string | string[];

export type SendMailParams = {
  from: string;
  to: MailAddress;
  cc?: MailAddress;
  replyTo?: MailAddress;
  subject: string;
  html?: string;
  react?: ReactElement;
  /**
   * Log only the recipient and subject, not the body. For emails that carry a live
   * login code or sign-in link, which no one reading the email log should be able to use.
   */
  omitContentFromLog?: boolean;
  /**
   * Write the email-log row after the response is sent (next/server `after`), so a
   * caller on a deadline (Auth's ~5 s hook timeout) doesn't wait on the insert.
   * Only for calls made while handling a request.
   */
  deferLog?: boolean;
  /**
   * Resend drops a second send with the same key (kept 24 h), so a retry can't
   * deliver the email twice. Ignored by Mailpit.
   */
  idempotencyKey?: string;
};

export type SendMailResult = { data: { id: string } | null; error: unknown };

/**
 * Set EMAIL_PROVIDER=mailpit in .env.local to route mail to a local Mailpit
 * instead of Resend's live API. Defaults to the docker-compose Mailpit (SMTP
 * :1025); set MAILPIT_SMTP_PORT=54325 to use the Mailpit `supabase start`
 * already runs, so app and auth emails share one inbox (http://127.0.0.1:54324).
 */
function getEmailProvider(): "resend" | "mailpit" {
  return process.env.EMAIL_PROVIDER === "mailpit" ? "mailpit" : "resend";
}

let resendClient: Resend | null = null;
function getResendClient(): Resend {
  if (!resendClient) {
    resendClient = new Resend(process.env.RESEND_API_KEY);
  }
  return resendClient;
}

let mailpitTransport: Transporter | null = null;
function getMailpitTransport(): Transporter {
  if (!mailpitTransport) {
    mailpitTransport = createTransport({
      host: "localhost",
      port: Number(process.env.MAILPIT_SMTP_PORT) || 1025,
    });
  }
  return mailpitTransport;
}

async function resolveHtml(params: SendMailParams): Promise<string> {
  if (params.html) return params.html;
  if (params.react) return render(params.react);
  throw new Error("sendMail requires either html or react content");
}

async function sendViaMailpit(params: SendMailParams): Promise<SendMailResult> {
  const html = await resolveHtml(params);
  const info = await getMailpitTransport().sendMail({
    from: params.from,
    to: params.to,
    cc: params.cc,
    replyTo: params.replyTo,
    subject: params.subject,
    html,
  });

  return { data: { id: info.messageId }, error: null };
}

async function sendViaResend(params: SendMailParams): Promise<SendMailResult> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { omitContentFromLog, deferLog, idempotencyKey, ...email } = params;
  // Resend's own type requires at least one of html/react, which SendMailParams
  // (deliberately looser, to share a shape with the Mailpit path) can't express.
  return getResendClient().emails.send(
    email as Parameters<Resend["emails"]["send"]>[0],
    idempotencyKey ? { idempotencyKey } : undefined,
  );
}

async function recordSentEmail(params: SendMailParams): Promise<void> {
  try {
    const html = params.omitContentFromLog ? null : await resolveHtml(params);
    const recipientEmail = Array.isArray(params.to) ? params.to.join(", ") : params.to;

    const supabase = await createAdminClient();
    const { error } = await supabase.from(Table.Emails).insert({
      recipient_email: recipientEmail,
      subject: params.subject,
      content: html,
    });

    if (error) {
      await logError(error, { to: params.to, subject: params.subject }, "email_record_error");
    }
  } catch (error) {
    await logError(error, { to: params.to, subject: params.subject }, "email_record_error");
  }
}

export async function sendMail(params: SendMailParams): Promise<SendMailResult> {
  if (getEmailProvider() === "mailpit") {
    return sendViaMailpit(params);
  }

  const result = await sendViaResend(params);
  if (!result.error) {
    if (params.deferLog) {
      after(() => recordSentEmail(params));
    } else {
      await recordSentEmail(params);
    }
  }
  return result;
}
