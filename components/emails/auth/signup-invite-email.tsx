import React from "react";
import {
  EmailBadge,
  EmailButton,
  EmailHeading,
  EmailLayout,
  EmailLink,
  EmailText,
} from "@/components/emails/layout/components";

export interface SignupInviteEmailProps {
  /** Link that verifies the invite token and lands on /set-password. */
  confirmUrl: string;
  /** Where to send people whose link has expired. */
  resetPasswordUrl: string;
  firstName?: string | null;
}

/** Sent when an account is created for someone (replaces Supabase's invite email). */
export default function SignupInviteEmail({
  confirmUrl,
  resetPasswordUrl,
  firstName,
}: SignupInviteEmailProps) {
  return (
    <EmailLayout preview="Set your password to finish creating your Connect Me account">
      <EmailBadge>Confirm your signup</EmailBadge>
      <EmailHeading>👋 Welcome to Connect Me{firstName ? `, ${firstName}` : ""}</EmailHeading>

      <EmailText>
        Please click the button below to set your password and complete your registration:
      </EmailText>

      <EmailButton href={confirmUrl}>Complete your registration</EmailButton>

      <EmailText small muted style={{ margin: 0 }}>
        If the link has expired, please reset your password through the login page{" "}
        <EmailLink href={resetPasswordUrl}>here</EmailLink>.
      </EmailText>
    </EmailLayout>
  );
}
