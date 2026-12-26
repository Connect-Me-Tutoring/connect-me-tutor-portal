import "server-only";
import { z } from "zod/v4";
import { createClient } from "@/lib/supabase/server";

/**
 * How much the Data Portal assistant may be asked, and what one question may
 * send up.
 *
 * Two halves. The per-question half lives in chat-history.ts and in the
 * agent's default options: how much history goes up, how many tokens come back, how many tool
 * steps it may take. The how-many-questions half lives in the database, in
 * public.data_portal_assistant_claim(), because Vercel runs many instances and
 * a count kept in one of them says nothing about the others.
 *
 * Together they put a ceiling on the bill. A question costs at most about 50
 * cents at these caps, and usually a few, and the database lets through at
 * most 100 a day and 500 a month across every admin.
 */

const ClaimSchema = z.object({
  allowed: z.boolean(),
  limit: z.enum(["admin_burst", "admin_daily", "global_daily", "global_monthly"]).nullable(),
  retryAfterSeconds: z.number().int().nonnegative(),
});

export type AssistantLimit = NonNullable<z.infer<typeof ClaimSchema>["limit"]>;

export type AssistantClaim =
  | { ok: true }
  | { ok: false; reason: "limited"; limit: AssistantLimit; retryAfterSeconds: number }
  | { ok: false; reason: "denied" }
  | { ok: false; reason: "unavailable" };

const LIMIT_MESSAGES: Record<AssistantLimit, string> = {
  admin_burst: "That is a lot of questions at once. Try again in a few minutes.",
  admin_daily: "You have reached the daily limit on questions. It frees up over the next day.",
  global_daily: "The assistant has reached its daily limit across all admins. Try again tomorrow.",
  global_monthly:
    "The assistant has reached its monthly limit across all admins. It frees up as older questions age out.",
};

export function limitMessage(limit: AssistantLimit): string {
  return LIMIT_MESSAGES[limit];
}

/**
 * Asks the database to count one more question, before the model is called.
 *
 * Fails closed. If the count cannot be taken, because the migration has not
 * been applied or the database is unreachable, the question is refused rather
 * than let through uncounted.
 */
export async function claimAssistantQuestion(): Promise<AssistantClaim> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("data_portal_assistant_claim");

  if (error) {
    if (error.message.includes("Admin access required")) return { ok: false, reason: "denied" };
    console.error("[data-portal] Assistant claim failed.", { message: error.message });
    return { ok: false, reason: "unavailable" };
  }

  const claim = ClaimSchema.safeParse(data);
  if (!claim.success) {
    console.error("[data-portal] Assistant claim returned an unexpected payload.");
    return { ok: false, reason: "unavailable" };
  }

  if (claim.data.allowed) return { ok: true };
  if (!claim.data.limit) return { ok: false, reason: "unavailable" };

  return {
    ok: false,
    reason: "limited",
    limit: claim.data.limit,
    retryAfterSeconds: claim.data.retryAfterSeconds,
  };
}
