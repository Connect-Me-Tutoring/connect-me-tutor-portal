-- Substitute request board: RPCs a tutor calls for their own requests.
-- Overview: 20261213000000_create_substitute_requests.sql
--
-- Returns jsonb:
--   { ok: true,  request_id, status }
--   { ok: false, error: '<code>', failed_rules?: [...] }
-- A caller who isn't allowed to act at all gets SQLSTATE 42501 instead.

begin;

-- Tutor requests a sub for one of their sessions. If notice_24h or
-- monthly_limit fails, nothing is saved unless p_submit_for_approval is true,
-- in which case the request waits in pending_approval for an admin.
create or replace function public.create_substitute_request(
  p_session_id uuid,
  p_reason text default null,
  p_submit_for_approval boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  c          record;
  v_tutor    uuid;
  v_id       uuid;
  v_status   public.substitute_request_status;
  v_conname  text;
begin
  if (select auth.uid()) is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  -- Lock the session first (see lock order above). Not found and not yours
  -- look the same, so session ids can't be probed.
  select s.tutor_id into v_tutor
  from public."Sessions" s
  where s.id = p_session_id
  for update;

  if v_tutor is null or not (v_tutor = any ((select private.profile_ids())::uuid[])) then
    raise exception 'Not your session' using errcode = '42501';
  end if;

  select * into c from private.check_substitute_request(p_session_id);

  if c.hard_error is not null then
    return jsonb_build_object('ok', false, 'error', c.hard_error);
  end if;

  if cardinality(c.failed_rules) > 0 and not p_submit_for_approval then
    return jsonb_build_object('ok', false, 'error', 'rules_failed', 'failed_rules', to_jsonb(c.failed_rules));
  end if;

  v_status := case when cardinality(c.failed_rules) = 0 then 'open' else 'pending_approval' end;

  begin
    insert into public.substitute_requests (
      session_id, requested_by, created_by, status, reason,
      session_start, claim_deadline, cap_month, rule_exemptions, opened_at
    ) values (
      p_session_id, v_tutor, v_tutor, v_status, nullif(btrim(p_reason), ''),
      c.session_start, c.claim_deadline, c.cap_month, c.failed_rules,
      case when v_status = 'open' then now() end
    )
    returning id into v_id;
  exception when unique_violation then
    -- Lost a race with a concurrent request; report it like the pre-check would.
    get stacked diagnostics v_conname = constraint_name;
    if v_conname = 'substitute_requests_one_per_month' then
      return jsonb_build_object('ok', false, 'error', 'rules_failed',
                                'failed_rules', jsonb_build_array('monthly_limit'));
    end if;
    return jsonb_build_object('ok', false, 'error', 'already_requested');
  end;

  return jsonb_build_object('ok', true, 'request_id', v_id, 'status', v_status);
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
  r        public.substitute_requests%rowtype;
  v_admin  boolean := (select private.is_admin());
begin
  select * into r from public.substitute_requests where id = p_request_id for update;

  if not found
     or not (v_admin or r.requested_by = any ((select private.profile_ids())::uuid[])) then
    raise exception 'Not your request' using errcode = '42501';
  end if;

  if r.status not in ('pending_approval', 'open') then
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

revoke all on function public.create_substitute_request(uuid, text, boolean) from public, anon;
revoke all on function public.withdraw_substitute_request(uuid) from public, anon;

grant execute on function public.create_substitute_request(uuid, text, boolean) to authenticated, service_role;
grant execute on function public.withdraw_substitute_request(uuid) to authenticated, service_role;

commit;
