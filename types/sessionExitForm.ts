import type { Session } from "@/types";

export type SessionExitFormCategory = "attendance" | "technical" | "behavior" | "urgent";

export interface SessionExitFormPayload {
  tutorFirstName?: string;
  tutorLastName?: string;
  studentFirstName?: string;
  studentLastName?: string;
  formContent: string;
  tutorEmail?: string;
  studentEmail?: string;
  category?: string;
}

export interface SubmitSessionExitFormInput {
  sessionId: string;
  subject: string;
  notes: string;
  isQuestionOrConcern: boolean;
  isFirstSession: boolean;
  /** The question/concern couldn't be sent to support; logged with the session once saved. */
  concernDeliveryFailed?: boolean;
}

/**
 * Outcome of the server-side SEF write. `already_submitted` means the conditional update
 * matched no row because the session was completed elsewhere (another tab, a double submit);
 * `session` then holds the row as it stands so the dashboard can catch up.
 */
/**
 * Outcome of undoing an SEF. A failure is returned, not thrown, because Next.js hides the
 * message of an error thrown from a server action in production.
 */
export type UndoSessionExitFormResult =
  | { ok: true; session: Session }
  // A spot check removed the session's hour; only operations can give it back.
  | { ok: false; reason: "hour_revoked" };

export type SubmitSessionExitFormResult =
  | { ok: true; session: Session }
  | { ok: false; reason: "already_submitted"; session: Session }
  | { ok: false; reason: "not_active" | "invalid" | "error" };
