-- Substitute request board: helpers used by the RPCs and Sessions triggers.
-- Overview: 20261213000000_create_substitute_requests.sql

begin;

-- Profiles.timezone holds whatever the signup form sent: usually an IANA name
-- from the browser, sometimes an abbreviation. Abbreviations are checked
-- first because Postgres treats e.g. 'EST' as a fixed offset with no DST.
create or replace function private.resolve_timezone(p_tz text)
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select case
    when upper(btrim(p_tz)) in ('EST', 'EDT', 'ET', 'EASTERN') then 'America/New_York'
    when upper(btrim(p_tz)) in ('CST', 'CDT', 'CT', 'CENTRAL') then 'America/Chicago'
    when upper(btrim(p_tz)) in ('MST', 'MDT', 'MT', 'MOUNTAIN') then 'America/Denver'
    when upper(btrim(p_tz)) in ('PST', 'PDT', 'PT', 'PACIFIC') then 'America/Los_Angeles'
    when exists (select 1 from pg_timezone_names where name = btrim(p_tz)) then btrim(p_tz)
    else 'America/New_York'
  end;
$$;

-- Set (transaction-local) only by the claim RPC, so guard_session_columns
-- lets it change Sessions.tutor_id and the session-change trigger doesn't
-- cancel the request being claimed. PostgREST exposes only the public schema,
-- so callers can't reach set_config to fake it.
create or replace function private.in_substitute_claim()
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(current_setting('connectme.substitute_claim', true), '') = 'on';
$$;

-- Rule check shared by the create RPCs. The caller must already hold
-- SELECT ... FOR UPDATE on the session.
--   hard_error   : reason the request can't exist at all (no override)
--   failed_rules : rules an admin may override ('notice_24h', 'monthly_limit')
create or replace function private.check_substitute_request(
  p_session_id uuid,
  out hard_error text,
  out failed_rules text[],
  out tutor_id uuid,
  out session_start timestamptz,
  out claim_deadline timestamptz,
  out cap_month date
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  s  public."Sessions"%rowtype;
  tz text;
begin
  failed_rules := '{}';

  select * into s from public."Sessions" where id = p_session_id;
  if not found then
    hard_error := 'session_not_found';
    return;
  end if;

  tutor_id       := s.tutor_id;
  session_start  := s.date;
  claim_deadline := s.date - interval '4 hours';

  if s.tutor_id is null or s.date is null or s.status is distinct from 'Active' then
    hard_error := 'session_not_active';
    return;
  end if;

  if now() >= claim_deadline then
    hard_error := 'too_late';
    return;
  end if;

  if exists (
    select 1 from public.substitute_requests r
    where r.session_id = p_session_id and r.status in ('pending_approval', 'open')
  ) then
    hard_error := 'already_requested';
    return;
  end if;

  -- Claims are final: a substitute who can't make it goes through an admin.
  if exists (
    select 1 from public.substitute_requests r
    where r.session_id = p_session_id and r.status = 'claimed'
  ) then
    hard_error := 'already_substituted';
    return;
  end if;

  select private.resolve_timezone(p.timezone) into tz
  from public."Profiles" p where p.id = s.tutor_id;
  cap_month := date_trunc('month', s.date at time zone coalesce(tz, 'America/New_York'))::date;

  if s.date - now() < interval '24 hours' then
    failed_rules := array_append(failed_rules, 'notice_24h');
  end if;

  if exists (
    select 1 from public.substitute_requests r
    where r.requested_by = s.tutor_id
      and r.cap_month = check_substitute_request.cap_month
      and r.status in ('pending_approval', 'open', 'claimed')
      and not ('monthly_limit' = any (r.rule_exemptions))
  ) then
    failed_rules := array_append(failed_rules, 'monthly_limit');
  end if;
end;
$function$;

revoke all on function private.resolve_timezone(text) from public, anon, authenticated;
revoke all on function private.in_substitute_claim() from public, anon, authenticated;
revoke all on function private.check_substitute_request(uuid) from public, anon, authenticated;

commit;
