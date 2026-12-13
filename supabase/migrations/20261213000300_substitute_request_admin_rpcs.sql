-- Substitute request board: admin RPCs, and the expiry the cron calls.
-- Overview: 20261120000000_create_substitute_requests.sql
--
-- Returns jsonb:
--   { ok: true,  request_id, status }
--   { ok: false, error: '<code>', failed_rules?: [...] }
-- A caller who isn't allowed to act at all gets SQLSTATE 42501 instead.

begin;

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

  select * into c from private.check_substitute_request(p_session_id);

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

-- Admin approves a pending request; it goes on the board.
create or replace function public.approve_substitute_request(p_request_id uuid)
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
  if r.status <> 'pending_approval' then
    return jsonb_build_object('ok', false, 'error', 'not_pending', 'status', r.status);
  end if;
  if now() >= r.claim_deadline then
    return jsonb_build_object('ok', false, 'error', 'expired');
  end if;

  update public.substitute_requests
  set status      = 'open',
      opened_at   = now(),
      approved_by = private.active_profile_id(),
      approved_at = now()
  where id = p_request_id;

  return jsonb_build_object('ok', true, 'request_id', p_request_id, 'status', 'open');
end;
$function$;

-- Admin rejects a pending request, optionally with a note for the tutor.
create or replace function public.reject_substitute_request(p_request_id uuid, p_note text default null)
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
  if r.status <> 'pending_approval' then
    return jsonb_build_object('ok', false, 'error', 'not_pending', 'status', r.status);
  end if;

  update public.substitute_requests
  set status                   = 'cancelled',
      close_reason             = 'rejected',
      admin_note               = nullif(btrim(p_note), ''),
      closed_at                = now(),
      closed_by                = private.active_profile_id(),
      requester_notify_pending = true
  where id = p_request_id;

  return jsonb_build_object('ok', true, 'request_id', p_request_id, 'status', 'cancelled');
end;
$function$;

-- Admin cancels a pending or open request.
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
  if r.status not in ('pending_approval', 'open') then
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

-- Cron (service role): close every pending/open request past its deadline.
-- The tutor keeps the session; M4 emails them and alerts admins.
create or replace function public.expire_substitute_requests()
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
    and claim_deadline <= now();
  get diagnostics n = row_count;
  return n;
end;
$function$;

revoke all on function public.admin_create_substitute_request(uuid, text) from public, anon;
revoke all on function public.approve_substitute_request(uuid) from public, anon;
revoke all on function public.reject_substitute_request(uuid, text) from public, anon;
revoke all on function public.admin_cancel_substitute_request(uuid, text) from public, anon;
revoke all on function public.expire_substitute_requests() from public, anon, authenticated;

grant execute on function public.admin_create_substitute_request(uuid, text) to authenticated, service_role;
grant execute on function public.approve_substitute_request(uuid) to authenticated, service_role;
grant execute on function public.reject_substitute_request(uuid, text) to authenticated, service_role;
grant execute on function public.admin_cancel_substitute_request(uuid, text) to authenticated, service_role;
grant execute on function public.expire_substitute_requests() to service_role;

commit;
