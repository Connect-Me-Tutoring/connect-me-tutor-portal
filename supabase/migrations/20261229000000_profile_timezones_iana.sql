-- Profiles.timezone becomes an IANA name, and availability matching wraps around the week.
--
-- The admin selector stored fixed offsets ('UTC-08'). Postgres reads those with POSIX
-- signs, so 'UTC-08' meant 8 hours EAST of UTC and get_best_match compared slots up to
-- 20 hours off. Older rows hold 'ET', 'CT' and 'MT', which Postgres rejects, so one such
-- profile in the queue failed the whole query.

--
-- Dev already ran an earlier version of this as 20261222000000, so every statement replaces
-- what may already be there.

begin;

-- IANA name for a stored time zone, including the old selector's UTC offsets, mapped to a
-- region with that offset. Blank stays null (matching treats it as Eastern) so the profile
-- page can default to the browser's zone.
create or replace function private.resolve_timezone(p_tz text)
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select case
    when coalesce(btrim(p_tz), '') = '' then null
    when upper(btrim(p_tz)) in ('EST', 'EDT', 'ET', 'EASTERN', 'UTC-05') then 'America/New_York'
    when upper(btrim(p_tz)) in ('CST', 'CDT', 'CT', 'CENTRAL', 'UTC-06') then 'America/Chicago'
    when upper(btrim(p_tz)) in ('MST', 'MDT', 'MT', 'MOUNTAIN', 'UTC-07') then 'America/Denver'
    when upper(btrim(p_tz)) in ('PST', 'PDT', 'PT', 'PACIFIC', 'UTC-08') then 'America/Los_Angeles'
    when btrim(p_tz) = 'UTC-10' then 'Pacific/Honolulu'
    when btrim(p_tz) = 'UTC-09' then 'America/Anchorage'
    when btrim(p_tz) = 'UTC-04' then 'America/Puerto_Rico'
    when btrim(p_tz) = 'UTC+01' then 'Europe/Paris'
    when btrim(p_tz) in ('UTC+02', 'EET', 'EEST') then 'Europe/Athens'
    when btrim(p_tz) = 'UTC+03' then 'Asia/Riyadh'
    when btrim(p_tz) = 'UTC+04' then 'Asia/Dubai'
    when btrim(p_tz) = 'UTC+04:30' then 'Asia/Kabul'
    when btrim(p_tz) = 'UTC+05' then 'Asia/Karachi'
    when btrim(p_tz) = 'UTC+05:30' then 'Asia/Kolkata'
    when btrim(p_tz) = 'UTC+06' then 'Asia/Dhaka'
    when btrim(p_tz) = 'UTC+07' then 'Asia/Bangkok'
    when btrim(p_tz) = 'UTC+8' then 'Asia/Shanghai'
    when btrim(p_tz) = 'UTC+9' then 'Asia/Tokyo'
    when btrim(p_tz) = 'UTC+10' then 'Australia/Sydney'
    when exists (select 1 from pg_timezone_names where name = btrim(p_tz)) then btrim(p_tz)
    else 'America/New_York'
  end;
$$;

revoke all on function private.resolve_timezone(text) from public, anon, authenticated;

-- No profile may be written between the backfill and the trigger that takes over from it.
lock table public."Profiles" in share row exclusive mode;

-- Resolved once per distinct value: reading pg_timezone_names for every row is slow.
with zones as materialized (
  select old.timezone, private.resolve_timezone(old.timezone) as resolved
  from (select distinct timezone from public."Profiles") old
)
update public."Profiles" p
set timezone = zones.resolved
from zones
where p.timezone is not distinct from zones.timezone
  and p.timezone is distinct from zones.resolved;

-- People can update their own row through the API, so the column is normalized on write:
-- one unknown zone would otherwise break get_best_match for everyone. This also covers
-- browsers still running the old selector.
create or replace function private.normalize_profile_timezone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.timezone := private.resolve_timezone(new.timezone);
  return new;
end;
$$;

revoke all on function private.normalize_profile_timezone() from public, anon, authenticated;

create or replace trigger normalize_profile_timezone
  before insert or update of timezone on public."Profiles"
  for each row execute function private.normalize_profile_timezone();

-- Places weekly slots, entered in tz, in one fixed UTC week so slots from different zones
-- can be compared. Only the position within the week means anything, not the date. Slots
-- are moved into the week by whole weeks, and one that runs past its end is returned
-- again at the start, so Saturday night still overlaps Sunday morning. An end
-- before the start is the next day, and 23:59 means midnight, as the editors can't enter
-- 24:00. Blank, malformed and zero-length slots are skipped. Callers pass 'EST' for a
-- profile without a zone; Postgres reads that as UTC-5 all year, so it is replaced.
create or replace function public.availability_to_slots(availabilities jsonb[], tz text)
returns table(day text, start_ts timestamptz, end_ts timestamptz)
language sql
stable
set search_path = ''
as $$
  with parsed as (
    select
      elem->>'day' as day,
      array_position(
        array['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
        lower(btrim(elem->>'day'))
      ) - 1 as day_index,
      left(elem->>'startTime', 5)::time as start_time,
      left(elem->>'endTime', 5)::time as end_time
    from unnest(availabilities) as elem
    where elem->>'startTime' ~ '^([01]\d|2[0-3]):[0-5]\d'
      and elem->>'endTime' ~ '^([01]\d|2[0-3]):[0-5]\d'
      -- Compared as text: a cast in this filter could run before the format checks.
      and left(elem->>'startTime', 5) <> left(elem->>'endTime', 5)
  ),
  shifted as (
    select
      p.day,
      make_interval(days => p.day_index) + p.start_time::interval
        + ((now() at time zone 'UTC') - (now() at time zone case tz when 'EST' then 'America/New_York' else tz end)) as start_offset,
      p.end_time - p.start_time
        + case when p.end_time < p.start_time then interval '1 day' else interval '0' end
        + case when p.end_time = '23:59' then interval '1 minute' else interval '0' end as length
    from parsed p
    where p.day_index is not null
  ),
  placed as (
    select
      s.day,
      -- 2000-01-02 is a Sunday.
      timestamptz '2000-01-02 00:00+00' + s.start_offset
        + case
            when s.start_offset < interval '0' then interval '7 days'
            when s.start_offset >= interval '7 days' then interval '-7 days'
            else interval '0'
          end as start_ts,
      s.length
    from shifted s
  )
  select p.day, p.start_ts, p.start_ts + p.length from placed p
  union all
  select p.day, p.start_ts - interval '7 days', p.start_ts + p.length - interval '7 days'
  from placed p
  where p.start_ts + p.length > timestamptz '2000-01-09 00:00+00';
$$;

-- Matches need a whole shared hour, the length of a session. Accepting one looks for that hour
-- (findSharedHours in lib/pairing/overlap.ts), so a shorter overlap could never be accepted.
create or replace function public.availability_overlap(slots1 jsonb, slots2 jsonb)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from jsonb_array_elements(slots1) as a
    cross join jsonb_array_elements(slots2) as b
    where least((a->>'end_ts')::timestamptz, (b->>'end_ts')::timestamptz)
        - greatest((a->>'start_ts')::timestamptz, (b->>'start_ts')::timestamptz)
        >= interval '1 hour'
  );
