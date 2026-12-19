/**
 * An Operations member who takes turns answering orientation quiz questions.
 * `name` is written to the "Operation Member" column (H) of the
 * "Orientation Questions" sheet; `discordId` is used to ping them.
 */
export interface OperationsMember {
  name: string;
  discordId: string;
}

const DISCORD_ID_PATTERN = /^\d{15,25}$/;

/**
 * Parses the rotation roster from the `ORIENTATION_QUESTION_ROTATION` env var,
 * kept out of the repo so member names and Discord IDs aren't public.
 *
 * Format: comma-separated `Name:DiscordUserId` pairs, in rotation order, e.g.
 *   ORIENTATION_QUESTION_ROTATION="Alex P.:123456789012345678,Sam R.:234567890123456789"
 *
 * Malformed entries are skipped with a warning (that doesn't include the values).
 */
export function parseOperationsRoster(raw: string | undefined): OperationsMember[] {
  if (!raw?.trim()) return [];

  const roster: OperationsMember[] = [];
  raw.split(",").forEach((entry, index) => {
    if (!entry.trim()) return;
    const separator = entry.lastIndexOf(":");
    const name = entry.slice(0, separator).trim();
    const discordId = entry.slice(separator + 1).trim();
    if (separator === -1 || !name || !DISCORD_ID_PATTERN.test(discordId)) {
      console.warn(`ORIENTATION_QUESTION_ROTATION entry ${index + 1} is malformed — skipping it`);
      return;
    }
    roster.push({ name, discordId });
  });
  return roster;
}

const normalize = (value: string) => value.trim().toLowerCase();

/**
 * Picks the next Operations member given the values already in the sheet's
 * "Operation Member" column (oldest first).
 *
 * Walks back to the most recent cell that names someone on the roster and
 * returns the person after them. Blank or unrecognized cells (a failed
 * assignment, a manual note) are skipped, so the rotation picks up where it
 * left off. With no recognizable history it starts at the top of the roster.
 */
export function pickNextOperationsMember(
  assignedHistory: readonly string[],
  roster: readonly OperationsMember[],
): OperationsMember | null {
  if (roster.length === 0) return null;

  const rosterIndex = new Map(roster.map((member, index) => [normalize(member.name), index]));

  for (let i = assignedHistory.length - 1; i >= 0; i--) {
    const lastIndex = rosterIndex.get(normalize(assignedHistory[i] ?? ""));
    if (lastIndex !== undefined) {
      return roster[(lastIndex + 1) % roster.length];
    }
  }

  return roster[0];
}
