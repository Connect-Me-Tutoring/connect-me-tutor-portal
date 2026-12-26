-- Zoom room double-booking guards. Sessions, enrollments and weekly meetings each check the
-- other two under one lock per room, so concurrent saves can't both take the same time. Only
-- new or changed bookings are checked, so existing overlaps can still be edited and fixed.

-- Start and end of each time a weekly slot meets between two Eastern dates. Uses the same
-- Eastern dates, seven-day blocks, and elapsed duration that the app uses to create sessions.
create function private.zoom_slot_occurrences(
  slot_day text, slot_start time, slot_hours double precision,
  term_start timestamptz, term_end timestamptz, slot_frequency text,
  first_day date, last_day date
)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql
stable
set search_path = ''
as $$
  select occurrence.starts_at, occurrence.starts_at + slot_hours * interval '1 hour'
  from generate_series(0, last_day - first_day) as offset_days(n)
  cross join lateral (select first_day + n as day) calendar
  cross join lateral (
    select (calendar.day + slot_start) at time zone 'America/New_York' as starts_at
  ) occurrence
  where slot_hours > 0
    and lower(to_char(calendar.day, 'FMDay')) = lower(slot_day)
    and occurrence.starts_at >= coalesce(term_start, '-infinity'::timestamptz)
    and occurrence.starts_at <= coalesce(term_end, 'infinity'::timestamptz)
    and (
      slot_frequency is distinct from 'biweekly'
      or term_start is null
      or floor((calendar.day - (term_start at time zone 'UTC')::date) / 7.0)::int % 2 = 0
    );
$$;

revoke all on function private.zoom_slot_occurrences(
  text, time, double precision, timestamptz, timestamptz, text, date, date
) from public, anon, authenticated;

-- Hours between two wall-clock times, running past midnight when the end is earlier.
create function private.zoom_slot_hours(slot_start time, slot_end time)
returns double precision
language sql
immutable
set search_path = ''
as $$
  select extract(epoch from slot_end - slot_start)::double precision / 3600
         + case when slot_end < slot_start then 24 else 0 end;
$$;

revoke all on function private.zoom_slot_hours(time, time) from public, anon, authenticated;

-- Whether a weekly meeting or an upcoming session in the room overlaps a weekly slot.
create function private.zoom_slot_is_booked(
  room uuid, slot_day text, slot_start time, slot_hours double precision,
  term_start timestamptz, term_end timestamptz, slot_frequency text,
  own_enrollment uuid, own_schedule uuid
)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.weekly_meeting_schedules meeting
    cross join lateral (
      select greatest(
        (statement_timestamp() at time zone 'America/New_York')::date,
        (term_start at time zone 'America/New_York')::date
      ) - 1 as first_day
    ) bounds
    cross join lateral private.zoom_slot_occurrences(
      slot_day, slot_start, slot_hours, term_start, term_end, slot_frequency,
      bounds.first_day, bounds.first_day + 16
    ) a
    cross join lateral private.zoom_slot_occurrences(
      meeting.day_of_week::text, meeting.start_time,
      private.zoom_slot_hours(meeting.start_time, meeting.end_time), null, null, 'weekly',
      bounds.first_day - 1, bounds.first_day + 17
    ) b
    where meeting.meeting_id = room and meeting.id is distinct from own_schedule
      and a.ends_at > statement_timestamp()
      and a.starts_at < b.ends_at and b.starts_at < a.ends_at
  ) or exists (
    select 1
    from public."Sessions" s
    cross join lateral (
      select s.date + coalesce(nullif(s.duration, 0), 1) * interval '1 hour' as ends_at,
             (s.date at time zone 'America/New_York')::date as day
    ) booked
    cross join lateral private.zoom_slot_occurrences(
      slot_day, slot_start, slot_hours, term_start, term_end, slot_frequency,
      booked.day - 1, booked.day + 1
    ) a
    where s.meeting_id = room and s.status = 'Active'
      and (s.enrollment_id is not null or s.is_standalone)
      and (own_enrollment is null or s.enrollment_id is distinct from own_enrollment)
      and s.date > statement_timestamp() - interval '24 hours'
      and booked.ends_at > statement_timestamp()
      and a.starts_at < booked.ends_at and s.date < a.ends_at
  );
$$;

revoke all on function private.zoom_slot_is_booked(
  uuid, text, time, double precision, timestamptz, timestamptz, text, uuid, uuid
) from public, anon, authenticated;

