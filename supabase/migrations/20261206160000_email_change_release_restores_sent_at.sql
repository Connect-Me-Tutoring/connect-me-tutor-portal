-- release_email_change_slot restores email_change_sent_at instead of nulling it.
--
-- GoTrue treats email_change_sent_at as the start of the email-change token's
-- lifetime and rejects the token when it is null (isOtpValid). Nulling it on
-- release broke links from an earlier, still-valid request when a later
-- request failed before generateLink replaced the tokens. The claim now
-- records the previous value and the release puts it back.

alter table private.email_change_requests
  add column if not exists previous_sent_at timestamptz;

create or replace function public.claim_email_change_slot(
  p_user_id uuid,
  p_min_interval_seconds integer default 60,
  p_max_per_day integer default 5
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  v_previous timestamptz;
begin
  -- Lock the user's row first: concurrent claims for the same user wait here,
  -- so the checks below and the insert can't be raced.
  select email_change_sent_at
    into v_previous
    from auth.users
   where id = p_user_id
     for update;
  if not found then
    return 'too_soon';
  end if;

  if (
    select count(*)
      from private.email_change_requests
     where user_id = p_user_id
       and created_at > now() - interval '24 hours'
  ) >= p_max_per_day then
    return 'daily_limit';
  end if;

  if v_previous is not null
     and v_previous >= now() - make_interval(secs => p_min_interval_seconds) then
    return 'too_soon';
  end if;

  update auth.users
     set email_change_sent_at = now()
   where id = p_user_id;

  insert into private.email_change_requests (user_id, previous_sent_at)
  values (p_user_id, v_previous);
  return 'ok';
end;
$function$;

-- Undo the user's latest claim: drop it from the daily count and put
-- email_change_sent_at back to what it was before, so links from an earlier
-- request keep working. The row lock keeps it from racing a new claim.
create or replace function public.release_email_change_slot(p_user_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  v_id bigint;
  v_previous timestamptz;
begin
  perform 1 from auth.users where id = p_user_id for update;
  if not found then
    return false;
  end if;

  select id, previous_sent_at
    into v_id, v_previous
    from private.email_change_requests
   where user_id = p_user_id
   order by created_at desc, id desc
   limit 1;
  if not found then
    return false;
  end if;

  delete from private.email_change_requests where id = v_id;

  update auth.users
     set email_change_sent_at = v_previous
   where id = p_user_id;
  return true;
end;
$function$;

-- create or replace keeps the existing grants; restated to make them explicit.
revoke execute on function public.claim_email_change_slot(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_email_change_slot(uuid, integer, integer) to service_role;
revoke execute on function public.release_email_change_slot(uuid) from public, anon, authenticated;
grant execute on function public.release_email_change_slot(uuid) to service_role;
