"use server";

import { Enrollment, Meeting, Profile } from "@/types";
import { SharedPairing } from "@/types/pairing";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import axios from "axios";
import { getProfile } from "../user/client.actions";
import { createServerClient } from "../../supabase/server";
import { getUserFromAction } from "../user/server.actions";
import { IncomingPairingMatch } from "./client.actions";
import { NextResponse } from "next/server";
import { PairingLogSchemaType } from "../../pairing/types";
import { getOverlappingAvailabilites } from "../enrollment/client.actions";
import { removeFutureSessions } from "../enrollment/server.actions";
import { formatDateAdmin, to12Hour } from "../../utils";
import {
  requireAdmin,
  requireAuthenticatedProfile,
  requireEnrollmentAccess,
  requireSelfOrAdmin,
  requireTutorProfileAccess,
} from "../auth/authz.server";
import { getPairingRejectionCooldown } from "../../pairing/rejection-config";
import { DestructiveActivityContext, logDestructiveActivities, logError } from "@/lib/posthog";
import {
  buildEnrollmentDeletionSnapshot,
  buildPairingDeletionSnapshot,
  ENROLLMENT_DELETION_AUDIT_SELECT,
  enrollmentDeletionProperties,
  PAIRING_DELETION_AUDIT_SELECT,
  pairingDeletionProperties,
  type EnrollmentDeletionSnapshot,
  type PairingDeletionSnapshot,
} from "@/lib/audit/deletion-audit";

export const getPairingFromEnrollmentId = async (enrollmentId: string) => {
  try {
    await requireEnrollmentAccess(enrollmentId);
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("Enrollments")
      .select("pairing_id")
      .eq("id", enrollmentId)
      .single();
    if (error) throw error;
    return data.pairing_id;
  } catch (error) {
    console.error("Unable to get pairing from enrollment", error);
    await logError(
      error,
      { function: "getPairingFromEnrollmentId", enrollment_id: enrollmentId },
      "pairing_error",
    );
    throw error;
  }
};

export async function getAccountPairings(userId: string) {
  try {
    await requireSelfOrAdmin(userId);
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("get_user_pairings_with_profiles", {
      requestor_auth_id: userId,
    });

    if (error) {
      console.error("Error fetching enrollments:", error);
      await logError(error, { function: "getAccountPairings", user_id: userId }, "pairing_error");
      return null;
    }

    return data as unknown as SharedPairing[];
  } catch (error) {
    console.error("Unable to get account pairings", error);
    await logError(error, { function: "getAccountPairings", user_id: userId }, "pairing_error");
    throw error;
  }
}

export const deleteAllPairingRequests = async () => {
  try {
    await requireAdmin();
    if (
      !process.env.NEXT_PUBLIC_SUPABASE_URL ||
      !process.env.SUPABASE_SERVICE_ROLE_KEY ||
      !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ) {
      throw new Error("Missing Supabase environment variables");
    }

    const supabase = await createClient();

    // // Delete all rows from pairing_requests
    // const { error: pairingRequestsError } = await supabase
    //   .from("pairing_requests")
    //   .delete()
    //   .not("id", "is", null);

    // if (pairingRequestsError) {
    //   console.error("Error deleting pairing_requests:", pairingRequestsError);
    // } else {
    //   console.log("All rows deleted from pairing_requests successfully");
    // }

    // // Delete all rows from pairing_matches
    // const { error: pairingMatchesError } = await supabase
    //   .from("pairing_matches")
    //   .delete()
    //   .not("id", "is", null);

    // if (pairingMatchesError) {
    //   console.error("Error deleting pairing_matches:", pairingMatchesError);
    // } else {
    //   console.log("All rows deleted from pairing_matches successfully");
    // }

    // // Delete all rows from pairing_logs
    // const { error: pairingLogsError } = await supabase
    //   .from("pairing_logs")
    //   .delete()
    //   .not("id", "is", null);

    // if (pairingLogsError) {
    //   console.error("Error deleting pairing_logs:", pairingLogsError);
    // } else {
    //   console.log("All rows deleted from pairing_logs successfully");
    // }
  } catch (err: any) {
    console.error(err.message);
    await logError(err, { function: "deleteAllPairingRequests" }, "pairing_error");
  }
};

/**
 * Tutors to exclude from matching: rejected this student while cooldown applies.
 * Uses PAIRING_REJECTION_COOLDOWN_DAYS (never / -1 = always exclude; N = days since rejection).
 */
