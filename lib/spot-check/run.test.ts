import { beforeEach, describe, expect, it, vi } from "vitest";

// ---------------------------------------------------------------------------------------
// A small in-memory Supabase: enough of the query builder for runSpotChecks, applying
// eq/in/gte/lte filters to real rows so the test exercises the job's actual queries.
// ---------------------------------------------------------------------------------------
type Row = Record<string, unknown>;
let db: Record<string, Row[]>;
let clock: Date;
let ids = 0;
/** Like Supabase's max_rows: a select returns at most this many rows. */
let maxRows = 1000;
/** Hook to change the database between the job reading a session and updating it. */
let beforeUpdate: ((table: string, patch: Row) => void) | null = null;
/** Inserts into this table fail the way Supabase reports errors. */
let failInsertInto: string | null = null;

function query(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  const orders: { col: string; asc: boolean }[] = [];
  let range: [number, number] | null = null;
  let payload: Row[] = [];
  let patch: Row = {};
  let upsertOpts: { onConflict?: string; ignoreDuplicates?: boolean } = {};
  let single = false;
  let maybe = false;
  const rows = () => (db[table] ??= []);

  const run = () => {
    if (op === "insert") {
      if (table === failInsertInto) return { data: null, error: { message: `${table} down` } };
      const inserted: Row[] = [];
      for (const r of payload) {
        if (
          table === "spot_checks" &&
          rows().some(
            (x) =>
              x.session_id === r.session_id &&
              x.checkpoint === r.checkpoint &&
              x.dry_run === r.dry_run,
          )
        ) {
          return { data: null, error: { code: "23505", message: "duplicate" } };
        }
        const row = {
          id: `id-${++ids}`,
          created_at: clock.toISOString(),
          hour_revoked: false,
          strike_removed_at: null,
          locked: false,
          details: {},
          ...r,
        };
        rows().push(row);
        inserted.push(row);
      }
      return { data: single ? inserted[0] : inserted, error: null };
    }
    if (op === "upsert") {
      const keys = (upsertOpts.onConflict ?? "id").split(",");
      for (const r of payload) {
        const found = rows().find((x) => keys.every((k) => x[k] === r[k]));
        if (found && !upsertOpts.ignoreDuplicates) Object.assign(found, r);
        if (!found) {
          rows().push({
            id: `id-${++ids}`,
            created_at: clock.toISOString(),
            hour_revoked: false,
            strike_removed_at: null,
            locked: false,
            ...r,
          });
        }
      }
      return { data: null, error: null };
    }
    if (op === "update") beforeUpdate?.(table, patch);
    const matched = rows().filter((r) => filters.every((f) => f(r)));
    if (op === "update") {
      matched.forEach((r) => Object.assign(r, patch));
      return { data: matched.map((r) => ({ id: r.id })), error: null };
    }
    if (op === "delete") {
      db[table] = rows().filter((r) => !matched.includes(r));
      return { data: null, error: null };
    }
    if (single || maybe) return { data: matched[0] ?? null, error: null };
    const sorted = [...matched].sort((a, b) => {
      for (const { col, asc } of orders) {
        const x = String(a[col] ?? "");
        const y = String(b[col] ?? "");
        if (x !== y) return (x < y ? -1 : 1) * (asc ? 1 : -1);
      }
      return 0;
    });
    const page = range ? sorted.slice(range[0], range[1] + 1) : sorted;
    return { data: page.slice(0, maxRows), error: null };
  };

  const b: Record<string, unknown> = {
    select: () => b,
    order: (col: string, o: { ascending?: boolean } = {}) => (
      orders.push({ col, asc: o.ascending !== false }),
      b
    ),
    range: (from: number, to: number) => ((range = [from, to]), b),
    delete: () => ((op = "delete"), b),
    eq: (col: string, v: unknown) => (filters.push((r) => r[col] === v), b),
    in: (col: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[col])), b),
    not: (col: string, _is: "is", v: null) => (filters.push((r) => (r[col] ?? null) !== v), b),
    gte: (col: string, v: string) => (filters.push((r) => String(r[col]) >= v), b),
    lte: (col: string, v: string) => (filters.push((r) => String(r[col]) <= v), b),
    single: () => ((single = true), b),
    maybeSingle: () => ((maybe = true), b),
    insert: (p: Row | Row[]) => ((op = "insert"), (payload = [p].flat()), b),
    update: (p: Row) => ((op = "update"), (patch = p), b),
    upsert: (p: Row | Row[], o = {}) => (
      (op = "upsert"),
      (payload = [p].flat()),
      (upsertOpts = o),
      b
    ),
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(run()).then(resolve),
  };
  return b;
}

