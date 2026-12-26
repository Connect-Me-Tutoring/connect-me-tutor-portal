-- Substitute request board: stale-row expiry skips rows another transaction
-- holds. Overview: 20261213000000_create_substitute_requests.sql
--
-- check_substitute_request (20261213000500) holds FOR UPDATE on one session
-- and then expires the tutor's stale requests on *other* sessions, without
-- locking those sessions first. That breaks the lock order (Sessions row
-- first). A transaction that updates session B and then session A in separate
-- statements holds B's request (locked by the session-change trigger) while
-- waiting for A; a tutor's create on A holds A while waiting for B's request.
-- Postgres would abort one of them with 40P01.
--
-- Skipping locked rows removes the wait. A skipped row is one another
-- transaction is already cancelling or expiring. At worst the month check
-- still counts it this once and the tutor gets monthly_limit. The cron picks
-- up anything skipped on its next run.

begin;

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
  where id in (
    select r.id
    from public.substitute_requests r
    where r.status in ('pending_approval', 'open')
      and r.claim_deadline <= now()
      and (p_requested_by is null or r.requested_by = p_requested_by)
    for update skip locked
  );
  get diagnostics n = row_count;
  return n;
end;
$function$;

commit;
