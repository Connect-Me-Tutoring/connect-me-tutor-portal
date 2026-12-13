-- Substitute request board: Sessions triggers.
-- Overview: 20261213000000_create_substitute_requests.sql

begin;

-- A request is for one session at one time with one tutor. If any of that
-- changes (reschedule, cancel, admin reassignment) the request is cancelled
-- and the requester is told. It doesn't count against their month.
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
    and status in ('pending_approval', 'open');

  return null;
end;
$function$;

revoke all on function private.cancel_substitute_requests_on_session_change() from public, anon, authenticated;

drop trigger if exists cancel_substitute_requests_on_session_change on public."Sessions";
create trigger cancel_substitute_requests_on_session_change
  after update of date, status, tutor_id, student_id on public."Sessions"
  for each row
  when (
    old.date       is distinct from new.date
    or old.status     is distinct from new.status
    or old.tutor_id   is distinct from new.tutor_id
    or old.student_id is distinct from new.student_id
  )
  execute function private.cancel_substitute_requests_on_session_change();

-- guard_session_columns (20261025000000_security_hardening.sql), unchanged
-- except that the claim RPC may change tutor_id.
create or replace function private.guard_session_columns()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
begin
  -- updateFutureSessions (lib/actions/enrollment/server.actions.ts)
  -- upserts student_id/tutor_id on future Sessions via createAdminClient()
  -- when an admin reassigns an Enrollment, so service-role calls are exempt
  -- (private.is_admin() reads auth.uid(), which a service-role call lacks).
  if private.is_service_call() then
    return new;
  end if;

  if private.is_admin() then
    return new;
  end if;

  if new.student_id is distinct from old.student_id
     or (new.tutor_id is distinct from old.tutor_id and not private.in_substitute_claim())
  then
    raise exception 'Not allowed to reassign Sessions.student_id/tutor_id'
      using errcode = '42501';
  end if;

  if new.duration is distinct from old.duration then
    raise exception 'Not allowed to change Sessions.duration'
      using errcode = '42501';
  end if;

  return new;
end;
$function$;

commit;