export const getRejectedTutorIdsForStudent = async (
  studentProfileId: string,
): Promise<string[]> => {
  // Runs from cron as well as the admin UI; match the rest of the pairing
  // workflow, which uses the service-role client.
  const supabase = await createAdminClient();
  const cooldown = getPairingRejectionCooldown();

  const { data, error } = await supabase
    .from("pairing_matches")
    .select("tutor_id, rejected_at, created_at")
    .eq("student_id", studentProfileId)
    .eq("tutor_status", "rejected");

  if (error) {
    console.error("getRejectedTutorIdsForStudent error", error);
    await logError(
      error,
      { function: "getRejectedTutorIdsForStudent", student_profile_id: studentProfileId },
      "pairing_error",
    );
    return [];
  }
  if (!data?.length) return [];

  if (cooldown === "never") {
    return data.map((row) => row.tutor_id as string);
  }

  const cutoffMs = Date.now() - cooldown * 24 * 60 * 60 * 1000;
  return data
    .filter((row) => {
      const raw =
        (row as { rejected_at?: string | null; created_at?: string }).rejected_at ??
        (row as { created_at?: string }).created_at;
      if (!raw) return true;
      return new Date(raw).getTime() >= cutoffMs;
    })
    .map((row) => row.tutor_id as string);
};

export const resetPairingQueues = async () => {
  await requireAdmin();
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    throw new Error("Missing Supabase environment variables");
  }

  const supabase = await createClient();

  const { error } = await supabase
    .from("pairing_requests")
    .update({ status: "pending" })
    .not("id", "is", null); // forces Supabase to delete all rows

  if (error) {
    console.error("Error deleting rows:", error);
    await logError(error, { function: "resetPairingQueues" }, "pairing_error");
  } else {
  }
};

export const deletePairingServer = async (tutorId: string, studentId: string) => {
  try {
    const adminSupabase = await createAdminClient();

    const user = await getUserFromAction();
    if (!user) throw new Error("Unauthorized");

    const { data: requestorProfile, error: requestorProfileError } = await adminSupabase
      .from("Profiles")
      .select("id, role")
      .eq("user_id", user.id)
      .single();

    if (requestorProfileError) throw requestorProfileError;
    if (requestorProfile.role !== "Admin" && requestorProfile.id !== tutorId) {
      throw new Error("Forbidden");
    }

    const { data: pairings, error: pairingsError } = await adminSupabase
      .from("Pairings")
      .select(PAIRING_DELETION_AUDIT_SELECT)
      .eq("tutor_id", tutorId)
      .eq("student_id", studentId);

    if (pairingsError) throw pairingsError;

    const pairingIds = (pairings || []).map((pairing: any) => pairing.id).filter(Boolean);
    const pairingSnapshots = (pairings ?? []).map((pairing) =>
      buildPairingDeletionSnapshot(pairing, pairing.student, pairing.tutor),
    );

    const enrollmentSnapshots = new Map<string, EnrollmentDeletionSnapshot>();

    const { data: matchingEnrollments, error: matchingEnrollmentsError } = await adminSupabase
      .from("Enrollments")
      .select(ENROLLMENT_DELETION_AUDIT_SELECT)
      .eq("tutor_id", tutorId)
      .eq("student_id", studentId);

    if (matchingEnrollmentsError) throw matchingEnrollmentsError;
    matchingEnrollments?.forEach((enrollment: any) => {
      if (enrollment.id) {
        enrollmentSnapshots.set(
          enrollment.id,
          buildEnrollmentDeletionSnapshot(enrollment, enrollment.student, enrollment.tutor),
        );
      }
    });

    if (pairingIds.length > 0) {
      const { data: pairingEnrollments, error: pairingEnrollmentsError } = await adminSupabase
        .from("Enrollments")
        .select(ENROLLMENT_DELETION_AUDIT_SELECT)
        .in("pairing_id", pairingIds);

      if (pairingEnrollmentsError) throw pairingEnrollmentsError;
      pairingEnrollments?.forEach((enrollment: any) => {
        if (enrollment.id) {
          enrollmentSnapshots.set(
            enrollment.id,
            buildEnrollmentDeletionSnapshot(enrollment, enrollment.student, enrollment.tutor),
          );
        }
      });
    }

    const enrollmentIdList = Array.from(enrollmentSnapshots.keys());
    const auditContext: DestructiveActivityContext = {
      actor: {
        type: "user",
        userId: user.id,
        profileId: requestorProfile.id,
        role: requestorProfile.role ?? undefined,
      },
      source: "deletePairingServer",
      reason: "manual_pairing_removal",
    };

    if (enrollmentIdList.length > 0) {
      await removeFutureSessions(enrollmentIdList, adminSupabase, auditContext);

      const { data: deletedEnrollments, error: deleteEnrollmentsError } = await adminSupabase
        .from("Enrollments")
        .delete()
        .in("id", enrollmentIdList)
        .select("id");

      if (deleteEnrollmentsError) throw deleteEnrollmentsError;

      const deletedEnrollmentIds = new Set(
        (deletedEnrollments ?? []).map((enrollment) => enrollment.id),
      );
      const deletedEnrollmentSnapshots = Array.from(enrollmentSnapshots.values()).filter(
        (enrollment) => deletedEnrollmentIds.has(enrollment.id),
      );

      await logDestructiveActivities({
        ...auditContext,
        resourceType: "enrollment",
        deletedObjects: deletedEnrollmentSnapshots,
        relatedResourceType: "pairing",
        relatedResourceIds: pairingIds,
        getResourceProperties: (deletedObject) =>
          enrollmentDeletionProperties(deletedObject as EnrollmentDeletionSnapshot),
      });
    }

    const { data: deletedPairings, error: deletePairingError } = await adminSupabase
      .from("Pairings")
      .delete()
      .eq("tutor_id", tutorId)
      .eq("student_id", studentId)
      .select("id");

    if (deletePairingError) throw deletePairingError;

    const deletedPairingIds = new Set((deletedPairings ?? []).map((pairing) => pairing.id));
    const deletedPairingSnapshots = pairingSnapshots.filter((pairing) =>
      deletedPairingIds.has(pairing.id),
    );

    await logDestructiveActivities({
      ...auditContext,
      resourceType: "pairing",
      deletedObjects: deletedPairingSnapshots,
      getResourceProperties: (deletedObject) =>
        pairingDeletionProperties(deletedObject as PairingDeletionSnapshot),
    });

    return { success: true };
  } catch (error) {
    console.error("Failed to delete pairing:", error);
    await logError(
      error,
      { function: "deletePairingServer", tutor_id: tutorId, student_id: studentId },
      "pairing_error",
    );
    throw error;
  }
};

