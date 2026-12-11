import React from "react";
import {
  EmailBadge,
  EmailCallout,
  EmailHeading,
  EmailLayout,
  EmailSignature,
  EmailText,
} from "@/components/emails/layout/components";
import type { EmailTone } from "@/components/emails/layout/tokens";
import type { SpotCheckEmailType } from "@/lib/spot-check/decide";
import { SPOT_CHECK_RULES as RULES } from "@/lib/spot-check/rules";

export interface SpotCheckEmailProps {
  type: SpotCheckEmailType;
  tutorFirstName: string;
  studentFirstName: string;
  /** "Tuesday, 12/01" */
  sessionDay: string;
  /** "4:00 PM ET" */
  sessionTime: string;
  /** too_short: minutes the tutor and student were in Zoom together. */
  minutesTogether?: number;
  /** too_short: minutes together this session needed (shorter sessions need fewer). */
  minutesNeeded?: number;
  /** tutor_no_show and late_cancel_strike: the tutor's active strikes, this one included. */
  activeStrikes?: number;
  /** late_cancel_strike: the earlier late cancel, e.g. "Tuesday, 11/17 with Jamie". */
  earlierLateCancel?: string;
  isPreview?: boolean;
  logoUrl?: string;
}

const MISTAKE = "If you believe this is a mistake, reply to this email and we'll look into it.";

const BADGES: Record<SpotCheckEmailType, { label: string; tone: EmailTone }> = {
  did_not_happen: { label: "Session check", tone: "warning" },
  too_short: { label: "Session check", tone: "warning" },
  revoke_marked_complete: { label: "Volunteer hour removed", tone: "danger" },
  revoke_no_wait: { label: "Volunteer hour removed", tone: "danger" },
  tutor_no_show: { label: "Strike added", tone: "danger" },
  late_cancel_warning: { label: "Warning", tone: "warning" },
  late_cancel_strike: { label: "Strike added", tone: "danger" },
  emergency: { label: "Emergency cancellation", tone: "info" },
};

function StrikeNote({ count }: { count: number }) {
  return (
    <EmailCallout
      tone="warning"
      title={`You now have ${count} active strike${count === 1 ? "" : "s"}`}
    >
      Strikes expire after {RULES.strikeMonths} months. At {RULES.strikesForTicket} active strikes,
      our operations team will reach out to talk with you.
    </EmailCallout>
  );
}

/**
 * The emails automated spot checks send (see lib/spot-check/decide.ts for when). Wording
 * matches the Spot Check Email Drafts reviewed with operations.
 */
