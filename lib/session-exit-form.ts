import { submitSessionExitForm } from "@/lib/actions/tutor/actions";
import type { Session } from "@/types";
import { SESSION_SUBJECTS } from "@/constants/sessionExitForm";

export interface SessionExitFormSubmission {
  session: Session;
  notes: string;
  subject: string;
  isQuestionOrConcern: boolean;
  isFirstSession: boolean;
  category?: string;
}

/**
 * What the form gets back. `ok: true` is only returned once the server has confirmed the
 * write (or reports the form was already submitted); everything else carries one message
 * the form shows inline while staying open. `concernNotSent` means the form was saved but
 * its question/concern didn't reach support, so the tutor needs to be told to reach out.
 */
export type SessionExitFormOutcome =
  | { ok: true; session: Session; alreadySubmitted: boolean; concernNotSent?: boolean }
  | { ok: false; error: string };

const GENERIC_SAVE_ERROR =
  "We couldn't save your Session Exit Form. Your notes are still here. Please try again.";

export const CONCERN_NOT_SENT_MESSAGE =
  "Your Session Exit Form was saved, but we couldn't send your question or concern. Please contact Connect Me support directly so we can help.";

/**
 * Shared submit flow for the tutor and student dashboards.
 *
 * A technical question/concern becomes a support ticket, which the server action opens once the
 * session is saved. Any other category goes to the support sheet first, so the session write can
 * record whether it was delivered. A failed concern never blocks the form: the session write still happens and is
 * the only thing that decides success; the outcome then carries `concernNotSent` so the
 * caller can tell the tutor to contact support. Nothing here touches dashboard state;
 * callers update it from the session the server returns.
 */
export async function submitSessionExitFormFlow({
  session,
  notes,
  subject,
  isQuestionOrConcern,
  isFirstSession,
  category,
}: SessionExitFormSubmission): Promise<SessionExitFormOutcome> {
  if (!SESSION_SUBJECTS.some((option) => option === subject)) {
    return { ok: false, error: "Please select a subject." };
  }

  let concernNotSent = false;
  if (isQuestionOrConcern && category !== "technical") {
    try {
      const response = await fetch("/api/session-exit-form/questions-concerns", {
        headers: { "Content-Type": "application/json" },
        method: "POST",
        body: JSON.stringify({
          tutorFirstName: session.tutor?.firstName,
          tutorLastName: session.tutor?.lastName,
          studentFirstName: session.student?.firstName,
          studentLastName: session.student?.lastName,
          formContent: notes,
          tutorEmail: session.tutor?.email,
          studentEmail: session.student?.email,
          category,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) {
        throw new Error(data?.error ?? `HTTP ${response.status}`);
      }
    } catch (error) {
      // The route logs the sheet failure (sef_error); the server action logs it again with
      // the session id once the form is saved. Either way the form itself still gets saved.
      console.error("Failed to record question or concern", error);
      concernNotSent = true;
    }
  }

  let result;
  try {
    result = await submitSessionExitForm({
      sessionId: session.id,
      notes,
      subject,
      isQuestionOrConcern,
      isFirstSession,
      ...(isQuestionOrConcern && category ? { category } : {}),
      ...(concernNotSent ? { concernDeliveryFailed: true } : {}),
    });
  } catch (error) {
    // Network failure or the server action itself blowing up.
    console.error("Failed to submit Session Exit Form", error);
    return { ok: false, error: GENERIC_SAVE_ERROR };
  }

  if (result.ok) {
    return {
      ok: true,
      session: result.session,
      alreadySubmitted: false,
      ...(concernNotSent || result.concernNotSent ? { concernNotSent: true } : {}),
    };
  }

  switch (result.reason) {
    case "already_submitted":
      return {
        ok: true,
        session: result.session,
        alreadySubmitted: true,
        ...(concernNotSent || result.concernNotSent ? { concernNotSent: true } : {}),
      };
    case "not_active":
      return {
        ok: false,
        error: "This session is no longer active, so a Session Exit Form can't be submitted.",
      };
    case "invalid":
      return { ok: false, error: "Please fill in the form before submitting." };
    default:
      return { ok: false, error: GENERIC_SAVE_ERROR };
  }
}
