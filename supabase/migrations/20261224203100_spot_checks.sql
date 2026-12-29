-- Automated spot checks: a daily job compares each session's Zoom attendance and exit
-- form, emails the tutor when something is off, revokes unearned hours and gives strikes.
--
-- Safe to run more than once: earlier versions of this migration (20261210000100,
-- 20261214000100 and 20261220000100) were applied to dev before it was renamed to sort
-- after newer migrations, since prod applies migrations in strict order.

-- When a session was cancelled or marked a no-show. Late-cancel rules compare it with the
-- session's start time. Only the trigger below sets it, on every insert and update, so
-- every path (tutor or student dashboard, admin edits, undo) records it and nobody can
-- write it directly: tutors may update their own sessions, and a backdated value would turn
-- a late cancel into an on-time one.
alter table public."Sessions" add column if not exists cancelled_at timestamptz;

create or replace function private.set_session_cancelled_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.cancelled_at := case
      when new.status in ('Cancelled', 'Student Did Not Attend') then now()
    end;
    return new;
  end if;
  -- Same status, or revoking an hour (not a cancellation or an undo): keep the time the
  -- session was cancelled or marked a no-show, whatever was sent.
  if new.status is not distinct from old.status or new.status = 'Hour Revoked' then
    new.cancelled_at := old.cancelled_at;
  elsif old.status = 'Hour Revoked' then
    -- Giving the hour back: a no-show restored as a no-show keeps its original time. An
    -- admin may instead pick another status; a cancel status without a time gets one now,
    -- and any other status has none.
    new.cancelled_at := case
      when new.status in ('Cancelled', 'Student Did Not Attend')
        then coalesce(old.cancelled_at, now())
    end;
  elsif new.status in ('Cancelled', 'Student Did Not Attend') then
    new.cancelled_at := now();
  else
    -- Undoing a cancellation clears it, so a later cancel is timed afresh. Sessions
    -- cancelled before this column existed stay null: the job skips them, since it can't
    -- tell when they were cancelled.
    new.cancelled_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists sessions_set_cancelled_at on public."Sessions";
create trigger sessions_set_cancelled_at
  before insert or update on public."Sessions"
  for each row execute function private.set_session_cancelled_at();

-- Only operations (admins) and the spot-check job (service role) may move a session into
-- or out of Hour Revoked. Otherwise a tutor could undo the revoke and resubmit the exit form
-- to get the hour back. Kept apart from guard_session_columns, which substitute requests
-- own.
create or replace function private.guard_hour_revoked()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status is distinct from old.status
     and 'Hour Revoked' in (old.status, new.status)
     and not private.is_service_call()
     and not private.is_admin() then
    raise exception 'Only operations can remove or restore a volunteer hour'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_hour_revoked() from public, anon, authenticated;

drop trigger if exists sessions_guard_hour_revoked on public."Sessions";
create trigger sessions_guard_hour_revoked
  before update of status on public."Sessions"
  for each row execute function private.guard_hour_revoked();

-- One row per session per check. The job claims the row before it emails or changes the
-- session, so a rerun never repeats a step. Dry-run rows are kept apart so turning dry run
-- off later still checks those sessions for real.
create table if not exists public.spot_checks (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  session_id uuid not null references public."Sessions" (id) on delete cascade,
  tutor_id uuid references public."Profiles" (id) on delete set null,
  student_id uuid references public."Profiles" (id) on delete set null,
  checkpoint text not null check (checkpoint in ('zoom', 'revoke', 'cancel')),
  dry_run boolean not null default false,
  outcome text not null,
  -- What the decision was based on: minutes in Zoom, who was matched, the cancel reason.
  details jsonb not null default '{}'::jsonb,
  email_type text,
  email_to text[],
  email_cc text[],
  email_subject text,
  email_message_id text,
  email_sent_at timestamptz,
  email_error text,
  prior_status public.session_status,
  hour_revoked boolean not null default false,
  strike_given boolean not null default false,
  strike_removed_at timestamptz,
  -- When operations gave a removed hour back.
  hour_restored_at timestamptz,
  ticket_id uuid references public.tickets (id) on delete set null,
  -- Set when operations restores an hour or removes a strike: the job never acts on a
  -- session with a locked row again.
  locked boolean not null default false,
  review_status text not null default 'open'
    check (review_status in ('open', 'in_progress', 'resolved', 'closed')),
  resolved_by uuid references public."Profiles" (id) on delete set null,
  resolved_at timestamptz,
  unique (session_id, checkpoint, dry_run)
);

alter table public.spot_checks add column if not exists hour_restored_at timestamptz;

create index if not exists spot_checks_tutor_created_idx
  on public.spot_checks (tutor_id, created_at desc);
create index if not exists spot_checks_outcome_created_idx
  on public.spot_checks (outcome, created_at desc);
create index if not exists spot_checks_review_status_idx
  on public.spot_checks (review_status, created_at desc);

