"use client";

import { PairingLog, PairingRequest, SharedPairing } from "@/types/pairing";
import { mapRpcPairingLog } from "@/lib/pairing/mapDisplayLogs";
import { findSharedHour, toEasternAvailability } from "@/lib/pairing/overlap";
import { getProfile, getProfileRole } from "../user/client.actions";
import { supabase } from "../../supabase/client";
import { getAccountEnrollments } from "../enrollment/client.actions";
import { Table } from "../../supabase/tables";
import { PairingLogSchemaType } from "../../pairing/types";
import { Person } from "@/types/enrollment";
import { Availability, Enrollment, Meeting, Profile } from "@/types";
import { ProfilePairingMetadata } from "@/types/profile";
import axios, { AxiosResponse } from "axios"; // Not used, can be removed
import { toast } from "react-hot-toast";
import { PairingConfirmationEmailProps } from "@/types/email";
import {
  sendStudentPairingConfirmationEmail,
  sendTutorPairingConfirmationEmail,
} from "../email/server.actions";
import { addEnrollment, removeEnrollment } from "../enrollment/server.actions";
import { getProfileWithProfileId } from "../user/client.actions";
import { getMeeting } from "../meeting/client.actions";
import { deletePairingServer, sendPairingAlertToWebhook } from "./server.actions";

