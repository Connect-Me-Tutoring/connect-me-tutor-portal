import React from "react";
import {
  EmailBadge,
  EmailButton,
  EmailDetails,
  EmailHeading,
  EmailLayout,
  EmailSignature,
  EmailText,
} from "@/components/emails/layout/components";
import { emailSiteUrl } from "@/components/emails/layout/tokens";

export const SESSION_EXIT_FORM_REMINDER_SUBJECT = "Reminder: Submit your Session Exit Form";

export interface SessionExitFormReminderEmailProps {
  tutorFirstName: string;
  studentName: string;
  /** Session start, already formatted for the tutor (e.g. "Monday, December 7, 2026"). */
  sessionDate: string;
  /** e.g. "4:00 PM EST". */
  sessionTime: string;
  portalUrl?: string;
  isPreview?: boolean;
}

/**
 * Sent to a tutor about a day after a session they attended (per Zoom) when its
 * Session Exit Form still hasn't been submitted.
 */
export default function SessionExitFormReminderEmail({
  tutorFirstName,
  studentName,
  sessionDate,
  sessionTime,
  portalUrl = `${emailSiteUrl}/dashboard`,
  isPreview = false,
}: SessionExitFormReminderEmailProps) {
  return (
    <EmailLayout
      preview={`Please submit the Session Exit Form for your session with ${studentName}.`}
      isPreview={isPreview}
    >
      <EmailBadge tone="warning">Action needed</EmailBadge>
      <EmailHeading>Submit your Session Exit Form</EmailHeading>

      <EmailText>Hi {tutorFirstName},</EmailText>
      <EmailText style={{ marginBottom: "24px" }}>
        Thank you for holding your session with <strong>{studentName}</strong>! We haven&apos;t
        received a Session Exit Form (SEF) for it yet. Please take a couple of minutes to submit one
        so the session is recorded.
      </EmailText>

      <EmailDetails
        rows={[
          { label: "Student", value: studentName },
          { label: "Date", value: sessionDate },
          { label: "Time", value: sessionTime },
        ]}
      />

      <EmailButton href={portalUrl}>Submit your SEF</EmailButton>

      <EmailText style={{ margin: 0 }}>
        The exit form is how we record that a session happened, so please don&apos;t skip it. If you
        already submitted this form, you can ignore this email. If you have any questions, reply to
        this email or reach out to us on Discord.
      </EmailText>

      <EmailSignature closing="Best," name="The Connect Me Free Tutoring & Mentoring Team" />
    </EmailLayout>
  );
}
