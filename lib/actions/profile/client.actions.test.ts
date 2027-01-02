import { expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ update: vi.fn(), eq: vi.fn(async () => ({ error: null })) }));
vi.mock("../../supabase/client", () => ({
  supabase: { from: () => ({ update: mocks.update.mockReturnValue({ eq: mocks.eq }) }) },
}));

import { updateProfileDetails } from "./client.actions";

it("updates only the given profile, and can clear a list", async () => {
  await updateProfileDetails({
    profileId: "p1",
    subjectsOfInterest: [],
    languagesSpoken: ["English"],
  });
  expect(mocks.update).toHaveBeenCalledWith({
    subjects_of_interest: [],
    languages_spoken: ["English"],
  });
  expect(mocks.eq).toHaveBeenCalledWith("id", "p1");
});
