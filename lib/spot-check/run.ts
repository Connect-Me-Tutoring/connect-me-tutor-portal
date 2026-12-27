import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatInTimeZone } from "date-fns-tz";
import { createAdminClient } from "@/lib/supabase/server";
import { Table } from "@/lib/supabase/tables";
import { logError } from "@/lib/posthog";
import {
  normalizeZoomParticipationEvents,
  type RawZoomParticipantEvent,
} from "@/lib/zoom/participation-normalize";
import type { Database } from "@/types/database.types";
import { parseCancelReason } from "./cancel-reason";
import {
  decideCancel,
  decideRevokeRecheck,
  decideZoom,
  heldMinutesFor,
  HOUR_STATUSES,
  type Decision,
  type SpotCheckEmailType,
  type ZoomCheckInput,
} from "./decide";
import { sessionDayLabel, sessionTimeLabel, SPOT_CHECK_TIME_ZONE } from "./email-content";
import { identifyParticipants, type ExpectedPerson, type ParticipantRole } from "./identify";
import { computeZoomMinutes } from "./overlap";
import { SPOT_CHECK_RULES as RULES } from "./rules";
import { sendSpotCheckEmail } from "./send-email";
import type { SpotCheckEmailProps } from "@/components/emails/spot-check/spot-check-email";

type SessionStatus = Database["public"]["Enums"]["session_status"];
type Checkpoint = "zoom" | "revoke" | "cancel";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** How far back the job looks, so a late exit form or a missed run is still caught. */
const LOOKBACK_DAYS = 14;
/** A session's Zoom check waits this long after it ends, giving tutors time for the form. */
const ZOOM_CHECK_DELAY_HOURS = 24;
/** First-check outcomes that a later exit form can still turn into a revoke. */
const RECHECKED_OUTCOMES = new Set(["too_short", "did_not_happen", "tutor_no_show"]);
/** Caps one run's emails; the rest go out the next day. */
const DEFAULT_MAX_EMAILS = 40;
/** Times one email is tried, across daily runs, before it's left as failed in the tab. */
const MAX_EMAIL_ATTEMPTS = 3;
/**
 * Stops starting new sessions after this long, so the function is never killed partway
 * through a session (after its row is claimed but before its email goes out). What's left
 * is picked up by the next run.
 */
const DEFAULT_TIME_BUDGET_MS = 45_000;
/** Supabase returns at most 1,000 rows per request (max_rows); every read pages past it. */
const PAGE_SIZE = 1000;
/** Strikes last 3 months and counters 60 days, so older history never changes a decision. */
const HISTORY_DAYS = 100;
/** Decisions with nothing to send or change are written in batches of this many. */
const QUIET_BATCH = 200;

type SessionRow = {
  id: string;
  date: string;
  duration: number | null;
  status: SessionStatus;
  tutor_id: string | null;
  student_id: string | null;
  meeting_id: string | null;
  session_exit_form: string | null;
  cancelled_at: string | null;
};

type ProfileRow = {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  parent_email: string | null;
};

type SpotCheckRow = {
  id: string;
  created_at: string;
  session_id: string;
  tutor_id: string | null;
  checkpoint: Checkpoint;
  outcome: string;
  details: Record<string, unknown> | null;
  hour_revoked: boolean;
  strike_given: boolean;
  strike_removed_at: string | null;
  locked: boolean;
  dry_run: boolean;
  email_type: SpotCheckEmailType | null;
  email_error: string | null;
  email_sent_at: string | null;
};

const SPOT_CHECK_COLUMNS =
  "id, created_at, session_id, tutor_id, checkpoint, outcome, details, hour_revoked, strike_given, strike_removed_at, locked, dry_run, email_type, email_error, email_sent_at";

/** Saved in a row's details when its email fails, so a later run can send it again. */
type EmailRetry = {
  attempts: number;
  recipients: Decision<string>["recipients"];
  content: Omit<SpotCheckEmailProps, "type" | "isPreview" | "logoUrl">;
};

const recipientsOf = (
  tutor: ProfileRow,
  student: ProfileRow,
  recipients: Decision<string>["recipients"],
) =>
  recipients === "tutor_and_student"
    ? [tutor.email, student.email || student.parent_email]
    : [tutor.email];

