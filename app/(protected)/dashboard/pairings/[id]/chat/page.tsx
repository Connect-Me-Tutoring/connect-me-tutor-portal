import { ChatPageHeader } from "@/components/chat/chat-page-header";
import { getPairingChatHeader } from "@/lib/chat/chat-pages.server";
import { ChatRoom } from "@/components/chat/chat-room";
import { config } from "@/config";
import { isUuidString } from "@/lib/utils";
import { createClient } from "@/lib/supabase/server";
import { notFound } from "next/navigation";

interface Props {
  params: Promise<{ id: string }>;
}

export default async function PairingChatRoomPage(props: Props) {
  const params = await props.params;

  if (!isUuidString(params.id)) {
    notFound();
  }
  const { supabase: supabaseConfig } = config;

  const supabase = await createClient();
  const user = await supabase.auth.getUser();
  if (!user.data.user?.id) {
    return null;
  }
  const header = await getPairingChatHeader(params.id);

  return (
    <main className="container mx-auto p-4">
      <ChatPageHeader {...header} />

      <ChatRoom
        type="pairing"
        roomId={params.id}
        supabaseUrl={supabaseConfig.url!}
        supabaseKey={supabaseConfig.key!}
      />
    </main>
  );
}
