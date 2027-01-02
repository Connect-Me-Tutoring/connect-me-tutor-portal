"use server";

import { Profile } from "@/types";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { Table } from "../../supabase/tables";

import axios from "axios";
import { revalidatePath } from "next/cache";
import { tableToInterfaceProfiles } from "../../utils/type-utils";
import {
  assertProfileBelongsToUser,
  requireAdmin,
  requireAuthenticatedProfile,
  requireSelfOrAdmin,
  requireTutorProfileAccess,
} from "../auth/authz.server";
import { logError } from "@/lib/posthog";
import { sendMail } from "@/lib/email/mailer";
import EmailChangeEmail from "@/components/emails/auth/email-change-email";
import React from "react";
import { z } from "zod";

export const switchProfile = async (userId: string, profileId: string) => {
  try {
    await requireSelfOrAdmin(userId);
    await assertProfileBelongsToUser(userId, profileId);
    const supabase = await createClient();
    await supabase
      .from("user_settings")
      .update({ last_active_profile_id: profileId })
      .eq("user_id", userId)
      .throwOnError();

    // Invalidate cache to force refetch of profile data
    revalidatePath("/dashboard");
    revalidatePath("/");
    revalidatePath("/settings");
    revalidatePath("/profile");
  } catch (error) {
    throw error;
  }
};

export const getUserProfiles = async (userId: string) => {
  try {
    await requireSelfOrAdmin(userId);
    const supabase = await createClient();
    const { data } = await supabase
      .from("Profiles")
      .select(
        `
          id,
          role,
          first_name,
          last_name,
          email
          `,
      )
      .eq("user_id", userId)
      .throwOnError();

    const profiles: Partial<Profile>[] = data.map((profile) => ({
      id: profile.id,
      role: profile.role as Profile["role"],
      firstName: profile.first_name,
      lastName: profile.last_name,
    }));
    return profiles;
  } catch (error) {
    console.error("Unable to get user profiles", error);
    await logError(error, { action: "getUserProfiles", userId }, "profile_error");
    throw error;
  }
};

export async function getAllProfiles(
  role: "Student" | "Tutor" | "Admin",
  orderBy?: string | null,
  ascending?: boolean | null,
  status?: NonNullable<"Active" | "Inactive">,
): Promise<Profile[] | null> {
  await requireAdmin();
  const supabase = await createClient();
  try {
    const profileFields = `
      id,
      created_at,
      role,
      user_id,
      age,
      grade,
      gender,
      first_name,
      last_name,
      date_of_birth,
      start_date,
      availability,
      email,
      phone_number,
      parent_name,
      parent_phone,
      parent_email,
      tutor_ids,
      timezone,
      subjects_of_interest,
      languages_spoken,
      status,
      student_number,
      settings_id,
      orientation_completed_at
    `;

    // Build query
    let query = supabase.from(Table.Profiles).select(profileFields).eq("role", role);

    if (status) {
      query = query.eq("status", status);
    }

    // Add ordering if provided
    if (orderBy && ascending !== null) {
      query = query.order(orderBy, { ascending });
    }

    // Execute query
    const { data, error } = await query;

    if (error) {
      console.error("Error fetching profiles:", error.message);
      await logError(
        error,
        { action: "getAllProfiles", role, orderBy, ascending, status },
        "profile_error",
      );
      return null;
    }

    if (!data || data.length === 0) {
      return null;
    }

    // Map database fields to camelCase Profile model
    const userProfiles: Profile[] = data.map(tableToInterfaceProfiles);

    return userProfiles;
  } catch (error) {
    console.error("Unexpected error in getProfile:", error);
    await logError(
      error,
      { action: "getAllProfiles", role, orderBy, ascending, status },
      "profile_error",
    );
    return null;
  }
}

export const getProfileFromUserSettings = async (userId: string): Promise<Profile | null> => {
  try {
    await requireSelfOrAdmin(userId);
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("user_settings")
      .select(
        `
        profile:Profiles!last_active_profile_id(
          id,
          created_at,
          role,
          user_id,
          first_name,
          last_name,
          age,
          date_of_birth,
          start_date,
          availability,
          email,
          phone_number,
          parent_name,
          parent_phone,
          parent_email,
          tutor_ids,
          timezone,
          subjects_of_interest,
          status,
          student_number,
          settings_id,
          languages_spoken,
          orientation_completed_at
        )
      `,
      )
      .eq("user_id", userId)
      .maybeSingle();

    if (error) {
      console.error("Error fetching profile in getProfile:", error.message);
      console.error("Error details:", error);
      await logError(error, { action: "getProfileFromUserSettings", userId }, "profile_error");
      throw error;
    }

    if (!data?.profile) {
      return null;
    }

    return tableToInterfaceProfiles(data.profile as any);
  } catch (error) {
    throw error;
  }
};