$$;

-- The two RPCs that hand out other people's availability now say which zone it is in.
-- Only 'timezone' is added; both return the same rows as before.
create or replace function public.get_all_pairing_requests(p_type text)
returns table(request_id uuid, type text, user_id uuid, status text, priority integer, created_at timestamptz, profile jsonb)
language plpgsql
as $function$
begin
  return query
  select
    pr.id as request_id,
    pr.type,
    pr.user_id,
    pr.status,
    pr.priority,
    pr.created_at,
    to_jsonb(json_build_object(
      'email', p.email,
      'firstName', p.first_name,
      'lastName', p.last_name,
      'availability', p.availability,
      'timezone', p.timezone,
      'subjects_of_interest', p.subjects_of_interest,
      'languages_spoken', p.languages_spoken
    )) as profile
  from pairing_requests pr
  left join public."Profiles" p on p.id = pr.user_id
  where pr.type = p_type
  order by pr.created_at desc;
end;
$function$;

create or replace function public.get_pairing_matches_with_profiles(requestor uuid)
returns table(pairing_match_id uuid, student_id uuid, tutor_id uuid, created_at timestamptz, student jsonb, tutor jsonb, tutor_status text)
language plpgsql
stable security definer
set search_path to 'public'
as $function$
declare
  v_requestor_auth_id uuid;
begin
  if not (
    (select private.is_admin())
    or requestor = any ((select private.profile_ids())::uuid[])
  ) then
    return;
  end if;

  -- Resolve the requestor's auth UUID so we can match rows stored with either ID.
  select p.user_id into v_requestor_auth_id
  from public."Profiles" p
  where p.id = requestor
  limit 1;

  return query
  select
    pm.id                                                        as pairing_match_id,
    pm.student_id,
    pm.tutor_id,
    pm.created_at,
    jsonb_build_object(
      'id',                coalesce(sp.id,  sp2.id),
      'first_name',        coalesce(sp.first_name,  sp2.first_name),
      'last_name',         coalesce(sp.last_name,   sp2.last_name),
      'role',              'student',
      'availability',      coalesce(sp.availability,         sp2.availability),
      'timezone',          coalesce(sp.timezone,             sp2.timezone),
      'subjectsOfInterest', coalesce(sp.subjects_of_interest, sp2.subjects_of_interest),
      'languagesSpoken',   coalesce(sp.languages_spoken,     sp2.languages_spoken)
    )                                                            as student,
    jsonb_build_object(
      'id',                coalesce(tp.id,  tp2.id),
      'first_name',        coalesce(tp.first_name,  tp2.first_name),
      'last_name',         coalesce(tp.last_name,   tp2.last_name),
      'role',              'tutor',
      'availability',      coalesce(tp.availability,         tp2.availability),
      'timezone',          coalesce(tp.timezone,             tp2.timezone),
      'subjectsOfInterest', coalesce(tp.subjects_of_interest, tp2.subjects_of_interest),
      'languagesSpoken',   coalesce(tp.languages_spoken,     tp2.languages_spoken)
    )                                                            as tutor,
    pm.tutor_status
  from pairing_matches pm

  -- Student: primary path via user_settings (stored id = auth UUID)
  left join public.user_settings us_s
    on us_s.user_id = pm.student_id
  left join public."Profiles" sp
    on sp.id = us_s.last_active_profile_id

  -- Student: fallback direct join (stored id = Profiles.id)
  left join public."Profiles" sp2
    on sp2.id = pm.student_id
   and sp.id is null

  -- Tutor: primary path via user_settings
  left join public.user_settings us_t
    on us_t.user_id = pm.tutor_id
  left join public."Profiles" tp
    on tp.id = us_t.last_active_profile_id

  -- Tutor: fallback direct join
  left join public."Profiles" tp2
    on tp2.id = pm.tutor_id
   and tp.id is null

  where (
    -- stored as auth UUID
    pm.student_id = v_requestor_auth_id
    or pm.tutor_id = v_requestor_auth_id
    -- stored as Profiles.id
    or pm.student_id = requestor
    or pm.tutor_id   = requestor
  )
    and (pm.tutor_status = 'pending' or pm.tutor_status is null)
  order by pm.created_at desc;
end;
$function$;

commit;
