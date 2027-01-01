// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Profile } from "@/types";

const mocks = vi.hoisted(() => ({
  getProfileWithProfileId: vi.fn(),
  updateProfileDetails: vi.fn().mockResolvedValue({ success: true }),
}));
vi.mock("@/lib/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/actions/user/client.actions", () => ({
  getProfile: vi.fn(),
  getProfileWithProfileId: mocks.getProfileWithProfileId,
}));
vi.mock("@/lib/actions/profile/client.actions", () => ({
  updateProfileDetails: mocks.updateProfileDetails,
}));

import ProfileUpdateForm from "./page";
import { ProfileContextProvider } from "@/lib/contexts/profileContext";

const cached = { id: "p1", subjects_of_interest: ["Old subject"] } as Profile;
const renderPage = () =>
  render(
    <ProfileContextProvider initialProfile={cached}>
      <ProfileUpdateForm />
    </ProfileContextProvider>,
  );
const saveButton = () =>
  screen.getByRole("button", { name: "Update Profile" }) as HTMLButtonElement;

describe("profile page", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it("keeps saving disabled until the saved profile loads, then saves its lists", async () => {
    let load!: (profile: Profile) => void;
    mocks.getProfileWithProfileId.mockReturnValue(new Promise((resolve) => (load = resolve)));
    renderPage();
    expect(saveButton().disabled).toBe(true);

    await act(async () => load({ ...cached, subjects_of_interest: ["New subject"] }));
    expect(screen.queryByText("Old subject")).toBeNull();
    expect(saveButton().disabled).toBe(false);

    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(mocks.updateProfileDetails).toHaveBeenCalledWith(
        expect.objectContaining({ profileId: "p1", subjectsOfInterest: ["New subject"] }),
      ),
    );
  });

  it("does not allow saving when the profile can't be loaded", async () => {
    mocks.getProfileWithProfileId.mockResolvedValue(null);
    renderPage();
    expect(await screen.findByText(/Couldn't load your profile/)).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
  });
});
