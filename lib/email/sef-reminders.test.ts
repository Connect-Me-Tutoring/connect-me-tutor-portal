import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A fake service-role client: each query records its table/op/filters and resolves
// through `respond`, which the tests configure per table.
type Call = { table: string; op: string; filters: [string, string, unknown][]; payload?: unknown };
let respond: (call: Call) => { data?: unknown; error?: unknown };
const calls: Call[] = [];

function builder(table: string) {
  const call: Call = { table, op: "select", filters: [] };
  calls.push(call);
  const b: Record<string, unknown> = {};
  for (const m of ["select", "single", "maybeSingle", "order", "range"]) b[m] = () => b;
  for (const m of ["eq", "gte", "lte", "in", "is", "not"]) {
    b[m] = (col: string, ...val: unknown[]) => {
      call.filters.push([m, col, val.length === 1 ? val[0] : val]);
      return b;
    };
  }
  for (const op of ["insert", "update", "delete"]) {
    b[op] = (payload?: unknown) => {
      call.op = op;
      call.payload = payload;
      return b;
    };
  }
  b.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
    Promise.resolve({ data: null, error: null, ...respond(call) }).then(resolve, reject);
  return b;
}

const sendMail = vi.fn();
const logError = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createAdminClient: async () => ({ from: (t: string) => builder(t) }),
}));
vi.mock("@/lib/email/mailer", () => ({ sendMail: (...a: unknown[]) => sendMail(...a) }));
vi.mock("@/lib/posthog", () => ({ logError: (...a: unknown[]) => logError(...a) }));

const { sendSefReminderEmails, SEF_REMINDER_DESCRIPTION } = await import("./sef-reminders");

