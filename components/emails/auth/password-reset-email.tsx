import React from "react";
import {
  EmailBadge,
  EmailButton,
  EmailHeading,
  EmailLayout,
  EmailText,
} from "@/components/emails/layout/components";

export interface PasswordResetEmailProps {
  /** Link to /auth/confirm that verifies the recovery token and lands on /set-password. */
  resetUrl: string;
  firstName?: string | null;
}

/**
 * Sent for Auth's "recovery" emails (resetPasswordForEmail, or "Send password recovery"
 * in the dashboard). The portal's own forgot-password page sends a login code instead.
 */
export default function PasswordResetEmail({ resetUrl, firstName }: PasswordResetEmailProps) {
  return (
    <EmailLayout preview="Reset your Connect Me password">
      <EmailBadge>Reset your password</EmailBadge>
      <EmailHeading>Hi{firstName ? ` ${firstName}` : ""}, reset your password</EmailHeading>

      <EmailText>
        We received a password reset request for your account. Click the button below to choose a
        new password.
      </EmailText>

      <EmailButton href={resetUrl}>Reset password</EmailButton>

      <EmailText small muted style={{ margin: 0 }}>
        This link only works for a limited time. If you didn&apos;t ask to reset your password, you
        can ignore this email and your password will stay the same.
      </EmailText>
    </EmailLayout>
  );
}
