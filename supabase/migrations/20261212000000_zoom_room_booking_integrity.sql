-- Check new or changed concrete bookings atomically, while allowing existing
-- duplicate rows to be investigated and reassigned after this migration.
create or replace function private.guard_zoom_room_overlap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  booking public."Sessions"%rowtype;
begin
  if new.status is distinct from 'Active' or new.meeting_id is null or new.date is null
     or (new.enrollment_id is null and not new.is_standalone) then
    return null;
  end if;
  if tg_op = 'UPDATE' and
     (old.status, old.meeting_id, old.date, old.duration, old.enrollment_id, old.is_standalone)
     is not distinct from
     (new.status, new.meeting_id, new.date, new.duration, new.enrollment_id, new.is_standalone) then
    return null;
  end if;

  select * into booking from public."Sessions" where id = new.id;
  if not found or booking.status is distinct from 'Active'
     or booking.meeting_id is null or booking.date is null
     or (booking.enrollment_id is null and not booking.is_standalone)
     or exists (select 1 from public."Meetings" m
                where m.id = booking.meeting_id and m.name = 'Zoom Link HQ') then
    return null;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(booking.meeting_id::text, 0));
  if exists (
    select 1 from public."Sessions" other
    where other.meeting_id = booking.meeting_id and other.id <> booking.id
      and other.status = 'Active'
      and (other.enrollment_id is not null or other.is_standalone)
      and other.date < booking.date + coalesce(nullif(booking.duration, 0), 1) * interval '1 hour'
      and booking.date < other.date + coalesce(nullif(other.duration, 0), 1) * interval '1 hour'
  ) then
    raise exception 'That Zoom link is already booked at this time. Please choose another link.'
      using errcode = '23P01';
  end if;
  return null;
end;
$$;

revoke all on function private.guard_zoom_room_overlap() from public, anon, authenticated;

create index if not exists sessions_active_room_date_idx
  on public."Sessions" (meeting_id, date)
  where status = 'Active' and meeting_id is not null;

create constraint trigger guard_zoom_room_overlap
after insert or update on public."Sessions"
deferrable initially deferred
for each row execute function private.guard_zoom_room_overlap();

-- Only the server action may submit a checked plan. Update the enrollment and
-- the related sessions together, and reject plans built against stale rows.
create function public.save_enrollment_with_sessions(
  enrollment_id uuid, previous jsonb, next jsonb, session_updates jsonb
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  saved public."Enrollments"%rowtype;
  change record;
begin
  select * into strict saved from public."Enrollments" e where e.id = enrollment_id for update;
  if not (to_jsonb(saved) @> previous) then
    raise exception 'This enrollment changed while you were editing it. Reload and try again.'
      using errcode = '40001';
  end if;

  update public."Enrollments" e
  set student_id = proposed.student_id,
      tutor_id = proposed.tutor_id,
      summary = proposed.summary,
      start_date = proposed.start_date,
      end_date = proposed.end_date,
      day = proposed.day,
      start_time = proposed.start_time,
      end_time = proposed.end_time,
      "meetingId" = proposed."meetingId",
      duration = proposed.duration,
      frequency = proposed.frequency
  from jsonb_populate_record(null::public."Enrollments", next) proposed
  where e.id = enrollment_id
  returning e.* into saved;

  if saved.student_id is distinct from (previous->>'student_id')::uuid
     or saved.tutor_id is distinct from (previous->>'tutor_id')::uuid then
    update public."Sessions" s
    set student_id = saved.student_id, tutor_id = saved.tutor_id
    where s.enrollment_id = saved.id and s.status = 'Active' and s.date >= now();
  end if;

  for change in
    select * from jsonb_to_recordset(session_updates) as changes(
      id uuid, date timestamptz, meeting_id uuid, duration real,
      previous_date timestamptz, previous_meeting_id uuid, previous_duration real
    )
  loop
    update public."Sessions" s
    set date = change.date, meeting_id = change.meeting_id, duration = change.duration
    where s.id = change.id and s.enrollment_id = saved.id and s.status = 'Active'
      and s.date = change.previous_date and s.duration = change.previous_duration
      and s.meeting_id is not distinct from change.previous_meeting_id;
    if not found then
      raise exception 'A session changed while you were editing the enrollment. Reload and try again.'
        using errcode = '40001';
    end if;
  end loop;
  return to_jsonb(saved);
end;
$$;

revoke all on function public.save_enrollment_with_sessions(uuid, jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_enrollment_with_sessions(uuid, jsonb, jsonb, jsonb)
  to service_role;

-- Serialize competing changes to recurring enrollment reservations as well.
-- The interval uses the same Eastern dates, seven-day blocks, and elapsed
-- duration that the app uses when creating a concrete session.
create function private.enrollment_zoom_occurrences(
  enrollment public."Enrollments", first_day date, last_day date
)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql
stable
set search_path = ''
as $$
  select occurrence.starts_at,
         occurrence.starts_at + enrollment.duration * interval '1 hour'
  from generate_series(0, last_day - first_day) as offset_days(n)
  cross join lateral (select first_day + n as day) calendar
  cross join lateral (
    select (calendar.day + enrollment.start_time) at time zone 'America/New_York' as starts_at
  ) occurrence
  where lower(to_char(calendar.day, 'FMDay')) = lower(enrollment.day)
    and occurrence.starts_at >= coalesce(enrollment.start_date, '-infinity'::timestamptz)
    and occurrence.starts_at <= coalesce(enrollment.end_date, 'infinity'::timestamptz)
    and (
      enrollment.frequency <> 'biweekly'
      or enrollment.start_date is null
      or ((calendar.day - (enrollment.start_date at time zone 'UTC')::date) / 7) % 2 = 0
    );
$$;

revoke all on function private.enrollment_zoom_occurrences(public."Enrollments", date, date)
  from public, anon, authenticated;

create function private.guard_enrollment_zoom_overlap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new."meetingId" is null or new.paused or new.duration <= 0
     or exists (select 1 from public."Meetings" m
                where m.id = new."meetingId" and m.name = 'Zoom Link HQ') then
    return new;
  end if;
  if tg_op = 'UPDATE' and
     (old."meetingId", old.paused, old.day, old.start_time, old.end_time,
      old.start_date, old.end_date, old.frequency, old.duration)
     is not distinct from
     (new."meetingId", new.paused, new.day, new.start_time, new.end_time,
      new.start_date, new.end_date, new.frequency, new.duration) then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new."meetingId"::text, 0));
  if exists (
    select 1
    from public."Enrollments" other
    cross join lateral (
      select greatest(
        (statement_timestamp() at time zone 'America/New_York')::date,
        (new.start_date at time zone 'America/New_York')::date,
        (other.start_date at time zone 'America/New_York')::date
      ) - 1 as first_day
    ) bounds
    cross join lateral private.enrollment_zoom_occurrences(new, bounds.first_day, bounds.first_day + 16) a
    cross join lateral private.enrollment_zoom_occurrences(other, bounds.first_day - 1, bounds.first_day + 17) b
    where other."meetingId" = new."meetingId" and other.id <> new.id
      and not other.paused and other.duration > 0
      and a.ends_at > statement_timestamp() and b.ends_at > statement_timestamp()
      and a.starts_at < b.ends_at and b.starts_at < a.ends_at
  ) then
    raise exception 'That Zoom link is already booked at this time. Please choose another link.'
      using errcode = '23P01';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_enrollment_zoom_overlap() from public, anon, authenticated;

create trigger guard_enrollment_zoom_overlap
after insert or update on public."Enrollments"
for each row execute function private.guard_enrollment_zoom_overlap();