const NOW = new Date("2026-12-10T18:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

/** A one-hour session for tutor Alex Rivera that started `startedHoursAgo` before NOW. */
const session = (id: string, startedHoursAgo: number, extra: Record<string, unknown> = {}) => ({
  id,
  date: hoursAgo(startedHoursAgo),
  duration: 1,
  tutor: { id: `tutor-${id}`, first_name: "Alex", last_name: "Rivera", email: `${id}@tutor.test` },
  student: {
    first_name: "Sam",
    last_name: "Lee",
    email: `${id}@student.test`,
    parent_email: null,
  },
  ...extra,
});

/** The tutor joining session `id` five minutes after a start `startedHoursAgo` before NOW. */
const tutorJoined = (id: string, startedHoursAgo: number, name = "Alex R") => ({
  id: `ev-${id}-${name}`,
  session_id: id,
  name,
  email: null,
  action: "joined",
  timestamp: hoursAgo(startedHoursAgo - 5 / 60),
});

const isBatchQuery = (c: Call) =>
  c.table === "Sessions" && !c.filters.some(([m, col]) => m === "eq" && col === "id");
const isRecheck = (c: Call) => c.table === "Sessions" && !isBatchQuery(c);

describe("sendSefReminderEmails", () => {
  let sessions: ReturnType<typeof session>[];
  let events: ReturnType<typeof tutorJoined>[];
  let claims: { id: number; session_id: string; message_id: string | null; created_at: string }[];
  let claimError: unknown;
  let stillDue: boolean;

  beforeEach(() => {
    vi.stubEnv("OPERATIONS_EMAIL", "operations@connectmego.org");
    calls.length = 0;
    logError.mockReset();
    sendMail.mockReset().mockResolvedValue({ data: { id: "msg-1" }, error: null });
    sessions = [];
    events = [];
    claims = [];
    claimError = null;
    stillDue = true;
    respond = (call) => {
      if (isBatchQuery(call)) return { data: sessions };
      if (isRecheck(call)) return { data: stillDue ? { id: "x" } : null };
      if (call.table === "zoom_participant_events") return { data: events };
      if (call.table === "session_reminders" && call.op === "select") return { data: claims };
      if (call.table === "session_reminders" && call.op === "insert")
        return claimError ? { error: claimError } : { data: { id: 99 } };
      return {};
    };
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("refuses to run without OPERATIONS_EMAIL, before touching the database", async () => {
    vi.stubEnv("OPERATIONS_EMAIL", " ");
    await expect(sendSefReminderEmails(NOW)).rejects.toThrow("OPERATIONS_EMAIL");
    expect(calls).toHaveLength(0);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("queries sessions with a meeting, still awaiting a form, that started 24 to 48 hours ago", async () => {
    await sendSefReminderEmails(NOW);
    expect(calls.find(isBatchQuery)!.filters).toEqual([
      ["in", "status", ["Active", "Unconfirmed"]],
      ["is", "session_exit_form", null],
      ["not", "meeting_id", ["is", null]],
      ["gte", "date", "2026-12-08T18:00:00.000Z"],
      ["lte", "date", "2026-12-09T18:00:00.000Z"],
    ]);
  });

  it("emails the tutor, cc operations, only when the tutor was in the meeting", async () => {
    sessions = [session("a", 30), session("b", 30)];
    events = [tutorJoined("a", 30), tutorJoined("b", 30, "Sam Lee")];

    const result = await sendSefReminderEmails(NOW);

    expect(result).toEqual({ checked: 2, sent: 1, skipped: 1, failed: 0 });
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0]).toMatchObject({
      to: "a@tutor.test",
      cc: ["operations@connectmego.org"],
      replyTo: "operations@connectmego.org",
      subject: "Reminder: Submit your Session Exit Form",
      idempotencyKey: "sef-reminder/a",
    });
    const claim = calls.find((c) => c.table === "session_reminders" && c.op === "insert");
    expect(claim?.payload).toEqual({
      recipient_id: "tutor-a",
      session_id: "a",
      message_id: null,
      description: SEF_REMINDER_DESCRIPTION,
    });
    const record = calls.find((c) => c.table === "session_reminders" && c.op === "update");
    expect(record?.payload).toEqual({ message_id: "msg-1" });
  });

  it("does not email a tutor whose only Zoom events predate a reschedule", async () => {
    sessions = [session("a", 30)];
    events = [tutorJoined("a", 30 + 7 * 24)];
    const result = await sendSefReminderEmails(NOW);
    expect(result).toMatchObject({ sent: 0 });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("waits until 24 hours after the session ends, not starts", async () => {
    // Started 24.5 h ago but ran 1 h, so it ended only 23.5 h ago.
    sessions = [session("a", 24.5)];
    events = [tutorJoined("a", 24.5)];
    const result = await sendSefReminderEmails(NOW);
    expect(result).toMatchObject({ sent: 0 });
    expect(calls.some((c) => c.table === "zoom_participant_events")).toBe(false);
  });

  it("skips tutors without an email and sessions already reminded or being reminded", async () => {
    sessions = [
      session("a", 30),
      session("b", 30),
      session("c", 30, { tutor: { id: "t", first_name: "Alex", last_name: "R", email: " " } }),
    ];
    events = [tutorJoined("a", 30), tutorJoined("b", 30), tutorJoined("c", 30)];
    claims = [
      { id: 1, session_id: "a", message_id: "msg-0", created_at: hoursAgo(2) },
      // No message id yet, but claimed a minute ago: another run is still sending it.
      { id: 2, session_id: "b", message_id: null, created_at: hoursAgo(1 / 60) },
    ];

    const result = await sendSefReminderEmails(NOW);

    expect(result).toEqual({ checked: 3, sent: 0, skipped: 3, failed: 0 });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("retries a claim a crashed run left unsent", async () => {
    sessions = [session("a", 30)];
    events = [tutorJoined("a", 30)];
    claims = [{ id: 7, session_id: "a", message_id: null, created_at: hoursAgo(1) }];

    const result = await sendSefReminderEmails(NOW);

    expect(result).toMatchObject({ sent: 1 });
    const release = calls.find((c) => c.table === "session_reminders" && c.op === "delete");
    expect(release?.filters).toEqual([
      ["eq", "id", 7],
      ["is", "message_id", null],
    ]);
    expect(sendMail.mock.calls[0][0].idempotencyKey).toBe("sef-reminder/a");
  });

  it("skips a session another run claimed first", async () => {
    sessions = [session("a", 30)];
    events = [tutorJoined("a", 30)];
    claimError = { code: "23505" };
    const result = await sendSefReminderEmails(NOW);
    expect(result).toEqual({ checked: 1, sent: 0, skipped: 1, failed: 0 });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("counts any other claim error as a failure", async () => {
    sessions = [session("a", 30)];
    events = [tutorJoined("a", 30)];
    claimError = { code: "500", message: "db down" };
    const result = await sendSefReminderEmails(NOW);
    expect(result).toEqual({ checked: 1, sent: 0, skipped: 0, failed: 1 });
    expect(logError).toHaveBeenCalled();
  });

  it("does not send when the form was submitted after the batch was read", async () => {
    sessions = [session("a", 30)];
    events = [tutorJoined("a", 30)];
    stillDue = false;

    const result = await sendSefReminderEmails(NOW);

    expect(result).toMatchObject({ sent: 0, failed: 0 });
    expect(sendMail).not.toHaveBeenCalled();
    expect(calls.find(isRecheck)!.filters).toEqual([
      ["eq", "id", "a"],
      ["eq", "tutor_id", "tutor-a"],
      ["eq", "date", sessions[0].date],
      ["in", "status", ["Active", "Unconfirmed"]],
      ["is", "session_exit_form", null],
    ]);
    const release = calls.find((c) => c.table === "session_reminders" && c.op === "delete");
    expect(release?.filters).toEqual([["eq", "id", 99]]);
  });

  it("releases the claim when the send fails so the next run retries", async () => {
    sessions = [session("a", 30)];
    events = [tutorJoined("a", 30)];
    sendMail.mockResolvedValue({ data: null, error: new Error("resend down") });

    const result = await sendSefReminderEmails(NOW);

    expect(result).toMatchObject({ sent: 0, failed: 1 });
    const release = calls.find((c) => c.table === "session_reminders" && c.op === "delete");
    expect(release?.filters).toEqual([["eq", "id", 99]]);
  });

  it("throws when the participation lookup fails", async () => {
    sessions = [session("a", 30)];
    respond = ((base) => (call: Call) =>
      call.table === "zoom_participant_events" ? { error: new Error("timeout") } : base(call))(
      respond,
    );
    await expect(sendSefReminderEmails(NOW)).rejects.toThrow("timeout");
    expect(sendMail).not.toHaveBeenCalled();
  });
});
