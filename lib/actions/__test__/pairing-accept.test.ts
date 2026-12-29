import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  writes: [] as Array<[string, string, unknown]>,
  pairingError: null as { code: string } | null,
  availability: [] as Array<{ day: string; startTime: string; endTime: string }>,
  timeZone: "America/New_York",
  meetings: vi.fn(),
  rooms: vi.fn(),
  addEnrollment: vi.fn(),
  firstSession: vi.fn(),
  undo: vi.fn(),
  sendStudentEmail: vi.fn(),
  sendTutorEmail: vi.fn(),
  webhook: vi.fn(),
}));

vi.mock("../../supabase/client", () => ({
  supabase: {
    rpc: () => ({
      single: async () => ({ data: { student: { id: "student" }, tutor: { id: "tutor" } } }),
    }),
    from: (table: string) => {
      const write = (kind: string) => (value: unknown) => {
        mocks.writes.push([table, kind, value]);
        const query: any = Promise.resolve({
          error: table === "Pairings" ? mocks.pairingError : null,
        });
        query.eq = () => query;
        return query;
      };
      return { update: write("update"), insert: write("insert") };
    },
  },
}));
vi.mock("../user/client.actions", () => ({
  getProfile: vi.fn(),
  getProfileRole: vi.fn(),
  getProfileWithProfileId: async (id: string) => ({
    id,
    email: `${id}@example.com`,
    availability: mocks.availability,
    timeZone: mocks.timeZone,
  }),
}));
vi.mock("../enrollment/client.actions", () => ({
  getAccountEnrollments: vi.fn(),
}));
vi.mock("../enrollment/server.actions", () => ({
  addEnrollment: mocks.addEnrollment,
  sessionTimeFromEnrollment: mocks.firstSession,
}));
vi.mock("../meeting/client.actions", () => ({ getMeeting: async (id: string) => ({ id }) }));
vi.mock("../meeting/server.actions", () => ({
  getMeetings: mocks.meetings,
}));
vi.mock("../meeting/occupancy.server.actions", () => ({
  getAvailableEnrollmentRooms: mocks.rooms,
}));
vi.mock("../email/server.actions", () => ({
  sendStudentPairingConfirmationEmail: mocks.sendStudentEmail,
  sendTutorPairingConfirmationEmail: mocks.sendTutorEmail,
}));
vi.mock("../pairing/server.actions", () => ({
  deletePairingServer: vi.fn(),
  sendPairingAlertToWebhook: mocks.webhook,
  undoPairingAcceptance: mocks.undo,
}));

const { updatePairingMatchStatus } = await import("../pairing/client.actions");
const accept = () => updatePairingMatchStatus("tutor", "match", "accepted");

