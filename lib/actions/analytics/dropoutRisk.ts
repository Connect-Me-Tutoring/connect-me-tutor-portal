"use server";

import { differenceInDays, subDays } from "date-fns";
import { requireAdmin } from "@/lib/actions/auth/authz.server";
import { createAdminClient } from "@/lib/supabase/server";
import { Table } from "@/lib/supabase/tables";

export type RiskLevel = "High" | "Medium" | "Low";
export type RiskRole = "Student" | "Tutor";

export interface RiskPerson {
  id: string;
  name: string;
  email: string;
  role: RiskRole;
  score: number;
  level: RiskLevel;
  daysSinceLastComplete: number | null;
  missedOrCancelledRecent: number;
  completedRecent: number;
  reasons: string[];
}

export interface RoleRiskSummary {
  highCount: number;
  mediumCount: number;
  lowCount: number;
  totalActive: number;
  atRisk: RiskPerson[];
}

export interface DropoutRiskData {
  students: RoleRiskSummary;
  tutors: RoleRiskSummary;
}

const PAST_MISSED_STATUSES = new Set(["Cancelled", "Unconfirmed", "Unsubmitted", "Expired"]);

function scorePerson(params: {
  id: string;
  name: string;
  email: string;
  role: RiskRole;
  sessions: { date: string | null; status: string | null }[];
  earliestEnrollment: Date;
  maxWarningLevel: number;
  now: Date;
}): RiskPerson {
  const { id, name, email, role, sessions, earliestEnrollment, maxWarningLevel, now } = params;
  const reasons: string[] = [];
  let score = 0;

  const pastSessions = sessions
    .filter((s) => s.date && new Date(s.date) <= now)
    .sort((a, b) => new Date(b.date!).getTime() - new Date(a.date!).getTime());

  const lastComplete = pastSessions.find((s) => s.status === "Complete");
  const daysSinceLastComplete = lastComplete?.date
    ? differenceInDays(now, new Date(lastComplete.date))
    : null;
  const daysEnrolled = differenceInDays(now, earliestEnrollment);

  if (daysSinceLastComplete === null) {
    if (daysEnrolled >= 14) {
      score += 40;
      reasons.push("No sessions recently");
    } else {
      score += 10;
    }
  } else if (daysSinceLastComplete >= 28) {
    score += 40;
    reasons.push(`Last session ${daysSinceLastComplete} days ago`);
  } else if (daysSinceLastComplete >= 21) {
    score += 30;
    reasons.push(`Last session ${daysSinceLastComplete} days ago`);
  } else if (daysSinceLastComplete >= 14) {
    score += 18;
    reasons.push(`Last session ${daysSinceLastComplete} days ago`);
  } else if (daysSinceLastComplete >= 7) {
    score += 8;
  }

  let completedRecent = 0;
  let missedOrCancelledRecent = 0;
  let consecutiveMissed = 0;
  let countingStreak = true;

  for (const s of pastSessions) {
    if (s.status === "Complete") {
      completedRecent++;
      countingStreak = false;
    } else if (s.status && PAST_MISSED_STATUSES.has(s.status)) {
      missedOrCancelledRecent++;
      if (countingStreak) consecutiveMissed++;
    }
  }

  const totalResolved = completedRecent + missedOrCancelledRecent;
  if (totalResolved >= 2) {
    const missRate = missedOrCancelledRecent / totalResolved;
    if (missRate >= 0.5 && missedOrCancelledRecent >= 2) {
      score += 25;
      reasons.push("Cancelling or missing often");
    } else if (missRate >= 0.3) {
      score += 15;
      reasons.push("Cancelling or missing often");
    } else if (missRate >= 0.15) {
      score += 8;
    }
  }

  if (consecutiveMissed >= 3) {
    score += 20;
    reasons.push(`Missed ${consecutiveMissed} in a row`);
  } else if (consecutiveMissed === 2) {
    score += 12;
    reasons.push("Missed 2 in a row");
  } else if (consecutiveMissed === 1) {
    score += 5;
  }

  if (maxWarningLevel >= 4) {
    score += 15;
    reasons.push("Got a 4-week warning");
  } else if (maxWarningLevel === 3) {
    score += 10;
    reasons.push("Got a 3-week warning");
  }

  const clamped = Math.min(100, score);
  const level: RiskLevel = clamped >= 65 ? "High" : clamped >= 35 ? "Medium" : "Low";

  return {
    id,
    name,
    email,
    role,
    score: clamped,
    level,
    daysSinceLastComplete,
    missedOrCancelledRecent,
    completedRecent,
    reasons,
  };
}

