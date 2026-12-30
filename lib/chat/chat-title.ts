import type { SharedPairing } from "@/types/pairing";

type Named = { first_name?: string | null; last_name?: string | null } | null | undefined;

export function fullName(person: Named) {
  return [person?.first_name, person?.last_name]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
}

/**
 * The other person's name, or both names for someone who isn't in the pairing, such as an admin.
 * Goes by profile rather than role, since one login can have both a tutor and a student profile.
 */
export function getPairingChatTitle(
  profileId: string | null | undefined,
  pairing: Omit<SharedPairing, "id" | "created_at"> | null | undefined,
) {
  if (!pairing) return "Chat";
  const student = fullName(pairing.student);
  const tutor = fullName(pairing.tutor);
  if (profileId === pairing.student_id) return tutor || "Chat";
  if (profileId === pairing.tutor_id) return student || "Chat";
  return [tutor, student].filter(Boolean).join(" & ") || "Chat";
}
