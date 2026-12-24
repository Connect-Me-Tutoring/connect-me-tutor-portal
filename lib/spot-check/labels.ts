/** What each spot-check outcome is called in the Spot Check tab, and its badge colors. */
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

const STRIKE_OR_REVOKE = "bg-red-100 text-red-800 hover:bg-red-100";
const EMAIL = "bg-amber-100 text-amber-800 hover:bg-amber-100";
const OPERATIONS = "bg-blue-100 text-blue-800 hover:bg-blue-100";

export const SPOT_CHECK_OUTCOME_STYLES: Record<string, string> = {
  did_not_happen: EMAIL,
  too_short: EMAIL,
  revoke_marked_complete: STRIKE_OR_REVOKE,
  revoke_no_wait: STRIKE_OR_REVOKE,
  tutor_no_show: STRIKE_OR_REVOKE,
  late_cancel_warning: EMAIL,
  late_cancel_strike: STRIKE_OR_REVOKE,
  emergency: EMAIL,
  emergency_ticket: OPERATIONS,
  ops_review: OPERATIONS,
};

export const spotCheckOutcomeLabel = (outcome: string) =>
  SPOT_CHECK_OUTCOME_LABELS[outcome] ?? outcome.replaceAll("_", " ");
