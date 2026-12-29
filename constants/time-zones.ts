/**
 * Zones offered in TimeZoneSelect, stored in Profiles.timezone as IANA names so daylight
 * saving is applied. Includes every zone private.resolve_timezone maps older values to.
 */
export const TIME_ZONES: { value: string; label: string }[] = [
  { value: "America/New_York", label: "Eastern Time (New York)" },
  { value: "America/Chicago", label: "Central Time (Chicago)" },
  { value: "America/Denver", label: "Mountain Time (Denver)" },
  { value: "America/Phoenix", label: "Arizona (Phoenix)" },
  { value: "America/Los_Angeles", label: "Pacific Time (Los Angeles)" },
  { value: "America/Anchorage", label: "Alaska (Anchorage)" },
  { value: "Pacific/Honolulu", label: "Hawaii (Honolulu)" },
  { value: "America/Puerto_Rico", label: "Atlantic Time (Puerto Rico)" },
  { value: "UTC", label: "Coordinated Universal Time (UTC)" },
  { value: "Europe/London", label: "United Kingdom (London)" },
  { value: "Europe/Paris", label: "Central Europe (Paris)" },
  { value: "Europe/Athens", label: "Eastern Europe (Athens)" },
  { value: "Asia/Riyadh", label: "Arabia (Riyadh)" },
  { value: "Asia/Dubai", label: "Gulf (Dubai)" },
  { value: "Asia/Kabul", label: "Afghanistan (Kabul)" },
  { value: "Asia/Karachi", label: "Pakistan (Karachi)" },
  { value: "Asia/Kolkata", label: "India (Kolkata)" },
  { value: "Asia/Dhaka", label: "Bangladesh (Dhaka)" },
  { value: "Asia/Bangkok", label: "Indochina (Bangkok)" },
  { value: "Asia/Shanghai", label: "China (Shanghai)" },
  { value: "Asia/Tokyo", label: "Japan (Tokyo)" },
  { value: "Australia/Sydney", label: "Eastern Australia (Sydney)" },
];

/** Friendly name for an IANA zone, or the zone itself when it isn't one we list. */
export const getTimeZoneLabel = (timeZone: string): string =>
  TIME_ZONES.find((zone) => zone.value === timeZone)?.label ?? timeZone;
