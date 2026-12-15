// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IntlWrapper } from "@/lib/test-utils/intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Profile, Session } from "@/types";
import { AlertDialog, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import CancellationForm from "./CancellationForm";

const session = {
  id: "session-1",
  date: "2100-01-01T12:00:00Z",
  status: "Active",
  student: { firstName: "Test", lastName: "Student" } as Profile,
} as Session;

function renderForm(
  handleStatusChange: (s: Session) => Promise<boolean>,
  onClose = vi.fn(),
  formSession: Session = session,
) {
  render(
    <AlertDialog>
      <AlertDialogTrigger>Open</AlertDialogTrigger>
      <CancellationForm
        session={formSession}
        handleStatusChange={handleStatusChange}
        onClose={onClose}
      />
    </AlertDialog>,

    { wrapper: IntlWrapper },
  );
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  return onClose;
}

afterEach(cleanup);

describe("CancellationForm", () => {
  it("moves focus to Back when the dialog opens, not the hidden close button", async () => {
    renderForm(vi.fn());

    const back = screen.getByRole("button", { name: "Back" });
    await waitFor(() => expect(document.activeElement).toBe(back));
  });

  it("explains why Submit is disabled until a reason is given", () => {
    renderForm(vi.fn());

    expect(screen.getByText("Choose a reason to submit.")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Other" }));
    expect(screen.getByText("Describe the reason to submit.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Other cancellation reason"), {
      target: { value: "Trip" },
    });
    expect(screen.queryByText(/to submit\.$/)).toBeNull();
    expect(screen.getByText(/you can undo the cancellation/)).toBeTruthy();
  });

  it("only promises a straight undo for upcoming sessions", () => {
    renderForm(vi.fn(), vi.fn(), { ...session, date: "2000-01-01T12:00:00Z" } as Session);

    expect(screen.queryByText(/you can undo the cancellation/)).toBeNull();
    expect(screen.getByText(/submit a Session Exit Form for it/)).toBeTruthy();

    const noShow = screen
      .getAllByRole("radio")
      .find((radio) => /did not attend/i.test(radio.getAttribute("value") ?? ""));
    expect(noShow).toBeTruthy();
    fireEvent.click(noShow!);
    expect(screen.getByText(/marks the session as a no-show/)).toBeTruthy();
  });

  it("keeps the dialog and the chosen reason open when the save fails, then closes on success", async () => {
    let resolveSave: (ok: boolean) => void = () => {};
    const handleStatusChange = vi.fn(
      () => new Promise<boolean>((resolve) => (resolveSave = resolve)),
    );
    const onClose = renderForm(handleStatusChange);

    fireEvent.click(screen.getByRole("radio", { name: "Last Minute Emergency" }));
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));

    // Pending: the button can't be pressed again.
    const pending = await screen.findByRole("button", { name: "Submitting..." });
    expect((pending as HTMLButtonElement).disabled).toBe(true);
    expect(handleStatusChange).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        status: "Cancelled",
        session_exit_form: "Last Minute Emergency",
      }),
    );

    resolveSave(false);
    const retry = await screen.findByRole("button", { name: "Submit" });
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(
      (screen.getByRole("radio", { name: "Last Minute Emergency" }) as HTMLButtonElement)
        .ariaChecked,
    ).toBe("true");
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(retry);
    resolveSave(true);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(onClose).toHaveBeenCalledOnce();
  });
});
