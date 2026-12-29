"use client";

import { useSyncExternalStore } from "react";
import { useOptionalProfile } from "@/lib/contexts/profileContext";
import { EASTERN_TIMEZONE } from "@/lib/utils/timezone";

const subscribe = () => () => {};

function getBrowserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || EASTERN_TIMEZONE;
  } catch {
    return EASTERN_TIMEZONE;
  }
}

/**
 * The browser's IANA time zone. Eastern on the server and first client render, so
 * hydration matches; React then re-renders with the browser's zone.
 */
export function useBrowserTimeZone(): string {
  return useSyncExternalStore(subscribe, getBrowserTimeZone, () => EASTERN_TIMEZONE);
}

/**
 * The IANA time zone to show session times in for the signed-in user. Tutors and students
 * see their browser's own zone, so international users get their local time (daylight
 * saving included). Everyone else, admins included, keeps Eastern, the zone sessions are
 * scheduled in.
 */
export function useSessionTimeZone(): string {
  const profile = useOptionalProfile();
  const browserTimeZone = useBrowserTimeZone();
  const seesLocalTime = profile?.role === "Tutor" || profile?.role === "Student";
  return seesLocalTime ? browserTimeZone : EASTERN_TIMEZONE;
}
