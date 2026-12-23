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

/**
 * A profile's availability converted from its own time zone (Profiles.timezone) to Eastern,
 * the zone enrollments are scheduled in. The day rolls over with the time: Monday 10 PM to
 * 11 PM Pacific is Tuesday 1 AM to 2 AM. Uses the offsets in effect at `at`.
 *
 * Slots crossing midnight are split at 23:59, and pieces that touch are merged. An end
 * before the start means the next day. Unknown zones are treated as Eastern.
 */
export function toEasternAvailability(
  availability: unknown,
  timeZone: string | null | undefined,
  at: Date = new Date(),
): AvailabilitySlot[] {
  const shiftMs =
    getTimezoneOffset(EASTERN_TIMEZONE, at) - getTimezoneOffset(timeZone || EASTERN_TIMEZONE, at);
  const shift = Number.isNaN(shiftMs) ? 0 : shiftMs / 60_000;

  // Minutes from midnight of `day`, an index into DAYS_OF_WEEK.
  const pieces: { day: number; start: number; end: number }[] = [];
  for (const slot of normalizeAvailability(availability)) {
    const dayName = slot.day.trim().toLowerCase();
    const dayIndex = DAYS_OF_WEEK.findIndex((name) => name.toLowerCase() === dayName);
    if (dayIndex < 0 || !TIME_FORMAT.test(slot.startTime) || !TIME_FORMAT.test(slot.endTime)) {
      continue;
    }
    const startTime = parseTimeToMinutes(slot.startTime);
    const length =
      (parseTimeToMinutes(slot.endTime) - startTime + MINUTES_PER_DAY) % MINUTES_PER_DAY;
    if (length === 0) continue;

    const weekStart =
      (dayIndex * MINUTES_PER_DAY + startTime + shift + MINUTES_PER_WEEK) % MINUTES_PER_WEEK;
    const day = Math.floor(weekStart / MINUTES_PER_DAY);
    const start = weekStart % MINUTES_PER_DAY;
    const end = start + length;
    pieces.push({ day, start, end: Math.min(end, MINUTES_PER_DAY) });
    if (end > MINUTES_PER_DAY) {
      pieces.push({ day: (day + 1) % 7, start: 0, end: end - MINUTES_PER_DAY });
    }
  }
  pieces.sort((a, b) => a.day - b.day || a.start - b.start);

  const merged: typeof pieces = [];
  for (const piece of pieces) {
    const last = merged.at(-1);
    // A one-minute gap counts as touching: "all day" is stored as 00:00-23:59.
    if (last && last.day === piece.day && piece.start <= last.end + 1) {
      last.end = Math.max(last.end, piece.end);
    } else {
      merged.push(piece);
    }
  }

  return merged.map(({ day, start, end }) => ({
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
 * A one-hour Eastern slot, within a single day, when both people are available: the hour
 * nearest the middle of their first long enough overlap, or null when there is none.
 */
export function findSharedHour(
  a: AvailabilityOwner,
  b: AvailabilityOwner,
): AvailabilitySlot | null {
  const overlaps = computeOverlappingAvailabilitySlots(
    toEasternAvailability(a.availability, a.timeZone),
    toEasternAvailability(b.availability, b.timeZone),
    Infinity,
  );
  for (const { day, startTime, endTime } of overlaps) {
    const from = parseTimeToMinutes(startTime);
    const to = parseTimeToMinutes(endTime);
    if (to - from < 60) continue;

    const middleHour = Math.floor((from + to) / 2 / 60) * 60;
    const start = middleHour >= from && middleHour + 60 <= to ? middleHour : from;
    return { day, startTime: minutesToTime(start), endTime: minutesToTime(start + 60) };
  }
  return null;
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
