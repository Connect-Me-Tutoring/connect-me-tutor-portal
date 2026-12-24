/**
 * Display names people use in Zoom rarely match their portal name exactly ("Dinesh N" for
 * "Dinesh A/L Nagarathanam", "Khalid Nazeeb" for "Md. Khalid Rayhan Nazeeb"). These helpers
 * compare names word by word after removing accents, punctuation and filler words.
 */

/** Words that are part of a written name but say nothing about who someone is. */
const FILLER_WORDS = new Set([
  "md",
  "mr",
  "mrs",
  "ms",
  "dr",
  "al",
  "bin",
  "binti",
  "van",
  "von",
  "de",
  "la",
  "del",
  "da",
  "dos",
  "jr",
  "sr",
  "ii",
  "iii",
]);

/** Device and placeholder names Zoom shows when someone hasn't set a name. */
const PLACEHOLDER_PATTERNS = [
  /^(my )?i(phone|pad)\b/,
  /^android\b/,
  /^(samsung|galaxy|pixel|moto|oneplus|redmi|xiaomi)\b/,
  /^(mac ?book|imac|desktop|laptop|chromebook|pc|computer)\b/,
  /^(dell|hp|lenovo|asus|acer|surface)\b/,
  /^zoom user\b/,
  /^(user|guest|participant|unknown|student|tutor)( \d+)?$/,
];

/** Lowercase words with accents and punctuation removed. */
export function nameWords(name: string | null | undefined): string[] {
  return (name ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

/** Words that identify a person: at least two letters and not a filler word. */
function meaningfulWords(name: string | null | undefined): string[] {
  return nameWords(name).filter((w) => w.length >= 2 && !FILLER_WORDS.has(w));
}

/** True for names like "iPhone (7)" or "Zoom user" that can't be matched to anyone. */
export function isPlaceholderName(name: string | null | undefined): boolean {
  const words = nameWords(name);
  if (words.length === 0) return true;
  if (words.every((w) => /^\d+$/.test(w))) return true;
  const text = words.join(" ");
  return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(text));
}

export type NameMatch = "full" | "first_last" | "first_initial" | "first" | null;

const MATCH_RANK: Record<Exclude<NameMatch, null>, number> = {
  full: 4,
  first_last: 3,
  first_initial: 2,
  first: 1,
};

export function nameMatchRank(match: NameMatch): number {
  return match ? MATCH_RANK[match] : 0;
}

/**
 * How well a Zoom display name matches a portal name, strongest first:
 * - full: the same words, in either order
 * - first_last: a word of the first name and a word of the last name
 * - first_initial: a word of the first name and the last name's initial ("Mitanshi K")
 * - first: a word of the first name only
 */
export function matchName(
  displayName: string,
  person: { firstName: string; lastName: string },
): NameMatch {
  const display = nameWords(displayName);
  if (display.length === 0) return null;

  const full = [...nameWords(person.firstName), ...nameWords(person.lastName)];
  const reversed = [...nameWords(person.lastName), ...nameWords(person.firstName)];
  const joined = display.join(" ");
  if (full.length > 0 && (joined === full.join(" ") || joined === reversed.join(" "))) {
    return "full";
  }

  const first = meaningfulWords(person.firstName);
  const last = meaningfulWords(person.lastName);
  const has = (word: string) => display.includes(word);
  const hasFirst = first.some(has);
  if (!hasFirst) return null;
  if (last.some(has)) return "first_last";

  const initials = new Set(last.map((w) => w[0]));
  if (display.some((w) => w.length === 1 && initials.has(w))) return "first_initial";
  return "first";
}
