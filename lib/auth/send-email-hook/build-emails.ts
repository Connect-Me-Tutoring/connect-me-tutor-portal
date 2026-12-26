import React, { type ReactElement } from "react";
import { z } from "zod";
import AccountSecurityNoticeEmail from "@/components/emails/auth/account-security-notice-email";
import AuthCodeEmail from "@/components/emails/auth/auth-code-email";
import EmailChangeEmail from "@/components/emails/auth/email-change-email";
import PasswordResetEmail from "@/components/emails/auth/password-reset-email";
import SignupInviteEmail from "@/components/emails/auth/signup-invite-email";

/**
 * Payload Supabase Auth POSTs to the Send Email Hook. Only the fields we use are
 * listed; Auth may send more.
 * https://supabase.com/docs/guides/auth/auth-hooks/send-email-hook
 */
export const sendEmailHookPayloadSchema = z.object({
  user: z.object({
    id: z.string(),
    email: z.string().optional().nullable(),
    new_email: z.string().optional().nullable(),
    user_metadata: z.record(z.unknown()).optional().nullable(),
  }),
  email_data: z.object({
    email_action_type: z.string(),
    token: z.string().optional().nullable(),
    token_hash: z.string().optional().nullable(),
    token_new: z.string().optional().nullable(),
    token_hash_new: z.string().optional().nullable(),
    redirect_to: z.string().optional().nullable(),
    site_url: z.string().optional().nullable(),
    old_email: z.string().optional().nullable(),
    provider: z.string().optional().nullable(),
    factor_type: z.string().optional().nullable(),
  }),
});

export type SendEmailHookPayload = z.infer<typeof sendEmailHookPayloadSchema>;

export type AuthEmail = {
  to: string;
  subject: string;
  react: ReactElement;
};

/** Thrown when the payload can't be turned into an email (e.g. no address or code). */
export class UnsendableAuthEmailError extends Error {}

const SECURITY_NOTICES: Record<string, { subject: string; summary: string }> = {
  password_changed_notification: {
    subject: "Your Connect Me password was changed",
    summary: "The password for your Connect Me account was just changed.",
  },
  email_changed_notification: {
    subject: "Your Connect Me login email was changed",
    summary: "The login email for your Connect Me account was just changed.",
  },
  phone_changed_notification: {
    subject: "Your Connect Me phone number was changed",
    summary: "The phone number on your Connect Me account was just changed.",
  },
  identity_linked_notification: {
    subject: "A new sign-in method was added to your Connect Me account",
    summary: "A new sign-in method was just linked to your Connect Me account.",
  },
  identity_unlinked_notification: {
    subject: "A sign-in method was removed from your Connect Me account",
    summary: "A sign-in method was just removed from your Connect Me account.",
  },
  mfa_factor_enrolled_notification: {
    subject: "Two-step verification was added to your Connect Me account",
    summary: "A two-step verification method was just added to your Connect Me account.",
  },
  mfa_factor_unenrolled_notification: {
    subject: "Two-step verification was removed from your Connect Me account",
    summary: "A two-step verification method was just removed from your Connect Me account.",
  },
};

function present(value: string | null | undefined): string | null {
  return value && value.trim() ? value : null;
}

