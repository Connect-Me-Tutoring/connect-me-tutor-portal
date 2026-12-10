import { beforeEach, describe, expect, it, vi } from "vitest";

// ---------------------------------------------------------------------------------------
// A small in-memory Supabase: enough of the query builder for runSpotChecks, applying
// eq/in/gte/lte filters to real rows so the test exercises the job's actual queries.
// ---------------------------------------------------------------------------------------
type Row = Record<string, unknown>;
let db: Record<string, Row[]>;
let clock: Date;
let ids = 0;

function query(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let op: "select" | "insert" | "update" | "upsert" = "select";
  let payload: Row[] = [];
  let patch: Row = {};
  let upsertOpts: { onConflict?: string; ignoreDuplicates?: boolean } = {};
  let single = false;
  let maybe = false;
  const rows = () => (db[table] ??= []);

  const run = () => {
    if (op === "insert") {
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
      const key = upsertOpts.onConflict ?? "id";
      for (const r of payload) {
        const found = rows().find((x) => x[key] === r[key]);
        if (found && !upsertOpts.ignoreDuplicates) Object.assign(found, r);
        if (!found) rows().push({ id: `id-${++ids}`, ...r });
      }
      return { data: null, error: null };
    }
    const matched = rows().filter((r) => filters.every((f) => f(r)));
    if (op === "update") {
      matched.forEach((r) => Object.assign(r, patch));
      return { data: matched.map((r) => ({ id: r.id })), error: null };
    }
    if (single || maybe) return { data: matched[0] ?? null, error: null };
    return { data: matched, error: null };
  };

  const b: Record<string, unknown> = {
    select: () => b,
    order: () => b,
    eq: (col: string, v: unknown) => (filters.push((r) => r[col] === v), b),
    in: (col: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[col])), b),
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
});
