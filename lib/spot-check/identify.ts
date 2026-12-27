import { isPlaceholderName, matchName, nameMatchRank, type NameMatch } from "./names";

/** One of the two people the schedule says should be in the session. */
export type ExpectedPerson = {
  profileId: string;
  firstName: string;
  lastName: string;
  email: string | null;
};

/** One person Zoom saw in the meeting. */
export type ZoomParticipant = { id: string; name: string; email: string };

export type ParticipantRole = "tutor" | "student" | "unknown";

export type ParticipantMatch = {
  id: string;
  role: ParticipantRole;
  /** How they were matched, for the spot-check log. */
  matchedBy: "identity" | "email" | `name_${Exclude<NameMatch, null>}` | null;
  /** Set when this match should be saved to zoom_identities (an exact email match). */
  learnEmail?: string;
};

const lower = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/**
 * Matches each Zoom participant to the session's tutor or student. Only those two people
 * are candidates, so a name only has to tell them apart, never search the whole portal.
 *
 * Order: a Zoom email already linked to one of them (`knownIdentities`), then their portal
 * email, then their name. When the Zoom email is linked to someone else (a sibling sharing
 * the family account), only a first and last name match counts. Device names ("iPhone (7)") and names that fit both or neither
 * are "unknown"; the decision rules never punish anyone because of an unknown participant.
 */
export function identifyParticipants(
  people: { tutor: ExpectedPerson; student: ExpectedPerson },
  participants: ZoomParticipant[],
  knownIdentities: ReadonlyMap<string, string>,
): ParticipantMatch[] {
  const { tutor, student } = people;
  const tutorEmail = lower(tutor.email);
  const studentEmail = lower(student.email);

  return participants.map((participant): ParticipantMatch => {
    const email = lower(participant.email);
    const linked = email ? knownIdentities.get(email) : undefined;

    if (email) {
      if (linked === tutor.profileId)
        return { id: participant.id, role: "tutor", matchedBy: "identity" };
      if (linked === student.profileId) {
        return { id: participant.id, role: "student", matchedBy: "identity" };
      }
      if (email === tutorEmail && email !== studentEmail) {
        return { id: participant.id, role: "tutor", matchedBy: "email", learnEmail: email };
      }
      if (email === studentEmail && email !== tutorEmail) {
        return { id: participant.id, role: "student", matchedBy: "email", learnEmail: email };
      }
    }

    if (isPlaceholderName(participant.name)) {
      return { id: participant.id, role: "unknown", matchedBy: null };
    }

    const tutorMatch = matchName(participant.name, tutor);
    const studentMatch = matchName(participant.name, student);
    const tutorRank = nameMatchRank(tutorMatch);
    const studentRank = nameMatchRank(studentMatch);
    if (linked && Math.max(tutorRank, studentRank) < nameMatchRank("first_last")) {
      return { id: participant.id, role: "unknown", matchedBy: null };
    }
    if (tutorRank > studentRank) {
      return { id: participant.id, role: "tutor", matchedBy: `name_${tutorMatch!}` };
    }
    if (studentRank > tutorRank) {
      return { id: participant.id, role: "student", matchedBy: `name_${studentMatch!}` };
    }
    return { id: participant.id, role: "unknown", matchedBy: null };
  });
}
