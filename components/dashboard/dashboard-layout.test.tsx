// @vitest-environment jsdom
import { Suspense } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  logoutUser: vi.fn(async () => undefined),
  switchProfile: vi.fn(async () => undefined),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/dashboard",
}));
vi.mock("@/lib/actions/user/client.actions", () => ({ logoutUser: mocks.logoutUser }));
vi.mock("@/lib/actions/profile/server.actions", () => ({
  getUserProfiles: vi.fn(),
  switchProfile: mocks.switchProfile,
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

async function openMobileMenu(profile: Partial<Profile>, userProfiles: Partial<Profile>[] = []) {
  const profiles = Promise.resolve(userProfiles);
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
    expect(screen.queryByText(/Manual/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Logout" }));
    await waitFor(() => expect(mocks.logoutUser).toHaveBeenCalledOnce());
  });

  it("shows tutors the manual once they have portal access", async () => {
    await openMobileMenu({ role: "Tutor", orientationCompletedAt: "2026-12-10T00:00:00.000Z" });
    for (const link of screen.getAllByRole("link", { name: "Manual" })) {
      expect(link.getAttribute("href")).toBe("/dashboard/manual");
    }
  });

  it("hides the manual, but not logout, until a new tutor finishes orientation", async () => {
    await openMobileMenu({ role: "Tutor", createdAt: TUTOR_ORIENTATION_REQUIRED_FROM });
    expect(screen.queryByText(/Manual/)).toBeNull();
    expect(screen.getByRole("button", { name: "Logout" })).toBeTruthy();
  });

  const menuLinks = () => {
    const nav = document.querySelector<HTMLElement>(".fixed nav")!;
    return within(nav)
      .getAllByRole("link")
      .map((link) => link.textContent);
  };

  it("groups the tutor menu, with Profile and Settings last", async () => {
    await openMobileMenu({ role: "Tutor", orientationCompletedAt: "2026-12-10T00:00:00.000Z" });
    expect(menuLinks()).toEqual([
      "Dashboard",
      "Chats",
      "My Hours",
      "My Students",
      "Weekly Schedule",
      "Find a Student",
      "Resources",
      "Worksheets",
      "Manual",
      "Orientation",
      "Profile",
      "Settings",
    ]);
  });

  it("gives students My Tutor and keeps the hidden tabs hidden", async () => {
    await openMobileMenu({ role: "Student" });
    expect(menuLinks()).toEqual(["Dashboard", "My Tutor", "Chats", "Profile", "Settings"]);
  });

  it("only shows Orientation to a new tutor", async () => {
    await openMobileMenu({ role: "Tutor", createdAt: TUTOR_ORIENTATION_REQUIRED_FROM });
    expect(menuLinks()).toEqual(["Orientation"]);
  });

  it("switches between a login's profiles, and hides the switcher when there is one", async () => {
    const me = { id: "p1", firstName: "Sam", lastName: "Lee", role: "Tutor" as const };
    await openMobileMenu({ role: "Tutor" }, [me, { ...me, id: "p2", role: "Student" }]);
    fireEvent.click(screen.getByRole("button", { name: "Sam Lee · Student" }));
    await waitFor(() => expect(mocks.switchProfile).toHaveBeenCalledWith("u1", "p2"));

    cleanup();
    await openMobileMenu({ role: "Tutor" }, [me]);
    expect(screen.queryByText("Switch profile")).toBeNull();
  });
});
