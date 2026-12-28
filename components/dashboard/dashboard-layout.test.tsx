// @vitest-environment jsdom
import { Suspense } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ logoutUser: vi.fn(async () => undefined) }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/dashboard",
}));
vi.mock("@/lib/actions/user/client.actions", () => ({ logoutUser: mocks.logoutUser }));
vi.mock("@/lib/actions/profile/server.actions", () => ({
  getUserProfiles: vi.fn(),
  switchProfile: vi.fn(),
}));
vi.mock("@/lib/contexts/profileContext", () => ({ useProfile: vi.fn() }));
vi.mock("react-hot-toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
  Toaster: () => null,
}));
vi.mock("@/components/dashboard/ReportIssueDialog", () => ({ default: () => null }));

import DashboardLayout from "./dashboard-layout";
import { TUTOR_ORIENTATION_REQUIRED_FROM } from "@/lib/orientation/navigation";
import type { Profile } from "@/types";

async function openMobileMenu(profile: Partial<Profile>) {
  const profiles = Promise.resolve([]);
  await act(async () => {
    render(
      <Suspense fallback={null}>
        <DashboardLayout
          orientationEnabled
          profile={
            { id: "p1", userId: "u1", firstName: "Sam", lastName: "Lee", ...profile } as Profile
          }
          userProfilesPromise={profiles}
        >
          <p>content</p>
        </DashboardLayout>
      </Suspense>,
    );
  });
  fireEvent.click(document.querySelector("header button")!);
}

describe("mobile navigation", () => {
  beforeEach(() => mocks.logoutUser.mockClear());
  afterEach(cleanup);

  it("lets students log out and hides the tutor manual", async () => {
    await openMobileMenu({ role: "Student" });
    expect(screen.queryByText("Tutor Portal Manual")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Logout" }));
    await waitFor(() => expect(mocks.logoutUser).toHaveBeenCalledOnce());
  });

  it("shows tutors the manual once they have portal access", async () => {
    await openMobileMenu({ role: "Tutor", orientationCompletedAt: "2026-12-10T00:00:00.000Z" });
    expect(screen.getByRole("link", { name: "Tutor Portal Manual" }).getAttribute("href")).toBe(
      "/dashboard/manual",
    );
  });

  it("hides the manual, but not logout, until a new tutor finishes orientation", async () => {
    await openMobileMenu({ role: "Tutor", createdAt: TUTOR_ORIENTATION_REQUIRED_FROM });
    expect(screen.queryByText("Tutor Portal Manual")).toBeNull();
    expect(screen.getByRole("button", { name: "Logout" })).toBeTruthy();
  });
});
