// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SpotCheckItem } from "@/lib/actions/spot-check/server.actions";

const item = (over: Partial<SpotCheckItem>): SpotCheckItem => ({
  id: "i1",
  createdAt: "2026-12-03T12:00:00.000Z",
  sessionId: "s1",
  sessionDate: "2026-12-01T21:00:00.000Z",
  tutorName: "Sam Lee",
  studentName: "Jamie Park",
  checkpoint: "zoom",
  outcome: "revoke_no_wait",
  reason: "The exit form claims the hour, but the tutor waited only 6 minutes.",
  details: { togetherMinutes: 0, tutorMinutes: 6, studentMinutes: 0 },
  emailType: "revoke_no_wait",
  emailSubject: "Hour Removed: No Session Detected - 12/01/26 - Tuesday",
  emailTo: ["sam@connectme.org"],
  emailCc: ["operations@connectmego.org"],
  emailSentAt: "2026-12-03T12:00:05.000Z",
  emailError: null,
  hourRevoked: true,
  hourRestoredAt: null,
  strikeGiven: false,
  strikeRemovedAt: null,
  locked: false,
  reviewStatus: "open",
  dryRun: false,
  ticketId: null,
  ...over,
});

const items = [
  item({}),
  item({
    id: "i2",
    sessionDate: "2026-12-02T23:00:00.000Z",
    tutorName: "Dana Cruz",
    outcome: "tutor_no_show",
    hourRevoked: false,
    strikeGiven: true,
    emailType: "tutor_no_show",
  }),
];

const restore = vi.fn(async () => ({}));
vi.mock("@/lib/actions/spot-check/server.actions", () => ({
  getSpotCheckItems: vi.fn(async () => items),
  getSpotCheckTally: vi.fn(async () => ({
    tutors: [
      {
        tutorId: "t1",
        name: "Dana Cruz",
        activeStrikes: 3,
        tutorNoShows: 2,
        lateCancelStrikes: 1,
        lateCancelCounter: 0,
        emergencyCounter: 0,
        hoursRemoved: 0,
      },
      {
        tutorId: "t2",
        name: "Sam Lee",
        activeStrikes: 1,
        tutorNoShows: 0,
        lateCancelStrikes: 1,
        lateCancelCounter: 1,
        emergencyCounter: 0,
        hoursRemoved: 1,
      },
    ],
    students: [
      {
        studentId: "s1",
        name: "Jamie Park",
        noShows: 2,
        lateCancels: 0,
        tooShort: 1,
        didNotHappen: 0,
      },
    ],
  })),
  restoreSpotCheckHour: (...a: unknown[]) => restore(...(a as [])),
  removeSpotCheckStrike: vi.fn(async () => ({})),
  updateSpotCheckReviewStatus: vi.fn(),
  getSpotCheckCcSettings: vi.fn(async () => []),
  updateSpotCheckCcSettings: vi.fn(),
  sendSpotCheckPreviewEmails: vi.fn(),
}));

window.matchMedia =
  window.matchMedia ||
  ((q: string) =>
    ({
      matches: false,
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList);

const { default: SpotCheckTab } = await import("./SpotCheckTab");

afterEach(cleanup);

describe("SpotCheckTab", () => {
  it("lists each email with its day and date in Eastern time", async () => {
    render(<SpotCheckTab />);
    expect(await screen.findByText("Sam Lee")).toBeTruthy();
    const samRow = screen.getByText("Sam Lee").closest("tr")!;
    // Day column on wide screens, plus a "Tue" prefix in the Date cell on narrow ones.
    expect(within(samRow).getAllByText("Tue")).toHaveLength(2);
    expect(within(samRow).getByText("12/01")).toBeTruthy();
    expect(within(samRow).getByText("Hour removed: no session")).toBeTruthy();
    expect(screen.getByText("Tutor no-show (strike)")).toBeTruthy();
  });

  it("opens a row to show why, the email, and the matching undo button", async () => {
    render(<SpotCheckTab />);
    fireEvent.click(await screen.findByText("Sam Lee"));
    expect(screen.getByText(/waited only 6 minutes/)).toBeTruthy();
    expect(screen.getByText("Hour Removed: No Session Detected - 12/01/26 - Tuesday")).toBeTruthy();
    expect(screen.queryByText("Remove strike")).toBeNull();
    fireEvent.click(screen.getByText("Restore hour"));
    await waitFor(() => expect(restore).toHaveBeenCalledWith("i1"));
  });

  it("shows Remove strike for a strike", async () => {
    render(<SpotCheckTab />);
    fireEvent.click(await screen.findByText("Dana Cruz"));
    expect(screen.getByText("Remove strike")).toBeTruthy();
    expect(screen.queryByText("Restore hour")).toBeNull();
  });

  it("opens the strike tally with tutors and students, flagging 3+ strikes", async () => {
    render(<SpotCheckTab />);
    fireEvent.click(await screen.findByText("Strike tally"));
    await screen.findByText("Tutors");
    const flagged = document.querySelectorAll('td[class~="bg-destructive/10"]');
    expect(flagged.length).toBe(1);
    expect(flagged[0].textContent).toBe("3");
    expect(flagged[0].closest("tr")!.textContent).toContain("Dana Cruz");
    expect(screen.getByText("Students")).toBeTruthy();
    expect(screen.getAllByText("Jamie Park").length).toBeGreaterThan(0);
  });
});
