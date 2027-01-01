import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rows: {} as Record<string, any>,
  filters: [] as Array<[string, string, unknown]>,
  requireAuthenticatedProfile: vi.fn(),
  requireTutorProfileAccess: vi.fn(),
  sendMail: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => {
  const from = (table: string) => {
    const query: any = {
      then: (resolve: (value: unknown) => unknown) => {
        const data = mocks.rows[table] ?? null;
        return Promise.resolve({ data, error: data ? null : { code: "PGRST116" } }).then(resolve);
      },
    };
    for (const method of ["select", "order", "limit", "single", "maybeSingle", "throwOnError"]) {
      query[method] = () => query;
    }
    for (const method of ["eq", "gte"]) {
      query[method] = (column: string, value: unknown) => (
        mocks.filters.push([table, column, value]),
        query
      );
    }
    return query;
  };
  return { createAdminClient: async () => ({ from }), createClient: async () => ({ from }) };
});
vi.mock("../auth/authz.server", () => ({
  requireAdmin: vi.fn(),
  requireAuthenticatedProfile: mocks.requireAuthenticatedProfile,
  requireSessionAccess: vi.fn(),
  requireSessionAccessById: vi.fn(),
  requireTutorProfileAccess: mocks.requireTutorProfileAccess,
}));
vi.mock("../enrollment/server.actions", () => ({ getAllActiveEnrollmentsForCron: vi.fn() }));
vi.mock("@/lib/email/mailer", () => ({ sendMail: mocks.sendMail }));
vi.mock("@/lib/email/session-reminders", () => ({
  getQstashClient: vi.fn(),
  removeSessionReminders: vi.fn(),
}));
vi.mock("@/lib/posthog", () => ({ logError: vi.fn() }));

const actions = await import("../email/server.actions");
const { sendPairingConfirmationEmails, sendSessionRescheduleEmail } = actions;

const student = { id: "student", first_name: "Sam", last_name: "Lee", email: "sam@example.com" };
const tutor = { id: "tutor", first_name: "Tia", last_name: "Roy", email: "tia@example.com" };
const meeting = { id: "room", link: "https://zoom.us/j/123" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireAuthenticatedProfile.mockResolvedValue({});
  mocks.requireTutorProfileAccess.mockResolvedValue({});
  mocks.sendMail.mockResolvedValue({ data: { id: "email" } });
  mocks.filters.length = 0;
  mocks.rows = {
    pairing_matches: { tutor_id: "tutor", student_id: "student", tutor_status: "accepted" },
    Enrollments: {
      start_date: "2026-12-07T20:00:00+00:00",
      day: "Monday",
      start_time: "16:00:00",
      end_time: "17:00:00",
      student,
      tutor,
      meeting,
    },
    // 8 PM UTC is 3 PM Eastern.
    Sessions: { id: "s", tutor_id: "tutor", date: "2026-12-15T20:00:00Z", student, tutor, meeting },
  };
});

it("doesn't expose senders that take a recipient from the browser", () => {
  expect(actions).not.toHaveProperty("sendStudentPairingConfirmationEmail");
  expect(actions).not.toHaveProperty("sendTutorPairingConfirmationEmail");
});

describe("sendPairingConfirmationEmails", () => {
  it("emails the match's own student and tutor with the stored schedule and link", async () => {
    await sendPairingConfirmationEmails("match");

    expect(mocks.requireTutorProfileAccess).toHaveBeenCalledWith("tutor");
    expect(mocks.filters).toEqual(
      expect.arrayContaining([
        ["pairing_matches", "id", "match"],
        ["Enrollments", "tutor_id", "tutor"],
        ["Enrollments", "student_id", "student"],
      ]),
    );
    expect(mocks.sendMail.mock.calls.map(([mail]) => mail.to)).toEqual([
      "tia@example.com",
      "sam@example.com",
    ]);
    for (const [mail] of mocks.sendMail.mock.calls) {
      expect(mail.html).toContain(meeting.link);
      expect(mail.html).toContain("4:00 PM");
    }
  });

  it("only uses an enrollment created in the last few minutes", async () => {
    await sendPairingConfirmationEmails("match");
    const since = mocks.filters.find(([, column]) => column === "created_at")?.[2] as string;
    expect(Date.now() - +new Date(since)).toBeLessThan(11 * 60 * 1000);
  });

  it.each([
    ["signed-out callers", mocks.requireAuthenticatedProfile],
    ["another tutor's match", mocks.requireTutorProfileAccess],
  ])("refuses %s", async (_label, check) => {
    check.mockRejectedValue(new Error("Unauthorized"));
    await expect(sendPairingConfirmationEmails("match")).rejects.toThrow("Unauthorized");
    expect(mocks.sendMail).not.toHaveBeenCalled();
  });

  it.each([
    ["the match is still pending", "pairing_matches", { tutor_status: "pending" }, "not been acc"],
    ["there is no new enrollment", "Enrollments", null, "No new enrollment"],
    ["the enrollment has no link", "Enrollments", { meeting: null }, "No new enrollment"],
  ])("sends nothing when %s", async (_label, table, change, message) => {
    mocks.rows[table] = change && { ...mocks.rows[table], ...change };
    await expect(sendPairingConfirmationEmails("match")).rejects.toThrow(message);
    expect(mocks.sendMail).not.toHaveBeenCalled();
  });
});

