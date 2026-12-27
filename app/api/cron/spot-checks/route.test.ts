import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const runSpotChecks = vi.fn();
vi.mock("@/lib/spot-check/run", () => ({
  runSpotChecks: (...a: unknown[]) => runSpotChecks(...a),
}));
vi.mock("@/lib/security/cron", () => ({ isCronRequestAuthorized: () => true }));
vi.mock("@/lib/security/log-unauthorized-access", () => ({ logUnauthorizedAccess: vi.fn() }));
vi.mock("@/lib/posthog", () => ({ logError: vi.fn() }));

const { GET } = await import("./route");
const get = () => GET({} as NextRequest);

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("SPOT_CHECK_ENABLED", "TRUE");
  runSpotChecks.mockReset();
  runSpotChecks.mockResolvedValue({});
});

describe("GET /api/cron/spot-checks", () => {
  it("does nothing unless it's turned on", async () => {
    vi.stubEnv("SPOT_CHECK_ENABLED", "");
    await get();
    expect(runSpotChecks).not.toHaveBeenCalled();
  });

  it("is a dry run by default, and reads SPOT_CHECK_SINCE as Eastern midnight", async () => {
    vi.stubEnv("SPOT_CHECK_SINCE", "2027-01-05");
    await get();
    expect(runSpotChecks).toHaveBeenCalledWith({
      dryRun: true,
      since: new Date("2027-01-05T05:00:00.000Z"),
    });
  });

  it.each(["01/05/2027", "2027-01-05T00:00:00Z", "2027-13-40"])(
    "refuses to run with SPOT_CHECK_SINCE=%s",
    async (value) => {
      vi.stubEnv("SPOT_CHECK_SINCE", value);
      expect((await get()).status).toBe(500);
      expect(runSpotChecks).not.toHaveBeenCalled();
    },
  );
});
