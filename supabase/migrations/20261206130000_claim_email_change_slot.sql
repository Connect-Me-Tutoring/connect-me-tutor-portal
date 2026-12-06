-- SUPERSEDED: 20261206150000_email_change_daily_cap.sql replaces this function
-- (adds the daily cap and returns 'ok' | 'too_soon' | 'daily_limit'), and
-- 20261206160000_email_change_release_restores_sent_at.sql has the final version.
-- Kept because it is already applied on the shared dev database.
--
-- claim_email_change_slot: rate limit for self-service email changes.
--
-- requestEmailChange (lib/actions/profile/server.actions.ts) makes the
-- confirmation tokens with auth.admin.generateLink, which skips Auth's own
-- resend limit, and every call overwrites the previous tokens. A plain
-- "read email_change_sent_at, then act" check lets two overlapping requests
-- both pass and leaves the first pair of emails with dead links. This claims
-- the slot in one UPDATE, so only one request per interval gets through.
--
-- Returns true when the slot was claimed. Only called through the admin
-- client, so it is not reachable by anon/authenticated (it writes auth.users
-- as SECURITY DEFINER and takes any user id).
create or replace function public.claim_email_change_slot(
  p_user_id uuid,
  p_min_interval_seconds integer default 60
)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $function$
  with claimed as (
    update auth.users
       set email_change_sent_at = now()
     where id = p_user_id
       and (
         email_change_sent_at is null
         or email_change_sent_at < now() - make_interval(secs => p_min_interval_seconds)
       )
    returning 1
  )
  select exists (select 1 from claimed);
$function$;

revoke execute on function public.claim_email_change_slot(uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_email_change_slot(uuid, integer) to service_role;