describe("sendSessionRescheduleEmail", () => {
  it("emails the session's student the stored link and time, in Eastern", async () => {
    await sendSessionRescheduleEmail("s");

    expect(mocks.requireTutorProfileAccess).toHaveBeenCalledWith("tutor");
    expect(mocks.sendMail).toHaveBeenCalledOnce();
    const [mail] = mocks.sendMail.mock.calls[0];
    expect(mail.to).toBe("sam@example.com");
    expect(mail.html).toContain(meeting.link);
    expect(mail.html).toContain("December 15, 2026");
    expect(mail.html).toContain("3:00 PM EST");
  });

  it("refuses anyone but the session's tutor or an admin", async () => {
    mocks.requireTutorProfileAccess.mockRejectedValue(new Error("Unauthorized"));
    await expect(sendSessionRescheduleEmail("s")).rejects.toThrow("Unauthorized");
    expect(mocks.sendMail).not.toHaveBeenCalled();
  });

  it("refuses a session the caller can't see", async () => {
    mocks.rows.Sessions = null;
    await expect(sendSessionRescheduleEmail("s")).rejects.toThrow("Session not found");
    expect(mocks.sendMail).not.toHaveBeenCalled();
  });

  it("does nothing when the student has no email", async () => {
    mocks.rows.Sessions.student = { ...student, email: null };
    await sendSessionRescheduleEmail("s");
    expect(mocks.sendMail).not.toHaveBeenCalled();
  });
});

describe("when Resend rejects an email", () => {
  const rejected = { data: null, error: { name: "rate_limit_exceeded", message: "Rejected" } };
  const send = async (action: () => Promise<unknown>) => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      const result = action().then(
        () => "sent",
        (error) => error.message,
      );
      let settled = false;
      void result.then(() => (settled = true));
      while (!settled) {
        await vi.advanceTimersByTimeAsync(2000);
        await new Promise((resolve) => setImmediate(resolve));
      }
      return await result;
    } finally {
      vi.useRealTimers();
    }
  };

  it("tries again without risking a second copy", async () => {
    mocks.sendMail.mockResolvedValueOnce(rejected);
    expect(await send(() => sendSessionRescheduleEmail("s"))).toBe("sent");
    expect(mocks.sendMail).toHaveBeenCalledTimes(2);
    const [first, second] = mocks.sendMail.mock.calls.map(([mail]) => mail.idempotencyKey);
    expect(first).toBeTruthy();
    expect(second).toBe(first);
  });

  it("doesn't tell the student about a match that is about to be undone", async () => {
    mocks.sendMail.mockResolvedValue(rejected);
    await send(() => sendPairingConfirmationEmails("match"));
    expect(mocks.sendMail.mock.calls.every(([mail]) => mail.to === "tia@example.com")).toBe(true);
  });

  it("gives each email its own key", async () => {
    await sendPairingConfirmationEmails("match");
    const keys = mocks.sendMail.mock.calls.map(([mail]) => mail.idempotencyKey);
    expect(new Set(keys).size).toBe(2);
  });

  it.each([
    ["the student's confirmation", "sam@example.com", () => sendPairingConfirmationEmails("match")],
    ["the tutor's confirmation", "tia@example.com", () => sendPairingConfirmationEmails("match")],
    ["a reschedule email", "sam@example.com", () => sendSessionRescheduleEmail("s")],
  ])("fails when %s keeps being rejected", async (_label, recipient, action) => {
    mocks.sendMail.mockImplementation(async ({ to }) =>
      to === recipient ? rejected : { data: { id: "email" }, error: null },
    );
    expect(await send(action)).toBe("Rejected");
  });
});