type ZoomEventRow = RawZoomParticipantEvent & { session_id: string };

/** A tutor's strike and counter history, updated as this run adds to it. */
type TutorHistory = {
  strikes: Date[];
  /** Late cancels since the last late-cancel strike. */
  lateCancels: { at: Date; sessionDay: string; studentFirstName: string }[];
  /** Emergency cancels since the last emergency ticket. */
  emergencies: Date[];
};

export type SpotCheckRunSummary = {
  dryRun: boolean;
  checked: number;
  outcomes: Record<string, number>;
  emailsSent: number;
  emailErrors: number;
  hoursRevoked: number;
  strikes: number;
  tickets: number;
  /** Sessions left for the next run because this one hit the email limit. */
  deferred: number;
};

const chunk = <T>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, i * size + size),
  );

const etDate = (date: Date) => formatInTimeZone(date, SPOT_CHECK_TIME_ZONE, "yyyy-MM-dd");

type Page = PromiseLike<{ data: unknown[] | null; error: unknown }>;

/**
 * Every row of a query, a page at a time. `page` must order by a unique column. Pages until
 * one comes back empty, so a server cap below PAGE_SIZE can't silently cut the list short.
 */
async function fetchAll<T>(page: (from: number, to: number) => Page): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ;) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    if (!data || data.length === 0) return rows;
    rows.push(...(data as T[]));
    from += data.length;
  }
}

async function selectIn<T>(
  supabase: SupabaseClient,
  table: string,
  columns: string,
  column: string,
  values: string[],
  options: { orderBy: string; since?: { column: string; value: string } },
): Promise<T[]> {
  const rows: T[] = [];
  for (const part of chunk([...new Set(values)], 100)) {
    if (part.length === 0) continue;
    rows.push(
      ...(await fetchAll<T>((from, to) => {
        let q = supabase.from(table).select(columns).in(column, part);
        if (options.since) q = q.gte(options.since.column, options.since.value);
        return q.order(options.orderBy).range(from, to);
      })),
    );
  }
  return rows;
}

function buildHistory(rows: SpotCheckRow[]): Map<string, TutorHistory> {
  const byTutor = new Map<string, TutorHistory>();
  const sorted = [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at));
  for (const row of sorted) {
    if (!row.tutor_id) continue;
    const h = byTutor.get(row.tutor_id) ?? emptyHistory();
    byTutor.set(row.tutor_id, h);
    const at = new Date(row.created_at);
    if (row.strike_given && !row.strike_removed_at) h.strikes.push(at);
    if (row.outcome === "late_cancel_warning") {
      h.lateCancels.push({
        at,
        sessionDay: String(row.details?.sessionDay ?? ""),
        studentFirstName: String(row.details?.studentFirstName ?? ""),
      });
    }
    if (row.outcome === "late_cancel_strike") h.lateCancels = [];
    if (row.outcome === "emergency") h.emergencies.push(at);
    if (row.outcome === "emergency_ticket") h.emergencies = [];
  }
  return byTutor;
}

const emptyHistory = (): TutorHistory => ({ strikes: [], lateCancels: [], emergencies: [] });

function activeStrikes(h: TutorHistory, now: Date): number {
  const since = new Date(now);
  since.setMonth(since.getMonth() - RULES.strikeMonths);
  return h.strikes.filter((d) => d > since).length;
}

const withinCounterWindow = (d: Date, now: Date) =>
  now.getTime() - d.getTime() <= RULES.counterWindowDays * DAY;

/**
 * Runs every automated spot check that's due. Safe to run more than once a day: every
 * step is claimed with a unique spot_checks row before it emails or changes a session.
 *
 * In dry run it decides and logs everything (dry_run rows) but sends no email, changes no
 * session and opens no ticket.
 */
