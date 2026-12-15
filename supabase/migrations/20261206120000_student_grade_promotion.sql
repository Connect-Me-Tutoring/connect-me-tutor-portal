-- ===========================================================================
-- Yearly student grade promotion
-- ===========================================================================
-- Called by the /api/cron/update-student-grade-levels cron on Aug 1.
--
-- * One transaction: every eligible student moves up a grade and the school year
--   is recorded together, or nothing changes. A timeout or error can't leave
--   half the students promoted.
-- * Idempotent: student_grade_promotions has one row per school year. A second
--   run for the same year (Vercel retry, manual trigger) promotes nobody.
-- * Set-based: one UPDATE for all students, so it doesn't hit the row cap on
--   reads or the function time limit.
-- * Students created on or after p_created_before (summer sign-ups) are left
--   alone: they most likely entered the grade they are starting in the fall.

create table if not exists public.student_grade_promotions (
  school_year integer primary key,
  promoted_at timestamptz not null default now(),
  promoted_count integer not null default 0
);

-- Written only by promote_student_grades(); no client access.
alter table public.student_grade_promotions enable row level security;

create or replace function public.promote_student_grades(
  p_school_year integer,
  p_created_before timestamptz,
  p_dry_run boolean default false,
  p_student_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_promoted jsonb;
  v_count integer;
begin
  if p_student_id is not null and not p_dry_run then
    raise exception 'A single-student run must be a dry run';
  end if;

  if not p_dry_run then
    insert into student_grade_promotions (school_year)
    values (p_school_year)
    on conflict (school_year) do nothing;

    if not found then
      return jsonb_build_object('already_promoted', true, 'promoted', '[]'::jsonb);
    end if;
  end if;

  with progression(grade_key, next_grade) as (
    values
      ('kindergarten', '1st-grade'), ('k', '1st-grade'),
      ('1st-grade', '2nd-grade'), ('1st grade', '2nd-grade'), ('1', '2nd-grade'),
      ('2nd-grade', '3rd-grade'), ('2nd grade', '3rd-grade'), ('2', '3rd-grade'),
      ('3rd-grade', '4th-grade'), ('3rd grade', '4th-grade'), ('3', '4th-grade'),
      ('4th-grade', '5th-grade'), ('4th grade', '5th-grade'), ('4', '5th-grade'),
      ('5th-grade', '6th-grade'), ('5th grade', '6th-grade'), ('5', '6th-grade'),
      ('6th-grade', '7th-grade'), ('6th grade', '7th-grade'), ('6', '7th-grade'),
      ('7th-grade', '8th-grade'), ('7th grade', '8th-grade'), ('7', '8th-grade'),
      ('8th-grade', '9th-grade'), ('8th grade', '9th-grade'), ('8', '9th-grade'),
      ('9th-grade', '10th-grade'), ('9th grade', '10th-grade'), ('9', '10th-grade'),
      ('10th-grade', '11th-grade'), ('10th grade', '11th-grade'), ('10', '11th-grade'),
      ('11th-grade', '12th-grade'), ('11th grade', '12th-grade'), ('11', '12th-grade'),
      ('12th-grade', 'Graduated'), ('12th grade', 'Graduated'), ('12', 'Graduated')
  ),
  targets as (
    select p.id, p.grade as previous_grade, g.next_grade
    from "Profiles" p
    join progression g on g.grade_key = lower(btrim(p.grade))
    where p.role = 'Student'
      and p.created_at < p_created_before
      and (p_student_id is null or p.id = p_student_id)
  ),
  updated as (
    update "Profiles" p
    set grade = t.next_grade
    from targets t
    where p.id = t.id and not p_dry_run
    returning p.id
  )
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', t.id,
          'previous_grade', t.previous_grade,
          'new_grade', t.next_grade
        )
      ),
      '[]'::jsonb
    ),
    count(*)
  into v_promoted, v_count
  from targets t;

  if not p_dry_run then
    update student_grade_promotions
    set promoted_count = v_count
    where school_year = p_school_year;
  end if;

  return jsonb_build_object('already_promoted', false, 'promoted', v_promoted);
end;
$$;

revoke execute on function public.promote_student_grades(integer, timestamptz, boolean, uuid)
  from public, anon, authenticated;
grant execute on function public.promote_student_grades(integer, timestamptz, boolean, uuid)
  to service_role;
