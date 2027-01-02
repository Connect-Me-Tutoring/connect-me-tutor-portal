/**
 * Why a session was cancelled. The cancel form saves the reason as text in
 * Sessions.session_exit_form using its option labels (components/tutor/components/
 * CancellationForm.tsx), so cancellations from before spot checks existed can be read too.
 *
 * - student_notice: "Student cancelled with prior notice"
 * - tutor_notice: "I am cancelling with prior notice"
 * - emergency: "Last Minute Emergency"
 * - other: "Other Reason: ..."
 * - no_show: the student didn't show up without notice (never the tutor's fault)
 * - student_portal: the student cancelled from their own dashboard (free text)
 */
export type CancelReason =
  "student_notice" | "tutor_notice" | "emergency" | "other" | "no_show" | "student_portal";

export function parseCancelReason(text: string | null | undefined): CancelReason {
  const value = (text ?? "").trim().toLowerCase();
  if (value === "student cancelled with prior notice") return "student_notice";
  if (value === "i am cancelling with prior notice") return "tutor_notice";
  if (value === "last minute emergency") return "emergency";
  if (value.startsWith("other reason:")) return "other";
  if (
    value === "student did not attend" ||
    value === "student did not attend without prior notice"
  ) {
    return "no_show";
  }
  // Tutors always pick one of the options above; anything else was typed by a student
  // cancelling from their own dashboard.
  return "student_portal";
}

/**
 * The reason as shown in the email to the student's family. The prior-notice options are
 * written from the tutor's side ("I am cancelling..."), which reads as the student
 * cancelling in an email addressed to them, so both get the same neutral wording.
 */
export function cancelReasonForFamilyEmail(text: string | null | undefined): string | undefined {
  const reason = parseCancelReason(text);
  if (reason === "tutor_notice" || reason === "student_notice") {
    return "Session was cancelled with prior notice";
  }
  return text || undefined;
}
