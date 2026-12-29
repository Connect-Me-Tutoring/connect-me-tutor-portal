import { beforeEach, describe, expect, it, vi } from "vitest";
import { submitSessionExitForm, undoSessionExitForm } from "@/lib/actions/tutor/actions";

const { requireAccess, update, savedRow, logEvent, openTicket } = vi.hoisted(() => ({
  openTicket: vi.fn(),
  requireAccess: vi.fn(),
  update: vi.fn(),
  logEvent: vi.fn(),
  savedRow: { id: "session-1", status: "Complete", subject: "Math" },
}));
let builder: Record<string, ReturnType<typeof vi.fn>>;
let readStatus: ReturnType<typeof vi.fn>;

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/actions/auth/authz.server", () => ({
  requireSessionAccessById: requireAccess,
  requireAuthenticatedProfile: vi.fn(),
  requireTutorProfileAccess: vi.fn(),
}));
vi.mock("@/lib/email/session-reminders", () => ({ removeSessionReminders: vi.fn() }));
vi.mock("@/lib/tickets/server", () => ({ openSessionConcernTicket: openTicket }));
vi.mock("@/lib/posthog", () => ({ logError: vi.fn(), logEvent }));

const input = {
  sessionId: "session-1",
  notes: "We covered fractions.",
  subject: "Math",
  isQuestionOrConcern: false,
  isFirstSession: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  builder = {
    eq: vi.fn().mockReturnThis(),
    neq: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: savedRow, error: null }),
    single: vi.fn().mockResolvedValue({ data: { ...savedRow, subject: null }, error: null }),
  };
  update.mockReturnValue(builder);
  readStatus = vi.fn().mockResolvedValue({ data: { status: "Hour Revoked" }, error: null });
  const read = { eq: vi.fn().mockReturnThis(), maybeSingle: readStatus };
  requireAccess.mockResolvedValue({
    from: vi.fn().mockReturnValue({ update, select: vi.fn().mockReturnValue(read) }),
  });
});

describe("session subject persistence", () => {
  it.each([undefined, "", "Unsupported subject"])(
    "rejects subject %s before writing",
    async (subject) => {
      await expect(
        submitSessionExitForm({ ...input, subject: subject as string }),
      ).resolves.toEqual({
        ok: false,
        reason: "invalid",
      });
      expect(requireAccess).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
    },
  );

  it("saves the subject with the notes and returns it to the dashboard", async () => {
    await expect(submitSessionExitForm(input)).resolves.toMatchObject({
      ok: true,
      session: { subject: "Math" },
    });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "Complete",
        subject: "Math",
        session_exit_form: input.notes,
      }),
    );
  });

  it("only completes Active, Unconfirmed, or already-past Cancelled sessions", async () => {
    vi.useFakeTimers({ now: new Date("2026-03-04T05:06:07.000Z"), toFake: ["Date"] });
    try {
      await submitSessionExitForm(input);
    } finally {
      vi.useRealTimers();
    }
    expect(builder.or).toHaveBeenCalledExactlyOnceWith(
      'status.in.(Active,Unconfirmed),and(status.eq.Cancelled,date.lte."2026-03-04T05:06:07.000Z")',
    );
  });

  it("reports not_active when a session can't be completed (e.g. an upcoming cancellation)", async () => {
    builder.maybeSingle
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { id: "session-1", status: "Cancelled" }, error: null });
    const select = vi.fn().mockReturnValue(builder);
    requireAccess.mockResolvedValue({ from: vi.fn().mockReturnValue({ update, select }) });
    await expect(submitSessionExitForm(input)).resolves.toEqual({
      ok: false,
      reason: "not_active",
    });
  });

  it("logs an undelivered question or concern against the saved session", async () => {
    await expect(
      submitSessionExitForm({
        ...input,
        isQuestionOrConcern: true,
        concernDeliveryFailed: true,
      }),
    ).resolves.toMatchObject({ ok: true });
    expect(logEvent).toHaveBeenCalledWith("sef_concern_not_delivered", {
      session_id: "session-1",
      is_question_or_concern: true,
    });
  });

  it("does not log a concern problem when there was none", async () => {
    await submitSessionExitForm({ ...input, isQuestionOrConcern: true });
    expect(logEvent).not.toHaveBeenCalled();
  });

  describe("technical concerns", () => {
    const technical = { ...input, isQuestionOrConcern: true, category: "technical" };
    const alreadyComplete = (row: object) => {
      builder.maybeSingle
        .mockResolvedValueOnce({ data: null, error: null })
        .mockResolvedValueOnce({ data: { ...savedRow, ...row }, error: null });
      const select = vi.fn().mockReturnValue(builder);
      requireAccess.mockResolvedValue({ from: vi.fn().mockReturnValue({ update, select }) });
    };

    it("opens a ticket for the saved session", async () => {
      const result = await submitSessionExitForm(technical);
      expect(result).toMatchObject({ ok: true });
      expect(result).not.toHaveProperty("concernNotSent");
      expect(openTicket).toHaveBeenCalledOnce();
      expect(openTicket.mock.calls[0][0]).toMatchObject({ id: "session-1" });
      expect(openTicket.mock.calls[0][1]).toBe(input.notes);
    });

    it("opens no ticket for other categories, plain notes, or a failed save", async () => {
      await submitSessionExitForm({ ...technical, category: "urgent" });
      await submitSessionExitForm({ ...technical, isQuestionOrConcern: false });
      builder.maybeSingle.mockResolvedValueOnce({ data: null, error: new Error("db down") });
      await submitSessionExitForm(technical);
      expect(openTicket).not.toHaveBeenCalled();
    });

    it("keeps the saved form and reports the concern when the ticket fails", async () => {
      openTicket.mockRejectedValueOnce(new Error("db down"));
      await expect(submitSessionExitForm(technical)).resolves.toMatchObject({
        ok: true,
        concernNotSent: true,
      });
    });

    it("makes sure a retried form has its ticket", async () => {
      alreadyComplete({ is_question_or_concern: true, session_exit_form: input.notes });
      const result = await submitSessionExitForm(technical);
      expect(result).toMatchObject({ ok: false, reason: "already_submitted" });
      expect(result).not.toHaveProperty("concernNotSent");
      expect(openTicket).toHaveBeenCalledOnce();
    });

    it("opens no ticket when a different form was already saved, and says so", async () => {
      alreadyComplete({ is_question_or_concern: false, session_exit_form: "Other notes" });
      await expect(submitSessionExitForm(technical)).resolves.toMatchObject({
        reason: "already_submitted",
        concernNotSent: true,
      });
      expect(openTicket).not.toHaveBeenCalled();
    });
  });

  it("clears the subject when undoing a submission", async () => {
    await expect(undoSessionExitForm(input.sessionId)).resolves.toMatchObject({
      ok: true,
      session: { subject: null },
    });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: null,
        session_exit_form: null,
      }),
    );
  });

  it("won't undo a session whose hour a spot check removed", async () => {
    builder.single.mockResolvedValueOnce({ data: null, error: { code: "PGRST116" } });
    await expect(undoSessionExitForm(input.sessionId)).resolves.toEqual({
      ok: false,
      reason: "hour_revoked",
    });
    expect(builder.neq).toHaveBeenCalledWith("status", "Hour Revoked");
  });

  it("fails plainly when no row matched for another reason", async () => {
    builder.single.mockResolvedValueOnce({ data: null, error: { code: "PGRST116" } });
    readStatus.mockResolvedValueOnce({ data: null, error: null }); // deleted mid-request
    await expect(undoSessionExitForm(input.sessionId)).rejects.toMatchObject({ code: "PGRST116" });
  });
});
