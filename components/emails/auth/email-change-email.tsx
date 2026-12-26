import React from "react";
import {
  EmailBadge,
  EmailButton,
  EmailHeading,
  EmailLayout,
  EmailText,
} from "@/components/emails/layout/components";

export interface EmailChangeEmailProps {
  /** Link to /auth/confirm that verifies this address's email-change token. */
  confirmUrl: string;
  currentEmail: string;
  newEmail: string;
  /** Which address this copy goes to. */
  recipient: "current" | "new";
  /**
   * Whether both addresses got a link and must confirm (Auth's secure email
   * change). When false, only the new address was emailed and one click finishes.
   */
  bothConfirm: boolean;
  firstName?: string | null;
}

/**
 * Sent to both the current and the new address when someone changes their login
 * email from Settings (replaces Supabase's "Change Email Address" template).
 */
export default function EmailChangeEmail({
  confirmUrl,
  currentEmail,
  newEmail,
  recipient,
  bothConfirm,
  firstName,
}: EmailChangeEmailProps) {
  return (
    <EmailLayout preview="Confirm the change to your Connect Me login email">
      <EmailBadge>Confirm your email change</EmailBadge>
      <EmailHeading>Hi{firstName ? ` ${firstName}` : ""}, confirm your new email</EmailHeading>

      <EmailText>
        We got a request to change your Connect Me login email from <strong>{currentEmail}</strong>{" "}
        to <strong>{newEmail}</strong>.
      </EmailText>

      <EmailText>
        {recipient === "current"
          ? "Click below to approve the change from this address."
          : "Click below to confirm that this new address is yours."}
        {bothConfirm
          ? ` We sent a similar email to your ${recipient === "current" ? "new" : "current"} address. Your email only changes once both links are confirmed.`
          : " Your login email changes as soon as you confirm."}
      </EmailText>

      <EmailButton href={confirmUrl}>Confirm email change</EmailButton>

      <EmailText small muted style={{ margin: 0 }}>
        This link only works for a limited time. If it has expired, request the change again from
        Settings. If you didn&apos;t ask for this, you can ignore this email and your login email
        will stay the same.
      </EmailText>
    </EmailLayout>
  );
}
