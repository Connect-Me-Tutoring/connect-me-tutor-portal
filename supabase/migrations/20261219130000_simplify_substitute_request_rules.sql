-- Substitute request board: drop the monthly limit, the 24-hour notice rule,
-- admin approval and admin-posted requests.
-- Overview: 20261213000000_create_substitute_requests.sql (its rules and
-- lifecycle are superseded by this file).
--
-- A tutor's request now opens on the board straight away when:
--   - the session is theirs and active,
--   - it starts more than 4 hours from now (claims close at T-4h),
--   - it has no other open request, and
--   - it hasn't already been claimed (a claim is final for tutors).
-- Nothing else is checked, so nothing is left for an admin to approve.
--
-- Lifecycle
--   open    -> claimed | withdrawn | cancelled (admin_cancelled/session_changed) | expired
--   claimed -> open (admin reopen, still to come)
--
-- Removed:
--   - status pending_approval, close reason rejected
--   - columns cap_month, rule_exemptions, created_by (always the requester
--     now), approved_by, approved_at
--   - index substitute_requests_one_per_month
--   - approve_substitute_request, reject_substitute_request,
--     admin_create_substitute_request, and create_substitute_request's
--     p_submit_for_approval argument
--   - private.check_substitute_request (folded into create),
--     private.resolve_timezone (only worked out the month),
--     private.expire_stale_substitute_requests (only kept a late cron from
--     holding the month slot; its body moves back into
--     expire_substitute_requests)
--
-- Existing rows: pending_approval requests are closed as admin_cancelled
-- without emailing anyone, and rejected ones are relabelled admin_cancelled.

begin;

-- Rows ---------------------------------------------------------------------------

update public.substitute_requests
set status                   = 'cancelled',
    close_reason             = 'admin_cancelled',
    closed_at                = now(),
    requester_notify_pending = false
where status = 'pending_approval';

update public.substitute_requests
set close_reason = 'admin_cancelled'
where close_reason = 'rejected';

-- Functions that go away, or whose signature or body names a removed value ----------

drop function public.approve_substitute_request(uuid);
drop function public.reject_substitute_request(uuid, text);
drop function public.admin_create_substitute_request(uuid, text);
drop function public.create_substitute_request(uuid, text, boolean);
drop function public.expire_substitute_requests();
drop function private.check_substitute_request(uuid, boolean);
drop function private.expire_stale_substitute_requests(uuid);
drop function private.resolve_timezone(text);

-- Table ----------------------------------------------------------------------------------

drop index public.substitute_requests_one_active_per_session;
drop index public.substitute_requests_one_per_month;
drop index public.substitute_requests_board;

alter table public.substitute_requests
  drop constraint substitute_requests_claim_fields,
  drop constraint substitute_requests_closed_fields,
  drop constraint substitute_requests_close_reason_check,
  drop column cap_month,
  drop column rule_exemptions,
  drop column created_by,
  drop column approved_by,
  drop column approved_at;

alter type public.substitute_request_status rename to substitute_request_status_old;

create type public.substitute_request_status as enum (
  'open',
  'claimed',
  'withdrawn',
  'expired',
  'cancelled'
);

alter table public.substitute_requests
  alter column status type public.substitute_request_status
  using status::text::public.substitute_request_status;

drop type public.substitute_request_status_old;

alter table public.substitute_requests
  add constraint substitute_requests_close_reason_check
    check (close_reason in ('withdrawn', 'admin_cancelled', 'session_changed', 'expired')),
  add constraint substitute_requests_claim_fields
    check ((status = 'claimed') = (claimed_by is not null)),
  add constraint substitute_requests_closed_fields
    check ((status in ('withdrawn', 'expired', 'cancelled')) = (close_reason is not null));

comment on column public.substitute_requests.opened_at is
  'When the request last became claimable: on creation, and again on an admin reopen.';

create unique index substitute_requests_one_active_per_session
  on public.substitute_requests (session_id)
  where status = 'open';

create index substitute_requests_board
  on public.substitute_requests (claim_deadline)
  where status = 'open';

-- Tutor RPCs -----------------------------------------------------------------------------
-- Return jsonb { ok: true, request_id, status } or { ok: false, error: '<code>' }.
-- A caller who isn't allowed to act at all gets SQLSTATE 42501 instead.

