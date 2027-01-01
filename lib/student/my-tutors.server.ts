import "server-only";

import { fullName } from "@/lib/chat/chat-title";
import { logError } from "@/lib/posthog";
import { createClient } from "@/lib/supabase/server";
import { formatMilitaryToStandardTime } from "@/lib/utils";

export type MyTutor = {
  id: string;
  name: string;
  subjects: string[];
  languages: string[];
  /** Regular weekly times, in Eastern like the rest of the schedule. */
  weeklyTimes: string[];
  /** Missing when the pairing no longer exists, so there is no chat to open. */
  pairingId: string | null;
  nextSession: { date: string; meetingId: string | null } | null;
};

const HOUR_MS = 60 * 60 * 1000;
/** Far enough back to find a session that has started but not finished. */
const LONGEST_SESSION_HOURS = 12;

function formatWeeklyTime(enrollment: {
  day: string | null;
  start_time: string | null;
  frequency: string;
}) {
  if (!enrollment.day || !enrollment.start_time) return null;
  const day =
    enrollment.frequency === "biweekly" ? `Every other ${enrollment.day}` : `${enrollment.day}s`;
  return `${day}, ${formatMilitaryToStandardTime(enrollment.start_time.slice(0, 5))} ET`;
}

/** The student's tutors, with when they meet. Reads run as the signed-in user, under RLS. */
export async function getMyTutors(studentId: string, now = new Date()): Promise<MyTutor[]> {
  try {
    const supabase = await createClient();
    const [{ data: pairings }, { data: enrollments }, { data: sessions }] = await Promise.all([
      supabase.from("Pairings").select("id, tutor_id").eq("student_id", studentId).throwOnError(),
      supabase
        .from("Enrollments")
        .select("tutor_id, day, start_time, frequency")
        .eq("student_id", studentId)
        .eq("paused", false)
        .or(`end_date.is.null,end_date.gte.${now.toISOString()}`)
        .throwOnError(),
      supabase
        .from("Sessions")
        .select("tutor_id, date, duration, meeting_id")
        .eq("student_id", studentId)
        .eq("status", "Active")
        .gte("date", new Date(now.getTime() - LONGEST_SESSION_HOURS * HOUR_MS).toISOString())
        .order("date", { ascending: true })
        .throwOnError(),
    ]);

    const upcoming = sessions.filter(
      ({ date, duration }) => date && Date.parse(date) + duration * HOUR_MS > now.getTime(),
    );
    // Sessions add substitutes and one-off tutors, who have no pairing or enrollment.
    const tutorIds = [
      ...new Set(
        [...pairings, ...enrollments, ...upcoming].flatMap(({ tutor_id }) => tutor_id ?? []),
      ),
    ];
    if (tutorIds.length === 0) return [];

    const { data: tutors } = await supabase
      .from("Profiles")
      .select("id, first_name, last_name, subjects_of_interest, languages_spoken")
      .in("id", tutorIds)
      .throwOnError();

    return tutors.map((tutor) => {
      const next = upcoming.find(({ tutor_id }) => tutor_id === tutor.id);
      return {
        id: tutor.id,
        name: fullName(tutor),
        subjects: tutor.subjects_of_interest ?? [],
        languages: tutor.languages_spoken ?? [],
        weeklyTimes: enrollments
          .filter(({ tutor_id }) => tutor_id === tutor.id)
          .flatMap((enrollment) => formatWeeklyTime(enrollment) ?? []),
        pairingId: pairings.find(({ tutor_id }) => tutor_id === tutor.id)?.id ?? null,
        nextSession: next?.date ? { date: next.date, meetingId: next.meeting_id } : null,
      };
    });
  } catch (error) {
    await logError(error, { function: "getMyTutors", studentId }, "profile_error");
    throw error;
  }
}
