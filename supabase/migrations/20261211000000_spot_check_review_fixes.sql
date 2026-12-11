-- Fixes from reviewing automated spot checks.

-- When operations gave a removed hour back. Restoring used to be blocked once the session
-- was locked, and removing a strike on the same session locks it, so a tutor no-show
-- couldn't have both its strike and its hour undone.
alter table public.spot_checks add column if not exists hour_restored_at timestamptz;

-- Hours removed now means hours still removed: a restored hour stops counting, and a
-- session locked only because its strike was removed still counts its hour.
create or replace view public.spot_check_tutor_tally
with (security_invoker = true) as
with live as (
  select * from public.spot_checks where not dry_run and tutor_id is not null
),
resets as (
  select
    tutor_id,
    max(created_at) filter (where outcome = 'late_cancel_strike') as late_reset,
    max(created_at) filter (where outcome = 'emergency_ticket') as emergency_reset
  from live
  group by tutor_id
)
select
  l.tutor_id,
  p.first_name,
  p.last_name,
  p.email,
  count(*) filter (
    where l.strike_given and l.strike_removed_at is null
      and l.created_at > now() - interval '3 months'
  ) as active_strikes,
  count(*) filter (where l.outcome = 'tutor_no_show' and l.strike_removed_at is null)
    as tutor_no_shows,
  count(*) filter (where l.outcome = 'late_cancel_strike' and l.strike_removed_at is null)
    as late_cancel_strikes,
  count(*) filter (
    where l.outcome = 'late_cancel_warning'
      and l.created_at > greatest(now() - interval '60 days', coalesce(r.late_reset, '-infinity'))
  ) as late_cancel_counter,
  count(*) filter (
    where l.outcome = 'emergency'
      and l.created_at > greatest(now() - interval '60 days', coalesce(r.emergency_reset, '-infinity'))
  ) as emergency_counter,
  count(*) filter (where l.hour_revoked and l.hour_restored_at is null) as hours_removed
from live l
join public."Profiles" p on p.id = l.tutor_id
left join resets r on r.tutor_id = l.tutor_id
group by l.tutor_id, p.first_name, p.last_name, p.email;

-- Signed-in users could insert a ticket marked source = 'system', which the Tickets list
-- shows as "Spot check: <name>". Only the spot-check job (service role) may do that.
drop policy if exists "tickets_insert_own" on public.tickets;
create policy "tickets_insert_own"
  on public.tickets for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (profile_id is null or profile_id = any ((select private.profile_ids())::uuid[]))
    and status = 'open'
    and source = 'user'
  );
