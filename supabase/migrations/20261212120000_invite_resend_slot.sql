-- Rate limit for re-sending invites from the login and forgot-password pages.
--
-- An invited account that was never confirmed can't get a sign-in code: with
-- signups off, Auth treats signInWithOtp for an unconfirmed user as a signup
-- and refuses it (422 signup_disabled), sending nothing. The app now answers
-- that refusal by sending a fresh invite itself (generateLink + our mailer),
-- which skips Auth's own email rate limit. This claim puts the limit back:
-- one invite per account per 60s, a cap per account per 24 hours, and an
-- overall cap per hour across all accounts, so a script looping over many
-- unconfirmed addresses can't send thousands of emails from our domain.
--
-- claim_invite_resend_slot returns 'ok', 'too_soon', 'daily_limit', 'busy'
-- (overall hourly cap), or 'not_eligible' (no such login, already confirmed,
-- or banned), so the app never sends an invite to an account that can already
-- sign in.

create table if not exists private.invite_resend_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists invite_resend_requests_user_created_idx
  on private.invite_resend_requests (user_id, created_at desc);

-- For the overall hourly count.
create index if not exists invite_resend_requests_created_idx
  on private.invite_resend_requests (created_at);

alter table private.invite_resend_requests enable row level security;
revoke all on table private.invite_resend_requests from public, anon, authenticated;

create or replace function public.claim_invite_resend_slot(
  p_email text,
  p_min_interval_seconds integer default 60,
  p_max_per_day integer default 5,
  p_max_per_hour_global integer default 30
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid;
  v_confirmed_at timestamptz;
  v_banned_until timestamptz;
  v_last timestamptz;
begin
  -- Lock the user's row first: concurrent claims for the same user wait here,
  -- so the checks below and the insert can't be raced.
  select id, email_confirmed_at, banned_until
    into v_user_id, v_confirmed_at, v_banned_until
    from auth.users
   where email = lower(trim(p_email))
     and deleted_at is null
   limit 1
     for update;
  if not found
     or v_confirmed_at is not null
     or (v_banned_until is not null and v_banned_until > now()) then
    return 'not_eligible';
  end if;

  -- Overall cap first. Unlike the per-account checks it isn't serialized by
  -- the row lock, so concurrent claims for different accounts can pass it by
  -- a few; that's fine for a cap meant to stop a flood.
  if (
    select count(*)
      from private.invite_resend_requests
     where created_at > now() - interval '1 hour'
  ) >= p_max_per_hour_global then
    return 'busy';
  end if;

  if (
    select count(*)
      from private.invite_resend_requests
     where user_id = v_user_id
       and created_at > now() - interval '24 hours'
  ) >= p_max_per_day then
    return 'daily_limit';
  end if;

  select max(created_at)
    into v_last
    from private.invite_resend_requests
   where user_id = v_user_id;
  if v_last is not null
     and v_last >= now() - make_interval(secs => p_min_interval_seconds) then
    return 'too_soon';
  end if;

  insert into private.invite_resend_requests (user_id) values (v_user_id);
  return 'ok';
end;
$function$;

revoke execute on function public.claim_invite_resend_slot(text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_invite_resend_slot(text, integer, integer, integer) to service_role;

-- Undo the latest claim when nothing was sent, so the person can retry right
-- away instead of waiting out the limit.
create or replace function public.release_invite_resend_slot(p_email text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid;
begin
  select id
    into v_user_id
    from auth.users
   where email = lower(trim(p_email))
     and deleted_at is null
   limit 1
     for update;
  if not found then
    return false;
  end if;

  delete from private.invite_resend_requests
   where id = (
     select id
       from private.invite_resend_requests
      where user_id = v_user_id
      order by created_at desc, id desc
      limit 1
   );
  return found;
end;
$function$;

revoke execute on function public.release_invite_resend_slot(text) from public, anon, authenticated;
grant execute on function public.release_invite_resend_slot(text) to service_role;