export async function getProfile(userId: string) {
  if (!userId) {
    console.error("User ID is required to fetch profile data");
    await logError(
      new Error("User ID is required to fetch profile data"),
      {
        action: "getProfile",
      },
      "profile_error",
    );
    return null;
  }
  try {
    return await getProfileFromUserSettings(userId);
  } catch (error) {
    console.error("Unexpected error in getProfile:", error);
    await logError(error, { action: "getProfile", userId }, "profile_error");
    return null;
  }
}

export const getProfileUncached = async (userId: string) => {
  return getProfile(userId);
};

export const getTutorStudents = async (tutorId: string) => {
  try {
    await requireTutorProfileAccess(tutorId);
    const supabase = await createClient();
    const { data: pairings, error: pairingsError } = await supabase
      .from(Table.Pairings)
      .select("student_id")
      .eq("tutor_id", tutorId);

    if (pairingsError) {
      console.error("Error fetching enrollments:", pairingsError);
      await logError(pairingsError, { action: "getTutorStudents", tutorId }, "profile_error");
      return null;
    }

    const studentIds = pairings.map((pairing) => pairing.student_id);

    // parallel fetch - saves a round trip
    const [{ data: studentProfiles, error: profileError }, { data: enrollments }] =
      await Promise.all([
        supabase.from(Table.Profiles).select("*").in("id", studentIds),
        supabase
          .from(Table.Enrollments)
          .select("student_id")
          .eq("tutor_id", tutorId)
          .eq("paused", false), // only active enrollments matter for sorting
      ]);

    if (profileError) {
      console.error("Error fetching student profile", profileError);
      await logError(profileError, { action: "getTutorStudents", tutorId }, "profile_error");
      return null;
    }

    // set of student ids w/ an active enrollment - used to sort below
    const enrolledIds = new Set((enrollments ?? []).map((e: any) => e.student_id));

    // Mapping the fetched data to the Profile object
    const userProfiles: Profile[] = studentProfiles.map((profile: any) => ({
      id: profile.id,
      createdAt: profile.created_at,
      role: profile.role,
      userId: profile.user_id,
      firstName: profile.first_name,
      lastName: profile.last_name,
      dateOfBirth: profile.date_of_birth,
      startDate: profile.start_date,
      availability: profile.availability,
      email: profile.email,
      phoneNumber: profile.phone_number,
      parentName: profile.parent_name,
      parentPhone: profile.parent_phone,
      parentEmail: profile.parent_email,
      tutorIds: profile.tutor_ids,
      timeZone: profile.timezone,
      subjects_of_interest: profile.subjects_of_interest,
      status: profile.status,
      studentNumber: profile.student_number,
      settingsId: profile.settings_id,
      languages_spoken: profile.languages_spoken || [],
    }));

    // enrolled students first, rest after
    userProfiles.sort((a, b) => {
      const aEnrolled = enrolledIds.has(a.id) ? 0 : 1;
      const bEnrolled = enrolledIds.has(b.id) ? 0 : 1;
      return aEnrolled - bEnrolled;
    });

    return userProfiles;
  } catch (error) {
    console.error("Unexpected error in getProfile:", error);
    await logError(error, { action: "getTutorStudents", tutorId }, "profile_error");
    return null;
  }
};