/** Queue requests with each profile's availability converted to Eastern, so rows compare. */
export const getAllPairingRequests = async (profileType: "student" | "tutor") => {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    throw new Error("Missing Supabase environment variables");
  }

  const { data, error } = await supabase.rpc("get_all_pairing_requests", {
    p_type: profileType,
  });

  if (error || !data?.length) {
    return { data: (data ?? null) as PairingRequest[] | null, error };
  }

  const hasRenderableProfileData = (profile: Record<string, any>) =>
    Boolean(
      profile.email ??
      profile.firstName ??
      profile.first_name ??
      profile.lastName ??
      profile.last_name,
    );

  const rows = (data as Record<string, any>[]).map((row) => {
    const profile = (row.profile ?? {}) as Record<string, any>;
    return {
      ...row,
      userId: row.userId ?? row.user_id ?? "",
      profile: {
        ...profile,
        firstName: profile.firstName ?? profile.first_name ?? profile.firstname ?? "",
        lastName: profile.lastName ?? profile.last_name ?? profile.lastname ?? "",
        availability: toEasternAvailability(profile.availability, profile.timezone),
        subjects_of_interest: Array.isArray(profile.subjects_of_interest)
          ? profile.subjects_of_interest
          : [],
        languages_spoken: Array.isArray(profile.languages_spoken) ? profile.languages_spoken : [],
      },
    };
  }) as PairingRequest[];

  const missingProfileIds = Array.from(
    new Set(
      rows
        .filter((row) => !hasRenderableProfileData(row.profile as Record<string, any>))
        .map((row) => row.userId)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  if (missingProfileIds.length > 0) {
    const [profilesByIdResult, profilesByUserIdResult] = await Promise.all([
      supabase
        .from(Table.Profiles)
        .select(
          "id, user_id, email, first_name, last_name, availability, timezone, subjects_of_interest, languages_spoken",
        )
        .in("id", missingProfileIds),
      supabase
        .from(Table.Profiles)
        .select(
          "id, user_id, email, first_name, last_name, availability, timezone, subjects_of_interest, languages_spoken",
        )
        .in("user_id", missingProfileIds),
    ]);

    const fallbackProfiles = [
      ...(profilesByIdResult.data ?? []),
      ...(profilesByUserIdResult.data ?? []),
    ] as Array<{
      id: string;
      user_id: string | null;
      email: string | null;
      first_name: string | null;
      last_name: string | null;
      availability: unknown[] | null;
      timezone: string | null;
      subjects_of_interest: string[] | null;
      languages_spoken: string[] | null;
    }>;

    const fallbackByKey = new Map<string, (typeof fallbackProfiles)[number]>();
    for (const profile of fallbackProfiles) {
      fallbackByKey.set(profile.id, profile);
      if (profile.user_id) fallbackByKey.set(profile.user_id, profile);
    }

    for (const row of rows) {
      if (hasRenderableProfileData(row.profile as Record<string, any>)) continue;
      const fallback = fallbackByKey.get(row.userId);
      if (!fallback) continue;
      row.profile = {
        ...row.profile,
        email: row.profile.email ?? fallback.email ?? "",
        firstName: row.profile.firstName ?? fallback.first_name ?? "",
        lastName: row.profile.lastName ?? fallback.last_name ?? "",
        availability: toEasternAvailability(fallback.availability, fallback.timezone),
        subjects_of_interest: Array.isArray(row.profile.subjects_of_interest)
          ? row.profile.subjects_of_interest
          : Array.isArray(fallback.subjects_of_interest)
            ? fallback.subjects_of_interest
            : [],
        languages_spoken: Array.isArray(row.profile.languages_spoken)
          ? row.profile.languages_spoken
          : Array.isArray(fallback.languages_spoken)
            ? fallback.languages_spoken
            : [],
      } as PairingRequest["profile"];
    }
  }

  const ids = rows.map((r) => r.request_id);
  const { data: queueRows, error: queueErr } = await supabase
    .from(Table.PairingRequests)
    .select("id, in_queue")
    .in("id", ids);

  if (queueErr || !queueRows?.length) {
    return { data: rows, error };
  }

  const activeIds = new Set(
    queueRows
      .filter((r) => (r as { in_queue?: boolean }).in_queue !== false)
      .map((r) => r.id as string),
  );

  return {
    data: rows.filter((r) => activeIds.has(r.request_id)),
    error: null,
  };
};

export type MyPairingRequest = {
  id: string;
  request_id: string;
  type: "student" | "tutor";
  status: string;
  priority: number;
  notes: string | null;
  createdAt: string;
  excludeRejectedTutors: boolean;
  /** false = left queue (archived); row kept for history */
  inQueue: boolean;
};

export const getProfilePairingQueueState = async (profileId: string): Promise<boolean> => {
  const { data, error } = await supabase
    .from(Table.PairingRequests)
    .select("in_queue")
    .eq("user_id", profileId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("getProfilePairingQueueState error", error);
    return false;
  }

  return data?.in_queue === true;
};

export const getMyPairingRequest = async (profileId: string): Promise<MyPairingRequest | null> => {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    throw new Error("Missing Supabase environment variables");
  }

  const { data, error } = await supabase
    .from(Table.PairingRequests)
    .select("id, type, status, priority, notes, created_at, exclude_rejected_tutors, in_queue")
    .eq("user_id", profileId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("getMyPairingRequest error", error);
    return null;
  }
  if (!data) return null;

  const row = data as {
    id: string;
    type: string;
    status: string | null;
    priority: number | null;
    notes: string | null;
    created_at: string | null;
    exclude_rejected_tutors: boolean | null;
    in_queue?: boolean | null;
  };

  return {
    id: row.id,
    request_id: row.id,
    type: row.type as "student" | "tutor",
    status: row.status ?? "pending",
    priority: row.priority ?? 2,
    notes: row.notes ?? null,
    createdAt: row.created_at ?? new Date().toISOString(),
    excludeRejectedTutors: row.exclude_rejected_tutors ?? true,
    inQueue: row.in_queue !== false,
  };
};

