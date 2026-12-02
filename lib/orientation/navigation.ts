/**
 * Tutors whose profile was created before this moment are existing tutors: they can open
 * orientation from the sidebar tab whenever they like, but are never locked out of the portal
 * for not finishing it. Tutors created at or after it must complete orientation first.
 *
 * Midnight Pacific on Dec 1, 2026. Move it if the gate should start on a different date.
 */
export const TUTOR_ORIENTATION_REQUIRED_FROM = "2026-12-01T08:00:00.000Z";

type OrientationGateProfile = {
  role?: string | null;
  createdAt?: string | null;
  orientationCompletedAt?: string | null;
};

/** Whether this profile is a new tutor who still has to finish orientation. */
export function isTutorOrientationRequired(profile: OrientationGateProfile | null | undefined) {
  if (!profile || profile.role !== "Tutor" || profile.orientationCompletedAt) return false;

  // Without a creation date we can't tell new from existing; never lock someone out on a guess.
  const createdAt = profile.createdAt ? Date.parse(profile.createdAt) : NaN;
  if (Number.isNaN(createdAt)) return false;

  return createdAt >= Date.parse(TUTOR_ORIENTATION_REQUIRED_FROM);
}

/** Whether the portal should be limited to orientation for this profile. */
export function isTutorNavigationRestricted(
  orientationEnabled: boolean,
  profile: OrientationGateProfile | null | undefined,
) {
  return orientationEnabled && isTutorOrientationRequired(profile);
}
