begin;

create table public.sub_hotline (
  tutor_id uuid primary key references public."Profiles"(id) on delete cascade,
  joined_at timestamptz not null default now()
);

alter table public.sub_hotline enable row level security;
revoke all on public.sub_hotline from public, anon, authenticated;
grant select, delete, insert (tutor_id) on public.sub_hotline to authenticated;
grant select on public.sub_hotline to service_role;

create policy hotline_read on public.sub_hotline for select to authenticated
using ((select private.is_admin()) or exists (
  select from public."Profiles" p where p.id = tutor_id
    and p.user_id = (select auth.uid()) and p.role = 'Tutor'
));

create policy hotline_add on public.sub_hotline for insert to authenticated
with check ((select private.is_admin()) and exists (
  select from public."Profiles" p where p.id = tutor_id and p.role = 'Tutor'
));

create policy hotline_leave on public.sub_hotline for delete to authenticated
using ((select private.is_admin()) or exists (
  select from public."Profiles" p where p.id = tutor_id
    and p.user_id = (select auth.uid()) and p.role = 'Tutor'
));

-- Server-side recipient lookup for substitute requests. Slots are [start, end).
create function public.free_hotline_tutors(slot_start timestamptz, slot_end timestamptz)
returns table (tutor_id uuid, email text)
language sql stable security invoker set search_path = ''
as $$
  select p.id, p.email
  from public.sub_hotline h join public."Profiles" p on p.id = h.tutor_id
  where slot_start < slot_end and p.role = 'Tutor' and p.status = 'Active'
    and not exists (
      select from public."Sessions" s
      where s.tutor_id = p.id
        and s.status not in ('Cancelled', 'Rescheduled', 'Expired')
        and s.date < slot_end
        and s.date + coalesce(nullif(s.duration, 0), 1) * interval '1 hour' > slot_start
    );
$$;

revoke all on function public.free_hotline_tutors(timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function public.free_hotline_tutors(timestamptz, timestamptz) to service_role;

commit;
