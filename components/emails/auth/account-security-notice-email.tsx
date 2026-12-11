import React from "react";
import {
  EmailBadge,
  EmailCallout,
  EmailHeading,
  EmailLayout,
  EmailText,
} from "@/components/emails/layout/components";

export interface AccountSecurityNoticeEmailProps {
  /** What changed, e.g. "Your Connect Me password was changed." */
  summary: string;
  /** Extra detail, e.g. the old and new email. */
  detail?: string | null;
  firstName?: string | null;
  /** Who to contact if the person didn't make the change. */
  supportEmail?: string;
}

/**
 * Sent through Supabase Auth's Send Email Hook when a security notification is on
 * (password changed, email changed, sign-in method linked, and so on).
 */
export default function AccountSecurityNoticeEmail({
  summary,
  detail,
  firstName,
  supportEmail = "info@connectmego.org",
}: AccountSecurityNoticeEmailProps) {
  return (
    <EmailLayout preview={summary}>
      <EmailBadge tone="warning">Account security</EmailBadge>
      <EmailHeading>Hi{firstName ? ` ${firstName}` : ""}, your account changed</EmailHeading>

      <EmailText>{summary}</EmailText>
      {detail ? <EmailText muted>{detail}</EmailText> : null}

      <EmailCallout title="Didn't make this change?" tone="warning">
        Reset your password from the login page right away and contact us at {supportEmail}.
      </EmailCallout>

      <EmailText small muted style={{ margin: 0 }}>
        If this was you, there&apos;s nothing else to do.
      </EmailText>
    </EmailLayout>
  );
}