export const createPairingRequest = async (
  userId: string,
  notes: string,
  excludeRejectedTutors: boolean = true,
) => {
  const [profile, enrollments] = await Promise.all([
    getProfile(userId),
    getAccountEnrollments(userId),
  ]);

  if (!profile) throw new Error("failed to validate profile role");

  const enrollmentCount = enrollments?.length ?? 0;
  const priority = enrollmentCount < 1 ? 1 : 2;

  const { data: existing } = await supabase
    .from(Table.PairingRequests)
    .select("id, in_queue")
    .eq("user_id", profile.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const existingRow = existing as {
    id: string;
    in_queue?: boolean | null;
  } | null;

  if (existingRow?.id) {
    if (existingRow.in_queue !== false) {
      throw new Error("You are already in the pairing queue.");
    }

    const { error: upErr } = await supabase
      .from(Table.PairingRequests)
      .update({
        in_queue: true,
        notes,
        priority,
        exclude_rejected_tutors: excludeRejectedTutors,
        status: "pending",
      })
      .eq("id", existingRow.id);

    if (upErr) throw upErr;

    supabase.from("pairing_logs").insert([
      {
        type: "pairing-que-entered",
        message: `${profile.firstName} ${profile.lastName} has rejoined the pairing queue.`,
        error: false,
        metadata: {
          profile_id: profile.id,
        },
      } as PairingLogSchemaType,
    ]);
    return;
  }

  const result = await supabase.from(Table.PairingRequests).insert([
    {
      user_id: profile.id,
      type: profile.role.toLowerCase(),
      priority,
      notes,
      exclude_rejected_tutors: excludeRejectedTutors,
      in_queue: true,
    },
  ]);

  if (!result.error) {
    supabase.from("pairing_logs").insert([
      {
        type: "pairing-que-entered",
        message: `${profile.firstName} ${profile.lastName} has entered the queue.`,
        error: false,
        metadata: {
          profile_id: profile.id,
        },
      } as PairingLogSchemaType,
    ]);
  }
};

/** Archives the request (in_queue = false); row and notes are kept. */
export const removePairingRequest = async (id: string) => {
  try {
    const { error } = await supabase
      .from("pairing_requests")
      .update({ in_queue: false })
      .eq("id", id);
    if (error) throw error;
  } catch (error) {
    console.error("Unable to archive pairing request", error);
    throw error;
  }
};

export const updatePairingRequest = async (
  requestId: string,
  updates: {
    notes?: string;
    exclude_rejected_tutors?: boolean;
    priority?: number;
  },
) => {
  const payload: {
    notes?: string;
    exclude_rejected_tutors?: boolean;
    priority?: number;
  } = {};
  if (updates.notes !== undefined) payload.notes = updates.notes;
  if (updates.exclude_rejected_tutors !== undefined)
    payload.exclude_rejected_tutors = updates.exclude_rejected_tutors;
  if (updates.priority !== undefined) payload.priority = updates.priority;

  if (Object.keys(payload).length === 0) return;

  const { error } = await supabase.from("pairing_requests").update(payload).eq("id", requestId);

  if (error) throw error;
};

export const setExcludeRejectedTutorsPreference = async (
  userId: string,
  excludeRejectedTutors: boolean,
) => {
  const [profile, enrollments] = await Promise.all([
    getProfile(userId),
    getAccountEnrollments(userId),
  ]);

  if (!profile) throw new Error("failed to validate profile role");

  const { data: existing, error: existingError } = await supabase
    .from(Table.PairingRequests)
    .select("id")
    .eq("user_id", profile.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existingError) throw existingError;

  if (existing?.id) {
    await updatePairingRequest(existing.id, {
      exclude_rejected_tutors: excludeRejectedTutors,
    });
    return existing.id;
  }

  const priority = (enrollments?.length ?? 0) < 1 ? 1 : 2;

  const { data, error } = await supabase
    .from(Table.PairingRequests)
    .insert([
      {
        user_id: profile.id,
        type: profile.role.toLowerCase(),
        priority,
        notes: "",
        status: "draft",
        exclude_rejected_tutors: excludeRejectedTutors,
        in_queue: false,
      },
    ])
    .select("id")
    .single();

  if (error) throw error;

  return data.id as string;
};

export const acceptStudentMatch = () => {};

export const getPairingLogs = async (
  start_time: string,
  end_time: string,
): Promise<PairingLog[]> => {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    throw new Error("Missing Supabase environment variables");
  }

  const { data: logs, error } = await supabase.rpc("get_pairing_logs", {
    start_time,
    end_time,
  });

  if (error) throw error;
  if (!logs) return [];

  return logs.map((log) =>
    mapRpcPairingLog(log as unknown as Parameters<typeof mapRpcPairingLog>[0]),
  );
};

export type IncomingPairingMatch = {
  tutor: Person & ProfilePairingMetadata & { timezone?: string | null };
  student: Person & ProfilePairingMetadata & { timezone?: string | null };
  tutor_id: string;
  pairing_match_id: string;
  created_at: string;
  tutor_status?: string | null;
};

