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

-- Onboarding-recovery deletion (private.tutor_deletion_blocker) refuses to
-- delete a tutor while any non-auth table with a foreign key to auth.users
-- still references them. invite_resend_requests rows belong to exactly the
-- people that deletion is for (invited, never got in), and like
-- email_change_requests they are rate-limit bookkeeping, not history: the
-- cascade removes them with the login. Exempt both. The rest of the function
-- is unchanged from 20261202000000_tutor_onboarding_deletion_guard.sql.
create or replace function private.tutor_deletion_blocker(p_profile_id uuid, p_email text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  p public."Profiles"%rowtype;
  t record;
  c record;
  predicates text;
  found_history boolean;
begin
  select * into p from public."Profiles" where id = p_profile_id;
  if not found or p.role is distinct from 'Tutor' then
    return 'Select an existing Tutor profile.';
  end if;
  if p_email is null or p.email is null or lower(btrim(p.email)) is distinct from lower(btrim(p_email)) then
    return 'The confirmation email must match the tutor email.';
  end if;
  if p.user_id is null or not exists (
    select 1 from auth.users u where u.id = p.user_id
      and lower(u.email) = lower(p.email)
  ) then
    return 'The authentication account is missing or its email differs. Escalate account recovery.';
  end if;
  if exists (select 1 from public."Profiles" where user_id = p.user_id and id <> p.id)
    or exists (select 1 from public."Profiles" where id <> p.id and lower(email) = lower(p.email)) then
    return 'This authentication account or email is shared with another profile. Use Deactivate Tutor.';
  end if;
  if coalesce(p.tutoring_hours, 0) <> 0 or p.orientation_completed_at is not null
    or coalesce(cardinality(p.tutor_ids), 0) > 0 then
    return 'This tutor has credited hours or completed onboarding. Use Deactivate Tutor.';
  end if;
  if exists (select 1 from public."Profiles" where id <> p.id and settings_id = p.settings_id)
    or exists (select 1 from public.user_settings
      where (user_id = p.user_id and last_active_profile_id <> p.id)
         or (last_active_profile_id = p.id and user_id <> p.user_id)) then
    return 'This account shares settings with another profile. Escalate account recovery.';
  end if;
  if exists (select 1 from public.pairing_requests
    where user_id in (p.id, p.user_id) and not (
      user_id = p.id and type = 'tutor' and status = 'pending'
      and in_queue and priority = 1 and exclude_rejected_tutors
      and notes is not distinct from 'Auto-enqueued on account creation'
    )) then
    return 'This tutor has pairing queue activity. Use Deactivate Tutor.';
  end if;

  for t in
    select n.nspname, cl.relname, cl.oid from pg_catalog.pg_class cl
    join pg_catalog.pg_namespace n on n.oid = cl.relnamespace
    where cl.relkind in ('r', 'p') and (
      n.nspname in ('public', 'storage') or (n.nspname <> 'auth' and exists (
        select 1 from pg_catalog.pg_constraint fk where fk.conrelid = cl.oid
          and fk.contype = 'f' and fk.confrelid in (
            'auth.users'::regclass, 'public."Profiles"'::regclass,
            'public.user_notification_settings'::regclass
          )
      ))
    ) and not (n.nspname = 'public' and cl.relname in (
      'tutor_deletion_audit', 'user_settings', 'user_notification_settings',
      'User_Availabilities', 'pairing_requests'
    )) and not (n.nspname = 'private' and cl.relname in (
      'invite_resend_requests', 'email_change_requests'
    )) order by n.nspname, cl.relname
  loop
    predicates := '';
    for c in select a.attname, a.atttypid from pg_catalog.pg_attribute a
      where a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
    loop
      if c.atttypid = 'uuid'::regtype then
        predicates := concat_ws(' OR ', nullif(predicates, ''),
          format('%I = ANY ($1)', c.attname));
      elsif c.atttypid = 'uuid[]'::regtype then
        predicates := concat_ws(' OR ', nullif(predicates, ''),
          format('%I && $1', c.attname));
      elsif t.relname = 'zoom_participant_events' and c.attname = 'email' then
        predicates := concat_ws(' OR ', nullif(predicates, ''),
          format('lower(%I) = lower($4)', c.attname));
      elsif c.atttypid in ('json'::regtype, 'jsonb'::regtype, 'jsonb[]'::regtype)
        or c.attname in ('owner_id', 'metadata', 'request_information')
        or c.attname ~ '(profile|tutor|student|user|owner).*id(s)?$' then
        predicates := concat_ws(' OR ', nullif(predicates, ''),
          format('(%I::text ILIKE ANY ($2))', c.attname));
      end if;
    end loop;
    if predicates <> '' then
      -- The target's own Profiles row is expected; any OTHER reference is not.
      execute format('select exists (select 1 from %I.%I where (%s) %s)',
        t.nspname, t.relname, predicates,
        case when t.nspname = 'public' and t.relname = 'Profiles'
          then 'and id <> $3' else '' end)
      into found_history using array[p.id, p.user_id, p.settings_id],
        array['%' || p.id::text || '%', '%' || p.user_id::text || '%',
          '%' || p.settings_id::text || '%'], p.id, p.email;
      if found_history then
        return 'Associated records in ' || t.relname || ' prevent deletion. Use Deactivate Tutor.';
      end if;
    end if;
  end loop;
  return null;
end;
$$;
revoke all on function private.tutor_deletion_blocker(uuid, text) from public, anon, authenticated;
