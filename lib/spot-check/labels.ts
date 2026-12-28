/** What each spot-check outcome is called in the Spot Check tab. */
export const SPOT_CHECK_OUTCOME_LABELS: Record<string, string> = {
  did_not_happen: "Did not happen",
  too_short: "Too short",
  revoke_marked_complete: "Hour removed: marked Complete",
  revoke_no_wait: "Hour removed: no session",
  tutor_no_show: "Tutor no-show (strike)",
  late_cancel_warning: "Late-cancel warning",
  late_cancel_strike: "Late-cancel strike",
  emergency: "Emergency cancel",
  emergency_ticket: "Emergency cancel + ops ticket",
  ops_review: "Ops review: couldn't tell who was there",
  valid_no_show: "Valid student no-show",
  held: "Held",
};

export const spotCheckOutcomeLabel = (outcome: string) =>
  SPOT_CHECK_OUTCOME_LABELS[outcome] ?? outcome.replaceAll("_", " ");
