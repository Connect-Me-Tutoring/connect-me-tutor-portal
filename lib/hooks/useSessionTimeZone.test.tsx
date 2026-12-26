// @vitest-environment jsdom
import React from "react";
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Profile } from "@/types";
import { ProfileContextProvider } from "@/lib/contexts/profileContext";
import { useSessionTimeZone } from "./useSessionTimeZone";

vi.mock("@/lib/supabase/client", () => ({ supabase: {} }));

const BROWSER_TZ = "Asia/Kolkata";

function renderWithRole(role: Profile["role"] | null) {
  const profile = role ? ({ id: "p1", role } as Profile) : null;
  return renderHook(() => useSessionTimeZone(), {
    wrapper: ({ children }) => (
      <ProfileContextProvider initialProfile={profile}>{children}</ProfileContextProvider>
    ),
  }).result.current;
}

describe("useSessionTimeZone", () => {
  const original = Intl.DateTimeFormat;
  afterEach(() => {
    Intl.DateTimeFormat = original;
  });

  function mockBrowserZone() {
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(
      () =>
        ({ resolvedOptions: () => ({ timeZone: BROWSER_TZ }) }) as unknown as Intl.DateTimeFormat,
    );
  }

  it.each(["Tutor", "Student"] as const)("uses the browser's zone for a %s", (role) => {
    mockBrowserZone();
    expect(renderWithRole(role)).toBe(BROWSER_TZ);
  });

  it("keeps Eastern for admins", () => {
    mockBrowserZone();
    expect(renderWithRole("Admin")).toBe("America/New_York");
  });

  it("keeps Eastern with no profile", () => {
    mockBrowserZone();
    expect(renderWithRole(null)).toBe("America/New_York");
  });
});
