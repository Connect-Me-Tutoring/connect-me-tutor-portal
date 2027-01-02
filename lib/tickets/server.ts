import "server-only";
import React from "react";
import type { User } from "@supabase/supabase-js";
import type { Profile, Session } from "@/types";
import { createAdminClient } from "@/lib/supabase/server";
import { Table } from "@/lib/supabase/tables";
import { sendMail } from "@/lib/email/mailer";
import { withRetry } from "@/lib/utils";
import { logError, logEvent } from "@/lib/posthog";
import { MAX_CONCERN_LENGTH } from "@/constants/sessionExitForm";
import NewTicketNotificationEmail from "@/components/emails/tickets/new-ticket-notification";
import {
  TICKET_CATEGORY_LABELS,
  TICKET_URGENCY_LABELS,
  type TicketFormValues,
} from "@/constants/tickets";

const UNIQUE_VIOLATION = "23505";

/**
 * Emails the submitter a receipt with the tech team and DEV_EMAIL cc'd. Never throws: the
 * ticket is already saved, so a failed email is only logged.
 */
export async function sendTicketEmail(
  ticketId: string,
  values: TicketFormValues,
  profile: Profile,
  contactEmail: string,
  /** Subject line and inbox preview, when the ticket's own subject holds names that shouldn't show there. */
  emailSubject: string = values.subject,
): Promise<void> {
  // Until TECH_EMAIL is set, tickets keep going to operations so none are missed.
  const teamEmail = process.env.TECH_EMAIL || process.env.OPERATIONS_EMAIL!;
  const to = contactEmail || teamEmail;
  // DEV_EMAIL is optional. Skip it when unset, and never cc the address the email is sent to.
  const cc = [...new Set([teamEmail, process.env.DEV_EMAIL])].filter(
    (email): email is string => Boolean(email) && email !== to,
  );

  try {
    await withRetry(
      async () => {
        const result = await sendMail({
          from: "Connect Me Portal <notifications@connectmego.app>",
          // The submitter gets a receipt with the team cc'd.
          // Without a contact email, it goes to the tech team instead.
          to,
          cc: cc.length > 0 ? cc : undefined,
          subject: `[Ticket][${values.urgency.toUpperCase()}] ${emailSubject}`,
          react: React.createElement(NewTicketNotificationEmail, {
            ticketId,
            submitterName: `${profile.firstName} ${profile.lastName}`.trim(),
            submitterRole: profile.role,
            contactEmail,
            category: TICKET_CATEGORY_LABELS[values.category],
            urgency: TICKET_URGENCY_LABELS[values.urgency].label,
            subject: values.subject,
            description: values.description,
            pageUrl: values.pageUrl,
            previewSubject: emailSubject,
          }),
        });
        if (result.error) throw result.error;
        return result;
      },
      {
        onRetry: async (error, attempt) => {
          console.error(`Ticket email attempt ${attempt + 1} failed:`, error);
          await logError(error, { ticket_id: ticketId, attempt }, "ticket_error");
        },
      },
    );
  } catch (emailError) {
    console.error("Unable to send ticket notification email", emailError);
    await logError(emailError, { ticket_id: ticketId }, "ticket_error");
  }
}

const fullName = (person: { firstName: string; lastName: string } | null | undefined) =>
  person ? `${person.firstName} ${person.lastName}`.trim() : "Unknown";

/**
 * Opens the support ticket for a technical question/concern on a saved Session Exit Form.
 * Callers must have checked access to the session: this writes with the service role.
 *
 * Each session has at most one ticket. Sending the same concern again does nothing; a reworded
 * one (undo, then resubmit) updates and reopens the ticket and emails the team again.
 * Throws if the ticket can't be saved.
 */
export async function openSessionConcernTicket(
  session: Session,
  concern: string,
  { user, profile }: { user: User; profile: Profile },
): Promise<void> {
  const contactEmail = profile.email || user.email || "";
  const values: TicketFormValues = {
    category: "technical",
    urgency: "medium",
    subject:
      `Session Exit Form concern: ${fullName(session.tutor)} / ${fullName(session.student)}`.slice(
        0,
        200,
      ),
    // The form enforces this limit; the full text is on the session either way.
    description: concern.slice(0, MAX_CONCERN_LENGTH),
  };

  const details = {
    user_id: user.id,
    profile_id: profile.id,
    subject: values.subject,
    description: values.description,
    contact_email: contactEmail || null,
  };

  const supabase = await createAdminClient();
  const { data: created, error } = await supabase
    .from(Table.Tickets)
    .insert({
      ...details,
      session_id: session.id,
      category: values.category,
      urgency: values.urgency,
    })
    .select("id")
    .single();

  let ticketId = created?.id;
  if (error) {
    if (error.code !== UNIQUE_VIOLATION) throw error;
    // Compared here, not in the query: filters go in the request URL, which is logged and
    // limited in length.
    const { data: existing, error: readError } = await supabase
      .from(Table.Tickets)
      .select("id, description")
      .eq("session_id", session.id)
      .single();
    if (readError) throw readError;
    if (existing.description === values.description) return;
    // Someone else may have resubmitted the form, so the submitter is replaced too.
    const { error: updateError } = await supabase
      .from(Table.Tickets)
      .update({ ...details, status: "open" })
      .eq("id", existing.id);
    if (updateError) throw updateError;
    ticketId = existing.id;
  }
  if (!ticketId) throw new Error("Ticket insert returned no row");

  await logEvent("ticket_submitted", {
    ticket_id: ticketId,
    session_id: session.id,
    category: values.category,
    urgency: values.urgency,
    role: profile.role,
  });
  await sendTicketEmail(
    ticketId,
    values,
    profile,
    contactEmail,
    "Session Exit Form concern", // Names stay in the body, out of inbox lists.
  );
}
