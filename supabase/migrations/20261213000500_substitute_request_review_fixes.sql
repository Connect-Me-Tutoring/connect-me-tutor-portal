-- Substitute request board: review fixes to 20261213000000-000400.
-- Overview: 20261213000000_create_substitute_requests.sql
--
-- Those migrations were already applied to dev, so the fixes land here
-- instead of in the original files.
--
-- 1. Only the requester and admins read a request row. The substitute
--    (claimed_by) could read reason and admin_note, which are for the
--    requester and admins only. M3 gives the substitute the fields they need
--    through a definer RPC, as the board does.
-- 2. A pending/open request past its claim deadline no longer holds the
--    tutor's month slot while the expiry cron is late:
--    check_substitute_request expires the tutor's stale rows first, through
--    private.expire_stale_substitute_requests(), which the cron entry point
--    expire_substitute_requests() now calls as well.
-- 3. An admin can post a new request for a session that was already
--    substituted (check_substitute_request's p_admin). For tutors a claim
--    stays final. A claimed request keeps the requester's month slot even if
--    its session changes later: they got their cover.
-- 4. created_by, approved_by and closed_by are an audit trail, so they go null
--    if that profile is deleted. requested_by and claimed_by keep NO ACTION:
--    a tutor with request history is deactivated, not deleted (see
--    private.tutor_deletion_blocker).

begin;

-- 1. RLS --------------------------------------------------------------------

drop policy "substitute_requests_select_own" on public.substitute_requests;

create policy "substitute_requests_select_own"
  on public.substitute_requests for select to authenticated
  using (
    (select private.is_admin())
    or requested_by = any ((select private.profile_ids())::uuid[])
  );

-- 4. Profile foreign keys -----------------------------------------------------

alter table public.substitute_requests
  drop constraint substitute_requests_created_by_fkey,
  drop constraint substitute_requests_approved_by_fkey,
  drop constraint substitute_requests_closed_by_fkey,
  add constraint substitute_requests_created_by_fkey
    foreign key (created_by) references public."Profiles"(id) on delete set null,
  add constraint substitute_requests_approved_by_fkey
    foreign key (approved_by) references public."Profiles"(id) on delete set null,
  add constraint substitute_requests_closed_by_fkey
    foreign key (closed_by) references public."Profiles"(id) on delete set null;

-- 2. Stale-row expiry -----------------------------------------------------------

-- Close pending/open requests past their claim deadline: every one, or only
-- one tutor's.
create or replace function private.expire_stale_substitute_requests(p_requested_by uuid default null)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  n integer;
begin
  update public.substitute_requests
  set status                   = 'expired',
      close_reason             = 'expired',
      closed_at                = now(),
      requester_notify_pending = true
  where status in ('pending_approval', 'open')
    and claim_deadline <= now()
    and (p_requested_by is null or requested_by = p_requested_by);
  get diagnostics n = row_count;
  return n;
end;
$function$;

-- Cron (service role): close every pending/open request past its deadline.
-- The tutor keeps the session; M4 emails them and alerts admins.
create or replace function public.expire_substitute_requests()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
begin
  return private.expire_stale_substitute_requests();
end;
$function$;

-- 2 + 3. Rule check ---------------------------------------------------------------

-- Adding p_admin changes the signature, so the one-argument version is
-- dropped rather than left as an overload: callers pass only the session id,
-- which would otherwise be ambiguous. PL/pgSQL resolves calls at run time,
-- so the RPCs that call it need no drop.
drop function private.check_substitute_request(uuid);

-- Rule check shared by the create RPCs. The caller must already hold
-- SELECT ... FOR UPDATE on the session. It first expires the tutor's stale
-- requests (it writes, so it is not STABLE).
--   hard_error   : reason the request can't exist at all (no override)
--   failed_rules : rules an admin may override ('notice_24h', 'monthly_limit')
-- p_admin lets an admin post for a session that was already substituted;
-- for tutors a claim is final.
create function private.check_substitute_request(
  p_session_id uuid,
  p_admin boolean default false,
  out hard_error text,
  out failed_rules text[],
  out tutor_id uuid,
  out session_start timestamptz,
  out claim_deadline timestamptz,
  out cap_month date
)
language plpgsql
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

  perform private.expire_stale_substitute_requests(s.tutor_id);

  if exists (
    select 1 from public.substitute_requests r
    where r.session_id = p_session_id and r.status in ('pending_approval', 'open')
  ) then
    hard_error := 'already_requested';
    return;
  end if;

  -- Claims are final: a substitute who can't make it goes through an admin.
  if not p_admin and exists (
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

-- 3. Admin post: pass p_admin ---------------------------------------------------

-- Admin posts a request on the session tutor's behalf. Overridable rules that
-- fail are recorded as exemptions; the request opens straight away.
create or replace function public.admin_create_substitute_request(
  p_session_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  c     record;
  v_id  uuid;
begin
  if not (select private.is_admin()) then
    raise exception 'Admins only' using errcode = '42501';
  end if;

  perform 1 from public."Sessions" where id = p_session_id for update;

  -- p_admin: an admin may post again for a session that was already
  -- substituted (e.g. the substitute can no longer make it).
  select * into c from private.check_substitute_request(p_session_id, true);

  if c.hard_error is not null then
    return jsonb_build_object('ok', false, 'error', c.hard_error);
  end if;

  begin
    insert into public.substitute_requests (
      session_id, requested_by, created_by, status, reason,
      session_start, claim_deadline, cap_month, rule_exemptions,
      opened_at, approved_by, approved_at
    ) values (
      p_session_id, c.tutor_id, private.active_profile_id(), 'open', nullif(btrim(p_reason), ''),
      c.session_start, c.claim_deadline, c.cap_month, c.failed_rules,
      now(), private.active_profile_id(), now()
    )
    returning id into v_id;
  exception when unique_violation then
    -- Only reachable on a race; retry and the pre-check will exempt the month.
    return jsonb_build_object('ok', false, 'error', 'already_requested');
  end;

  return jsonb_build_object('ok', true, 'request_id', v_id, 'status', 'open',
                            'exempted_rules', to_jsonb(c.failed_rules));
end;
$function$;

-- create or replace keeps the existing grants on the replaced RPCs; the new
-- private functions get none.
revoke all on function private.expire_stale_substitute_requests(uuid) from public, anon, authenticated;
revoke all on function private.check_substitute_request(uuid, boolean) from public, anon, authenticated;

commit;