const sendMail = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createAdminClient: async () => ({ from: (t: string) => query(t) }),
}));
vi.mock("@/lib/email/mailer", () => ({ sendMail: (...a: unknown[]) => sendMail(...a) }));
vi.mock("@/lib/posthog", () => ({ logError: vi.fn() }));

const { runSpotChecks } = await import("./run");

// ---------------------------------------------------------------------------------------
const NOW = new Date("2026-12-04T15:00:00.000Z");
const TUE = "2026-12-01T21:00:00.000Z"; // 4:00 PM ET
const at = (iso: string, minutes: number) =>
  new Date(new Date(iso).getTime() + minutes * 60_000).toISOString();

const tutor = {
  id: "tutor-sam",
  first_name: "Sam",
  last_name: "Lee",
  email: "sam@connectme.org",
  parent_email: null,
};
const student = {
  id: "student-jamie",
  first_name: "Jamie",
  last_name: "Park",
  email: "jamie@school.org",
  parent_email: null,
};

function session(id: string, over: Row = {}): Row {
  return {
    id,
    date: TUE,
    duration: 1,
    status: "Unconfirmed",
    tutor_id: tutor.id,
    student_id: student.id,
    meeting_id: "meeting-1",
    session_exit_form: null,
    cancelled_at: null,
    ...over,
  };
}

let eventId = 0;
function zoom(
  sessionId: string,
  who: "tutor" | "student" | { name: string; email?: string },
  from: number,
  to: number,
  start = TUE,
) {
  const p =
    who === "tutor"
      ? { name: "Sam Lee", email: tutor.email }
      : who === "student"
        ? { name: "Jamie P", email: "" }
        : { name: who.name, email: who.email ?? "" };
  const pid = `${sessionId}-${p.name}`;
  return [
    {
      id: `e${++eventId}`,
      session_id: sessionId,
      participant_id: pid,
      name: p.name,
      email: p.email,
      action: "joined",
      timestamp: at(start, from),
    },
    {
      id: `e${++eventId}`,
      session_id: sessionId,
      participant_id: pid,
      name: p.name,
      email: p.email,
      action: "left",
      timestamp: at(start, to),
    },
  ];
}

function seed(sessions: Row[], events: Row[] = [], extra: Partial<typeof db> = {}) {
  db = {
    Sessions: sessions,
    Profiles: [tutor, student],
    zoom_participant_events: [
      // Another session that day had Zoom data, so Zoom was working.
      ...zoom("other-session", "tutor", 0, 60),
      ...events,
    ],
    spot_checks: [],
    zoom_identities: [],
    tickets: [],
    spot_check_cc: [{ weekday: 2, emails: ["tuesday@connectmego.org"] }],
    ...extra,
  };
  db.Sessions.push(
    session("other-session", { status: "Complete", tutor_id: "t2", student_id: "s2" }),
  );
}

const rowFor = (sessionId: string, checkpoint = "zoom") =>
  db.spot_checks.find((r) => r.session_id === sessionId && r.checkpoint === checkpoint);
const statusOf = (sessionId: string) => db.Sessions.find((s) => s.id === sessionId)?.status;

beforeEach(() => {
  clock = NOW;
  vi.stubEnv("OPERATIONS_EMAIL", "operations@connectmego.org");
  sendMail.mockReset();
  sendMail.mockResolvedValue({ data: { id: "msg" }, error: null });
});

