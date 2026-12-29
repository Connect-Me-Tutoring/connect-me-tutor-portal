import { getTimezoneOffset } from "date-fns-tz";
import { EASTERN_TIMEZONE } from "@/lib/utils/timezone";

const MINUTES_PER_DAY = 24 * 60;
const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;
const TIME_FORMAT = /^([01]\d|2[0-3]):[0-5]\d/;
// Slots are listed Monday first, like the availability editors.
const DAYS_OF_WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** Availability slot shape used across pairing / profiles */
export type AvailabilitySlot = {
  day: string;
  startTime: string;
  endTime: string;
};

function parseTimeToMinutes(time: string): number {
  const parts = time.split(":").map((p) => Number.parseInt(p, 10));
  const h = parts[0] ?? 0;
  const m = parts[1] ?? 0;
  return h * 60 + m;
}

function normalizeSubjectList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((s) => (typeof s === "string" ? s.trim().toLowerCase() : "")).filter(Boolean);
}

export function intersectSubjects(a: unknown, b: unknown): string[] {
  const setA = new Set(normalizeSubjectList(a));
  const listB = normalizeSubjectList(b);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const sub of listB) {
    if (setA.has(sub) && !seen.has(sub)) {
      seen.add(sub);
      // preserve display from original casing in B when possible
      const orig = Array.isArray(b)
        ? (b as string[]).find((x) => typeof x === "string" && x.trim().toLowerCase() === sub)
        : undefined;
      out.push(orig?.trim() ?? sub);
    }
  }
  return out;
}

function normalizeAvailability(raw: unknown): AvailabilitySlot[] {
  if (!Array.isArray(raw)) return [];
  const slots: AvailabilitySlot[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const day = typeof o.day === "string" ? o.day : "";
    const startTime =
      typeof o.startTime === "string"
        ? o.startTime
        : typeof o.start_time === "string"
          ? o.start_time
          : "";
    const endTime =
      typeof o.endTime === "string" ? o.endTime : typeof o.end_time === "string" ? o.end_time : "";
    if (day && startTime && endTime) {
      slots.push({ day, startTime, endTime });
    }
  }
  return slots;
}