export default function SpotCheckEmail(props: SpotCheckEmailProps) {
  const { type, tutorFirstName: tutor, studentFirstName: student, sessionDay, sessionTime } = props;
  const badge = BADGES[type];
  const when = `${sessionDay} at ${sessionTime}`;
  const strikes = props.activeStrikes ?? 1;

  let heading: string;
  let body: React.ReactNode;
  switch (type) {
    case "did_not_happen":
      heading = "Your session didn't appear to happen";
      body = (
        <>
          <EmailText>
            Hi {tutor} and {student},
          </EmailText>
          <EmailText>
            Your tutoring session on <strong>{when}</strong> didn&apos;t appear to happen. Our Zoom
            records show you weren&apos;t in the meeting together.
          </EmailText>
          <EmailText>
            Please reply to this email and let us know what happened. If the session needs to be
            cancelled or rescheduled, please do that in the portal before the session time going
            forward.
          </EmailText>
        </>
      );
      break;
    case "too_short":
      heading = "Your session was too short to count";
      body = (
        <>
          <EmailText>
            Hi {tutor} and {student},
          </EmailText>
          <EmailText>
            Your tutoring session on <strong>{when}</strong> lasted about{" "}
            {props.minutesTogether ?? 0} minutes in Zoom. This session needed at least{" "}
            {props.minutesNeeded ?? RULES.heldMinutes} minutes to count, so no volunteer hour will
            be given for this one.
          </EmailText>
          <EmailText>
            If something cut the session short (a tech issue, an emergency), reply to this email and
            let us know.
          </EmailText>
          <EmailText>{MISTAKE}</EmailText>
        </>
      );
      break;
    case "revoke_marked_complete":
      heading = "The volunteer hour for this session was removed";
      body = (
        <>
          <EmailText>Hi {tutor},</EmailText>
          <EmailText>
            You marked your session with {student} on <strong>{sessionDay}</strong> as Complete, but
            our Zoom records show {student} never joined. Because of that, the volunteer hour for
            this session has been removed.
          </EmailText>
          <EmailCallout title="This may have been a mix-up">
            We can see you waited in the meeting. If {student} didn&apos;t show up, reply to this
            email and we&apos;ll switch it to &quot;Student Did Not Attend&quot;. That status still
            earns you the hour.
          </EmailCallout>
          <EmailText>{MISTAKE}</EmailText>
        </>
      );
      break;
    case "revoke_no_wait":
      heading = "The volunteer hour for this session was removed";
      body = (
        <>
          <EmailText>Hi {tutor},</EmailText>
          <EmailText>
            You submitted an exit form for your session with {student} on{" "}
            <strong>{sessionDay}</strong> that gives a volunteer hour, but our Zoom records show no
            session took place and you were in the meeting for less than {RULES.waitMinutes}{" "}
            minutes. The hour has been removed.
          </EmailText>
          <EmailText>
            If your student doesn&apos;t show up, please wait at least {RULES.waitMinutes} minutes
            in the Zoom meeting before marking &quot;Student Did Not Attend&quot;. That&apos;s what
            keeps the hour.
          </EmailText>
          <EmailText>{MISTAKE}</EmailText>
        </>
      );
      break;
    case "tutor_no_show":
      heading = "You missed a tutoring session";
      body = (
        <>
          <EmailText>Hi {tutor},</EmailText>
          <EmailText>
            {student} waited in the Zoom meeting for your session on <strong>{when}</strong>, but
            you didn&apos;t join. This counts as a tutor no-show and adds 1 strike to your account.
            No volunteer hour is given for this session.
          </EmailText>
          <StrikeNote count={strikes} />
          <EmailText>
            If you can&apos;t make a session, please cancel it in the portal ahead of time so your
            student isn&apos;t left waiting.
          </EmailText>
          <EmailText>{MISTAKE}</EmailText>
        </>
      );
      break;
    case "late_cancel_warning":
      heading = "A session was cancelled after it started";
      body = (
        <>
          <EmailText>Hi {tutor},</EmailText>
          <EmailText>
            Your session with {student} on <strong>{when}</strong> was marked cancelled after it was
            supposed to start.
          </EmailText>
          <EmailText>
            Cancelling late wastes a Zoom slot that could go to another session. This is a warning
            only: no strike has been added. A second late cancellation within{" "}
            {RULES.counterWindowDays} days will add a strike to your account.
          </EmailText>
          <EmailText>
            Going forward, please cancel sessions in the portal before they start.
          </EmailText>
          <EmailText>{MISTAKE}</EmailText>
        </>
      );
      break;
    case "late_cancel_strike":
      heading = "A second late cancellation added a strike";
      body = (
        <>
          <EmailText>Hi {tutor},</EmailText>
          <EmailText>
            Two of your recent sessions were marked cancelled after they were supposed to start:
          </EmailText>
          <EmailText>
            {props.earlierLateCancel ? (
              <>
                • {props.earlierLateCancel}
                <br />
              </>
            ) : null}
            • {sessionDay} with {student}
          </EmailText>
          <EmailText>
            Cancelling late wastes a Zoom slot that could go to another session. This adds 1 strike
            to your account.
          </EmailText>
          <StrikeNote count={strikes} />
          <EmailText>
            Going forward, please cancel sessions in the portal before they start.
          </EmailText>
          <EmailText>{MISTAKE}</EmailText>
        </>
      );
      break;
    case "emergency":
      heading = "We hope everything is okay";
      body = (
        <>
          <EmailText>Hi {tutor},</EmailText>
          <EmailText>
            We saw that your session with {student} on <strong>{when}</strong> was cancelled because
            of a last-minute emergency. We hope everything is okay.
          </EmailText>
          <EmailText>
            There&apos;s nothing you need to do, and no strike has been added. When you can, please
            let your student know and cancel in the portal as early as possible so they aren&apos;t
            left waiting.
          </EmailText>
          <EmailText>
            If emergencies keep coming up, our operations team may reach out to see if your schedule
            needs adjusting.
          </EmailText>
        </>
      );
      break;
  }

  return (
    <EmailLayout
      preview={`${heading}: ${sessionDay}`}
      isPreview={props.isPreview}
      logoUrl={props.logoUrl}
      footerTagline="Connect Me Online Tutoring · Connecting Students with Success"
    >
      <EmailBadge tone={badge.tone}>{badge.label}</EmailBadge>
      <EmailHeading>{heading}</EmailHeading>
      {body}
      <EmailSignature closing="Thank you," name="Connect Me Operations" />
    </EmailLayout>
  );
}