function summarize(people: RiskPerson[]): RoleRiskSummary {
  let highCount = 0;
  let mediumCount = 0;
  let lowCount = 0;

  for (const p of people) {
    if (p.level === "High") highCount++;
    else if (p.level === "Medium") mediumCount++;
    else lowCount++;
  }

  const atRisk = people.filter((p) => p.level !== "Low").sort((a, b) => b.score - a.score);

  return {
    highCount,
    mediumCount,
    lowCount,
    totalActive: people.length,
    atRisk,
  };
}

export async function getDropoutRiskStats(): Promise<{
  data: DropoutRiskData | null;
  error: string | null;
}> {
  await requireAdmin();

  try {
    const supabase = await createAdminClient();
    const now = new Date();
    const lookbackStart = subDays(now, 90).toISOString();

    const [{ data: enrollments, error: enrollErr }, { data: sessions, error: sessErr }] =
      await Promise.all([
        supabase
          .from(Table.Enrollments)
          .select("tutor_id, student_id, created_at, inactivity_warning_level")
          .eq("paused", false),
        supabase
          .from(Table.Sessions)
          .select("tutor_id, student_id, date, status")
          .gte("date", lookbackStart)
          .lte("date", now.toISOString()),
      ]);

    if (enrollErr) return { data: null, error: enrollErr.message };
    if (sessErr) return { data: null, error: sessErr.message };

    const tutorMeta = new Map<string, { earliest: Date; maxWarning: number }>();
    const studentMeta = new Map<string, { earliest: Date; maxWarning: number }>();

    for (const e of enrollments ?? []) {
      const created = new Date(e.created_at);
      const warn = e.inactivity_warning_level ?? 0;

      if (e.tutor_id) {
        const prev = tutorMeta.get(e.tutor_id);
        tutorMeta.set(e.tutor_id, {
          earliest: prev && prev.earliest < created ? prev.earliest : created,
          maxWarning: prev ? Math.max(prev.maxWarning, warn) : warn,
        });
      }
      if (e.student_id) {
        const prev = studentMeta.get(e.student_id);
        studentMeta.set(e.student_id, {
          earliest: prev && prev.earliest < created ? prev.earliest : created,
          maxWarning: prev ? Math.max(prev.maxWarning, warn) : warn,
        });
      }
    }

    const profileIds = Array.from(new Set([...tutorMeta.keys(), ...studentMeta.keys()]));
    if (profileIds.length === 0) {
      return {
        data: {
          students: summarize([]),
          tutors: summarize([]),
        },
        error: null,
      };
    }

    const profileMap = new Map<
      string,
      { first_name: string; last_name: string; email: string | null; status: string }
    >();

    for (let i = 0; i < profileIds.length; i += 500) {
      const chunk = profileIds.slice(i, i + 500);
      const { data: profiles, error: profErr } = await supabase
        .from(Table.Profiles)
        .select("id, first_name, last_name, email, status")
        .in("id", chunk);

      if (profErr) return { data: null, error: profErr.message };
      for (const p of profiles ?? []) {
        profileMap.set(p.id, p);
      }
    }

    const tutorSessions = new Map<string, { date: string | null; status: string | null }[]>();
    const studentSessions = new Map<string, { date: string | null; status: string | null }[]>();

    for (const s of sessions ?? []) {
      if (s.tutor_id && tutorMeta.has(s.tutor_id)) {
        const list = tutorSessions.get(s.tutor_id) ?? [];
        list.push({ date: s.date, status: s.status });
        tutorSessions.set(s.tutor_id, list);
      }
      if (s.student_id && studentMeta.has(s.student_id)) {
        const list = studentSessions.get(s.student_id) ?? [];
        list.push({ date: s.date, status: s.status });
        studentSessions.set(s.student_id, list);
      }
    }

    const students: RiskPerson[] = [];
    for (const [id, meta] of studentMeta.entries()) {
      const prof = profileMap.get(id);
      if (!prof || prof.status !== "Active") continue;
      students.push(
        scorePerson({
          id,
          name: `${prof.first_name} ${prof.last_name}`.trim(),
          email: prof.email ?? "",
          role: "Student",
          sessions: studentSessions.get(id) ?? [],
          earliestEnrollment: meta.earliest,
          maxWarningLevel: meta.maxWarning,
          now,
        }),
      );
    }

    const tutors: RiskPerson[] = [];
    for (const [id, meta] of tutorMeta.entries()) {
      const prof = profileMap.get(id);
      if (!prof || prof.status !== "Active") continue;
      tutors.push(
        scorePerson({
          id,
          name: `${prof.first_name} ${prof.last_name}`.trim(),
          email: prof.email ?? "",
          role: "Tutor",
          sessions: tutorSessions.get(id) ?? [],
          earliestEnrollment: meta.earliest,
          maxWarningLevel: meta.maxWarning,
          now,
        }),
      );
    }

    return {
      data: {
        students: summarize(students),
        tutors: summarize(tutors),
      },
      error: null,
    };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : "Failed to load dropout risk predictions",
    };
  }
}
