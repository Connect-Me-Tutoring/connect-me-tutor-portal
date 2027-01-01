import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { createClient } from "@/lib/supabase/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";

// Use the generated definition once the migration reaches dev.
type HotlineDatabase = "sub_hotline" extends keyof Database["public"]["Tables"]
  ? Database
  : Database & {
      public: {
        Tables: {
          sub_hotline: {
            Row: { tutor_id: string; joined_at: string };
            Insert: { tutor_id: string };
            Update: never;
            Relationships: [];
          };
        };
      };
    };

export function useSubHotline(tutorId?: string | null) {
  const client = useQueryClient();
  const supabase = createClient() as SupabaseClient<HotlineDatabase>;
  const roster = useQuery({
    queryKey: ["sub-hotline", tutorId],
    enabled: tutorId !== null,
    queryFn: async () => {
      const members = new Map<string, string>();
      const size = 500;
      for (let offset = 0; ; offset += size) {
        let query = supabase.from("sub_hotline").select("*").order("tutor_id");
        if (tutorId) query = query.eq("tutor_id", tutorId);
        const { data, error } = await query.range(offset, offset + size - 1);
        if (error) throw error;
        for (const row of data) members.set(row.tutor_id, row.joined_at);
        if (data.length < size) return members;
      }
    },
  });

  const change = useMutation({
    mutationFn: async ({ id, join }: { id: string; join: boolean }) => {
      const table = supabase.from("sub_hotline");
      const { error } = join
        ? await table.insert({ tutor_id: id })
        : await table.delete().eq("tutor_id", id).select().single();
      if (error) throw error;
    },
    onSuccess: (_, { join }) => {
      toast.success(join ? "Added to the Sub Hotline" : "Removed from the Sub Hotline");
    },
    onError: () => toast.error("Could not update the Sub Hotline. Check membership and try again."),
    onSettled: () => client.invalidateQueries({ queryKey: ["sub-hotline"] }),
  });
  return { roster, change };
}