/** Pending matches for a profile, with both people's availability converted to Eastern. */
export const getIncomingPairingMatches = async (profileId: string) => {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    throw new Error("Missing Supabase environment variables");
  }

  const { data, error } = await supabase.rpc("get_pairing_matches_with_profiles", {
    requestor: profileId,
  });

  if (error || !data) return data;

  const list = data as unknown as IncomingPairingMatch[];
  const withEasternAvailability = (person: IncomingPairingMatch["tutor"]) => ({
    ...person,
    availability: toEasternAvailability(person.availability, person.timezone),
  });
  return list
    .filter((m) => m.tutor_status !== "rejected" && m.tutor_status !== "accepted")
    .map((m) => ({
      ...m,
      tutor: withEasternAvailability(m.tutor),
      student: withEasternAvailability(m.student),
    }));
};

export const deletePairing = async (tutorId: string, studentId: string) => {
  return deletePairingServer(tutorId, studentId);
};

export const handleResolveQueues = () => {
  const promise = axios.post("/api/pairing");
  toast.promise(promise, {
    success: "Successfully ran pairing process",
    error: "Failed to run pairing process",
    loading: "Pairing...",
  });
};

export const findAvailableSessionTimes = async () => {
  try {
    for (let i = 0; i < 1000; ++i) {}
  } catch (error) {}
};

// Function to convert time string to minutes since midnight
export function timeToMinutes(timeString: string): number {
  const [hours, minutes, seconds = 0] = timeString.split(":").map(Number);
  return hours * 60 + minutes + seconds / 60;
}

export const isOverlap = (start1: number, end1: number, start2: number, end2: number) => {
  try {
    return start1 < end2 && start2 < end1;
  } catch (error) {
    throw error;
  }
};

export const getAvailableMeetingLink = async (start: string, end: string, day: string) => {
  try {
    const requestedStart = timeToMinutes(start);
    const requestedEnd = timeToMinutes(end);

    if (!Number.isFinite(requestedStart) || !Number.isFinite(requestedEnd)) {
      throw new Error(`Invalid requested meeting time: ${start}-${end}`);
    }

    const { data: allEnrollments, error } = await supabase
      .from("Enrollments")
      .select("meetingId, day, start_time, end_time");

    if (error) throw error;

    // Filter in JavaScript
    const availableMeetings =
      allEnrollments?.filter((enrollment) => {
        // Not scheduled for the requested day - consider it available
        if (!enrollment.day || enrollment.day !== day) {
          return true;
        }

        const enrollmentStart = timeToMinutes(enrollment.start_time ?? "");
        const enrollmentEnd = timeToMinutes(enrollment.end_time ?? "");

        // An incomplete schedule cannot conflict with the requested slot.
        if (!Number.isFinite(enrollmentStart) || !Number.isFinite(enrollmentEnd)) {
          return true;
        }

        const hasConflict = isOverlap(enrollmentStart, enrollmentEnd, requestedStart, requestedEnd);

        // Return true if NO conflict (available)
        return !hasConflict;
      }) || [];

    return availableMeetings.length > 0 ? availableMeetings[0] : null;
  } catch (error) {
    console.error("Full error:", error);
    throw error;
  }
};

/** Weekly enrollment for the given one-hour Eastern slot, or null if no meeting link is free. */
const getAutomaticEnrollment = async (
  tutor: Profile,
  student: Profile,
  schedule: Availability,
): Promise<Omit<Enrollment, "id" | "createdAt"> | null> => {
  const meeting = await getAvailableMeetingLink(schedule.startTime, schedule.endTime, schedule.day);
  if (!meeting?.meetingId) return null;

  return {
    student,
    tutor,
    day: schedule.day,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    meetingId: meeting.meetingId,
    paused: false,
    duration: 1,
    startDate: new Date().toISOString(),
    endDate: null,
    summary: "Automatically Created Enrollment",
    frequency: "weekly",
  };
};

