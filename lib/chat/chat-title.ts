import type { SharedPairing } from "@/types/pairing";

type Named = { first_name?: string | null; last_name?: string | null } | null | undefined;

export function fullName(person: Named) {
  return [person?.first_name, person?.last_name]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
}

/** The other person's name, or both names for admins, who aren't part of the pairing. */
export function getPairingChatTitle(
  role: string | null | undefined,
  pairing: Pick<SharedPairing, "student" | "tutor"> | null | undefined,
) {
  const student = fullName(pairing?.student);
  const tutor = fullName(pairing?.tutor);
  if (role === "Student") return tutor || "Chat";
  if (role === "Tutor") return student || "Chat";
  return [tutor, student].filter(Boolean).join(" & ") || "Chat";
}
