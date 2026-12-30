import "server-only";

import { cachedGetProfile } from "@/lib/actions/cache";
import { cachedGetUser } from "@/lib/actions/user/actions";
import { fullName, getPairingChatTitle } from "@/lib/chat/chat-title";
import { logError } from "@/lib/posthog";
import { createClient } from "@/lib/supabase/server";
import type { SharedPairing } from "@/types/pairing";

export type LatestChatMessage = {
  content: string | null;
  created_at: string;
  user_id: string;
};

async function getActiveProfile() {
  const user = await cachedGetUser();
  return user ? await cachedGetProfile(user.id) : null;
}

const CHATS_LINK = { href: "/dashboard/chats", label: "All chats" };

/** Title and back link for the chat between a tutor and a student. */
export async function getPairingChatHeader(pairingId: string) {
  const [profile, supabase] = await Promise.all([getActiveProfile(), createClient()]);
  const { data, error } = await supabase
    .rpc("get_pairing_with_profiles", { pairing_uuid: pairingId })
    .maybeSingle();
  if (error) await logError(error, { function: "getPairingChatHeader", pairingId }, "chat_error");

  return {
    title: getPairingChatTitle(profile?.id, data as unknown as SharedPairing | null),
    // Admins open these chats from Enrollments.
    back:
      profile?.role === "Admin"
        ? { href: "/dashboard/enrollments", label: "Enrollments" }
        : CHATS_LINK,
  };
}

/** Title and back link for a chat with the admin team. Admins see who they are talking to. */
export async function getAdminChatHeader(conversationId: string) {
  const role = (await getActiveProfile())?.role;
  let title = "Admin Conversation";

  if (role === "Admin") {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("conversation_participant")
      .select("profile:Profiles(first_name, last_name)")
      .eq("conversation_id", conversationId);
    if (error) {
      await logError(error, { function: "getAdminChatHeader", conversationId }, "chat_error");
    }
    title =
      (data ?? [])
        .map(({ profile }) => fullName(profile))
        .filter(Boolean)
        .join(", ") || title;
  }

  return {
    title,
    back:
      role === "Admin"
        ? { href: "/dashboard/admin-conversations", label: "All conversations" }
        : CHATS_LINK,
  };
}

/**
 * The newest message in each room. A room maps to null when it has no messages, and is left out
 * when its lookup fails, so the list doesn't claim an existing chat is empty.
 */
export async function getLatestMessages(roomIds: string[]) {
  const supabase = await createClient();
  const latest: Record<string, LatestChatMessage | null> = {};

  await Promise.all(
    roomIds.map(async (roomId) => {
      const { data, error } = await supabase
        .from("messages")
        .select("content, created_at, user_id")
        .eq("room_id", roomId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) {
        await logError(error, { function: "getLatestMessages", roomId }, "chat_error");
        return;
      }
      latest[roomId] = data;
    }),
  );

  return latest;
}
