import * as React from "react";
import {
  EmailBadge,
  EmailDetails,
  EmailHeading,
  EmailLayout,
  EmailLink,
  EmailSignature,
  EmailText,
} from "@/components/emails/layout/components";

export interface WeeklyScheduleChangeEmailProps {
  studentName: string;
  tutorName: string;
  previousSchedule: string;
  newSchedule: string;
  /** The next upcoming session, when one is scheduled. */
  nextSession?: string;
  meetingLink?: string;
}

export const WeeklyScheduleChangeEmail = ({
  studentName,
  tutorName,
  previousSchedule,
  newSchedule,
  nextSession,
  meetingLink,
}: WeeklyScheduleChangeEmailProps) => {
  return (
    <EmailLayout preview={`New regular time: ${newSchedule}`}>
      <EmailBadge>Schedule changed</EmailBadge>
      <EmailHeading>Your Regular Tutoring Time Has Changed</EmailHeading>

      <EmailText>Hi {studentName},</EmailText>
      <EmailText style={{ marginBottom: "24px" }}>
        The regular time for your tutoring sessions with {tutorName} has changed. This is the new
        time every week you meet, not just once. Sessions that were rescheduled separately keep
        their own time.
      </EmailText>

      <EmailDetails
        title="Regular session time"
        rows={[
          { label: "Old Time", value: previousSchedule },
          { label: "New Time", value: newSchedule },
          ...(nextSession ? [{ label: "Next Session", value: nextSession }] : []),
          ...(meetingLink
            ? [
                {
                  label: "Meeting Link",
                  value: <EmailLink href={meetingLink}>{meetingLink}</EmailLink>,
                },
              ]
            : []),
        ]}
      />

      <EmailText style={{ margin: 0 }}>
        If you weren&apos;t expecting this change or the new time does not work for you, please
        reach out to your tutor.
      </EmailText>

      <EmailSignature closing="Best," name="The Connect Me Free Tutoring & Mentoring Team" />
    </EmailLayout>
  );
};

export default WeeklyScheduleChangeEmail;

WeeklyScheduleChangeEmail.PreviewProps = {
  studentName: "Alice",
  tutorName: "Bob",
  previousSchedule: "Every Sunday, 10:00 AM - 11:00 AM ET",
  newSchedule: "Every Thursday, 3:00 PM - 4:00 PM ET",
  nextSession: "Thursday, May 21, 2026, 3:00 PM EDT",
  meetingLink: "https://zoom.us/test",
};