export async function runSpotChecks(options: {
  dryRun: boolean;
  now?: Date;
  maxEmails?: number;
  /** Sessions that started before this are never checked (the go-live date). */
  since?: Date | null;
  timeBudgetMs?: number;
}): Promise<SpotCheckRunSummary> {
  const { dryRun } = options;
  const now = options.now ?? new Date();
  const maxEmails = options.maxEmails ?? DEFAULT_MAX_EMAILS;
  const startedAt = Date.now();
  const timeBudgetMs = options.timeBudgetMs ?? DEFAULT_TIME_BUDGET_MS;
  const lookbackStart = new Date(now.getTime() - LOOKBACK_DAYS * DAY);
  const from =
    options.since && options.since.getTime() > lookbackStart.getTime()
      ? options.since
      : lookbackStart;
  const supabase = (await createAdminClient()) as unknown as SupabaseClient;

  const summary: SpotCheckRunSummary = {
    dryRun,
    checked: 0,
    outcomes: {},
    emailsSent: 0,
    emailErrors: 0,
    hoursRevoked: 0,
    strikes: 0,
    tickets: 0,
    deferred: 0,
  };

  // 1. Sessions in the lookback window.
  const sessionRows = await fetchAll<SessionRow>((rangeFrom, rangeTo) =>
    supabase
      .from(Table.Sessions)
      .select(
        "id, date, duration, status, tutor_id, student_id, meeting_id, session_exit_form, cancelled_at",
      )
      .gte("date", from.toISOString())
      .lte("date", now.toISOString())
      .order("date", { ascending: true })
      .order("id", { ascending: true })
      .range(rangeFrom, rangeTo),
  );
  const sessions = sessionRows.filter((s) => s.tutor_id && s.student_id);
  if (sessions.length === 0) return summary;
  const sessionIds = sessions.map((s) => s.id);

  // 2. What's already been checked, and locked sessions (operations undid a decision).
  const existing = await selectIn<SpotCheckRow>(
    supabase,
    "spot_checks",
    SPOT_CHECK_COLUMNS,
    "session_id",
    sessionIds,
    { orderBy: "id" },
  );
  const locked = new Set(existing.filter((r) => r.locked).map((r) => r.session_id));
  const done = new Map<string, SpotCheckRow>();
  for (const row of existing) {
    if (row.dry_run === dryRun) done.set(`${row.session_id}:${row.checkpoint}`, row);
  }

  // 3. People, their known Zoom accounts, and each tutor's strike history.
  const personIds = sessions.flatMap((s) => [s.tutor_id!, s.student_id!]);
  const profiles = new Map(
    (
      await selectIn<ProfileRow>(
        supabase,
        Table.Profiles,
        "id, first_name, last_name, email, parent_email",
        "id",
        personIds,
        { orderBy: "id" },
      )
    ).map((p) => [p.id, p]),
  );
  const identities = await selectIn<{ profile_id: string; zoom_email: string }>(
    supabase,
    "zoom_identities",
    "profile_id, zoom_email",
    "profile_id",
    personIds,
    { orderBy: "zoom_email" },
  );
  const knownIdentities = new Map(identities.map((i) => [i.zoom_email, i.profile_id]));

  const tutorIds = [...new Set(sessions.map((s) => s.tutor_id!))];
  const historyRows = (
    await selectIn<SpotCheckRow>(
      supabase,
      "spot_checks",
      SPOT_CHECK_COLUMNS,
      "tutor_id",
      tutorIds,
      {
        orderBy: "id",
        since: {
          column: "created_at",
          value: new Date(now.getTime() - HISTORY_DAYS * DAY).toISOString(),
        },
      },
    )
  ).filter((r) => r.dry_run === dryRun);
  const history = buildHistory(historyRows);
  const historyFor = (tutorId: string) => {
    if (!history.has(tutorId)) history.set(tutorId, emptyHistory());
    return history.get(tutorId)!;
  };

  // 4. Zoom attendance, and which days Zoom was recording at all.
  const zoomEvents = await selectIn<ZoomEventRow>(
    supabase,
    "zoom_participant_events",
    "id, participant_id, name, email, action, timestamp, session_id",
    "session_id",
    sessionIds,
    { orderBy: "id" },
  );
  const eventsBySession = new Map<string, ZoomEventRow[]>();
  for (const event of zoomEvents) {
    eventsBySession.set(event.session_id, [
      ...(eventsBySession.get(event.session_id) ?? []),
      event,
    ]);
  }
  const daysWithZoom = new Map<string, Set<string>>();
  for (const s of sessions) {
    if (!eventsBySession.has(s.id)) continue;
    const day = etDate(new Date(s.date));
    daysWithZoom.set(day, new Set([...(daysWithZoom.get(day) ?? []), s.id]));
  }

  const person = (p: ProfileRow): ExpectedPerson => ({
    profileId: p.id,
    firstName: p.first_name,
    lastName: p.last_name,
    email: p.email,
  });

  function zoomInput(s: SessionRow, tutor: ProfileRow, student: ProfileRow, strikes: number) {
    const start = new Date(s.date);
    const end = new Date(start.getTime() + (s.duration || 1) * HOUR);
    const rows = eventsBySession.get(s.id) ?? [];
    const { events, participantSummaries } = normalizeZoomParticipationEvents(rows, {
      sessionStart: start,
      sessionEnd: end,
      now,
    });
    const matches = identifyParticipants(
      { tutor: person(tutor), student: person(student) },
      participantSummaries.map((p) => ({ id: p.id, name: p.name, email: p.email })),
      knownIdentities,
    );
    const roles = new Map<string, ParticipantRole>(matches.map((m) => [m.id, m.role]));
    const minutes = computeZoomMinutes(events, roles, { start, end });
    const otherSessionsThatDay = [...(daysWithZoom.get(etDate(start)) ?? [])].filter(
      (id) => id !== s.id,
    );
    const input: ZoomCheckInput = {
      status: s.status,
      hasZoomData: rows.length > 0,
      meetingLinked: Boolean(s.meeting_id),
      zoomWorkingThatDay: otherSessionsThatDay.length > 0,
      ...minutes,
      activeStrikes: strikes,
      scheduledMinutes: Math.round((s.duration || 1) * 60),
    };
    const participants = participantSummaries.map((p) => ({
      name: p.name,
      email: p.email || null,
      role: roles.get(p.id),
      matchedBy: matches.find((m) => m.id === p.id)?.matchedBy ?? null,
    }));
    const learn = matches
      .filter((m) => m.learnEmail)
      .map((m) => ({
        email: m.learnEmail!,
        profileId: m.role === "tutor" ? tutor.id : student.id,
      }));
    return { input, participants, learn };
  }

  // Decisions with nothing to send or change, and Zoom emails to learn, written in batches.
  const quietRows: Record<string, unknown>[] = [];
  const pendingLearn = new Map<string, string>();

  async function flushQuiet() {
    if (quietRows.length > 0) {
      const batch = quietRows.splice(0);
      const { error } = await supabase
        .from("spot_checks")
        .upsert(batch, { onConflict: "session_id,checkpoint,dry_run", ignoreDuplicates: true });
      if (error) throw error;
    }
    if (pendingLearn.size > 0) {
      const learned = [...pendingLearn].map(([zoom_email, profile_id]) => ({
        zoom_email,
        profile_id,
        source: "email_match",
      }));
      pendingLearn.clear();
      const { error } = await supabase
        .from("zoom_identities")
        .upsert(learned, { onConflict: "zoom_email", ignoreDuplicates: true });
      if (error) await logError(error, {}, "spot_check_error");
    }
  }

  /** Sends one email and returns what to record on its row. */
  async function sendEmail(params: {
    rowId: string;
    type: SpotCheckEmailType;
    session: SessionRow;
    tutor: ProfileRow;
    student: ProfileRow;
    retry: EmailRetry;
  }): Promise<Record<string, unknown>> {
    const result = await sendSpotCheckEmail({
      supabase,
      type: params.type,
      to: recipientsOf(params.tutor, params.student, params.retry.recipients),
      sessionStart: new Date(params.session.date),
      content: params.retry.content,
      idempotencyKey: `spot-check/${params.rowId}`,
    });
    const sent = { email_to: result.to, email_cc: result.cc, email_subject: result.subject };
    if (result.error) {
      summary.emailErrors += 1;
      const message =
        result.error instanceof Error ? result.error.message : JSON.stringify(result.error);
      return { ...sent, email_error: message || "Unknown error" };
    }
    summary.emailsSent += 1;
    return {
      ...sent,
      email_error: null,
      email_message_id: result.messageId,
      email_sent_at: new Date().toISOString(),
    };
  }

  /** Sends a row's failed email again, unless the session has changed since the decision. */
  async function retryEmail(
    row: SpotCheckRow,
    session: SessionRow,
    tutor: ProfileRow,
    student: ProfileRow,
  ) {
    const previous = row.details?.emailRetry as EmailRetry | undefined;
    if (!row.email_type || !row.email_error || row.email_sent_at || !previous) return;
    if (previous.attempts >= MAX_EMAIL_ATTEMPTS) return;
    const decidedStatus = row.hour_revoked
      ? "Hour Revoked"
      : row.checkpoint === "cancel"
        ? "Cancelled"
        : row.details?.status;
    if (session.status !== decidedStatus) return;

    // Claim the attempt by clearing the error, so an overlapping run can't send it too.
    const retry = { ...previous, attempts: previous.attempts + 1 };
    const { data: claimed, error } = await supabase
      .from("spot_checks")
      .update({ email_error: null, details: { ...row.details, emailRetry: retry } })
      .eq("id", row.id)
      .not("email_error", "is", null)
      .select("id");
    if (error) throw error;
    if ((claimed ?? []).length === 0) return;

    const sent = await sendEmail({
      rowId: row.id,
      type: row.email_type,
      session,
      tutor,
      student,
      retry,
    });
    const { error: saveError } = await supabase.from("spot_checks").update(sent).eq("id", row.id);
    if (saveError) await logError(saveError, { sessionId: session.id, sent }, "spot_check_error");
  }

  /** Records and carries out a decision. Returns the outcome recorded, or null if none was. */
  async function apply(params: {
    session: SessionRow;
    tutor: ProfileRow;
    student: ProfileRow;
    checkpoint: Checkpoint;
    decision: Decision<string>;
    details: Record<string, unknown>;
    emailExtras?: { minutesTogether?: number; minutesNeeded?: number; earlierLateCancel?: string };
    learn?: { email: string; profileId: string }[];
  }): Promise<string | null> {
    const { session, tutor, student, checkpoint, decision } = params;
    const start = new Date(session.date);
    const h = historyFor(tutor.id);
    const row = {
      session_id: session.id,
      tutor_id: tutor.id,
      student_id: student.id,
      checkpoint,
      dry_run: dryRun,
      outcome: decision.outcome,
      details: { ...params.details, reason: params.details.reason ?? decision.reason },
      email_type: decision.email,
      prior_status: decision.revokeHour ? session.status : null,
      strike_given: decision.strike,
    };
    if (!dryRun) for (const l of params.learn ?? []) pendingLearn.set(l.email, l.profileId);

    const acts = decision.email || decision.revokeHour || decision.strike || decision.ticket;
    if (!acts) {
      // Nothing to send or change: logged in a batch, which also skips rows already there.
      quietRows.push(row);
      summary.checked += 1;
      summary.outcomes[decision.outcome] = (summary.outcomes[decision.outcome] ?? 0) + 1;
      if (quietRows.length >= QUIET_BATCH) await flushQuiet();
      return decision.outcome;
    }

    // Claim first: if another run already did this step, the unique key stops us here.
    const { data: claimed, error: claimError } = await supabase
      .from("spot_checks")
      .insert(row)
      .select("id")
      .single();
    if (claimError) {
      if ((claimError as { code?: string }).code === "23505") return null;
      throw claimError;
    }
    const rowId = (claimed as { id: string }).id;
    const unclaim = async () => {
      const { error } = await supabase.from("spot_checks").delete().eq("id", rowId);
      if (error) await logError(error, { sessionId: session.id }, "spot_check_error");
    };

    const update: Record<string, unknown> = {};
    let outcome = decision.outcome;
    let details: Record<string, unknown> = row.details;
    if (decision.revokeHour && !dryRun) {
      // Only revoke if the exit form hasn't changed since we read it.
      const { data: revoked, error } = await supabase
        .from(Table.Sessions)
        .update({ status: "Hour Revoked" })
        .eq("id", session.id)
        .eq("status", session.status)
        .select("id");
      if (error || (revoked ?? []).length === 0) {
        // Nothing has happened yet, so give the claim back: the next run decides again from
        // the session's new status instead of emailing about an hour that wasn't removed.
        await unclaim();
        if (error) throw error;
        return null;
      }
      summary.hoursRevoked += 1;
      // Recorded right away, so the row is right even if a later step fails.
      const { error: recordError } = await supabase
        .from("spot_checks")
        .update({ hour_revoked: true })
        .eq("id", rowId);
      if (recordError) {
        await logError(recordError, { sessionId: session.id }, "spot_check_error");
        update.hour_revoked = true;
      }
    }

    summary.checked += 1;
    summary.outcomes[decision.outcome] = (summary.outcomes[decision.outcome] ?? 0) + 1;
    const strikesAfter = activeStrikes(h, now) + (decision.strike ? 1 : 0);
    if (decision.strike) {
      h.strikes.push(now);
      summary.strikes += 1;
    }

    if (decision.ticket && !dryRun) {
      const name = `${tutor.first_name} ${tutor.last_name}`.trim();
      const strikesTicket = decision.ticket === "strikes";
      const { data: ticket, error } = await supabase
        .from(Table.Tickets)
        .insert({
          source: "system",
          user_id: null,
          profile_id: tutor.id,
          category: "sessions",
          urgency: strikesTicket ? "high" : "medium",
          contact_email: tutor.email,
          subject: strikesTicket
            ? `${name} has ${strikesAfter} active strikes`
            : `Repeated emergency cancellations: ${name}`,
          description: strikesTicket
            ? `${name} reached ${strikesAfter} active spot-check strikes. Latest: ${decision.reason} (${sessionDayLabel(start)}). Please check in with them about probation.`
            : `${name} has cancelled ${RULES.emergenciesForTicket} sessions as last-minute emergencies within ${RULES.counterWindowDays} days. Latest: ${sessionDayLabel(start)}. Please check in with them.`,
        })
        .select("id")
        .single();
      // A missing ticket must not stop the tutor's email; the row still shows in the tab.
      if (error) {
        await logError(error, { sessionId: session.id }, "spot_check_error");
        if (outcome === "emergency_ticket") {
          // "emergency_ticket" resets the emergency counter. Without a ticket, count this as
          // a plain emergency, so the next one tries to open the ticket again.
          outcome = "emergency";
          update.outcome = outcome;
          details = { ...details, ticketError: error.message };
        }
      } else {
        update.ticket_id = (ticket as { id: string }).id;
        summary.tickets += 1;
      }
    }

    if (decision.email) {
      if (dryRun) {
        update.email_to = recipientsOf(tutor, student, decision.recipients).filter(Boolean);
      } else {
        const retry: EmailRetry = {
          attempts: 1,
          recipients: decision.recipients,
          content: {
            tutorFirstName: tutor.first_name,
            studentFirstName: student.first_name,
            sessionDay: sessionDayLabel(start),
            sessionTime: sessionTimeLabel(start),
            activeStrikes: strikesAfter,
            ...params.emailExtras,
          },
        };
        const sent = await sendEmail({
          rowId,
          type: decision.email,
          session,
          tutor,
          student,
          retry,
        });
        Object.assign(update, sent);
        // Kept so a later run can send the same email again.
        if (sent.email_error) details = { ...details, emailRetry: retry };
      }
    }
    if (details !== row.details) update.details = details;

    if (Object.keys(update).length > 0) {
      const { error } = await supabase.from("spot_checks").update(update).eq("id", rowId);
      if (error) await logError(error, { sessionId: session.id, update }, "spot_check_error");
    }
    return outcome;
  }

  // 5. Each session, oldest first so counters build up in order.
  for (const session of sessions) {
    if (locked.has(session.id)) continue;
    if (
      summary.emailsSent + summary.emailErrors >= maxEmails ||
      Date.now() - startedAt > timeBudgetMs
    ) {
      summary.deferred += 1;
      continue;
    }
    const tutor = profiles.get(session.tutor_id!);
    const student = profiles.get(session.student_id!);
    if (!tutor || !student) continue;
    const start = new Date(session.date);
    const end = start.getTime() + (session.duration || 1) * HOUR;
    const h = historyFor(tutor.id);

    try {
      if (!dryRun) {
        for (const checkpoint of ["zoom", "revoke", "cancel"] as const) {
          const row = done.get(`${session.id}:${checkpoint}`);
          if (row) await retryEmail(row, session, tutor, student);
        }
      }

      // Cancellation check.
      if (
        session.status === "Cancelled" &&
        session.cancelled_at &&
        !done.has(`${session.id}:cancel`)
      ) {
        const reason = parseCancelReason(session.session_exit_form);
        const decision = decideCancel({
          reason,
          cancelledAt: new Date(session.cancelled_at),
          sessionStart: start,
          lateCancels: h.lateCancels.filter((l) => withinCounterWindow(l.at, now)).length,
          emergencies: h.emergencies.filter((d) => withinCounterWindow(d, now)).length,
          activeStrikes: activeStrikes(h, now),
        });
        if (decision.outcome !== "not_checked" && decision.outcome !== "cancel_on_time") {
          const earlier = h.lateCancels.filter((l) => withinCounterWindow(l.at, now)).at(-1);
          const sessionDay = sessionDayLabel(start);
          const outcome = await apply({
            session,
            tutor,
            student,
            checkpoint: "cancel",
            decision,
            details: {
              reason,
              cancelledAt: session.cancelled_at,
              sessionDay,
              studentFirstName: student.first_name,
            },
            emailExtras: earlier
              ? { earlierLateCancel: `${earlier.sessionDay} with ${earlier.studentFirstName}` }
              : undefined,
          });
          if (outcome === "late_cancel_warning") {
            h.lateCancels.push({ at: now, sessionDay, studentFirstName: student.first_name });
          } else if (outcome === "late_cancel_strike") {
            h.lateCancels = [];
          } else if (outcome === "emergency") {
            h.emergencies.push(now);
          } else if (outcome === "emergency_ticket") {
            h.emergencies = [];
          }
        }
        continue;
      }

      if (end > now.getTime() - ZOOM_CHECK_DELAY_HOURS * HOUR) continue;

      const firstCheck = done.get(`${session.id}:zoom`);
      if (!firstCheck) {
        const zoom = zoomInput(session, tutor, student, activeStrikes(h, now));
        const decision = decideZoom(zoom.input);
        if (decision.outcome === "skipped") continue;
        await apply({
          session,
          tutor,
          student,
          checkpoint: "zoom",
          decision,
          details: {
            ...minutesOf(zoom.input),
            participants: zoom.participants,
            status: session.status,
          },
          emailExtras: {
            minutesTogether: zoom.input.togetherMinutes,
            minutesNeeded: heldMinutesFor(zoom.input.scheduledMinutes ?? 60),
          },
          learn: zoom.learn,
        });
        continue;
      }

      // A later exit form on a session that failed its first check.
      if (
        RECHECKED_OUTCOMES.has(firstCheck.outcome) &&
        !firstCheck.hour_revoked &&
        HOUR_STATUSES.includes(session.status) &&
        !done.has(`${session.id}:revoke`)
      ) {
        const zoom = zoomInput(session, tutor, student, activeStrikes(h, now));
        const decision = decideRevokeRecheck(zoom.input);
        await apply({
          session,
          tutor,
          student,
          checkpoint: "revoke",
          decision,
          details: {
            ...minutesOf(zoom.input),
            participants: zoom.participants,
            status: session.status,
          },
        });
      }
    } catch (error) {
      // One bad session must not stop the rest; it's retried on the next run.
      await logError(error, { sessionId: session.id, dryRun }, "spot_check_error");
    }
  }

  await flushQuiet();
  return summary;
}

const minutesOf = (input: ZoomCheckInput) => ({
  scheduledMinutes: input.scheduledMinutes,
  hasZoomData: input.hasZoomData,
  meetingLinked: input.meetingLinked,
  zoomWorkingThatDay: input.zoomWorkingThatDay,
  tutorMinutes: input.tutorMinutes,
  studentMinutes: input.studentMinutes,
  togetherMinutes: input.togetherMinutes,
  tutorJoined: input.tutorJoined,
  unknownPresent: input.unknownPresent,
});
