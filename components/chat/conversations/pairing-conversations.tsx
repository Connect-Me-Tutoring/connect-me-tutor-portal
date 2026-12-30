"use client";

import { formatDistanceToNowStrict } from "date-fns";
import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import type { LatestChatMessage } from "@/lib/chat/chat-pages.server";
import { fullName } from "@/lib/chat/chat-title";
import { isUuidString } from "@/lib/utils";
import type { Profile } from "@/types";
import type { SharedPairing } from "@/types/pairing";

interface ChatListProps {
  /** The active profile's pairings, or null when they couldn't load. */
  pairings: SharedPairing[] | null;
  profile: Pick<Profile, "id" | "role">;
  /** Newest message per pairing id: null when there are none, missing when it couldn't load. */
  latestMessages: Record<string, LatestChatMessage | null>;
}

function getPreview(message: LatestChatMessage | null | undefined, profileId: string) {
  if (message === undefined) return "";
  if (message === null) return "No messages yet";
  const text = message.content?.trim() || "Sent a file";
  return message.user_id === profileId ? `You: ${text}` : text;
}

export function ChatList({ pairings, profile, latestMessages }: ChatListProps) {
  if (!pairings) {
    return (
      <p role="alert" className="border-t p-8 text-center text-muted-foreground">
        Couldn&apos;t load your chats. Try refreshing the page.
      </p>
    );
  }

  const isStudent = profile.role === "Student";
  const chats = pairings
    .filter((pairing) => isUuidString(pairing.id))
    .map((pairing) => ({
      id: pairing.id,
      name: fullName(isStudent ? pairing.tutor : pairing.student),
      message: latestMessages[pairing.id],
    }))
    .sort(
      (a, b) =>
        Date.parse(b.message?.created_at ?? "1970-01-01") -
        Date.parse(a.message?.created_at ?? "1970-01-01"),
    );

  return (
    <div className="flex flex-col">
      <div className="border-b p-4">
        <h1 className="text-xl font-semibold">Messages</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {chats.length} {chats.length === 1 ? "chat" : "chats"}
        </p>
      </div>

      {chats.length === 0 ? (
        <div className="flex flex-col items-center justify-center p-8 text-center">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-muted">
            <MessageCircle className="h-8 w-8 text-muted-foreground" />
          </div>
          <h3 className="mb-2 text-lg font-medium">No chats yet</h3>
          <p className="text-muted-foreground">
            {isStudent
              ? "Your chat with your tutor will appear here"
              : "Your chats with students will appear here"}
          </p>
        </div>
      ) : (
        chats.map((chat) => (
          <Link
            href={`/dashboard/pairings/${chat.id}/chat`}
            key={chat.id}
            className="flex items-center border-b p-4 transition-colors hover:bg-muted"
          >
            <Avatar className="mr-3 h-12 w-12">
              <AvatarFallback className="bg-connect-me-blue-1 font-medium text-connect-me-blue-5">
                {chat.name.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <h3 className="truncate font-medium">{chat.name}</h3>
                  <span className="text-xs text-muted-foreground">
                    {isStudent ? "Tutor" : "Student"}
                  </span>
                </div>
                {chat.message && (
                  // The server and browser can render this a moment apart.
                  <time
                    dateTime={chat.message.created_at}
                    className="shrink-0 text-xs text-muted-foreground"
                    suppressHydrationWarning
                  >
                    {formatDistanceToNowStrict(new Date(chat.message.created_at), {
                      addSuffix: true,
                    })}
                  </time>
                )}
              </div>
              <p className="truncate text-sm text-muted-foreground">
                {getPreview(chat.message, profile.id)}
              </p>
            </div>
          </Link>
        ))
      )}
    </div>
  );
}
