// @vitest-environment jsdom
import { HOUR_REMOVED_UNDO_ERROR } from "@/constants/sessionExitForm";
import React, { useEffect } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Profile, Session } from "@/types";
import { cancelSession } from "@/lib/actions/session/server.actions";
import { undoCancelSession } from "@/lib/actions/tutor/actions";
import { DashboardContextProvider, useDashboardContext } from "@/lib/contexts/dashboardContext";
import { SessionExitFormTrigger } from "../components/SessionExitForm";
import TutorDashboard from "./TutorDashboard";

const { submitSessionExitForm, sendFeedback, toastSuccess, toastError, undoSessionExitForm } =
  vi.hoisted(() => ({
    submitSessionExitForm: vi.fn(),
    undoSessionExitForm: vi.fn(),
    sendFeedback: vi.fn(),
    toastSuccess: vi.fn(),
    toastError: vi.fn(),
  }));
vi.mock("@/lib/actions/session/server.actions", () => ({
  updateSession: vi.fn(),
  rescheduleSession: vi.fn(),
  cancelSession: vi.fn(),
}));
// The real submit flow (lib/session-exit-form) runs; only the server action is mocked.
vi.mock("@/lib/actions/tutor/actions", () => ({
  undoCancelSession: vi.fn(),
  undoSessionExitForm,
  submitSessionExitForm,
}));
vi.mock("@/lib/actions/enrollment/server.actions", () => ({
  getTutorEnrollmentsMissingSEF: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/actions/session/client.actions", () => ({
  sendStudentSEFFeedbackEmail: sendFeedback,
  getSessionTimePassed: vi.fn().mockResolvedValue(0),
}));
vi.mock("@/lib/actions/email/server.actions", () => ({
  sendSessionRescheduleEmail: vi.fn(),
  updateScheduledEmailBeforeSessions: vi.fn(),
}));
vi.mock("react-hot-toast", () => ({
  default: Object.assign(vi.fn(), { success: toastSuccess, error: toastError }),
}));
vi.mock("../components/EditSessionForm", () => ({ default: () => null }));
// Represent the two This Week placements while keeping the actual Active Sessions table.
vi.mock("../components/CurrentSessionsTable", () => ({
  default: function CurrentSessionsTable() {
    const tc = useDashboardContext();
    return tc.currentSessions.map((s) => (
      <React.Fragment key={s.id}>
        <SessionExitFormTrigger currSession={s} />
        <SessionExitFormTrigger currSession={s} />
      </React.Fragment>
    ));
  },
}));
vi.mock("../components/CompletedSessionsTable", () => ({
  default: function CompletedSessionsTable({ handleUndoSessionExitForm, handleUndoCancel }: any) {
    const tc = useDashboardContext();
    return (
      <div data-testid="past-sessions">
        {tc.pastSessions.map((s) => (
          <div key={s.id}>
            {s.status}: {s.session_exit_form}
            {s.status === "Cancelled" ? (
              <button onClick={() => handleUndoCancel(s.id)}>Undo cancellation</button>
            ) : (
              <button onClick={() => handleUndoSessionExitForm(s.id)}>Undo SEF</button>
            )}
          </div>
        ))}
      </div>
    );
  },
}));
// A native select avoids testing Radix's pointer/geometry implementation in jsdom.
vi.mock("@/components/ui/select", () => ({
  Select: ({ children, onValueChange, ...props }: any) => (
    <select
      aria-label={props.name === "subject" ? "Subject" : "Issue Category"}
      onChange={(e) => onValueChange(e.target.value)}
      {...props}
    >
      <option value="">Select...</option>
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: any) => <>{children}</>,
  SelectItem: ({ children, value }: any) => <option value={value}>{children}</option>,
}));

