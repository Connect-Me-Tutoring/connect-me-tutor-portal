// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Dialog } from "@/components/ui/dialog";
import type { Enrollment } from "@/types";

const { preview, toastError } = vi.hoisted(() => ({ preview: vi.fn(), toastError: vi.fn() }));
vi.mock("@/lib/actions/enrollment/server.actions", () => ({
  previewEnrollmentScheduleChange: preview,
}));
vi.mock("react-hot-toast", () => ({ default: { error: toastError } }));

import EnrollmentFormDialog from "./EnrollmentFormDialog";

const onSubmit = vi.fn();
const change = {
  emailsFamily: true,
  from: "Every Sunday, 10:00 AM - 11:00 AM ET",
  to: "Every Thursday, 3:00 PM - 4:00 PM ET",
  sessions: [{ id: "s1", from: "2100-01-03T15:00:00.000Z", to: "2100-01-07T20:00:00.000Z" }],
};

const form = (mode: "add" | "edit", open = true) => (
  <Dialog open={open}>
    <EnrollmentFormDialog
      mode={mode}
      context="tutor"
      enrollment={{ id: "e1", summary: "", startDate: "", frequency: "weekly" } as Enrollment}
      onInputChange={vi.fn()}
      onFrequencyChange={vi.fn()}
      availabilityList={[]}
      onAvailabilityChange={vi.fn()}
      students={[]}
      selectedStudentId=""
      onStudentSelect={vi.fn()}
      tutors={[]}
      selectedTutorId=""
      onTutorSelect={vi.fn()}
      meetings={[]}
      meetingAvailability={{}}
      isCheckingMeetingAvailability={false}
      onMeetingDropdownOpen={vi.fn()}
      onSubmit={onSubmit}
    />
  </Dialog>
);

const save = (mode: "add" | "edit" = "edit") => {
  const view = render(form(mode));
  fireEvent.click(
    screen.getByRole("button", { name: mode === "add" ? "Add Enrollment" : "Update Enrollment" }),
  );
  return view;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(cleanup);

it("asks before changing the regular time, and saves once confirmed", async () => {
  preview.mockResolvedValue(change);
  save();

  await screen.findByText("Change the time for every session?");
  expect(screen.getByText(change.to)).toBeTruthy();
  expect(onSubmit).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Change every session" }));
  await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
});

it("saves nothing when the tutor goes back", async () => {
  preview.mockResolvedValue(change);
  save();

  fireEvent.click(await screen.findByRole("button", { name: "Go back" }));
  await waitFor(() => expect(screen.queryByText("Change the time for every session?")).toBeNull());
  expect(onSubmit).not.toHaveBeenCalled();
});

it("saves straight away when the regular time is unchanged", async () => {
  preview.mockResolvedValue(null);
  save();
  await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
});

it("saves nothing if the change can't be checked", async () => {
  preview.mockRejectedValue(new Error("offline"));
  save();
  await waitFor(() => expect(toastError).toHaveBeenCalledOnce());
  expect(onSubmit).not.toHaveBeenCalled();
});

it("adds a new enrollment without asking", async () => {
  save("add");
  await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
  expect(preview).not.toHaveBeenCalled();
});

it("drops the change if the dialog is closed while it is being checked", async () => {
  let finish = (_: unknown) => {};
  preview.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  const { rerender } = save();
  await waitFor(() => expect(screen.getByRole("group").hasAttribute("disabled")).toBe(true));

  rerender(form("edit", false));
  finish(change);
  await waitFor(() => expect(screen.queryByRole("group")).toBeNull());
  rerender(form("edit"));

  expect(await screen.findByRole("button", { name: "Update Enrollment" })).toBeTruthy();
  expect(screen.queryByText("Change the time for every session?")).toBeNull();
  expect(onSubmit).not.toHaveBeenCalled();
});
