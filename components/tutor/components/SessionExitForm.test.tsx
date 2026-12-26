// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Profile, Session } from "@/types";
import { DashboardContextProvider } from "@/lib/contexts/dashboardContext";
import { SessionExitFormTrigger } from "./SessionExitForm";

vi.mock("@/lib/actions/tutor/actions", () => ({ submitSessionExitForm: vi.fn() }));

const originalTimeZone = process.env.TZ;

function renderLabel(date: string, runtimeTimeZone: string) {
  process.env.TZ = runtimeTimeZone;
  const session = { id: "session-1", date, status: "Active" } as Session;
  render(
    <DashboardContextProvider
      initialProfile={{ id: "tutor-1" } as Profile}
      params={{
        initialCurrentSessions: [],
        initialPastSessions: [],
        initialActiveSessions: [],
        initialMeetings: [],
      }}
    >
      <SessionExitFormTrigger currSession={session} />
    </DashboardContextProvider>,
  );
  return screen.getByRole("button").textContent;
}

describe("SessionExitFormTrigger deadline label", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    process.env.TZ = originalTimeZone;
  });

  // The server renders in UTC and browsers in their own zone; both must produce the same text.
  it.each(["UTC", "America/Los_Angeles", "Asia/Tokyo"])(
    "uses the Eastern deadline date when the runtime is in %s",
    (runtimeTimeZone) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-14T15:00:00Z")); // Monday 10am ET

      // Tuesday 10pm ET, so the deadline is Thursday 12/17 in Eastern (already 12/18 in UTC).
      expect(renderLabel("2026-12-16T03:00:00Z", runtimeTimeZone)).toBe("SEF Due 12/17");
    },
  );

  it.each(["UTC", "America/New_York"])(
    "keeps a 48-hour deadline across daylight saving when the runtime is in %s",
    (runtimeTimeZone) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-03-02T15:00:00Z"));

      // Friday 11:30pm EST; 48 hours later is Monday 12:30am EDT, after clocks spring forward.
      expect(renderLabel("2026-03-07T04:30:00Z", runtimeTimeZone)).toBe("SEF Due 03/09");
    },
  );
});
