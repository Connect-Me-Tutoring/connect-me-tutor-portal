create or replace function private.on_profile_status_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  m        record;
  other_id uuid;
begin
  if new.status is distinct from old.status then
    insert into public.profile_status_changes
      (profile_id, role, from_status, to_status, changed_by)
    values
      (new.id, new.role, old.status::text, new.status::text, (select auth.uid()));

    if new.status = 'Inactive' then
      update public.pairing_requests
         set in_queue = false
       where user_id = new.id
         and in_queue is distinct from false;

      update public."Enrollments"
         set paused = true
       where (tutor_id = new.id or student_id = new.id)
         and paused is distinct from true;

      update public."Sessions"
         set status = 'Cancelled',
             cancelled_at = now()
       where (tutor_id = new.id or student_id = new.id)
         and status = 'Active'
         and date >= now();

      for m in
        update public.pairing_matches
           set tutor_status = 'rejected',
               rejected_at  = now()
         where (tutor_id = new.id or student_id = new.id)
           and coalesce(tutor_status, 'pending') = 'pending'
        returning id, tutor_id, student_id
      loop
        other_id := case when m.tutor_id = new.id then m.student_id else m.tutor_id end;

        update public.pairing_requests
           set status = 'pending'
         where user_id = other_id;

        insert into public.pairing_logs (type, role, message, error, metadata)
        values (
          'pairing-match-rejected',
          case lower(new.role) when 'tutor' then 'tutor' when 'student' then 'student' end,
          format('Match withdrawn: %s %s was deactivated',
                 coalesce(new.first_name, ''), coalesce(new.last_name, '')),
          false,
          jsonb_build_object(
            'reason', 'profile_deactivated',
            'match_id', m.id,
            'deactivated_profile_id', new.id,
            'rematch_profile_id', other_id
          )
        );
      end loop;
    end if;
  end if;
  return new;
end;
$$;