const originalSession: Session = {
  id: "session-1",
  enrollmentId: null,
  createdAt: "2020-01-01T00:00:00Z",
  date: "2020-01-01T12:00:00Z",
  duration: 60,
  status: "Unconfirmed",
  session_exit_form: "",
  summary: "",
  tutor: null,
  student: null,
  isQuestionOrConcern: false,
  isFirstSession: false,
  isStandalone: false,
};
let context: ReturnType<typeof useDashboardContext>;
function ObserveContext() {
  const tc = useDashboardContext();
  useEffect(() => {
    context = tc;
  }, [tc]);
  return null;
}
// Mirrors the dashboard page: only Active sessions are active; everything else is past
function setup(session = { ...originalSession }, thisWeek = true) {
  const isActive = session.status === "Active";
  render(
    <DashboardContextProvider
      initialProfile={{ id: "tutor-1" } as Profile}
      params={{
        initialCurrentSessions: thisWeek ? [session] : [],
        initialActiveSessions: isActive ? [session] : [],
        initialPastSessions: isActive ? [] : [session],
        initialMeetings: [],
      }}
    >
      <ObserveContext />
      <TutorDashboard />
    </DashboardContextProvider>,
  );
  return session;
}
/** What the server action returns once the conditional write has completed the session. */
const savedResult = ({ sessionId, notes, subject, isQuestionOrConcern, isFirstSession }: any) => ({
  ok: true,
  session: {
    ...originalSession,
    id: sessionId,
    status: "Complete",
    session_exit_form: notes,
    subject,
    isQuestionOrConcern,
    isFirstSession,
  },
});
function openAndFill() {
  fireEvent.click(screen.getAllByRole("button", { name: "Submit overdue SEF" })[0]);
  fillForm();
}
function fillForm() {
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "We covered fractions." } });
  fireEvent.change(screen.getByRole("combobox", { name: "Subject" }), {
    target: { value: "Math" },
  });
  fireEvent.click(screen.getByRole("checkbox", { name: /My student knows/ }));
}
beforeEach(() => {
  vi.clearAllMocks();
  sendFeedback.mockResolvedValue(undefined);
  submitSessionExitForm.mockImplementation(async (input: any) => savedResult(input));
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Advance cancellation", () => {
  it.each([
    { layout: "desktop", menuIndex: 0, thisWeek: true },
    { layout: "mobile", menuIndex: 1, thisWeek: false },
  ])("saves and displays a cancellation from the $layout menu", async ({ menuIndex, thisWeek }) => {
    const session = setup(
      {
        ...originalSession,
        date: "2100-01-01T12:00:00Z",
        status: "Active",
        student: { firstName: "Test", lastName: "Student" } as Profile,
      },
      thisWeek,
    );
    const cancelled = {
      ...session,
      status: "Cancelled" as const,
      session_exit_form: "Other Reason: Family trip",
    };
    vi.mocked(cancelSession).mockResolvedValueOnce(cancelled);

    fireEvent.keyDown(screen.getAllByRole("button", { name: "Session actions" })[menuIndex], {
      key: "Enter",
    });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Cancel" }));
    const confirm = await screen.findByRole("button", { name: "Submit" });
    expect(screen.getByText(/your session with Test Student/)).toBeTruthy();
    // The session hasn't happened yet, so it can't be recorded as a no-show.
    expect(screen.queryByRole("radio", { name: "Student Did Not Attend" })).toBeNull();
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "Other" }));
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Other cancellation reason"), {
      target: { value: "  Family trip " },
    });
    expect((confirm as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(confirm);

    await waitFor(() => expect(context.pastSessions).toEqual([cancelled]));
    expect(cancelSession).toHaveBeenCalledExactlyOnceWith(cancelled, "tutor");
    expect(context.currentSessions).toEqual(thisWeek ? [cancelled] : []);
    expect(context.sessions).toEqual([]);
    expect(context.filteredSessions).toEqual([]);
    expect(context.filteredPastSessions).toEqual([cancelled]);
    expect(screen.getByTestId("past-sessions").textContent).toContain("Cancelled");

    vi.mocked(undoCancelSession).mockResolvedValueOnce({ id: session.id });
    fireEvent.click(screen.getByRole("button", { name: "Undo cancellation" }));

    await waitFor(() => expect(context.sessions).toEqual([session]));
    expect(undoCancelSession).toHaveBeenCalledExactlyOnceWith(session.id, "Active");
    expect(context.pastSessions).toEqual([]);
    expect(context.currentSessions).toEqual(thisWeek ? [session] : []);
  });

  it("opens the exit form instead of restoring a cancellation whose time has passed", async () => {
    setup({ ...originalSession, status: "Cancelled", session_exit_form: "Sick" });

    fireEvent.click(screen.getAllByRole("button", { name: "Undo cancellation" })[0]);

    await waitFor(() => expect(context.isSessionExitFormOpen).toBe(true));
    expect(undoCancelSession).not.toHaveBeenCalled();
    expect(context.sessions).toEqual([]);
    expect(context.pastSessions).toHaveLength(1);
  });
});