const monday = { day: "Monday", startTime: "15:00:00", endTime: "18:00:00" };
const tuesday = { day: "Tuesday", startTime: "10:00:00", endTime: "11:00:00" };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.writes.length = 0;
  mocks.pairingError = null;
  mocks.availability = [monday, tuesday];
  mocks.timeZone = "America/New_York";
  mocks.firstSession.mockResolvedValue(new Date(Date.now() + 3_600_000).toISOString());
  mocks.meetings.mockResolvedValue([{ id: "room-a" }, { id: "room-b" }]);
  mocks.rooms.mockResolvedValue({ "room-a": false, "room-b": true });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("accepting a pairing match", () => {
  it("enrolls the student on a link that is free for the shared time", async () => {
    await accept();

    expect(mocks.addEnrollment).toHaveBeenCalledWith(
      expect.objectContaining({
        day: "Monday",
        startTime: "16:00",
        endTime: "17:00",
        meetingId: "room-b",
      }),
      true,
    );
    expect(mocks.writes.map(([table]) => table)).toEqual([
      "pairing_matches",
      "Pairings",
      "pairing_logs",
    ]);
    expect(mocks.undo).not.toHaveBeenCalled();
  });

  it.each([
    ["today when the first session is still ahead", 3_600_000, 0],
    ["tomorrow when today's slot has already started", -3_600_000, 86_400_000],
  ])("starts the enrollment %s", async (_label, firstSessionIn, startsIn) => {
    const now = new Date("2026-12-07T22:00:00.000Z");
    vi.useFakeTimers({ now, toFake: ["Date"] });
    try {
      mocks.firstSession.mockResolvedValue(new Date(+now + firstSessionIn).toISOString());
      await accept();
      const startDate = new Date(+now + startsIn).toISOString();
      expect(mocks.rooms).toHaveBeenCalledWith(expect.objectContaining({ startDate }), [
        "room-a",
        "room-b",
      ]);
      expect(mocks.addEnrollment).toHaveBeenCalledWith(
        expect.objectContaining({ startDate }),
        true,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("enrolls on the Eastern day when the shared time is late in another zone", async () => {
    mocks.availability = [{ day: "Monday", startTime: "22:00", endTime: "23:00" }];
    mocks.timeZone = "America/Los_Angeles";
    await accept();
    expect(mocks.addEnrollment).toHaveBeenCalledWith(
      expect.objectContaining({ day: "Tuesday", startTime: "01:00", endTime: "02:00" }),
      true,
    );
  });

  it("emails the date of the first session, not of the acceptance", async () => {
    const firstSession = new Date(Date.now() + 3 * 86_400_000).toISOString();
    mocks.firstSession.mockResolvedValue(firstSession);
    await accept();
    for (const send of [mocks.sendStudentEmail, mocks.sendTutorEmail]) {
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({ startDate: firstSession }),
        expect.any(String),
      );
    }
  });

  it("tries the next shared time when every link is taken", async () => {
    mocks.rooms.mockResolvedValueOnce({ "room-a": false, "room-b": false });
    await accept();
    expect(mocks.addEnrollment).toHaveBeenCalledWith(
      expect.objectContaining({ day: "Tuesday", startTime: "10:00", meetingId: "room-b" }),
      true,
    );
  });

  it("changes nothing when no link is free at any shared time", async () => {
    mocks.rooms.mockResolvedValue({ "room-a": false, "room-b": false });
    await expect(accept()).rejects.toThrow("no Zoom link is free");
    expect(mocks.writes).toEqual([]);
  });

  it("changes nothing when the Zoom links can't be loaded", async () => {
    mocks.meetings.mockResolvedValue(null);
    await expect(accept()).rejects.toThrow("unable to load Zoom links");
    expect(mocks.writes).toEqual([]);
  });

  it("changes nothing when there is no shared time", async () => {
    mocks.availability = [];
    await expect(accept()).rejects.toThrow("no available hour in common");
    expect(mocks.writes).toEqual([]);
  });

  it.each([
    ["the enrollment is refused", mocks.addEnrollment],
    ["a confirmation email fails", mocks.sendTutorEmail],
  ])("undoes the acceptance and reports failure when %s", async (_label, step) => {
    step.mockRejectedValue(new Error("failed"));
    await expect(accept()).rejects.toThrow("Please try again");
    expect(mocks.undo).toHaveBeenCalledWith("match");
    expect(mocks.writes.map(([table]) => table)).not.toContain("pairing_logs");
    expect(mocks.webhook).not.toHaveBeenCalled();
  });

  it("undoes the acceptance when the pairing can't be saved", async () => {
    mocks.pairingError = { code: "42501" };
    await expect(accept()).rejects.toThrow("Please try again");
    expect(mocks.undo).toHaveBeenCalledWith("match");
    expect(mocks.addEnrollment).not.toHaveBeenCalled();
  });

  it("leaves an existing pairing alone", async () => {
    mocks.pairingError = { code: "23505" };
    await expect(accept()).rejects.toThrow("already exists");
    expect(mocks.undo).not.toHaveBeenCalled();
  });

  it("points the tutor to an admin when the undo fails too", async () => {
    mocks.addEnrollment.mockRejectedValue(new Error("failed"));
    mocks.undo.mockRejectedValue(new Error("failed"));
    await expect(accept()).rejects.toThrow("contact an admin");
  });
});
