-- Automated spot checks revoke an unearned volunteer hour by moving the session to this
-- status. Hours only count 'Complete' and 'Student Did Not Attend', so a revoked session
-- drops out of every total; restoring the previous status brings the hour back.
-- Kept in its own migration: a new enum value can't be used in the transaction that adds it.
ALTER TYPE "public"."session_status" ADD VALUE IF NOT EXISTS 'Hour Revoked';