-- Sessions. Deferred so one statement can swap rooms or create a whole week.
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
  ) or (
    booking.date + coalesce(nullif(booking.duration, 0), 1) * interval '1 hour'
      > statement_timestamp()
    and (
      exists (
        select 1
        from public.weekly_meeting_schedules meeting
        cross join lateral private.zoom_slot_occurrences(
          meeting.day_of_week::text, meeting.start_time,
          private.zoom_slot_hours(meeting.start_time, meeting.end_time), null, null, 'weekly',
          (booking.date at time zone 'America/New_York')::date - 1,
          (booking.date at time zone 'America/New_York')::date + 1
        ) slot
        where meeting.meeting_id = booking.meeting_id
          and slot.starts_at
            < booking.date + coalesce(nullif(booking.duration, 0), 1) * interval '1 hour'
          and booking.date < slot.ends_at
      )
      -- An enrollment holds its weekly slot until that Eastern week's session exists; after
      -- that, the session (even if cancelled or moved) decides.
      or exists (
        select 1
        from public."Enrollments" other
        cross join lateral private.zoom_slot_occurrences(
          other.day, other.start_time, other.duration, other.start_date, other.end_date,
          other.frequency::text,
          (booking.date at time zone 'America/New_York')::date - 1,
          (booking.date at time zone 'America/New_York')::date + 1
        ) slot
        cross join lateral (
          select (slot.starts_at at time zone 'America/New_York')::date
                 - extract(dow from slot.starts_at at time zone 'America/New_York')::int as sunday
        ) week
        where other."meetingId" = booking.meeting_id and not other.paused
          and other.id is distinct from booking.enrollment_id
          and slot.starts_at
            < booking.date + coalesce(nullif(booking.duration, 0), 1) * interval '1 hour'
          and booking.date < slot.ends_at
          and not exists (
            select 1 from public."Sessions" generated
            where generated.enrollment_id = other.id
              and generated.date >= week.sunday::timestamp at time zone 'America/New_York'
              and generated.date < (week.sunday + 7)::timestamp at time zone 'America/New_York'
          )
      )
    )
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

-- Enrollments. A paused enrollment keeps its slot, so others can't take it, except that
-- resuming ignores other paused enrollments: they won't meet, and are checked on resume.
create function private.guard_enrollment_zoom_overlap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  resuming boolean := false;
begin
  if new."meetingId" is null or new.duration <= 0
     or exists (select 1 from public."Meetings" m
                where m.id = new."meetingId" and m.name = 'Zoom Link HQ') then
    return new;
  end if;
  if tg_op = 'UPDATE' and
     (old."meetingId", old.day, old.start_time, old.end_time,
      old.start_date, old.end_date, old.frequency, old.duration)
     is not distinct from
     (new."meetingId", new.day, new.start_time, new.end_time,
      new.start_date, new.end_date, new.frequency, new.duration) then
    if new.paused or not old.paused then
      return new;
    end if;
    resuming := true;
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
    cross join lateral private.zoom_slot_occurrences(
      new.day, new.start_time, new.duration, new.start_date, new.end_date,
      new.frequency::text, bounds.first_day, bounds.first_day + 16
    ) a
    cross join lateral private.zoom_slot_occurrences(
      other.day, other.start_time, other.duration, other.start_date, other.end_date,
      other.frequency::text, bounds.first_day - 1, bounds.first_day + 17
    ) b
    where other."meetingId" = new."meetingId" and other.id <> new.id
      and not (resuming and other.paused)
      and a.ends_at > statement_timestamp() and b.ends_at > statement_timestamp()
      and a.starts_at < b.ends_at and b.starts_at < a.ends_at
  ) or private.zoom_slot_is_booked(
    new."meetingId", new.day, new.start_time, new.duration, new.start_date, new.end_date,
    new.frequency::text, new.id, null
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

-- Weekly meetings (HQ schedule).
create function private.guard_weekly_meeting_zoom_overlap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  hours double precision := private.zoom_slot_hours(new.start_time, new.end_time);
begin
  if new.meeting_id is null
     or exists (select 1 from public."Meetings" m
                where m.id = new.meeting_id and m.name = 'Zoom Link HQ') then
    return new;
  end if;
  if tg_op = 'UPDATE' and
     (old.meeting_id, old.day_of_week, old.start_time, old.end_time)
     is not distinct from
     (new.meeting_id, new.day_of_week, new.start_time, new.end_time) then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.meeting_id::text, 0));
  if exists (
    select 1
    from public."Enrollments" other
    cross join lateral (
      select greatest(
        (statement_timestamp() at time zone 'America/New_York')::date,
        (other.start_date at time zone 'America/New_York')::date
      ) - 1 as first_day
    ) bounds
    cross join lateral private.zoom_slot_occurrences(
      new.day_of_week::text, new.start_time, hours, null, null, 'weekly',
      bounds.first_day, bounds.first_day + 16
    ) a
    cross join lateral private.zoom_slot_occurrences(
      other.day, other.start_time, other.duration, other.start_date, other.end_date,
      other.frequency::text, bounds.first_day - 1, bounds.first_day + 17
    ) b
    where other."meetingId" = new.meeting_id
      and a.ends_at > statement_timestamp() and b.ends_at > statement_timestamp()
      and a.starts_at < b.ends_at and b.starts_at < a.ends_at
  ) or private.zoom_slot_is_booked(
    new.meeting_id, new.day_of_week::text, new.start_time, hours, null, null, 'weekly',
    null, new.id
  ) then
    raise exception 'That Zoom link is already booked at this time. Please choose another link.'
      using errcode = '23P01';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_weekly_meeting_zoom_overlap()
  from public, anon, authenticated;

create trigger guard_weekly_meeting_zoom_overlap
after insert or update on public.weekly_meeting_schedules
for each row execute function private.guard_weekly_meeting_zoom_overlap();