describe("runSpotChecks", () => {
  it("leaves a held session alone", async () => {
    seed(
      [session("held", { status: "Complete" })],
      [...zoom("held", "tutor", 0, 60), ...zoom("held", "student", 5, 55)],
    );
    const summary = await runSpotChecks({ dryRun: false, now: NOW });
    expect(rowFor("held")).toMatchObject({ outcome: "held", email_type: null });
    expect(sendMail).not.toHaveBeenCalled();
    expect(summary.outcomes).toEqual({ held: 1 });
  });

  it("emails both people, CC'ing operations and the day's checker, when no session happened", async () => {
    seed([session("missed")]);
    await runSpotChecks({ dryRun: false, now: NOW });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ["sam@connectme.org", "jamie@school.org"],
        cc: ["operations@connectmego.org", "tuesday@connectmego.org"],
        replyTo: "operations@connectmego.org",
        subject: "Tutoring Session Did Not Happen - 12/01/26 - Tuesday",
      }),
    );
    expect(rowFor("missed")).toMatchObject({ outcome: "did_not_happen", email_message_id: "msg" });
  });

  it("revokes a Complete hour when the student never came, and records the prior status", async () => {
    seed([session("complete", { status: "Complete" })], zoom("complete", "tutor", 0, 25));
    const summary = await runSpotChecks({ dryRun: false, now: NOW });
    expect(statusOf("complete")).toBe("Hour Revoked");
    expect(rowFor("complete")).toMatchObject({
      outcome: "revoke_marked_complete",
      prior_status: "Complete",
      hour_revoked: true,
      email_type: "revoke_marked_complete",
    });
    expect(summary.hoursRevoked).toBe(1);
  });

  it("strikes a tutor no-show and opens a ticket at the third active strike", async () => {
    const earlier = (n: number) => ({
      id: `old-${n}`,
      created_at: "2026-11-20T00:00:00.000Z",
      session_id: `old-session-${n}`,
      tutor_id: tutor.id,
      checkpoint: "zoom",
      outcome: "tutor_no_show",
      strike_given: true,
      strike_removed_at: null,
      hour_revoked: false,
      locked: false,
      dry_run: false,
      details: {},
    });
    seed([session("noshow")], zoom("noshow", "student", 0, 20), {});
    db.spot_checks.push(earlier(1), earlier(2));
    const summary = await runSpotChecks({ dryRun: false, now: NOW });
    expect(rowFor("noshow")).toMatchObject({ outcome: "tutor_no_show", strike_given: true });
    expect(db.tickets).toHaveLength(1);
    expect(db.tickets[0]).toMatchObject({
      source: "system",
      user_id: null,
      profile_id: tutor.id,
      urgency: "high",
      subject: "Sam Lee has 3 active strikes",
    });
    expect(rowFor("noshow")?.ticket_id).toBe(db.tickets[0].id);
    expect(summary).toMatchObject({ strikes: 1, tickets: 1 });
  });

  it("sends a session with an unidentifiable participant to operations, with no penalty", async () => {
    seed(
      [session("unknown", { status: "Complete" })],
      [...zoom("unknown", "tutor", 0, 60), ...zoom("unknown", { name: "iPhone (7)" }, 2, 58)],
    );
    await runSpotChecks({ dryRun: false, now: NOW });
    expect(rowFor("unknown")).toMatchObject({ outcome: "ops_review", email_type: null });
    expect(statusOf("unknown")).toBe("Complete");
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("warns on a first late cancel and strikes on the second", async () => {
    seed([
      session("late-1", {
        date: "2026-11-24T21:00:00.000Z",
        status: "Cancelled",
        session_exit_form: "Student cancelled with prior notice",
        cancelled_at: "2026-11-24T22:00:00.000Z",
      }),
      session("late-2", {
        status: "Cancelled",
        session_exit_form: "I am cancelling with prior notice",
        cancelled_at: at(TUE, 30),
      }),
    ]);
    const summary = await runSpotChecks({ dryRun: false, now: NOW });
    expect(rowFor("late-1", "cancel")).toMatchObject({
      outcome: "late_cancel_warning",
      strike_given: false,
    });
    expect(rowFor("late-2", "cancel")).toMatchObject({
      outcome: "late_cancel_strike",
      strike_given: true,
    });
    expect(sendMail.mock.calls.map((c) => c[0].subject)).toEqual([
      "Late Cancellation Warning - 11/24/26 - Tuesday",
      "Late Cancellation Strike - 12/01/26 - Tuesday",
    ]);
    expect(summary.strikes).toBe(1);
  });

  it("emails a tutor about an emergency cancel, without a strike", async () => {
    seed([
      session("emergency", {
        status: "Cancelled",
        session_exit_form: "Last Minute Emergency",
        cancelled_at: at(TUE, -60),
      }),
    ]);
    await runSpotChecks({ dryRun: false, now: NOW });
    expect(rowFor("emergency", "cancel")).toMatchObject({
      outcome: "emergency",
      strike_given: false,
      email_type: "emergency",
    });
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("ignores cancellations made before the session started, and the student's own", async () => {
    seed([
      session("early", {
        status: "Cancelled",
        session_exit_form: "Student cancelled with prior notice",
        cancelled_at: at(TUE, -600),
      }),
      session("by-student", {
        status: "Cancelled",
        session_exit_form: "I'm sick",
        cancelled_at: at(TUE, 30),
      }),
    ]);
    await runSpotChecks({ dryRun: false, now: NOW });
    expect(db.spot_checks).toEqual([]);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("never touches a locked session", async () => {
    seed([session("locked", { status: "Complete" })], zoom("locked", "tutor", 0, 5));
    db.spot_checks.push({
      id: "lock",
      created_at: NOW.toISOString(),
      session_id: "locked",
      tutor_id: tutor.id,
      checkpoint: "zoom",
      outcome: "revoke_no_wait",
      locked: true,
      dry_run: false,
      strike_given: false,
      hour_revoked: false,
      strike_removed_at: null,
      details: {},
    });
    await runSpotChecks({ dryRun: false, now: NOW });
    expect(statusOf("locked")).toBe("Complete");
    expect(db.spot_checks).toHaveLength(1);
  });

  it("in dry run, logs the decision but emails, revokes and tickets nothing", async () => {
    seed([session("dry", { status: "Complete" })], zoom("dry", "tutor", 0, 5));
    const summary = await runSpotChecks({ dryRun: true, now: NOW });
    expect(rowFor("dry")).toMatchObject({
      outcome: "revoke_no_wait",
      dry_run: true,
      hour_revoked: false,
    });
    expect(statusOf("dry")).toBe("Complete");
    expect(sendMail).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ dryRun: true, hoursRevoked: 0, emailsSent: 0 });
  });

  it("does nothing twice when it runs again", async () => {
    seed([session("missed")]);
    await runSpotChecks({ dryRun: false, now: NOW });
    await runSpotChecks({ dryRun: false, now: NOW });
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(db.spot_checks).toHaveLength(1);
  });

  it("revokes an hour claimed by a late exit form after a failed first check", async () => {
    seed([session("later")], zoom("later", "tutor", 0, 3));
    await runSpotChecks({ dryRun: false, now: NOW }); // no form yet: did_not_happen
    db.Sessions.find((s) => s.id === "later")!.status = "Student Did Not Attend";
    clock = new Date(NOW.getTime() + 86_400_000);
    await runSpotChecks({ dryRun: false, now: clock });
    expect(rowFor("later", "revoke")).toMatchObject({
      outcome: "revoke_no_wait",
      hour_revoked: true,
    });
    expect(statusOf("later")).toBe("Hour Revoked");
  });

  it("waits a day after the session ends before checking it", async () => {
    seed([session("recent", { date: "2026-12-04T05:00:00.000Z" })]);
    await runSpotChecks({ dryRun: false, now: NOW });
    expect(db.spot_checks).toEqual([]);
  });

  it("remembers a Zoom account matched by email, but not one matched by name", async () => {
    seed(
      [session("held", { status: "Complete" })],
      [
        ...zoom("held", "tutor", 0, 60),
        ...zoom("held", { name: "Jamie Park", email: "parent@gmail.com" }, 0, 60),
      ],
    );
    await runSpotChecks({ dryRun: false, now: NOW });
    expect(db.zoom_identities).toEqual([
      expect.objectContaining({
        zoom_email: "sam@connectme.org",
        profile_id: tutor.id,
        source: "email_match",
      }),
    ]);
  });

  it("stops sending at the email limit and leaves the rest for the next run", async () => {
    seed([session("a"), session("b"), session("c")]);
    const summary = await runSpotChecks({ dryRun: false, now: NOW, maxEmails: 2 });
    expect(sendMail).toHaveBeenCalledTimes(2);
    expect(summary.deferred).toBeGreaterThan(0);
    expect(rowFor("c")).toBeUndefined();
  });
  it("reads past Supabase's row cap instead of silently dropping rows", async () => {
    maxRows = 2;
    try {
      // 4 sessions and 16 Zoom events: every list is longer than one capped page.
      seed(
        ["a", "b", "c", "d"].map((id) => session(id, { status: "Complete" })),
        ["a", "b", "c", "d"].flatMap((id) => [
          ...zoom(id, "tutor", 0, 60),
          ...zoom(id, "student", 0, 60),
        ]),
      );
      const summary = await runSpotChecks({ dryRun: false, now: NOW });
      // Without paging, only the first 2 sessions would have been read.
      expect(summary.outcomes.held).toBe(4);
      expect(sendMail).not.toHaveBeenCalled();
    } finally {
      maxRows = 1000;
    }
  });

  it("doesn't email about a removed hour when the exit form changed mid-run", async () => {
    seed([session("moving", { status: "Complete" })], zoom("moving", "tutor", 0, 5));
    // The tutor changes the exit form just before the job revokes.
    beforeUpdate = (table, patch) => {
      if (table === "Sessions" && patch.status === "Hour Revoked") {
        db.Sessions.find((x) => x.id === "moving")!.status = "Student Did Not Attend";
      }
    };
    try {
      await runSpotChecks({ dryRun: false, now: NOW });
    } finally {
      beforeUpdate = null;
    }
    expect(sendMail).not.toHaveBeenCalled();
    expect(rowFor("moving")).toBeUndefined(); // claim given back
    expect(statusOf("moving")).toBe("Student Did Not Attend");

    // The next run decides from the new status.
    await runSpotChecks({ dryRun: false, now: NOW });
    expect(rowFor("moving")).toMatchObject({ outcome: "revoke_no_wait", hour_revoked: true });
  });

  it("stops starting sessions when the time budget runs out", async () => {
    seed([session("a"), session("b")]);
    const summary = await runSpotChecks({ dryRun: false, now: NOW, timeBudgetMs: -1 });
    expect(summary.deferred).toBeGreaterThan(0);
    expect(db.spot_checks).toEqual([]);
  });

  it("skips sessions from before the go-live date", async () => {
    seed([session("before-go-live")]);
    await runSpotChecks({ dryRun: false, now: NOW, since: new Date("2026-12-02T00:00:00Z") });
    expect(rowFor("before-go-live")).toBeUndefined();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("holds a 30-minute session to 15 minutes together, not 30", async () => {
    seed(
      [session("short", { status: "Complete", duration: 0.5 })],
      [...zoom("short", "tutor", 0, 30), ...zoom("short", "student", 8, 30)],
    );
    await runSpotChecks({ dryRun: false, now: NOW });
    expect(rowFor("short")).toMatchObject({ outcome: "held" });
    expect(statusOf("short")).toBe("Complete");
  });

  it("still emails when opening the operations ticket fails", async () => {
    const strike = (id: string) => ({
      id,
      session_id: `old-${id}`,
      tutor_id: tutor.id,
      checkpoint: "zoom",
      dry_run: false,
      outcome: "tutor_no_show",
      strike_given: true,
      strike_removed_at: null,
      created_at: "2026-11-20T12:00:00.000Z",
    });
    seed([session("third")], zoom("third", "student", 0, 20), {
      spot_checks: [strike("s1"), strike("s2")],
    });
    failInsertInto = "tickets";
    try {
      await runSpotChecks({ dryRun: false, now: NOW });
    } finally {
      failInsertInto = null;
    }
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(rowFor("third")).toMatchObject({ outcome: "tutor_no_show" });
    expect(rowFor("third")?.ticket_id).toBeUndefined();
    expect(db.tickets).toEqual([]);
  });

  it("sends a claimed hour with no Zoom data to operations, not a revoke", async () => {
    seed([session("no-data", { status: "Complete" })]);
    await runSpotChecks({ dryRun: false, now: NOW });
    expect(rowFor("no-data")).toMatchObject({ outcome: "ops_review", hour_revoked: false });
    expect(statusOf("no-data")).toBe("Complete");
    expect(sendMail).not.toHaveBeenCalled();
  });

  describe("when an email fails", () => {
    const failed = { data: null, error: { name: "application_error", message: "Resend down" } };
    const run = () => runSpotChecks({ dryRun: false, now: NOW });

    it("sends the same email on the next run, once, and records it", async () => {
      seed([session("complete", { status: "Complete" })], zoom("complete", "tutor", 0, 25));
      sendMail.mockResolvedValueOnce(failed);
      await run();
      expect(rowFor("complete")).toMatchObject({
        hour_revoked: true,
        email_type: expect.any(String),
      });
      expect(String(rowFor("complete")?.email_error)).toContain("Resend down");

      await run();
      await run();
      expect(sendMail).toHaveBeenCalledTimes(2);
      const [first, second] = sendMail.mock.calls.map((c) => c[0]);
      expect(second).toEqual(first);
      expect(first.idempotencyKey).toBe(`spot-check/${rowFor("complete")?.id}`);
      expect(rowFor("complete")).toMatchObject({
        email_error: null,
        email_message_id: "msg",
        email_sent_at: expect.any(String),
      });
    });

    it("gives up after three attempts", async () => {
      seed([session("missed")]);
      sendMail.mockResolvedValue(failed);
      for (let i = 0; i < 5; i++) await run();
      expect(sendMail).toHaveBeenCalledTimes(3);
      expect(String(rowFor("missed")?.email_error)).toContain("Resend down");
    });

    it("doesn't resend once operations lock the session or its status changes", async () => {
      seed([session("locked"), session("changed")]);
      sendMail.mockResolvedValue(failed);
      await run();
      expect(sendMail).toHaveBeenCalledTimes(2);
      rowFor("locked")!.locked = true;
      db.Sessions.find((s) => s.id === "changed")!.status = "Rescheduled";
      await run();
      expect(sendMail).toHaveBeenCalledTimes(2);
    });
  });

  it("keeps counting emergencies when their ticket can't be opened, and retries on the next", async () => {
    const emergency = (id: string, date: string) =>
      session(id, {
        date,
        status: "Cancelled",
        session_exit_form: "Last Minute Emergency",
        cancelled_at: at(date, -60),
      });
    seed([
      emergency("e1", "2026-11-24T21:00:00.000Z"),
      emergency("e2", "2026-11-25T21:00:00.000Z"),
      emergency("e3", "2026-11-26T21:00:00.000Z"),
    ]);
    failInsertInto = "tickets";
    try {
      await runSpotChecks({ dryRun: false, now: NOW });
    } finally {
      failInsertInto = null;
    }
    expect(rowFor("e3", "cancel")).toMatchObject({
      outcome: "emergency",
      details: expect.objectContaining({ ticketError: "tickets down" }),
    });

    db.Sessions.push(emergency("e4", TUE));
    await runSpotChecks({ dryRun: false, now: NOW });
    expect(rowFor("e4", "cancel")).toMatchObject({ outcome: "emergency_ticket" });
    expect(db.tickets).toHaveLength(1);
  });
});