export const updatePairingMatchStatus = async (
  profileId: string,
  matchId: string,
  status: "accepted" | "rejected",
  enrollment: Enrollment | null = null,
) => {
  let autoEnrollment: Omit<Enrollment, "id" | "createdAt"> | null = null;

  const { data: pmRaw, error: pmError } = await supabase
    .rpc("get_pairing_match", {
      match_id: matchId,
    })
    .single();

  if (pmError || !pmRaw) {
    console.error("get_pairing_match", pmError);
    return;
  }

  const pairingMatch = pmRaw as unknown as IncomingPairingMatch;
  const { student, tutor } = pairingMatch;

  if (status === "accepted") {
    const studentData: Profile | null = await getProfileWithProfileId(student.id);
    const tutorData: Profile | null = await getProfileWithProfileId(tutor.id);

    if (!studentData) throw new Error("Unable to fetch student information");
    if (!tutorData) throw new Error("Unable to fetch tutorData");

    // Checked before accepting: an accepted match can't be decided again.
    const schedule = findSharedHour(tutorData, studentData);
    if (!schedule) throw new Error("no one-hour time works for both the tutor and the student");

    const acceptUpdate = await supabase
      .from("pairing_matches")
      .update({ tutor_status: "accepted" })
      .eq("id", matchId)
      .eq("tutor_id", profileId);
    if (acceptUpdate.error) {
      console.error(acceptUpdate.error);
      return;
    }

    // create new unique student tutor pairing
    const createdPairingResult = await supabase.from("Pairings").insert([
      {
        student_id: student.id,
        tutor_id: tutor.id,
      },
    ]);

    const createdPairingError = createdPairingResult.error;
    if (createdPairingError) {
      if (createdPairingError?.code === "23505") {
        throw new Error("student - tutor pairing already exists");
      }
      console.error(createdPairingResult.error);
      throw new Error("failed to create pairings");
      return;
    }

    autoEnrollment = await getAutomaticEnrollment(tutorData, studentData, schedule);
    if (!autoEnrollment) throw new Error("Unable to find a free meeting link");
    await addEnrollment(autoEnrollment, true);

    const meetingData: Meeting | null = await getMeeting(autoEnrollment.meetingId);

    if (!meetingData) throw new Error("Unable to get meeting information");

    const emailData: PairingConfirmationEmailProps = {
      student: studentData,
      tutor: tutorData,
      startDate: autoEnrollment.startDate,
      availability: schedule,
      meeting: meetingData,
    };

    try {
      await sendStudentPairingConfirmationEmail(emailData, studentData.email);
      await sendTutorPairingConfirmationEmail(emailData, tutorData.email);
    } catch (error) {
      //rollback if error. removeEnrollment also removes the first session addEnrollment created.
      const { data: createdEnrollments } = await supabase
        .from("Enrollments")
        .select("id")
        .eq("tutor_id", tutor.id)
        .eq("student_id", student.id);

      await Promise.all(
        (createdEnrollments ?? []).map((enrollment) => removeEnrollment(enrollment.id)),
      );

      await deletePairingServer(tutor.id, student.id);
    }
    // Replace the fetch with:

    const log = await supabase.from("pairing_logs").insert([
      {
        type: "pairing-match-accepted",
        message: `${tutor.first_name} ${tutor.last_name} has accepted ${student.first_name} ${student.last_name} as a student`,
        error: false,
        metadata: {
          profile_id: profileId,
        },
      } as PairingLogSchemaType,
    ]);

    await sendPairingAlertToWebhook(tutorData, studentData, autoEnrollment);
  } else if (status === "rejected") {
    const rejectUpdate = await supabase
      .from("pairing_matches")
      .update({
        tutor_status: "rejected",
      })
      .eq("id", matchId)
      .eq("tutor_id", profileId);

    if (rejectUpdate.error) throw rejectUpdate.error;

    const { error: reqErr } = await supabase
      .from("pairing_requests")
      .update({
        status: "pending",
      })
      .in("user_id", [student.id, tutor.id]);

    if (reqErr) throw reqErr;

    await supabase.from("pairing_logs").insert([
      {
        type: "pairing-match-rejected",
        message: `${tutor.first_name} ${tutor.last_name} has declined ${student.first_name} ${student.last_name} as a student`,
        error: false,
        metadata: {
          profile_id: profileId,
        },
      } as PairingLogSchemaType,
    ]);
  }
};