export async function editProfile(profile: Profile) {
  const { profile: actor } = await requireAuthenticatedProfile();
  if (actor.role !== "Admin" && actor.id !== profile.id) {
    throw new Error("Unauthorized");
  }
  const supabase = await createClient();
  const {
    id,
    role,
    firstName,
    lastName,
    age,
    grade,
    gender,
    email,
    phoneNumber,
    startDate,
    parentName,
    parentPhone,
    parentEmail,
    timeZone,
    availability,
    subjects_of_interest,
    languages_spoken,
    studentNumber,
  } = profile;
  try {
    const { data: current } = await supabase
      .from(Table.Profiles)
      .select("email, user_id")
      .eq("id", id)
      .single()
      .throwOnError();

    // The login email lives on the auth user, not the profile row.
    // supabase.auth.updateUser() would change the *signed-in* user's email
    // (the admin's, when an admin edits someone else), so it isn't used here:
    // admins go through the admin API for the target account, and users
    // change their own email with requestEmailChange().
    const nextEmail = email?.trim().toLowerCase() ?? "";
    if (nextEmail && nextEmail !== current.email?.trim().toLowerCase()) {
      if (actor.role !== "Admin") {
        throw new Error("Use requestEmailChange to change your own email");
      }
      const { error: emailError } = await updateAccountEmail(current.user_id, id, nextEmail);
      if (emailError) throw new Error(emailError);
    }

    const { data, error } = await supabase
      .from(Table.Profiles)
      .update({
        role: role,
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        age: age,
        grade: grade,
        gender: gender,
        phone_number: phoneNumber,
        start_date: startDate,
        parent_name: parentName,
        parent_email: parentEmail,
        parent_phone: parentPhone,
        timezone: timeZone,
        student_number: studentNumber,
        availability: availability,
        subjects_of_interest: subjects_of_interest,
        languages_spoken: languages_spoken,
      })
      .eq("id", id)
      .single();
    if (error) throw error;
    return data;
  } catch (error) {
    console.error("Error updating user", error);
    await logError(error, { action: "editProfile", profileId: id }, "profile_error");
    throw new Error("Unable to edit User");
  }
}

/*
 * #807: deactivate instead of delete.
 *
 * Deliberately uses the cookie-bound client, NOT createAdminClient():
 * guard_profile_columns only allows status changes when private.is_admin()
 * is true, and is_admin() depends on auth.uid(), which is NULL for the
 * service-role client. The admin's own session is what makes this pass.
 *
 * deactivated_at, the profile_status_changes history row, and removing the
 * profile from the pairing queue are all handled by DB triggers
 * (20260926000000_profile_deactivation.sql), so a self-pause from Settings
 * gets the same behavior without going through this function. This is the
 * only admin path for status; editProfile deliberately doesn't write it.
 */
export async function setProfileStatus(
  profileId: string,
  status: "Active" | "Inactive",
): Promise<Profile> {
  await requireAdmin();
  const supabase = await createClient();
  try {
    const { data, error } = await supabase
      .from(Table.Profiles)
      .update({ status })
      .eq("id", profileId)
      .select("*")
      .single();
    if (error) throw error;
    return tableToInterfaceProfiles(data) as Profile;
  } catch (error) {
    await logError(error, { action: "setProfileStatus", profileId, status }, "profile_error");
    throw new Error(`Unable to set profile status to ${status}`);
  }
}

export async function deactivateProfile(profileId: string) {
  return setProfileStatus(profileId, "Inactive");
}

export async function reactivateProfile(profileId: string) {
  return setProfileStatus(profileId, "Active");
}

const banReasonSchema = z.string().trim().min(10).max(1000);

export type BanProfileLoginResult = { success: true } | { success: false; message: string };

/*
 * #968: ban instead of delete, for someone who was terminated.
 *
 * ban_profile_login (20261208000000_ban_terminated_logins.sql) does it all in
 * one transaction: marks the profile Inactive (so the deactivation triggers
 * run), bans the login in Supabase Auth, ends its sessions and records the
 * reason. It refuses logins shared with another Active profile or with an
 * Admin profile. Reactivating the profile lifts the ban (a trigger in the
 * same migration).
 *
 * Cookie-bound client for the same reason as setProfileStatus: the database
 * checks that auth.uid() is an admin and records it as the one who banned.
 */
