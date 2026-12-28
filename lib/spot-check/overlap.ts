import type { NormalizedParticipationEvent } from "@/lib/zoom/participation-normalize";
import type { ParticipantRole } from "./identify";

type Interval = [start: number, end: number];

export type ZoomMinutes = {
  /** Minutes the tutor was in the meeting between the scheduled start and end. */
  tutorMinutes: number;
  /** Minutes the student was in the meeting between the scheduled start and end. */
  studentMinutes: number;
  /** Minutes both were in the meeting at the same time, within the session. */
  togetherMinutes: number;
  /** The tutor joined at any point during the session. */
  tutorJoined: boolean;
  /** Someone who isn't the tutor or student (or couldn't be identified) was there. */
  unknownPresent: boolean;
};

const MINUTE = 60_000;

/** Join→leave intervals per participant, clipped to the session window. */
function intervalsByParticipant(
  events: NormalizedParticipationEvent[],
  windowStart: number,
  windowEnd: number,
): Map<string, Interval[]> {
  const open = new Map<string, number>();
  const out = new Map<string, Interval[]>();
  const add = (id: string, start: number, end: number) => {
    const s = Math.max(start, windowStart);
    const e = Math.min(end, windowEnd);
    if (e <= s) return;
    out.set(id, [...(out.get(id) ?? []), [s, e]]);
  };

  const sorted = [...events].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
  );
  for (const event of sorted) {
    const at = new Date(event.timestamp).getTime();
    if (event.action === "joined") {
      if (!open.has(event.participantId)) open.set(event.participantId, at);
    } else {
      const joinedAt = open.get(event.participantId);
      if (joinedAt !== undefined) {
        add(event.participantId, joinedAt, at);
        open.delete(event.participantId);
      }
    }
  }
  // Still in the meeting when the data ends: count them to the end of the window.
  for (const [id, joinedAt] of open) add(id, joinedAt, windowEnd);
  return out;
}

/** Sorted, non-overlapping union of intervals. */
function union(intervals: Interval[]): Interval[] {
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  const merged: Interval[] = [];
  for (const [s, e] of sorted) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  return merged;
}

const length = (intervals: Interval[]) => intervals.reduce((sum, [s, e]) => sum + (e - s), 0);

function intersectionLength(a: Interval[], b: Interval[]): number {
  let total = 0;
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const s = Math.max(a[i][0], b[j][0]);
    const e = Math.min(a[i][1], b[j][1]);
    if (e > s) total += e - s;
    if (a[i][1] < b[j][1]) i++;
    else j++;
  }
  return total;
}

/**
 * Minutes each person was in Zoom during the session, and minutes together. Waits count
 * from the scheduled start: time in the meeting before it doesn't count, so a tutor who
 * joins 40 minutes late and sits alone for 15 hasn't waited 15 minutes.
 *
 * `events` comes from normalizeZoomParticipationEvents (duplicates collapsed, missing joins
 * inferred); `roles` maps each event's participantId to the tutor, the student or unknown.
 */
export function computeZoomMinutes(
  events: NormalizedParticipationEvent[],
  roles: ReadonlyMap<string, ParticipantRole>,
  window: { start: Date; end: Date },
): ZoomMinutes {
  const windowStart = window.start.getTime();
  const windowEnd = window.end.getTime();
  const byParticipant = intervalsByParticipant(events, windowStart, windowEnd);

  const tutor: Interval[] = [];
  const student: Interval[] = [];
  let unknownPresent = false;
  for (const [id, intervals] of byParticipant) {
    const role = roles.get(id) ?? "unknown";
    if (role === "tutor") tutor.push(...intervals);
    else if (role === "student") student.push(...intervals);
    else unknownPresent = true;
  }

  const tutorUnion = union(tutor);
  const studentUnion = union(student);
  const minutes = (ms: number) => Math.round(ms / MINUTE);
  return {
    tutorMinutes: minutes(length(tutorUnion)),
    studentMinutes: minutes(length(studentUnion)),
    togetherMinutes: minutes(intersectionLength(tutorUnion, studentUnion)),
    tutorJoined: tutorUnion.length > 0,
    unknownPresent,
  };
}
