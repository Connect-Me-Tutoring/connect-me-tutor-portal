import type { Profile } from "@/types";
import { getActiveLoginBans } from "@/lib/actions/profile/server.actions";

/**
 * Auth user ids of logins banned right now (#968). If the lookup fails the
 * lists just don't show the Banned label; ban_profile_login still refuses a
 * login that's already banned.
 */
export async function loadBannedUserIds(): Promise<Set<string>> {
  try {
    const bans = await getActiveLoginBans();
    return new Set(bans.map((ban) => ban.userId));
  } catch (error) {
    console.error("Unable to load banned logins", error);
    return new Set();
  }
}

/** A banned login's profiles are all Inactive; show them as Banned instead. */
export const displayProfileStatus = (profile: Profile, bannedUserIds: Set<string>) =>
  profile.userId && bannedUserIds.has(profile.userId) ? "Banned" : profile.status;
