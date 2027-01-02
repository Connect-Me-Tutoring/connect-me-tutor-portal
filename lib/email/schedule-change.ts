import "server-only";
import { randomUUID } from "crypto";
import React, { type ReactElement } from "react";
import { render } from "@react-email/components";
import { formatInTimeZone } from "date-fns-tz";
import { z } from "zod";
import StudentRescheduleNotificationEmail from "@/components/emails/rescheduling/student-reschedule-notification";
import WeeklyScheduleChangeEmail from "@/components/emails/rescheduling/weekly-schedule-change";
import { sendMail } from "@/lib/email/mailer";
import { formatRecurringSchedule } from "@/lib/enrollment-schedule";
import { logError } from "@/lib/posthog";
import { createAdminClient } from "@/lib/supabase/server";
import { Table } from "@/lib/supabase/tables";
import { withRetry } from "@/lib/utils";
import { EASTERN_TIMEZONE } from "@/lib/utils/timezone";
import type { Session } from "@/types";

// Tells families about changed session times. Deliberately not a "use server" module: nothing
// here checks access, so only call it from actions that already authorized the caller and saved
// the change. Nothing throws, because the change is saved whether or not the email goes out.

/** The student's and parent's addresses. A malformed one would make the whole send fail. */
function familyEmails(...addresses: Array<string | null | undefined>): string[] {
  const valid = addresses
    .map((address) => address?.trim().toLowerCase())
    .filter((address): address is string => z.string().email().safeParse(address).success);
  return [...new Set(valid)];
}

const fullName = (first?: string | null, last?: string | null) =>
  [first, last].filter(Boolean).join(" ");

async function sendToFamily(to: string[], subject: string, email: ReactElement) {
  const html = await render(email);
  // Resend may accept an email whose reply got lost, so every attempt shares one key.
  const idempotencyKey = randomUUID();
  await withRetry(async () => {
    const result = await sendMail({
      idempotencyKey,
      from: "Connect Me Free Tutoring & Mentoring <notifications@connectmego.app>",
      to,
      cc: process.env.OPERATIONS_EMAIL ? [process.env.OPERATIONS_EMAIL] : undefined,
      subject,
      html,
    });
    if (result.error) throw result.error;
  });
}

/** Emails the family that one session moved. Returns whether the email was sent. */
export async function emailFamilySessionMoved(
  session: Session,
  previousDate: string,
): Promise<boolean> {
  try {
    const { student, tutor, meeting, date } = session;
    const to = familyEmails(student?.email, student?.parentEmail);
    if (to.length === 0) return false;

    await sendToFamily(
      to,
      "Your Tutoring Session Has Been Rescheduled",
      React.createElement(StudentRescheduleNotificationEmail, {
        studentName: fullName(student?.firstName, student?.lastName) || "Student",
        tutorName: fullName(tutor?.firstName, tutor?.lastName) || "Your Tutor",
        previousTime: formatInTimeZone(
          previousDate,
          EASTERN_TIMEZONE,
          "EEEE, MMMM d, yyyy, h:mm a zzz",
        ),
        newDate: formatInTimeZone(date, EASTERN_TIMEZONE, "EEEE, MMMM d, yyyy"),
        newTime: formatInTimeZone(date, EASTERN_TIMEZONE, "h:mm a zzz"),
        meetingLink: meeting?.link || undefined,
      }),
    );
    return true;
  } catch (error) {
    console.error("Session moved, but emailing the family failed:", error);
    await logError(error, { session_id: session.id }, "email_error").catch(console.error);
    return false;
  }
}

/** Emails the family that an enrollment's regular time changed. Returns whether it was sent. */
export async function emailFamilyScheduleChanged(
  enrollmentId: string,
  previousSchedule: string,
): Promise<boolean> {
  try {
    const supabase = await createAdminClient();
    const { data } = await supabase
      .from(Table.Enrollments)
      .select(
        `day, start_time, end_time, frequency,
        student:Profiles!student_id(first_name, last_name, email, parent_email),
        tutor:Profiles!tutor_id(first_name, last_name),
        meeting:Meetings!meetingId(link)`,
      )
      .eq("id", enrollmentId)
      .single()
      .throwOnError();

    const { student, tutor, meeting } = data;
    const to = familyEmails(student?.email, student?.parent_email);
    if (to.length === 0) return false;

    // Any upcoming session, not just the moved ones: one rescheduled separately may come first.
    const { data: upcoming } = await supabase
      .from(Table.Sessions)
      .select("date")
      .eq("enrollment_id", enrollmentId)
      .eq("status", "Active")
      .gt("date", new Date().toISOString())
      .order("date")
      .limit(1)
      .throwOnError();
    const nextSession = upcoming?.[0]?.date;

    await sendToFamily(
      to,
      "Your Regular Tutoring Time Has Changed",
      React.createElement(WeeklyScheduleChangeEmail, {
        studentName: fullName(student?.first_name, student?.last_name) || "Student",
        tutorName: fullName(tutor?.first_name, tutor?.last_name) || "your tutor",
        previousSchedule,
        newSchedule: formatRecurringSchedule({
          day: data.day,
          startTime: data.start_time,
          endTime: data.end_time,
          frequency: data.frequency,
        }),
        nextSession: nextSession
          ? formatInTimeZone(nextSession, EASTERN_TIMEZONE, "EEEE, MMMM d, yyyy, h:mm a zzz")
          : undefined,
        meetingLink: meeting?.link || undefined,
      }),
    );
    return true;
  } catch (error) {
    console.error("Schedule changed, but emailing the family failed:", error);
    await logError(error, { enrollment_id: enrollmentId }, "email_error").catch(console.error);
    return false;
  }
}
