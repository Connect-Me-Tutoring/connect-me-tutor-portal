export const locales = ["en", "es"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "en";
export const localeCookieName = "NEXT_LOCALE";

export function isValidLocale(value: string | null | undefined): value is Locale {
  return !!value && (locales as readonly string[]).includes(value);
}

// Each namespace maps to messages/<locale>/<namespace>.json. Add an entry
// here whenever a new namespace file is introduced.
export const namespaces = [
  "common",
  "auth",
  "settings",
  "adminEnrollments",
  "adminSchedule",
  "adminPeople",
  "adminOps",
  "tutorPages",
  "tutorSessions",
  "student",
  "pairing",
  "chat",
  "profileSessions",
  "dashboardMisc",
  "orientation",
  "privacy",
] as const;
