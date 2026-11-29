import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { StudentAnnouncementsRoomId, TutorAnnouncementRoomId } from "@/constants/chat";
import { logError } from "@/lib/posthog";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";

export type ChatRoomType = "pairing" | "announcements" | "admin";

export type ChatRecipientRow = {
  id: string;
  email: string | null;
  first_name: string;
  last_name: string;
};

/** Returns true if this profile has muted email for this room (no row = not muted). */
export async function isChatRoomEmailMuted(
  admin: SupabaseClient<Database>,
  profileId: string,
  roomId: string,
): Promise<boolean> {
  const { data } = await admin
    .from("chat_room_notification_preferences")
    .select("email_muted")
    .eq("profile_id", profileId)
    .eq("room_id", roomId)
    .maybeSingle();

  return data?.email_muted === true;
}

type ProfileRecipientRow = ChatRecipientRow & { user_id: string | null };

const RECIPIENT_PROFILE_FIELDS = "id, user_id, email, first_name, last_name";

/**
 * Max ids per `.in()` filter. The ids travel in the request URL, so a whole role's worth
 * (2,000+ UUIDs, ~74 KB) would blow past URL length limits; 200 keeps each URL ~7 KB.
 */
const IN_FILTER_CHUNK_SIZE = 200;

function chunk<T>(items: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, i * size + size),
  );
}

async function fetchProfilesByIds(
  admin: SupabaseClient<Database>,
  ids: string[],
): Promise<ChatRecipientRow[]> {
  const unique = [...new Set(ids)].filter(Boolean);
  if (unique.length === 0) return [];

  const rows: ProfileRecipientRow[] = [];
  for (const idChunk of chunk(unique, IN_FILTER_CHUNK_SIZE)) {
    const { data, error } = await admin
      .from("Profiles")
      .select(RECIPIENT_PROFILE_FIELDS)
      .in("id", idChunk);

    if (error) {
      console.error("fetchProfilesByIds", error);
      await logError(error, { ids }, "chat_resolve_recipients_error");
      return [];
    }
    rows.push(...((data ?? []) as ProfileRecipientRow[]));
  }

  return withUserSettingsEmailFallback(admin, rows);
}

/** Fills in a missing profile email from the owning user's `user_settings.email`. */
async function withUserSettingsEmailFallback(
  admin: SupabaseClient<Database>,
  rows: ProfileRecipientRow[],
): Promise<ChatRecipientRow[]> {
  const toRecipient = (r: ProfileRecipientRow, email: string | null): ChatRecipientRow => ({
    id: r.id,
    email,
    first_name: r.first_name,
    last_name: r.last_name,
  });

  const missingEmailRows = rows.filter((r) => !r.email && r.user_id);
  if (missingEmailRows.length === 0) {
    return rows.map((r) => toRecipient(r, r.email));
  }

  const userIds = [...new Set(missingEmailRows.map((r) => r.user_id!))];
  const userIdToEmail = new Map<string, string>();
  for (const userIdChunk of chunk(userIds, IN_FILTER_CHUNK_SIZE)) {
    const { data: userSettingsRows, error: settingsError } = await admin
      .from("user_settings")
      .select("user_id, email")
      .in("user_id", userIdChunk);

    if (settingsError) {
      console.error("fetchProfilesByIds user_settings fallback", settingsError);
      await logError(settingsError, { userIds }, "chat_resolve_recipients_error");
      continue;
    }
    for (const r of userSettingsRows ?? []) {
      if (r.user_id && r.email) userIdToEmail.set(r.user_id, r.email);
    }
  }

  return rows.map((r) =>
    toRecipient(r, r.email ?? (r.user_id ? (userIdToEmail.get(r.user_id) ?? null) : null)),
  );
}

async function fetchAdminProfileIds(admin: SupabaseClient<Database>): Promise<string[]> {
  const { data, error } = await admin.from("Profiles").select("id").eq("role", "Admin");

  if (error) {
    console.error("fetchAdminProfileIds", error);
    await logError(error, {}, "chat_resolve_recipients_error");
    return [];
  }

  return (data ?? []).map((r) => r.id);
}

export async function resolveChatRecipientProfiles(
  admin: SupabaseClient<Database>,
  roomId: string,
  roomType: ChatRoomType,
): Promise<ChatRecipientRow[]> {
  if (roomType === "pairing") {
    const { data: pairing, error } = await admin
      .from("Pairings")
      .select("student_id, tutor_id")
      .eq("id", roomId)
      .maybeSingle();

    if (error || !pairing) {
      if (error) {
        console.error("resolveChatRecipientProfiles pairing", error);
        await logError(error, { roomId, roomType }, "chat_resolve_recipients_error");
      }
      return [];
    }

    // const adminIds = await fetchAdminProfileIds(admin);
    const ids = [pairing.student_id, pairing.tutor_id];
    return fetchProfilesByIds(admin, ids);
  }

  if (roomType === "admin") {
    const { data: participants, error } = await admin
      .from("conversation_participant")
      .select("profile_id")
      .eq("conversation_id", roomId);

    if (error) {
      console.error("resolveChatRecipientProfiles admin participants", error);
      await logError(error, { roomId, roomType }, "chat_resolve_recipients_error");
      return [];
    }

    const participantIds = (participants ?? []).map((p) => p.profile_id);
    const adminIds = await fetchAdminProfileIds(admin);
    const ids = [...participantIds, ...adminIds];
    return fetchProfilesByIds(admin, ids);
  }

  if (roomType === "announcements") {
    let roleFilter: "Tutor" | "Student" | null = null;
    if (roomId === TutorAnnouncementRoomId) roleFilter = "Tutor";
    else if (roomId === StudentAnnouncementsRoomId) roleFilter = "Student";

    if (!roleFilter) return [];

    // Every profile with the role (2,000+ students): page past the Data API row cap
    // and select the recipient fields directly instead of re-querying by id.
    const { data, error } = await fetchAllRows(() =>
      admin
        .from("Profiles")
        .select(RECIPIENT_PROFILE_FIELDS)
        .eq("role", roleFilter)
        .order("id", { ascending: true }),
    );

    if (error) {
      console.error("resolveChatRecipientProfiles announcements", error);
      await logError(error, { roomId, roomType }, "chat_resolve_recipients_error");
      return [];
    }

    return withUserSettingsEmailFallback(admin, data as ProfileRecipientRow[]);
  }

  return [];
}

export function buildChatRoomUrl(siteUrl: string, roomType: ChatRoomType, roomId: string): string {
  const base = siteUrl.replace(/\/$/, "");
  if (roomType === "pairing") {
    return `${base}/dashboard/pairings/${roomId}/chat`;
  }
  if (roomType === "admin") {
    return `${base}/dashboard/chats/${roomId}`;
  }
  return `${base}/dashboard/announcements`;
}
