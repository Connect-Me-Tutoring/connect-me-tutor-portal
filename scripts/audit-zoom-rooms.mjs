/**
 * DATABASE_URL=<authorized portal connection> node --conditions=react-server --import tsx scripts/audit-zoom-rooms.mjs
 * Uses a read-only snapshot. Output includes row IDs for triage but no tutor/student identities or Zoom credentials.
 */
import { addDays, addHours } from "date-fns";
import pg from "pg";
import meetings from "../constants/meetings.ts";

const { SHAREABLE_MEETING_NAME } = meetings;
import occupancy from "../lib/actions/meeting/occupancy.server.ts";

const { overlappingOccurrences, recurringSlotOverlap, sessionsOverlap } = occupancy;

const legacyRooms = {
  "Zoom Link A": "89d13433-04c3-48d6-9e94-f02103336554",
  "Zoom Link B": "72a87729-ae87-468c-9444-5ff9b073f691",
  "Zoom Link C": "26576a69-afe8-46c3-bc15-dec992989cdf",
  "Zoom Link D": "83cd43b6-ca22-411c-a75b-4fb9c685295b",
  "Zoom Link E": "8d61e044-135c-4ef6-83e8-9df30dc152f2",
  "Zoom Link F": "fc4f7e3a-bb0f-4fc4-9f78-01ca022caf33",
  "Zoom Link G": "132360dc-cad9-4d4c-88f8-3347585dfcf1",
  "Zoom Link H": "f87f8d74-6dc4-4a6c-89b7-717df776715f",
  "Zoom Link I": "c8e6fe57-59e5-4bbf-8648-ed6cac2df1ea",
};

function overlapPairs(rows, matches) {
  return rows.flatMap((a, index) =>
    rows
      .slice(index + 1)
      .filter((b) => a.meetingId === b.meetingId && matches(a, b))
      .map((b) => ({ meetingId: a.meetingId, first: a.id, second: b.id })),
  );
}

/** Pairs of bookings of different kinds that share a room and time. */
function crossPairs(rowsA, rowsB, matches) {
  return rowsA.flatMap((a) =>
    rowsB
      .filter((b) => a.meetingId === b.meetingId && matches(a, b))
      .map((b) => ({ meetingId: a.meetingId, first: a.id, second: b.id })),
  );
}

async function audit() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const now = new Date();
    const futureEnd = addDays(now, 28);
    const incident = { date: new Date("2026-12-06T17:00:00Z"), duration: 1 };
    const { rows: rooms } = await client.query(
      'select id, name, meeting_id as "zoomNumber" from public."Meetings" order by name, id',
    );
    const { rows: future } = await client.query(
      `
      select id, meeting_id as "meetingId", enrollment_id as "enrollmentId", date, duration, status
      from public."Sessions"
      where status = 'Active' and (enrollment_id is not null or is_standalone)
        and meeting_id is not null and date < $2
        and date + coalesce(nullif(duration, 0), 1) * interval '1 hour' > $1
      order by date, id
    `,
      [now, futureEnd],
    );
    const { rows: incidentSessions } = await client.query(
      `
      select s.id, s.meeting_id as "meetingId", s.date, s.duration, s.status
      from public."Sessions" s join public."Meetings" m on s.meeting_id = m.id
      where lower(m.name) in ('zoom link j', 'link j') and s.date < $2
        and s.date + coalesce(nullif(s.duration, 0), 1) * interval '1 hour' > $1
      order by s.date, s.id
    `,
      [incident.date, addHours(incident.date, incident.duration)],
    );
    const { rows: enrollments } = await client.query(`
      select id, "meetingId", day, start_time as "startTime", end_time as "endTime",
             start_date::text as "startDate", end_date::text as "endDate", frequency, paused
      from public."Enrollments" where "meetingId" is not null
      order by "meetingId", id
    `);

    const { rows: weeklyMeetings } = await client.query(`
      select id, meeting_id as "meetingId", day_of_week::text as day, start_time as "startTime",
             end_time as "endTime"
      from public.weekly_meeting_schedules where meeting_id is not null
      order by meeting_id, id
    `);

    const exclusiveRooms = new Set(
      rooms.filter((room) => room.name !== SHAREABLE_MEETING_NAME).map((room) => room.id),
    );
    const exclusive = (rows) => rows.filter((row) => exclusiveRooms.has(row.meetingId));
    // Paused enrollments create no sessions, so they are only listed as holding a room.
    const activeEnrollments = exclusive(enrollments).filter((e) => !e.paused);
    const fallsOnSlot = (slot, session) =>
      overlappingOccurrences(slot, {
        date: new Date(session.date),
        duration: session.duration || 1,
      }).length > 0;
    const zoomNumbers = new Map();
    for (const room of rooms) {
      const zoomNumber = room.zoomNumber?.replace(/\D/g, "");
      if (!zoomNumber) continue;
      zoomNumbers.set(zoomNumber, [...(zoomNumbers.get(zoomNumber) ?? []), room.id]);
    }
    console.log(
      JSON.stringify(
        {
          futureWindow: { from: now, to: futureEnd },
          upcomingActiveOverlaps: overlapPairs(exclusive(future), sessionsOverlap),
          december6LinkJ: {
            window: { from: incident.date, to: addHours(incident.date, incident.duration) },
            bookings: incidentSessions,
            overlaps: overlapPairs(
              incidentSessions.filter((s) => !["Cancelled", "Rescheduled"].includes(s.status)),
              sessionsOverlap,
            ),
          },
          upcomingRecurringOverlaps: overlapPairs(activeEnrollments, (a, b) =>
            recurringSlotOverlap(a, b, now),
          ),
          enrollmentVsOtherSession: crossPairs(
            activeEnrollments,
            exclusive(future),
            (e, s) => s.enrollmentId !== e.id && fallsOnSlot(e, s),
          ),
          enrollmentVsWeeklyMeeting: crossPairs(
            activeEnrollments,
            exclusive(weeklyMeetings),
            (e, w) => recurringSlotOverlap(e, w, now),
          ),
          weeklyMeetingVsSession: crossPairs(
            exclusive(weeklyMeetings),
            exclusive(future),
            fallsOnSlot,
          ),
          pausedOrEndedWithAssignedRoom: enrollments.filter(
            (e) => e.paused || (e.endDate && new Date(e.endDate) < now),
          ),
          roomInventory: rooms.map(({ id, name }) => ({
            id,
            name,
            matchesLegacyConfig: legacyRooms[name] === id,
          })),
          missingLegacyRooms: Object.entries(legacyRooms).filter(
            ([name, id]) => !rooms.some((room) => room.name === name && room.id === id),
          ),
          roomsSharingOneZoomNumber: [...zoomNumbers.values()].filter((ids) => ids.length > 1),
        },
        null,
        2,
      ),
    );
  } finally {
    await client.end();
  }
}

audit().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