describe("SEF submission", () => {
  it("requires a subject even when notes and confirmation are filled", async () => {
    setup();
    openAndFill();
    fireEvent.change(screen.getByRole("combobox", { name: "Subject" }), { target: { value: "" } });
    const submit = screen.getByRole("button", { name: "Submit" }) as HTMLButtonElement;
    // Submit stays clickable so the tutor learns what's missing instead of facing a dead button.
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    expect(await screen.findByText("Please select a subject.")).toBeTruthy();
    expect(screen.queryByText(/Please describe/)).toBeNull();
    expect(screen.queryByText(/Please confirm/)).toBeNull();
    expect(submitSessionExitForm).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("explains every missing field when an empty form is submitted", async () => {
    setup();
    fireEvent.click(screen.getAllByRole("button", { name: "Submit overdue SEF" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(await screen.findByText("Please select a subject.")).toBeTruthy();
    expect(screen.getByText("Please describe what you covered in this session.")).toBeTruthy();
    expect(
      screen.getByText("Please confirm your student knows about your next class."),
    ).toBeTruthy();

    // A concern swaps the next-class confirmation for an issue category.
    fireEvent.click(screen.getByRole("checkbox", { name: "I have a question or a concern" }));
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(await screen.findByText("Please select an issue category.")).toBeTruthy();
    expect(screen.getByText("Please describe your question or concern.")).toBeTruthy();
    expect(screen.queryByText(/Please confirm/)).toBeNull();
    expect(submitSessionExitForm).not.toHaveBeenCalled();
  });

  it("opens one dialog across all four table triggers and submits an overdue session", async () => {
    const source = setup();
    openAndFill();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Session Marked Complete"));
    expect(source.status).toBe("Unconfirmed");
    expect(source.session_exit_form).toBe("");
    expect(context.sessions).toEqual([]);
    expect(context.currentSessions[0].status).toBe("Complete");
    expect(context.currentSessions[0].subject).toBe("Math");
    expect(submitSessionExitForm).toHaveBeenCalledWith(
      expect.objectContaining({ subject: "Math" }),
    );
    expect(screen.getByTestId("past-sessions").textContent).toContain(
      "Complete: We covered fractions.",
    );
    // The Unconfirmed entry is replaced in place, not duplicated
    expect(context.pastSessions).toHaveLength(1);
    expect(context.notes).toBe("");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("returns a completed session to the active list when its SEF is undone", async () => {
    undoSessionExitForm.mockResolvedValue({
      ok: true,
      session: { ...originalSession, status: "Active" },
    });
    setup();
    openAndFill();
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(context.pastSessions).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Undo SEF" }));
    await waitFor(() => expect(context.sessions[0]?.status).toBe("Active"));
    expect(context.pastSessions).toEqual([]);
    expect(context.currentSessions[0].status).toBe("Active");
  });

  it("tells the tutor why when a spot check removed the session's hour", async () => {
    undoSessionExitForm.mockResolvedValue({ ok: false, reason: "hour_revoked" });
    setup();
    openAndFill();
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(context.pastSessions).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Undo SEF" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(HOUR_REMOVED_UNDO_ERROR));
    // Shown as removed, which hides Undo on the past-sessions list.
    expect(context.pastSessions).toHaveLength(1);
    expect(context.pastSessions[0].status).toBe("Hour Revoked");
    expect(context.currentSessions[0].status).toBe("Hour Revoked");
  });

  it("keeps notes and confirmation on save failure, then allows a successful retry", async () => {
    submitSessionExitForm.mockResolvedValueOnce({ ok: false, reason: "error" });
    const source = setup();
    openAndFill();
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await screen.findByRole("alert");
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
      "We covered fractions.",
    );
    expect(
      screen.getByRole("checkbox", { name: /My student knows/ }).getAttribute("aria-checked"),
    ).toBe("true");
    expect((screen.getByRole("combobox", { name: "Subject" }) as HTMLSelectElement).value).toBe(
      "Math",
    );
    expect(source.status).toBe("Unconfirmed");
    expect(context.pastSessions).toEqual([source]);
    expect(context.sessions).toEqual([]);
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(sendFeedback).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledOnce());
    expect(submitSessionExitForm).toHaveBeenCalledTimes(2);
  });

  it("blocks repeated submits and dismissal while a save is pending", async () => {
    let resolveSave!: (result: unknown) => void;
    submitSessionExitForm.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
    );
    setup();
    openAndFill();
    const submit = screen.getByRole("button", { name: "Submit" });
    fireEvent.click(submit);
    fireEvent.click(submit);
    await waitFor(() => expect(submitSessionExitForm).toHaveBeenCalledOnce());
    expect((screen.getByRole("button", { name: "Saving…" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeNull();
    expect(toastSuccess).not.toHaveBeenCalled();
    await act(async () =>
      resolveSave(
        savedResult({
          sessionId: originalSession.id,
          notes: "We covered fractions.",
          isQuestionOrConcern: false,
          isFirstSession: false,
        }),
      ),
    );
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledOnce());
  });

  it("shows server refusals without clearing the form", async () => {
    submitSessionExitForm
      .mockResolvedValueOnce({ ok: false, reason: "not_active" })
      .mockRejectedValueOnce(new Error("network down"));
    setup();
    openAndFill();
    for (let i = 0; i < 2; i++) {
      fireEvent.click(screen.getByRole("button", { name: "Submit" }));
      await screen.findByRole("alert");
      expect(context.notes).toBe("We covered fractions.");
      expect(toastSuccess).not.toHaveBeenCalled();
    }
  });

  it("still saves the SEF when the concern can't be sent, and tells the tutor to contact support", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ success: false, error: "delivery failed" }),
    } as Response);
    setup();
    openAndFill();
    fireEvent.click(screen.getByRole("checkbox", { name: "I have a question or a concern" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Issue Category" }), {
      target: { value: "urgent" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Session Marked Complete"));
    expect(submitSessionExitForm).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ isQuestionOrConcern: true, concernDeliveryFailed: true }),
    );
    expect(toastError).toHaveBeenCalledWith(
      expect.stringContaining("couldn't send your question or concern"),
      expect.anything(),
    );
    expect(toastError.mock.calls[0][0]).toContain("contact Connect Me support");
    expect(context.pastSessions[0].isQuestionOrConcern).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("still reports an undelivered concern when the form was already submitted", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error("sheet down"));
    submitSessionExitForm.mockImplementationOnce(async (input: any) => ({
      ...savedResult(input),
      ok: false,
      reason: "already_submitted",
    }));
    setup();
    openAndFill();
    fireEvent.click(screen.getByRole("checkbox", { name: "I have a question or a concern" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Issue Category" }), {
      target: { value: "urgent" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        expect.stringContaining("couldn't send your question or concern"),
        expect.anything(),
      ),
    );
  });

  it("does not flag a concern that was delivered", async () => {
    setup();
    openAndFill();
    fireEvent.click(screen.getByRole("checkbox", { name: "I have a question or a concern" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Issue Category" }), {
      target: { value: "urgent" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledOnce());
    expect(fetch).toHaveBeenCalledOnce();
    expect(submitSessionExitForm.mock.calls[0][0]).not.toHaveProperty("concernDeliveryFailed");
    expect(toastError).not.toHaveBeenCalled();
  });

  it("asks for a shorter concern instead of cutting it off", async () => {
    setup();
    openAndFill();
    fireEvent.click(screen.getByRole("checkbox", { name: "I have a question or a concern" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Issue Category" }), {
      target: { value: "technical" },
    });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "a".repeat(5001) } });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await screen.findByText(/under 5,000 characters/);
    expect(submitSessionExitForm).not.toHaveBeenCalled();
  });

  it("sends a technical concern with the form instead of to the sheet", async () => {
    submitSessionExitForm.mockImplementationOnce(async (input: any) => ({
      ...savedResult(input),
      concernNotSent: true,
    }));
    setup();
    openAndFill();
    fireEvent.click(screen.getByRole("checkbox", { name: "I have a question or a concern" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Issue Category" }), {
      target: { value: "technical" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledOnce());
    expect(fetch).not.toHaveBeenCalled();
    expect(submitSessionExitForm).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ isQuestionOrConcern: true, category: "technical" }),
    );
    // The server couldn't open the ticket, so the tutor is told.
    expect(toastError).toHaveBeenCalledWith(
      expect.stringContaining("couldn't send your question or concern"),
      expect.anything(),
    );
  });

  it.each(["Complete", "Cancelled", "Student Did Not Attend"] as const)(
    "does not allow a new SEF for %s sessions",
    (status) => {
      setup({ ...originalSession, status });
      expect(
        screen
          .getAllByRole("button")
          .filter((b) =>
            b.textContent?.includes(status === "Complete" ? "SEF Submitted" : "Submit overdue SEF"),
          )
          .every((b) => (b as HTMLButtonElement).disabled),
      ).toBe(true);
    },
  );

  it("submits the SEF for a past cancellation the tutor undid", async () => {
    setup({ ...originalSession, status: "Cancelled", session_exit_form: "Sick" });
    fireEvent.click(screen.getAllByRole("button", { name: "Undo cancellation" })[0]);
    await waitFor(() => expect(context.isSessionExitFormOpen).toBe(true));
    fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Session Marked Complete"));
    expect(submitSessionExitForm).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ sessionId: originalSession.id, subject: "Math" }),
    );
    expect(undoCancelSession).not.toHaveBeenCalled();
    expect(context.pastSessions).toHaveLength(1);
    expect(context.pastSessions[0].status).toBe("Complete");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("explains instead of failing silently when an upcoming cancellation's form is submitted", async () => {
    const session = setup({
      ...originalSession,
      date: "2100-01-01T12:00:00Z",
      status: "Cancelled",
    });
    await act(async () => {
      context.setSelectedSession(session);
      context.setIsSessionExitFormOpen(true);
    });
    fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "opens once your session has started",
    );
    expect(submitSessionExitForm).not.toHaveBeenCalled();
  });

  it("explains instead of failing silently when a completed session's form is submitted", async () => {
    const session = setup({ ...originalSession, status: "Complete" });
    await act(async () => {
      context.setSelectedSession(session);
      context.setIsSessionExitFormOpen(true);
    });
    fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect((await screen.findByRole("alert")).textContent).toContain("no longer active");
    expect(submitSessionExitForm).not.toHaveBeenCalled();
  });

  it("does not allow a future session or whitespace-only notes", async () => {
    setup({ ...originalSession, date: "2100-01-01T12:00:00Z", status: "Active" });
    expect(
      screen
        .getAllByRole("button")
        .filter((b) => b.textContent?.includes("SEF Due"))
        .every((b) => (b as HTMLButtonElement).disabled),
    ).toBe(true);
    cleanup();
    setup();
    openAndFill();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(
      await screen.findByText("Please describe what you covered in this session."),
    ).toBeTruthy();
    expect(submitSessionExitForm).not.toHaveBeenCalled();
  });
});