function firstNameOf(payload: SendEmailHookPayload): string | null {
  const value = payload.user.user_metadata?.first_name;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function confirmUrl(siteUrl: string, tokenHash: string, type: string, next: string): string {
  const url = new URL("/auth/confirm", siteUrl);
  url.searchParams.set("token_hash", tokenHash);
  url.searchParams.set("type", type);
  url.searchParams.set("next", next);
  return url.toString();
}

function required<T>(value: T | null, what: string): T {
  if (value === null) throw new UnsendableAuthEmailError(`Send email hook payload has no ${what}`);
  return value;
}

/**
 * Turns one Send Email Hook call into the emails to send. Usually one; two for a
 * secure email change (current and new address).
 *
 * `siteUrl` is this deployment's own URL, so dev's project links to the dev app and
 * prod's to prod, whatever Auth's Site URL says.
 */
export function buildAuthEmails(payload: SendEmailHookPayload, siteUrl: string): AuthEmail[] {
  const { user, email_data: data } = payload;
  const type = data.email_action_type;
  const firstName = firstNameOf(payload);
  const userEmail = present(user.email);
  const token = present(data.token);
  const tokenHash = present(data.token_hash);
  const resetPasswordUrl = new URL("/forgot-password", siteUrl).toString();

  switch (type) {
    case "signup":
    case "invite": {
      const hash = required(tokenHash, "token_hash");
      return [
        {
          to: required(userEmail, "email"),
          subject:
            type === "invite"
              ? "Welcome to Connect Me!"
              : "Welcome to Connect Me: confirm your signup",
          react: React.createElement(SignupInviteEmail, {
            // Signups verify as "email", like the old dashboard template's link.
            confirmUrl: confirmUrl(
              siteUrl,
              hash,
              type === "invite" ? "invite" : "email",
              "/set-password",
            ),
            resetPasswordUrl,
            firstName,
            // signInWithOtp sends "signup" instead of "magiclink" to an account that
            // isn't confirmed yet (e.g. an invite never accepted), so the login and
            // forgot-password pages can land here waiting for a code. Only where
            // signups are on (local): with them off Auth refuses instead, and those
            // pages send the invite themselves (lib/actions/auth/resend-invite.ts).
            code: type === "signup" ? token : null,
          }),
        },
      ];
    }

    case "magiclink":
    case "email":
      return [
        {
          to: required(userEmail, "email"),
          subject: "Your Verification Code",
          react: React.createElement(AuthCodeEmail, {
            purpose: "login",
            code: required(token, "token"),
            firstName,
          }),
        },
      ];

    case "recovery":
      return [
        {
          to: required(userEmail, "email"),
          subject: "Reset Your Password",
          react: React.createElement(PasswordResetEmail, {
            resetUrl: confirmUrl(
              siteUrl,
              required(tokenHash, "token_hash"),
              "recovery",
              "/set-password",
            ),
            firstName,
          }),
        },
      ];

    case "reauthentication":
      return [
        {
          to: required(userEmail, "email"),
          subject: "Your Connect Me confirmation code",
          react: React.createElement(AuthCodeEmail, {
            purpose: "reauthentication",
            code: required(token, "token"),
            firstName,
          }),
        },
      ];

    case "email_change":
      return buildEmailChangeEmails(payload, siteUrl, firstName);

    default: {
      const notice = SECURITY_NOTICES[type];
      if (notice) {
        const oldEmail = present(data.old_email);
        // By the time Auth sends email_changed_notification, user.email is already the
        // new address. The old one must hear about it too, or whoever took over the
        // account is the only one told.
        const recipients = [
          ...new Set(
            type === "email_changed_notification"
              ? [oldEmail, userEmail].filter((e): e is string => e !== null)
              : [required(userEmail, "email")],
          ),
        ];
        if (recipients.length === 0) {
          throw new UnsendableAuthEmailError("Send email hook payload has no email");
        }
        return recipients.map((to) => ({
          to,
          subject: notice.subject,
          react: React.createElement(AccountSecurityNoticeEmail, {
            summary: notice.summary,
            detail:
              type === "email_changed_notification" && oldEmail && userEmail
                ? `It changed from ${oldEmail} to ${userEmail}.`
                : null,
            firstName,
          }),
        }));
      }
      // A type Auth added after this was written: still deliver its code rather than
      // silently dropping a login.
      if (token && userEmail) {
        return [
          {
            to: userEmail,
            subject: "Your Connect Me code",
            react: React.createElement(AuthCodeEmail, { purpose: "login", code: token, firstName }),
          },
        ];
      }
      throw new UnsendableAuthEmailError(`Unsupported email_action_type: ${type}`);
    }
  }
}

/**
 * Field names are swapped for backward compatibility: token_hash_new goes with the
 * CURRENT address (user.email) and token_hash with the NEW one (user.new_email).
 * With Secure Email Change off, only the new address gets an email.
 */
function buildEmailChangeEmails(
  payload: SendEmailHookPayload,
  siteUrl: string,
  firstName: string | null,
): AuthEmail[] {
  const { user, email_data: data } = payload;
  const currentEmail = required(present(user.email), "email");
  const newEmail = required(present(user.new_email), "new_email");
  const newAddressHash = required(present(data.token_hash), "token_hash");
  const currentAddressHash = present(data.token_hash_new);
  const bothConfirm = currentAddressHash !== null;

  const email = (recipient: "current" | "new", to: string, hash: string): AuthEmail => ({
    to,
    subject: "Confirm your new Connect Me email",
    react: React.createElement(EmailChangeEmail, {
      confirmUrl: confirmUrl(siteUrl, hash, "email_change", "/dashboard/settings"),
      currentEmail,
      newEmail,
      recipient,
      bothConfirm,
      firstName,
    }),
  });

  return bothConfirm
    ? [email("current", currentEmail, currentAddressHash), email("new", newEmail, newAddressHash)]
    : [email("new", newEmail, newAddressHash)];
}
