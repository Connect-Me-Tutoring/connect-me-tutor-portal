-- One Session Exit Form reminder per session. The SEF reminder cron inserts this row
-- before it sends, so the index makes that claim atomic: a retried or overlapping run
-- gets a unique violation instead of emailing the tutor a second time.
CREATE UNIQUE INDEX IF NOT EXISTS session_reminders_one_sef_reminder_per_session
  ON public.session_reminders (session_id)
  WHERE description = 'SEF Reminder'
    AND session_id IS NOT NULL;
