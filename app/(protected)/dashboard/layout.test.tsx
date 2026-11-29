import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  profile: null as Record<string, unknown> | null,
  orientationEnabled: true,
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/lib/actions/user/actions", () => ({
  cachedGetUser: vi.fn(async () => ({ id: "user-1" })),
}));
vi.mock("@/lib/actions/cache", () => ({
  cachedGetProfile: vi.fn(async () => mocks.profile),
}));
vi.mock("@/lib/actions/profile/server.actions", () => ({
  getUserProfiles: vi.fn(async () => []),
}));
vi.mock("@/lib/orientation/config.server", () => ({
  hasTutorOrientationAccess: vi.fn(async () => mocks.orientationEnabled),
}));
vi.mock("@/lib/posthog", () => ({ logError: vi.fn() }));
vi.mock("@/components/dashboard/dashboard-layout", () => ({ default: () => null }));
vi.mock("./dashboardprovider", () => ({ default: () => null }));

import Layout from "./layout";
import { TUTOR_ORIENTATION_REQUIRED_FROM } from "@/lib/orientation/navigation";

const cutoff = Date.parse(TUTOR_ORIENTATION_REQUIRED_FROM);

const tutor = (createdAt: number, orientationCompletedAt: string | null = null) => ({
  id: "profile-1",
  userId: "user-1",
  role: "Tutor",
  createdAt: new Date(createdAt).toISOString(),
  orientationCompletedAt,
});

describe("dashboard layout orientation gate", () => {
  beforeEach(() => {
    mocks.redirect.mockClear();
    mocks.orientationEnabled = true;
  });

  it("sends a new tutor who hasn't finished orientation to /orientation", async () => {
    mocks.profile = tutor(cutoff + 60_000);
    await expect(Layout({ children: null })).rejects.toThrow("NEXT_REDIRECT:/orientation");
  });

  it("lets an existing tutor without a completion date into the dashboard", async () => {
    mocks.profile = tutor(cutoff - 60_000);
    await expect(Layout({ children: null })).resolves.toBeTruthy();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("lets a new tutor in once orientation is complete", async () => {
    mocks.profile = tutor(cutoff + 60_000, new Date(cutoff + 120_000).toISOString());
    await expect(Layout({ children: null })).resolves.toBeTruthy();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("doesn't gate anyone while orientation is disabled", async () => {
    mocks.orientationEnabled = false;
    mocks.profile = tutor(cutoff + 60_000);
    await expect(Layout({ children: null })).resolves.toBeTruthy();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});
