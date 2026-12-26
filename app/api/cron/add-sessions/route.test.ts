import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  addSessionsForCron: vi.fn(),
  getAllSessionsForCron: vi.fn(),
  getAllActiveEnrollmentsForCron: vi.fn(),
  isCronRequestAuthorized: vi.fn(),
}));

vi.mock("@/lib/actions/session/generate-sessions.server", () => ({
  addSessionsForCron: mocks.addSessionsForCron,
}));
vi.mock("@/lib/actions/session/server.actions", () => ({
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

// Regular slot: Friday 6pm ET.
const enrollment = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  student: { id: `student-${id}` },
  tutor: { id: "tutor-1" },
  day: "Friday",
  startTime: "18:00",
  endTime: "19:00",
  startDate: "2026-10-16T00:00:00.000Z",
  ...extra,
});
const session = (enrollmentId: string, date: string, isStandalone = false) => ({
  id: `${enrollmentId}-${date}`,
  enrollmentId,
  date,
  isStandalone,
});
const COMING_FRIDAY = "2026-12-25T23:00:00.000Z";
const FOLLOWING_FRIDAY = "2027-01-01T23:00:00.000Z";
const FOLLOWING_MONDAY = "2026-12-28T23:00:00.000Z";
const LATER_FRIDAY = "2027-01-08T23:00:00.000Z";

const withSessions = (sessions: ReturnType<typeof session>[]) =>
  mocks.getAllSessionsForCron.mockImplementation(async (start: string, end: string) =>
    sessions.filter(({ date }) => date >= start && date <= end),
  );
/** Enrollment ids the cron treats as already scheduled for the coming week. */
const scheduledForComingWeek = () =>
  mocks.addSessionsForCron.mock.calls[0][3].map((s: { enrollmentId: string }) => s.enrollmentId);

const run = () => GET(new Request("http://localhost/api/cron/add-sessions"));

describe("add-sessions cron", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T00:00:27.000Z")); // Sat Dec 19, 7pm ET
    mocks.isCronRequestAuthorized.mockReturnValue(true);
    mocks.getAllActiveEnrollmentsForCron.mockResolvedValue(
      ["e1", "e2", "e3"].map((id) => enrollment(id)),
    );
    mocks.getAllSessionsForCron.mockResolvedValue([]);
    mocks.addSessionsForCron
      .mockResolvedValueOnce([{ id: "new", meeting: { id: "m1" } }])
      .mockResolvedValue([{ id: "new", meeting: null }]);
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
    expect(await response.json()).toEqual({ success: true, createdCount: 2, withoutLinkCount: 1 });
  });

  it("keeps Eastern week bounds when the clocks change between the two weeks", async () => {
    vi.setSystemTime(new Date("2026-10-25T00:00:00.000Z")); // DST ends Nov 1

    await run();

    expect(mocks.addSessionsForCron.mock.calls.map((call) => call.slice(0, 2))).toEqual([
      ["2026-10-25T04:00:00.000Z", "2026-11-01T03:59:59.999Z"],
      ["2026-11-01T04:00:00.000Z", "2026-11-08T04:59:59.999Z"],
    ]);
  });

  describe("when the coming week is already built", () => {
    const built = [session("e2", COMING_FRIDAY), session("e3", COMING_FRIDAY)];

    it.each([
      ["another day", FOLLOWING_MONDAY],
      ["exactly one week later", FOLLOWING_FRIDAY],
      ["two weeks later", LATER_FRIDAY],
    ])("does not recreate a session postponed to %s", async (_label, date) => {
      withSessions([...built, session("e1", date)]);
      await run();
      expect(scheduledForComingWeek()).toEqual(["e2", "e3", "e1"]);
    });

    it("still fills the coming week when the later session is that week's own", async () => {
      withSessions([...built, ...["e1", "e2", "e3"].map((id) => session(id, FOLLOWING_FRIDAY))]);
      await run();
      expect(scheduledForComingWeek()).toEqual(["e2", "e3"]);
    });

    it("does not recreate a session postponed into a week that is built", async () => {
      withSessions([
        ...built,
        session("e1", FOLLOWING_MONDAY),
        ...["e2", "e3"].map((id) => session(id, FOLLOWING_FRIDAY)),
      ]);
      await run();
      expect(scheduledForComingWeek()).toEqual(["e2", "e3", "e1"]);
    });

    it.each([
      ["ended", { endDate: "2026-12-01T00:00:00.000Z" }],
      ["biweekly off-week", { frequency: "biweekly", startDate: "2026-12-18T00:00:00.000Z" }],
      ["incomplete", { startTime: null }],
    ])("doesn't count %s enrollments as missing a session", async (_label, extra) => {
      mocks.getAllActiveEnrollmentsForCron.mockResolvedValue([
        ...["e1", "e2", "e3"].map((id) => enrollment(id)),
        ...["x1", "x2", "x3", "x4"].map((id) => enrollment(id, extra)),
      ]);
      withSessions([...built, session("e1", FOLLOWING_MONDAY)]);
      await run();
      expect(scheduledForComingWeek()).toEqual(["e2", "e3", "e1"]);
    });

    it("does not recreate a biweekly session postponed to its off week", async () => {
      mocks.getAllActiveEnrollmentsForCron.mockResolvedValue([
        enrollment("e1", { frequency: "biweekly", startDate: "2026-12-11T00:00:00.000Z" }),
        enrollment("e2"),
        enrollment("e3"),
      ]);
      withSessions([...built, ...["e1", "e2", "e3"].map((id) => session(id, FOLLOWING_FRIDAY))]);
      await run();
      expect(scheduledForComingWeek()).toEqual(["e2", "e3", "e1"]);
    });

    it("ignores one-off extra sessions", async () => {
      withSessions([...built, session("e1", FOLLOWING_MONDAY, true)]);
      await run();
      expect(scheduledForComingWeek()).toEqual(["e2", "e3"]);
    });
  });

  it("fills the coming week if it isn't built, whatever is scheduled later", async () => {
    withSessions([session("e1", FOLLOWING_MONDAY), session("e2", FOLLOWING_FRIDAY)]);
    await run();
    expect(scheduledForComingWeek()).toEqual([]);
  });

  it("rejects unauthorized requests", async () => {
    mocks.isCronRequestAuthorized.mockReturnValue(false);

    expect((await run()).status).toBe(401);
    expect(mocks.addSessionsForCron).not.toHaveBeenCalled();
  });
});