// Long enough for a slow accept to fail, short enough that an established pairing can't be undone.
const UNDO_ACCEPTANCE_WINDOW_MS = 10 * 60 * 1000;

/**
 * Puts a match back to pending when setting up its enrollment failed after it was accepted.
 * Uses the service role because tutors can't reopen a decided match themselves. Requires the
 * pairing to have just been created, so a tutor can't use this to reopen an older match or one
 * whose pairing an admin has since removed.
 */
export const undoPairingAcceptance = async (matchId: string) => {
  await requireAuthenticatedProfile();
  const supabase = await createAdminClient();
  const { data: match } = await supabase
    .from("pairing_matches")
    .select("tutor_id, student_id, tutor_status")
    .eq("id", matchId)
    .single()
    .throwOnError();
  if (!match.tutor_id || !match.student_id) throw new Error("Pairing match is incomplete");
  await requireTutorProfileAccess(match.tutor_id);

  const { data: pairing } = await supabase
    .from("Pairings")
    .select("id")
    .eq("tutor_id", match.tutor_id)
    .eq("student_id", match.student_id)
    .gte("created_at", new Date(Date.now() - UNDO_ACCEPTANCE_WINDOW_MS).toISOString())
    .maybeSingle()
    .throwOnError();
  if (match.tutor_status !== "accepted" || !pairing) {
    throw new Error("This match has no recent pairing to undo");
  }

  await deletePairingServer(match.tutor_id, match.student_id);
  await supabase
    .from("pairing_matches")
    .update({ tutor_status: "pending" })
    .eq("id", matchId)
    .throwOnError();
};

export const sendPairingAlertToWebhook = async (
  tutorData: Profile,
  studentData: Profile,
  autoEnrollment: Omit<Enrollment, "id" | "createdAt">,
) => {
  const day = autoEnrollment.day || "Not scheduled";
  const startTime = autoEnrollment.startTime
    ? `${to12Hour(autoEnrollment.startTime)} EST`
    : "Not scheduled";
  const endTime = autoEnrollment.endTime
    ? `${to12Hour(autoEnrollment.endTime)} EST`
    : "Not scheduled";

  const response = await fetch(`${process.env.PAIRING_ALERTS_WEBHOOK}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      content: `**Automatic Pairing**

**Tutor:** ${tutorData.firstName} ${tutorData.lastName}
Email: ${tutorData.email}

**Student:** ${studentData.firstName} ${studentData.lastName}
Email: ${studentData.email}
Parent Email: ${studentData.parentEmail}
Parent Phone: ${studentData.parentPhone}

**Enrollment Information**

**Day:** ${day}
**Start Time:** ${startTime}
**End Time:** ${endTime}

**First Session Date:** ${formatDateAdmin(autoEnrollment.startDate, { includeTime: true, includeDate: true })}`,
    }),
  });
  if (response.status != 200) {
  }
};