function minutesToTime(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  return `${String(hours).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Minutes from Monday 00:00 Eastern. `end` can pass the end of the week. */
type WeekInterval = { start: number; end: number };

/** Availability as merged Eastern intervals that keep running across midnight. */
function toEasternIntervals(
  availability: unknown,
  timeZone: string | null | undefined,
  at: Date,
): WeekInterval[] {
  const shiftMs =
    getTimezoneOffset(EASTERN_TIMEZONE, at) - getTimezoneOffset(timeZone || EASTERN_TIMEZONE, at);
  const shift = Number.isNaN(shiftMs) ? 0 : shiftMs / 60_000;

  const intervals: WeekInterval[] = [];
  for (const slot of normalizeAvailability(availability)) {
    const dayName = slot.day.trim().toLowerCase();
    const dayIndex = DAYS_OF_WEEK.findIndex((name) => name.toLowerCase() === dayName);
    if (dayIndex < 0 || !TIME_FORMAT.test(slot.startTime) || !TIME_FORMAT.test(slot.endTime)) {
      continue;
    }
    const startTime = parseTimeToMinutes(slot.startTime);
    let endTime = parseTimeToMinutes(slot.endTime);
    if (endTime === startTime) continue;
    // The editors can't enter 24:00, so 23:59 means midnight.
    if (endTime === MINUTES_PER_DAY - 1) endTime = MINUTES_PER_DAY;
    if (endTime < startTime) endTime += MINUTES_PER_DAY;

    const start =
      (dayIndex * MINUTES_PER_DAY + startTime + shift + MINUTES_PER_WEEK) % MINUTES_PER_WEEK;
    intervals.push({ start, end: start + endTime - startTime });
  }
  intervals.sort((a, b) => a.start - b.start);

  const merged: WeekInterval[] = [];
  for (const interval of intervals) {
    const last = merged.at(-1);
    if (last && interval.start <= last.end) last.end = Math.max(last.end, interval.end);
    else merged.push(interval);
  }
  // Join what runs past Sunday midnight to the Monday it reaches.
  while (merged.length > 1 && merged[0].start + MINUTES_PER_WEEK <= merged.at(-1)!.end) {
    const last = merged.at(-1)!;
    last.end = Math.max(last.end, merged.shift()!.end + MINUTES_PER_WEEK);
  }
  // Always available: twice around, so an hour across the end of the week still fits inside.
  if (merged.length === 1 && merged[0].end - merged[0].start >= MINUTES_PER_WEEK) {
    return [{ start: 0, end: 2 * MINUTES_PER_WEEK }];
  }
  return merged;
}

/** Cuts an interval at each midnight, covering a week at most; `day` is an index into DAYS_OF_WEEK. */
function splitByDay({ start, end }: WeekInterval) {
  const pieces: { day: number; start: number; end: number }[] = [];
  const stop = Math.min(end, start + MINUTES_PER_WEEK);
  for (let from = start; from < stop;) {
    const midnight = (Math.floor(from / MINUTES_PER_DAY) + 1) * MINUTES_PER_DAY;
    const to = Math.min(stop, midnight);
    pieces.push({
      day: Math.floor(from / MINUTES_PER_DAY) % 7,
      start: from % MINUTES_PER_DAY,
      end: to - (midnight - MINUTES_PER_DAY),
    });
    from = to;
  }
  return pieces;
}

/**
 * A profile's availability converted from its own time zone (Profiles.timezone) to Eastern,
 * the zone enrollments are scheduled in. The day rolls over with the time: Monday 10 PM to
 * 11 PM Pacific is Tuesday 1 AM to 2 AM. Uses the offsets in effect at `at`.
 *
 * Slots that touch are merged, then split at midnight, shown as 23:59. An end before the
 * start means the next day. Unknown zones are treated as Eastern.
 */
export function toEasternAvailability(
  availability: unknown,
  timeZone: string | null | undefined,
  at: Date = new Date(),
): AvailabilitySlot[] {
  return toEasternIntervals(availability, timeZone, at)
    .flatMap(splitByDay)
    .sort((a, b) => a.day - b.day || a.start - b.start)
    .map(({ day, start, end }) => ({
      day: DAYS_OF_WEEK[day],
      startTime: minutesToTime(start),
      endTime: minutesToTime(Math.min(end, MINUTES_PER_DAY - 1)),
    }));
}

function rangesOverlap(
  dayA: string,
  startA: string,
  endA: string,
  dayB: string,
  startB: string,
  endB: string,
): boolean {
  if (dayA.trim().toLowerCase() !== dayB.trim().toLowerCase()) return false;
  const s1 = parseTimeToMinutes(startA);
  const e1 = parseTimeToMinutes(endA);
  const s2 = parseTimeToMinutes(startB);
  const e2 = parseTimeToMinutes(endB);
  return s1 < e2 && s2 < e1;
}

/** Pairs of overlapping slots (one from each profile) for display */
export function computeOverlappingAvailabilitySlots(
  availabilityA: unknown,
  availabilityB: unknown,
  maxSlots = 12,
): AvailabilitySlot[] {
  const slotsA = normalizeAvailability(availabilityA);
  const slotsB = normalizeAvailability(availabilityB);
  const out: AvailabilitySlot[] = [];
  for (const a of slotsA) {
    for (const b of slotsB) {
      if (rangesOverlap(a.day, a.startTime, a.endTime, b.day, b.startTime, b.endTime)) {
        out.push({
          day: a.day,
          startTime:
            parseTimeToMinutes(a.startTime) >= parseTimeToMinutes(b.startTime)
              ? a.startTime
              : b.startTime,
          endTime:
            parseTimeToMinutes(a.endTime) <= parseTimeToMinutes(b.endTime) ? a.endTime : b.endTime,
        });
        if (out.length >= maxSlots) return dedupeSlots(out);
      }
    }
  }
  return dedupeSlots(out);
}

type AvailabilityOwner = { availability: unknown; timeZone?: string | null };

/**
 * One-hour Eastern slots when both people are available, Monday first: for each day of each
 * overlap, the hour nearest its middle. An overlap with a whole hour only across midnight
 * gives that hour, listed under the day it starts and ending the next day.
 */
export function findSharedHours(
  a: AvailabilityOwner,
  b: AvailabilityOwner,
  at: Date = new Date(),
): AvailabilitySlot[] {
  const intervalsA = toEasternIntervals(a.availability, a.timeZone, at);
  const intervalsB = toEasternIntervals(b.availability, b.timeZone, at);
  const hours = new Set<number>();

  for (const x of intervalsA) {
    for (const y of intervalsB) {
      // Either one may run into the next week.
      for (const offset of [-MINUTES_PER_WEEK, 0, MINUTES_PER_WEEK]) {
        const start = Math.max(x.start, y.start + offset);
        const end = Math.min(x.end, y.end + offset);
        if (end - start < 60) continue;

        const days = splitByDay({ start, end }).filter((piece) => piece.end - piece.start >= 60);
        for (const piece of days) {
          const middle = Math.floor((piece.start + piece.end) / 2 / 60) * 60;
          const fits = middle >= piece.start && middle + 60 <= piece.end;
          hours.add(piece.day * MINUTES_PER_DAY + (fits ? middle : piece.start));
        }
        if (days.length === 0) hours.add(start % MINUTES_PER_WEEK);
      }
    }
  }

  return [...hours]
    .sort((x, y) => x - y)
    .map((start) => ({
      day: DAYS_OF_WEEK[Math.floor(start / MINUTES_PER_DAY)],
      startTime: minutesToTime(start % MINUTES_PER_DAY),
      endTime: minutesToTime((start + 60) % MINUTES_PER_DAY),
    }));
}

function slotKey(s: AvailabilitySlot): string {
  return `${s.day}|${s.startTime}|${s.endTime}`;
}

function dedupeSlots(slots: AvailabilitySlot[]): AvailabilitySlot[] {
  const seen = new Set<string>();
  const out: AvailabilitySlot[] = [];
  for (const s of slots) {
    const k = slotKey(s);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(s);
    }
  }
  return out;
}
