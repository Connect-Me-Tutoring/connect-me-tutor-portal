import { ChatPageHeader } from "@/components/chat/chat-page-header";
import { getPairingChatHeader } from "@/lib/chat/chat-pages.server";
import { ChatRoom, type Message } from "@/components/chat/chat-room";
import { config } from "@/config";
import { getPairingFromEnrollmentId } from "@/lib/actions/pairing/server.actions";
import { isUuidString } from "@/lib/utils";
import { notFound } from "next/navigation";

interface Props {
  params: Promise<{ id: string }>;
}

export default async function ChatRoomPage(props: Props) {
  const params = await props.params;

  const mockMessages: Message[] = [];

  const pairingId = await getPairingFromEnrollmentId(params.id);
  if (!isUuidString(pairingId)) {
    notFound();
  }
  const header = await getPairingChatHeader(pairingId);

  // In a real app, these would come from your environment variables
  const { supabase: supabaseConfig } = config;

  return (
    <main className="container mx-auto p-4">
      <ChatPageHeader {...header} />

      <ChatRoom
        roomId={pairingId}
        supabaseUrl={supabaseConfig.url}
        supabaseKey={supabaseConfig.key}
        initialMessages={mockMessages}
        type={"pairing"} // onSendMessage={(message) => console.log("Message sent:", message)}
        // onFileUpload={(file) => console.log("File uploaded:", file.name)}
      />
    </main>
  );
}
