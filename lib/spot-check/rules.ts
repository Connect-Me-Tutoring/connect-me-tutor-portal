/**
 * Thresholds for automated spot checks. Changing one changes who gets emailed, loses an
 * hour or gets a strike, so they live in one place and every test reads them from here.
 */
export const SPOT_CHECK_RULES = {
  /** Minutes the tutor and student must be in Zoom together for a session to count. */
  heldMinutes: 30,
  /**
   * For sessions shorter than an hour, the share of the scheduled time that counts instead
   * (a 30-minute session needs 15 together), so a short session can still pass.
   */
  heldShareOfShortSession: 0.5,
  /** Fewer minutes together than this means the session didn't happen at all. */
  tooShortMinutes: 5,
  /** Minutes a tutor must wait, from the scheduled start, for a student no-show to count. */
  waitMinutes: 15,
  /** An emergency cancel counts toward the emergency counter when made this close to start. */
  emergencyWindowMinutes: 120,
  /** Late cancels within the counter window that give a strike. */
  lateCancelsForStrike: 2,
  /** Emergency cancels within the counter window that open an operations ticket. */
  emergenciesForTicket: 3,
  /** Active strikes that open an operations ticket. */
  strikesForTicket: 3,
  /** Days the late-cancel and emergency counters look back. */
  counterWindowDays: 60,
  /** Months a strike stays active. */
  strikeMonths: 3,
} as const;

/** Most people who can be CC'd on one weekday's spot-check emails, besides operations. */
export const MAX_CC_EMAILS_PER_DAY = 10;