-- Tutor requests a substitute for one of their sessions. It opens on the
-- board immediately.
create function public.create_substitute_request(
  p_session_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  s    public."Sessions"%rowtype;
  v_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  -- Lock the session first (lock order: Sessions row, then its requests).
  -- Not found and not yours look the same, so session ids can't be probed.
  select * into s from public."Sessions" where id = p_session_id for update;

  if s.tutor_id is null or not (s.tutor_id = any ((select private.profile_ids())::uuid[])) then
    raise exception 'Not your session' using errcode = '42501';
  end if;

  if s.date is null or s.status is distinct from 'Active' then
    return jsonb_build_object('ok', false, 'error', 'session_not_active');
  end if;

  if now() >= s.date - interval '4 hours' then
    return jsonb_build_object('ok', false, 'error', 'too_late');
  end if;

  if exists (
    select 1 from public.substitute_requests r
    where r.session_id = p_session_id and r.status = 'open'
  ) then
    return jsonb_build_object('ok', false, 'error', 'already_requested');
  end if;

  -- Claims are final: a substitute who can't make it goes through an admin.
  if exists (
    select 1 from public.substitute_requests r
    where r.session_id = p_session_id and r.status = 'claimed'
  ) then
    return jsonb_build_object('ok', false, 'error', 'already_substituted');
  end if;

  begin
    insert into public.substitute_requests (
      session_id, requested_by, status, reason, session_start, claim_deadline, opened_at
    ) values (
      p_session_id, s.tutor_id, 'open', nullif(btrim(p_reason), ''),
      s.date, s.date - interval '4 hours', now()
    )
    returning id into v_id;
  exception when unique_violation then
    -- Lost a race with a concurrent request for the same session.
    return jsonb_build_object('ok', false, 'error', 'already_requested');
  end;

  return jsonb_build_object('ok', true, 'request_id', v_id, 'status', 'open');
end;
$function$;

-- Requester (or an admin) withdraws a request that hasn't been claimed.
create or replace function public.withdraw_substitute_request(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  r       public.substitute_requests%rowtype;
  v_admin boolean := (select private.is_admin());
begin
  select * into r from public.substitute_requests where id = p_request_id for update;

  if not found
     or not (v_admin or r.requested_by = any ((select private.profile_ids())::uuid[])) then
    raise exception 'Not your request' using errcode = '42501';
  end if;

  if r.status <> 'open' then
    return jsonb_build_object('ok', false, 'error', 'not_withdrawable', 'status', r.status);
  end if;

  if now() >= r.claim_deadline then
    return jsonb_build_object('ok', false, 'error', 'expired');
  end if;

  update public.substitute_requests
  set status       = 'withdrawn',
      close_reason = 'withdrawn',
      closed_at    = now(),
      closed_by    = case when v_admin then private.active_profile_id() else r.requested_by end
  where id = p_request_id;

  return jsonb_build_object('ok', true, 'request_id', p_request_id, 'status', 'withdrawn');
end;
$function$;

-- Admin RPCs -----------------------------------------------------------------------------

-- Admin cancels an open request, optionally with a note for the tutor.
create or replace function public.admin_cancel_substitute_request(p_request_id uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  r public.substitute_requests%rowtype;
begin
  if not (select private.is_admin()) then
    raise exception 'Admins only' using errcode = '42501';
  end if;

  select * into r from public.substitute_requests where id = p_request_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if r.status <> 'open' then
    return jsonb_build_object('ok', false, 'error', 'not_cancellable', 'status', r.status);
  end if;

  update public.substitute_requests
  set status                   = 'cancelled',
      close_reason             = 'admin_cancelled',
      admin_note               = nullif(btrim(p_note), ''),
      closed_at                = now(),
      closed_by                = private.active_profile_id(),
      requester_notify_pending = true
  where id = p_request_id;

  return jsonb_build_object('ok', true, 'request_id', p_request_id, 'status', 'cancelled');
end;
$function$;

-- Cron (service role): close every open request past its claim deadline. The
-- tutor keeps the session; the cron emails them and alerts admins. Rows
-- another transaction holds (e.g. the session-change trigger cancelling them)
-- are skipped rather than waited on; the next run picks up anything left.
create function public.expire_substitute_requests()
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
  where id in (
    select r.id
    from public.substitute_requests r
    where r.status = 'open'
      and r.claim_deadline <= now()
    for update skip locked
  );
  get diagnostics n = row_count;
  return n;
end;
$function$;

-- Sessions trigger -----------------------------------------------------------------------

-- A request is for one session at one time with one tutor. If any of that
-- changes (reschedule, cancel, admin reassignment) the request is cancelled
-- and the requester is told.
create or replace function private.cancel_substitute_requests_on_session_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
begin
  if private.in_substitute_claim() then
    return null;
  end if;

  update public.substitute_requests
  set status                   = 'cancelled',
      close_reason             = 'session_changed',
      closed_at                = now(),
      requester_notify_pending = true
  where session_id = new.id
    and status = 'open';

  return null;
end;
$function$;

-- Grants ---------------------------------------------------------------------------------

revoke all on function public.create_substitute_request(uuid, text) from public, anon;
revoke all on function public.expire_substitute_requests() from public, anon, authenticated;

grant execute on function public.create_substitute_request(uuid, text) to authenticated, service_role;
grant execute on function public.expire_substitute_requests() to service_role;

commit;