export async function banProfileLogin(
  profileId: string,
  reason: string,
): Promise<BanProfileLoginResult> {
  const { user } = await requireAdmin();
  const id = z.string().uuid().safeParse(profileId);
  if (!id.success) return { success: false, message: "Select a tutor or student profile." };
  const parsedReason = banReasonSchema.safeParse(reason);
  if (!parsedReason.success) {
    return { success: false, message: "Give a reason between 10 and 1000 characters." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("ban_profile_login", {
    p_profile_id: id.data,
    p_reason: parsedReason.data,
  });
  if (error) {
    await logError(
      error,
      { action: "banProfileLogin", profileId: id.data, actorId: user.id },
      "profile_error",
    );
    // P0001 is only raised by ban_profile_login's own checks, written for admins.
    return {
      success: false,
      message:
        error.code === "P0001" ? error.message : "Unable to ban this login. Nothing was changed.",
    };
  }
  return { success: true };
}

export type ActiveLoginBan = {
  userId: string;
  profileId: string;
  reason: string;
  bannedAt: string;
};

/** Logins that are banned right now, for the admin Tutors and Students lists. */
export async function getActiveLoginBans(): Promise<ActiveLoginBan[]> {
  await requireAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("login_bans")
    .select("user_id, profile_id, reason, banned_at")
    .is("lifted_at", null);
  if (error) {
    await logError(error, { action: "getActiveLoginBans" }, "profile_error");
    throw new Error("Unable to load banned logins");
  }
  return (data ?? []).map((row) => ({
    userId: row.user_id,
    profileId: row.profile_id,
    reason: row.reason,
    bannedAt: row.banned_at,
  }));
}

const emailSchema = z.string().trim().toLowerCase().email().max(254);

/*
 * Admin-only: change the login email of the account that owns profileId and
 * copy it to every profile under that account (profiles share one login, see
 * createUser). Confirmed immediately since an admin made the change. The
 * profile rows are only touched once auth accepts the new address.
 */
async function updateAccountEmail(
  userId: string | null,
  profileId: string,
  email: string,
): Promise<{ error: string | null }> {
  const admin = await createAdminClient();
  if (userId) {
    const { error } = await admin.auth.admin.updateUserById(userId, {
      email,
      email_confirm: true,
    });
    if (error) {
      await logError(error, { action: "updateAccountEmail", profileId }, "profile_error");
      return { error: error.message };
    }
  }

  const query = admin.from(Table.Profiles).update({ email });
  const { error: syncError } = await (userId
    ? query.eq("user_id", userId)
    : query.eq("id", profileId));
  if (syncError) {
    await logError(syncError, { action: "updateAccountEmail", profileId }, "email_sync_error");
    return { error: "Login email changed, but the profile could not be updated" };
  }
  return { error: null };
}

/** Matches GoTrue's own resend window for email-change requests. */
const EMAIL_CHANGE_RESEND_SECONDS = 60;
/** Our emails skip Auth's project-wide email limit, so cap each account per day. */
const EMAIL_CHANGE_MAX_PER_DAY = 5;
const EMAIL_TAKEN_MESSAGE = "A user with this email address has already been registered";

/*
 * How GoTrue refuses email_change_current when "Secure email change" is off:
 * 400 validation_failed. Matched by status and code, not message text. A wrong
 * match is harmless: the address is already validated and checked for
 * duplicates, so the new-address generateLink would fail the same way.
 */
const isSecureEmailChangeOff = (error: { status?: number; code?: string } | null) =>
  error?.status === 400 && error?.code === "validation_failed";

export type EmailChangeResult =
  { error: string; sentTo?: undefined } | { error: null; sentTo: ("current" | "new")[] };

/*
 * Starts a self-service email change. We make the confirmation tokens with
 * generateLink (which sends nothing) and email them ourselves with
 * EmailChangeEmail, so the email lives in this repo instead of the Supabase
 * dashboard template, which had drifted and sent links that didn't work.
 *
 * With secure email change (double_confirm_changes) both the current and the
 * new address get a link, and the change applies once both are confirmed.
 * Without it GoTrue refuses the current-address link, and only the new address
 * gets one. sentTo says which were emailed so Settings can say so.
 * Profiles.email is NOT touched here; /auth/confirm/verify syncs it once the
 * change has fully applied.
 *
 * Returns the error instead of throwing because Next.js hides thrown
 * server-action messages in production ("already registered", rate limits).
 */
export async function requestEmailChange(newEmail: string): Promise<EmailChangeResult> {
  const { user, profile } = await requireAuthenticatedProfile();
  const parsed = emailSchema.safeParse(newEmail);
  if (!parsed.success) return { error: "Enter a valid email address" };
  const email = parsed.data;
  const currentEmail = user.email?.toLowerCase();
  if (!currentEmail) return { error: "Your account has no login email to change" };
  if (email === currentEmail) {
    return { error: "That's already your current email address" };
  }

  const admin = await createAdminClient();

  // Refuse a taken address before claiming the resend slot, so fixing a typo
  // doesn't mean waiting a minute. generateLink checks this again.
  const { data: owner, error: ownerError } = await admin.rpc("get_user_by_email", { email });
  if (ownerError) {
    await logError(ownerError, { action: "requestEmailChange", step: "lookup" }, "profile_error");
    return { error: "Unable to start the email change. Please try again." };
  }
  if ((owner as { id?: string } | null)?.id) {
    return { error: EMAIL_TAKEN_MESSAGE };
  }

  // generateLink skips auth's own rate limit. Claim the slot atomically: each
  // generateLink overwrites the previous tokens, so two overlapping requests
  // (double submit, two tabs) would leave the first pair of emails dead.
  const { data: claim, error: claimError } = await admin.rpc("claim_email_change_slot", {
    p_user_id: user.id,
    p_min_interval_seconds: EMAIL_CHANGE_RESEND_SECONDS,
    p_max_per_day: EMAIL_CHANGE_MAX_PER_DAY,
  });
  if (claimError) {
    await logError(claimError, { action: "requestEmailChange", step: "claim" }, "profile_error");
    return { error: "Unable to start the email change. Please try again." };
  }
  if (claim === "daily_limit") {
    return {
      error:
        "You've requested several email changes today. Please try again tomorrow, or use Get Help if you're stuck.",
    };
  }
  if (claim !== "ok") {
    return { error: "We just sent confirmation emails. Please wait a minute before trying again." };
  }

  // Nothing went out, so let the user retry right away instead of hitting the limit.
  const releaseSlot = async () => {
    const { error } = await admin.rpc("release_email_change_slot", { p_user_id: user.id });
    if (error) {
      await logError(error, { action: "requestEmailChange", step: "release" }, "profile_error");
    }
  };

  const links: { recipient: "current" | "new"; to: string; confirmUrl: string }[] = [];
  // The current-address link must come first: each call resets the confirmation status.
  for (const recipient of ["current", "new"] as const) {
    const type = recipient === "current" ? "email_change_current" : "email_change_new";
    const { data, error } = await admin.auth.admin.generateLink({
      type,
      email: currentEmail,
      newEmail: email,
    });
    if (recipient === "current" && isSecureEmailChangeOff(error)) continue;
    const tokenHash = emailChangeTokenHash(type, data?.properties);
    if (error || !tokenHash) {
      await logError(
        error ?? new Error("generateLink returned no token"),
        { action: "requestEmailChange", recipient },
        "profile_error",
      );
      await releaseSlot();
      // Only the known case is shown as is; other GoTrue messages are internal.
      return {
        error:
          error?.code === "email_exists"
            ? EMAIL_TAKEN_MESSAGE
            : "Unable to start the email change. Please try again.",
      };
    }
    links.push({
      recipient,
      to: recipient === "current" ? currentEmail : email,
      confirmUrl: emailChangeConfirmUrl(tokenHash),
    });
  }

  let sent = 0;
  try {
    for (const link of links) {
      const { error } = await sendMail({
        from: "Connect Me Free Tutoring & Mentoring <confirmation@connectmego.app>",
        to: link.to,
        subject: "Confirm your new Connect Me email",
        // The link signs the person in; keep it out of the admin email log.
        omitContentFromLog: true,
        react: React.createElement(EmailChangeEmail, {
          confirmUrl: link.confirmUrl,
          currentEmail,
          newEmail: email,
          recipient: link.recipient,
          bothConfirm: links.length === 2,
          firstName: profile.firstName,
        }),
      });
      if (error) throw error;
      sent++;
    }
  } catch (error) {
    await logError(error, { action: "requestEmailChange", step: "send", sent }, "profile_error");
    if (sent === 0) {
      await releaseSlot();
      return { error: "We couldn't send the confirmation emails. Please try again." };
    }
    return { error: "We couldn't send all the confirmation emails. Please try again in a minute." };
  }
  return { error: null, sentTo: links.map((link) => link.recipient) };
}

/*
 * For email_change_new, GoTrue's hashed_token is hashed with the *current*
 * address while the stored token uses the new one, so that link would never
 * verify. action_link carries the stored token for both types. hashed_token is
 * a fallback for email_change_current only: for the new address, no token means
 * an error instead of emailing a dead link.
 */
function emailChangeTokenHash(
  type: "email_change_current" | "email_change_new",
  properties: { action_link?: string; hashed_token?: string } | null | undefined,
): string | undefined {
  try {
    const token = properties?.action_link
      ? new URL(properties.action_link).searchParams.get("token")
      : null;
    if (token) return token;
  } catch {
    // fall through
  }
  return type === "email_change_current" ? properties?.hashed_token : undefined;
}

function emailChangeConfirmUrl(tokenHash: string): string {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.connectmego.app").replace(
    /\/+$/,
    "",
  );
  const url = new URL("/auth/confirm", siteUrl);
  url.searchParams.set("token_hash", tokenHash);
  url.searchParams.set("type", "email_change");
  url.searchParams.set("next", "/dashboard/settings");
  return url.toString();
}
