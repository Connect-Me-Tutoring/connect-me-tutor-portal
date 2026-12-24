import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  addSessionsForCron: vi.fn(),
  getAllSessionsForCron: vi.fn(),
  getAllActiveEnrollmentsForCron: vi.fn(),
  isCronRequestAuthorized: vi.fn(),
}));

vi.mock("@/lib/actions/session/server.actions", () => ({
  addSessionsForCron: mocks.addSessionsForCron,
  getAllSessionsForCron: mocks.getAllSessionsForCron,
}));
vi.mock("@/lib/actions/enrollment/server.actions", () => ({
  getAllActiveEnrollmentsForCron: mocks.getAllActiveEnrollmentsForCron,
}));
vi.mock("@/lib/security/cron", () => ({
  isCronRequestAuthorized: mocks.isCronRequestAuthorized,
}));
vi.mock("@/lib/security/log-unauthorized-access", () => ({ logUnauthorizedAccess: vi.fn() }));
vi.mock("@/lib/posthog", () => ({ logError: vi.fn() }));

const { GET } = await import("./route");

const COMING = ["2026-12-20T05:00:00.000Z", "2026-12-27T04:59:59.999Z"];
const FOLLOWING = ["2026-12-27T05:00:00.000Z", "2027-01-03T04:59:59.999Z"];
const run = () => GET(new Request("http://localhost/api/cron/add-sessions"));

describe("add-sessions cron", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T00:00:27.000Z")); // Sat Dec 19, 7pm ET
    mocks.isCronRequestAuthorized.mockReturnValue(true);
    mocks.getAllActiveEnrollmentsForCron.mockResolvedValue([{ id: "e1" }]);
    mocks.getAllSessionsForCron.mockResolvedValue([]);
    mocks.addSessionsForCron.mockResolvedValue([{ id: "new" }]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("builds the coming week and the one after it", async () => {
    const response = await run();

    expect(mocks.addSessionsForCron.mock.calls.map((call) => call.slice(0, 2))).toEqual([
      COMING,
      FOLLOWING,
    ]);
    expect(await response.json()).toEqual({ success: true, createdCount: 2 });
  });

  it("keeps Eastern week bounds when the clocks change between the two weeks", async () => {
    vi.setSystemTime(new Date("2026-10-25T00:00:00.000Z")); // DST ends Nov 1

    await run();

    expect(mocks.addSessionsForCron.mock.calls.map((call) => call.slice(0, 2))).toEqual([
      ["2026-10-25T04:00:00.000Z", "2026-11-01T03:59:59.999Z"],
      ["2026-11-01T04:00:00.000Z", "2026-11-08T04:59:59.999Z"],
    ]);
  });

  it("does not recreate a session postponed out of the coming week", async () => {
    const postponed = { id: "s1", enrollmentId: "e1", isStandalone: false };
    const extra = { id: "s2", enrollmentId: "e2", isStandalone: true };
    // Only the look-ahead query, which reaches past the following week, sees them.
    mocks.getAllSessionsForCron.mockImplementation(async (_start: string, end: string) =>
      end > FOLLOWING[1] ? [postponed, extra] : [],
    );

    await run();

    // Passed as already scheduled, so e1 is skipped. A one-off extra doesn't block e2.
    expect(mocks.addSessionsForCron.mock.calls[0][3]).toEqual([postponed]);
    expect(mocks.addSessionsForCron.mock.calls[1][3]).toEqual([]);
  });

  it("rejects unauthorized requests", async () => {
    mocks.isCronRequestAuthorized.mockReturnValue(false);

    expect((await run()).status).toBe(401);
    expect(mocks.addSessionsForCron).not.toHaveBeenCalled();
  });
});
