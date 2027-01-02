import { ChatPageHeader } from "@/components/chat/chat-page-header";
import { getAdminChatHeader } from "@/lib/chat/chat-pages.server";
import { ChatRoom } from "@/components/chat/chat-room";
import { config } from "@/config";

interface Props {
  params: Promise<{ id: string }>;
}

export default async function ChatRoomPage(props: Props) {
  const params = await props.params;
  const { participants, ...header } = await getAdminChatHeader(params.id);

  // In a real app, these would come from your environment variables
  const { supabase: supabaseConfig } = config;

  return (
    <main className="container mx-auto p-4">
      <ChatPageHeader {...header} />

      <ChatRoom
        type="admin"
        roomId={params.id}
        initialUsers={participants}
        supabaseUrl={supabaseConfig.url}
        supabaseKey={supabaseConfig.key}

        // onSendMessage={(message) => console.log("Message sent:", message)}
        // onFileUpload={(file) => console.log("File uploaded:", file.name)}
      />
    </main>
  );
}
