import "server-only";
import { addHours, areIntervalsOverlapping, format } from "date-fns";
import { Table } from "@/lib/supabase/tables";
import { getEnrollmentSchedule, isEnrollmentSessionDate } from "@/lib/enrollment-schedule";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import { DAY_NAME_TO_INDEX, EASTERN_TIMEZONE } from "@/lib/utils/timezone";

// Shared booking rules for the room guards, dropdowns, and audit.
// Query callers use a service-role client because RLS hides other tutors' bookings.

export interface EnrollmentMeetingSlotRow {
  id: string;
  meetingId: string;
  day: string | null;
  startTime: string | null;
  endTime: string | null;
  startDate: string | null;
  endDate: string | null;
  frequency: string;
  paused: boolean;
}

export interface SessionMeetingSlotRow {
  id: string;
  meetingId: string;
  date: string;
  duration: number;
  enrollmentId: string | null;
}

export interface WeeklySlot {
  day: string | null;
  startTime: string | null;
  endTime: string | null;
}

// The room guard accepts sessions up to 24 hours long.
export const SESSION_LOOKBACK_HOURS = 24;

/**
 * Recurring room assignments with occurrences potentially overlapping the requested window.
 * Includes paused enrollments: callers decide whether a paused slot counts.
 */
export async function queryEnrollmentMeetingSlots(
  supabase: any,
  options: { meetingId?: string; at?: Date } = {},
): Promise<EnrollmentMeetingSlotRow[]> {
  const at = (options.at ?? new Date()).toISOString();
  let query = supabase
    .from(Table.Enrollments)
    .select("id, meetingId, day, start_time, end_time, start_date, end_date, frequency, paused")
    .not("meetingId", "is", null)
    .or(`end_date.is.null,end_date.gte.${at}`);
  if (options.meetingId) query = query.eq("meetingId", options.meetingId);

  const { data } = await query.throwOnError();
  return (data ?? []).map((row: any) => ({
    id: row.id,
    meetingId: row.meetingId,
    day: row.day,
    startTime: row.start_time,
    endTime: row.end_time,
    startDate: row.start_date,
    endDate: row.end_date,
    frequency: row.frequency,
    paused: row.paused,
  }));
}

/**
 * Sessions that occupy their room between `from` and `to` (by start time; no `to` means
 * open-ended). Cancelled and rescheduled sessions have released the room, and orphans
 * (enrollment deleted, not a standalone session) never meet.
 */
export async function querySessionMeetingSlots(
  supabase: any,
  range: { from: Date; to?: Date },
  meetingId?: string,
): Promise<SessionMeetingSlotRow[]> {
  let query = supabase
    .from(Table.Sessions)
    .select("id, meeting_id, date, duration, enrollment_id, is_standalone")
    .not("meeting_id", "is", null)
    .not("status", "in", "(Cancelled,Rescheduled)")
    .gte("date", range.from.toISOString());
  if (range.to) query = query.lte("date", range.to.toISOString());
  if (meetingId) query = query.eq("meeting_id", meetingId);

  const rows = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data } = await query
      .order("date")
      .order("id")
      .range(offset, offset + pageSize - 1)
      .throwOnError();
    rows.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }
  return rows
    .filter((row: any) => row.date && (row.enrollment_id !== null || row.is_standalone))
    .map((row: any) => ({
      id: row.id,
      meetingId: row.meeting_id,
      date: row.date,
      duration: row.duration,
      enrollmentId: row.enrollment_id,
    }));
}

/** Strict overlap of two sessions, so back-to-back bookings are allowed. */
export function sessionsOverlap(
  a: { date: string | Date; duration: number },
  b: { date: string | Date; duration: number },
) {
  const interval = (s: { date: string | Date; duration: number }) => ({
    start: new Date(s.date),
    end: addHours(new Date(s.date), s.duration || 1),
  });
  return areIntervalsOverlapping(interval(a), interval(b));
}

const MINUTES_PER_DAY = 1440;
const DAYS_PER_WEEK = 7;
const MS_PER_DAY = 86_400_000;

function slotMinutes(slot: WeeklySlot) {
  const { day, startTime, endTime } = getEnrollmentSchedule(slot);
  const weekday = DAY_NAME_TO_INDEX[day.toLowerCase()];
  if (weekday === undefined || !startTime || !endTime) return;
  const minutes = (time: string) => {
    const [hour, minute] = time.split(":").map(Number);
    return hour * 60 + minute;
  };
  const start = minutes(startTime);
  const end = minutes(endTime);
  if (!Number.isFinite(start + end) || start === end) return;
  return { weekday, start, end: end < start ? end + MINUTES_PER_DAY : end };
}

/** Strict overlap of two weekly Eastern wall-clock slots, including Saturday into Sunday. */
export function weeklySlotsOverlap(a: WeeklySlot, b: WeeklySlot) {
  const x = slotMinutes(a);
  const y = slotMinutes(b);
  if (!x || !y) return false;
  return [-DAYS_PER_WEEK, 0, DAYS_PER_WEEK].some((offset) => {
    const shift = (y.weekday + offset - x.weekday) * MINUTES_PER_DAY;
    return x.start < y.end + shift && y.start + shift < x.end;
  });
}

export type RecurringSlot = WeeklySlot & {
  startDate?: string | null;
  endDate?: string | null;
  frequency?: string | null;
};

export function easternCalendarDay(date: Date) {
  return (
    Date.parse(format(toZonedTime(date, EASTERN_TIMEZONE), "yyyy-MM-dd") + "T00:00:00Z") /
    MS_PER_DAY
  );
}

export function occurrenceOnDay(slot: RecurringSlot, day: number) {
  const times = slotMinutes(slot);
  if (!times || new Date(day * MS_PER_DAY).getUTCDay() !== times.weekday) return;
  const date = new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
  if (!isEnrollmentSessionDate(slot, date)) return;
  const start = fromZonedTime(
    `${date}T${getEnrollmentSchedule(slot).startTime}:00`,
    EASTERN_TIMEZONE,
  );
  if (slot.startDate && start < new Date(slot.startDate)) return;
  if (slot.endDate && start > new Date(slot.endDate)) return;
  return { date: start, duration: (times.end - times.start) / 60 };
}

export function recurringSlotOverlap(a: RecurringSlot, b: RecurringSlot, from: Date) {
  if (!weeklySlotsOverlap(a, b)) return false;
  const firstDay = Math.max(
    easternCalendarDay(from) - 1,
    a.startDate ? easternCalendarDay(new Date(a.startDate)) - 1 : -Infinity,
    b.startDate ? easternCalendarDay(new Date(b.startDate)) - 1 : -Infinity,
  );
  // Include the two boundary days and a full biweekly cycle.
  for (let day = firstDay; day < firstDay + 17; day++) {
    const x = occurrenceOnDay(a, day);
    if (!x || addHours(x.date, x.duration) <= from) continue;
    for (const offset of [-1, 0, 1]) {
      const y = occurrenceOnDay(b, day + offset);
      if (y && addHours(y.date, y.duration) > from && sessionsOverlap(x, y)) return true;
    }
  }
  return false;
}

export function overlappingOccurrences(
  recurring: RecurringSlot,
  requested: { date: Date; duration: number },
) {
  const lastDay = easternCalendarDay(addHours(requested.date, requested.duration));
  const matches = [];
  for (let day = easternCalendarDay(requested.date) - 1; day <= lastDay; day++) {
    const occurrence = occurrenceOnDay(recurring, day);
    if (occurrence && sessionsOverlap(occurrence, requested)) matches.push(occurrence.date);
  }
  return matches;
}
