import React from "react";
import { Text } from "@react-email/components";
import {
  EmailBadge,
  EmailHeading,
  EmailLayout,
  EmailText,
} from "@/components/emails/layout/components";
import { emailColors as c } from "@/components/emails/layout/tokens";

export type AuthCodePurpose = "login" | "reauthentication";

const COPY: Record<
  AuthCodePurpose,
  { preview: string; badge: string; heading: string; intro: string }
> = {
  // Login and the forgot-password page both send this one (signInWithOtp). Wording
  // carried over from the Supabase dashboard's "Magic link" template.
  login: {
    preview: "Your one-time login code",
    badge: "Verification code",
    heading: "One-time login code",
    intro: "Use the code below to verify your login request:",
  },
  reauthentication: {
    preview: "Confirm it's you",
    badge: "Confirm it's you",
    heading: "Confirm it's you",
    intro: "Enter this code in the portal to confirm the change you're making:",
  },
};

export interface AuthCodeEmailProps {
  purpose: AuthCodePurpose;
  /** The one-time code from Supabase Auth. */
  code: string;
  firstName?: string | null;
}

/** One-time code emails sent through Supabase Auth's Send Email Hook. */
export default function AuthCodeEmail({ purpose, code, firstName }: AuthCodeEmailProps) {
  const copy = COPY[purpose];
  return (
    <EmailLayout preview={copy.preview}>
      <EmailBadge>{copy.badge}</EmailBadge>
      <EmailHeading>{copy.heading}</EmailHeading>

      <EmailText>
        {firstName ? `Hi ${firstName}. ` : ""}
        {copy.intro}
      </EmailText>

      <Text
        style={{
          margin: "0 0 24px",
          padding: "16px",
          borderRadius: "8px",
          backgroundColor: c.tint,
          border: `1px solid ${c.blue1}`,
          color: c.blue5,
          fontFamily: "monospace",
          fontSize: "32px",
          lineHeight: "40px",
          fontWeight: 700,
          letterSpacing: "8px",
          textAlign: "center",
        }}
      >
        {code}
      </Text>

      <EmailText small muted style={{ margin: 0 }}>
        This code only works for a limited time. Never share it with anyone, including someone
        claiming to be from Connect Me. If you didn&apos;t ask for it, you can ignore this email.
      </EmailText>
    </EmailLayout>
  );
}