-- An hour given back any way other than Restore hour (an admin changing the status in the
-- schedule editor) still counts as restored: the tally stops counting it and the job leaves
-- the session alone. Restore hour sets the same columns itself.
create or replace function private.record_hour_restored()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.spot_checks
  set
    hour_restored_at = case
      when hour_revoked then coalesce(hour_restored_at, now())
      else hour_restored_at
    end,
    locked = true
  where session_id = new.id and not dry_run;
  return new;
end;
$$;

revoke all on function private.record_hour_restored() from public, anon, authenticated;

drop trigger if exists sessions_record_hour_restored on public."Sessions";
create trigger sessions_record_hour_restored
  after update of status on public."Sessions"
  for each row
  when (old.status = 'Hour Revoked' and new.status is distinct from old.status)
  execute function private.record_hour_restored();

-- Which Zoom account belongs to which portal person. Learned only from an exact email
-- match or from operations confirming who someone was, never from a name guess.
create table if not exists public.zoom_identities (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  profile_id uuid not null references public."Profiles" (id) on delete cascade,
  zoom_email text not null unique check (zoom_email = lower(btrim(zoom_email))),
  source text not null check (source in ('email_match', 'operations'))
);

create index if not exists zoom_identities_profile_idx on public.zoom_identities (profile_id);

-- Who is CC'd on spot-check emails about a session on each weekday (Eastern time,
-- 0 = Sunday), on top of operations. Edited on the admin Email Manager page.
create table if not exists public.spot_check_cc (
  weekday smallint primary key check (weekday between 0 and 6),
  emails text[] not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by uuid references public."Profiles" (id) on delete set null
);

insert into public.spot_check_cc (weekday)
select generate_series(0, 6)
on conflict (weekday) do nothing;

-- Operations tickets opened by the spot-check job (3 active strikes, repeated emergency
-- cancellations) have no signed-in submitter.
alter table public.tickets alter column user_id drop not null;
alter table public.tickets
  add column if not exists source text not null default 'user'
  check (source in ('user', 'system'));

-- A ticket without a submitter must come from the job, so a user ticket never loses its
-- submitter.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'tickets_user_or_system'
  ) then
    alter table public.tickets
      add constraint tickets_user_or_system check (source = 'system' or user_id is not null);
  end if;
end;
$$;

-- Signed-in users may only open their own tickets, never ones marked as from the job.
drop policy if exists "tickets_insert_own" on public.tickets;
create policy "tickets_insert_own"
  on public.tickets for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (profile_id is null or profile_id = any ((select private.profile_ids())::uuid[]))
    and status = 'open'
    and source = 'user'
  );

-- Strike tally for operations: one row per tutor who has any spot-check history.
-- active_strikes counts the last 3 months (strikes expire). tutor_no_shows,
-- late_cancel_strikes and hours_removed are all-time totals, for context. The late-cancel
-- and emergency counters cover the last 60 days since the counter last reset (a strike or
-- an operations ticket).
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

-- Matching student view. Students don't get strikes; this counts flagged sessions, each
-- session once per column. A session can be decided twice (the first Zoom check, then a
-- re-check when an exit form arrives later), and either decision can show a no-show.
create or replace view public.spot_check_student_tally
with (security_invoker = true) as
select
  sc.student_id,
  p.first_name,
  p.last_name,
  count(distinct sc.session_id) filter (
    where sc.outcome in ('valid_no_show', 'revoke_marked_complete')
  ) as no_shows,
  count(distinct sc.session_id) filter (
    where sc.checkpoint = 'cancel' and sc.details ->> 'reason' = 'student_notice'
      and sc.outcome in ('late_cancel_warning', 'late_cancel_strike')
  ) as late_cancels,
  count(distinct sc.session_id) filter (where sc.outcome = 'too_short') as too_short,
  count(distinct sc.session_id) filter (
    where sc.checkpoint = 'zoom' and sc.outcome = 'did_not_happen'
  ) as did_not_happen
from public.spot_checks sc
join public."Profiles" p on p.id = sc.student_id
where not sc.dry_run and sc.student_id is not null
group by sc.student_id, p.first_name, p.last_name;

-- Admin-only. The job writes with the service role, which bypasses RLS; tutors and
-- students never read any of this.
revoke all on public.spot_checks from anon;
revoke all on public.zoom_identities from anon;
revoke all on public.spot_check_cc from anon;
revoke all on public.spot_check_tutor_tally from anon;
revoke all on public.spot_check_student_tally from anon;

alter table public.spot_checks enable row level security;
alter table public.zoom_identities enable row level security;
alter table public.spot_check_cc enable row level security;

drop policy if exists "spot_checks_admin_all" on public.spot_checks;
create policy "spot_checks_admin_all"
  on public.spot_checks for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

drop policy if exists "zoom_identities_admin_all" on public.zoom_identities;
create policy "zoom_identities_admin_all"
  on public.zoom_identities for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

drop policy if exists "spot_check_cc_admin_all" on public.spot_check_cc;
create policy "spot_check_cc_admin_all"
  on public.spot_check_cc for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
