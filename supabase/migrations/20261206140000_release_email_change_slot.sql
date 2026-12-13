-- SUPERSEDED: nulling email_change_sent_at breaks earlier, still-valid links
-- (GoTrue treats null as expired). The final version, which restores the
-- previous value, is in 20261206160000_email_change_release_restores_sent_at.sql.
-- Kept because it is already applied on the shared dev database.
--
-- release_email_change_slot: undo claim_email_change_slot when a self-service
-- email change fails before any email went out (generateLink or the first send
-- failed), so the "Please try again" the user sees isn't answered with "wait a
-- minute". Returns true when the user exists. Only called through the admin
-- client, like claim_email_change_slot.
create or replace function public.release_email_change_slot(p_user_id uuid)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $function$
  with released as (
    update auth.users
       set email_change_sent_at = null
     where id = p_user_id
    returning 1
  )
  select exists (select 1 from released);
$function$;

revoke execute on function public.release_email_change_slot(uuid) from public, anon, authenticated;
grant execute on function public.release_email_change_slot(uuid) to service_role;
