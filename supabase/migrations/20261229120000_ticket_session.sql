-- Technical questions/concerns on a Session Exit Form open a support ticket
-- (lib/tickets/server.ts). The unique index allows one per session, so retrying a submit, or
-- undoing and resubmitting the form, never opens a second one.
alter table public.tickets
  add column if not exists session_id uuid references public."Sessions" (id) on delete set null;

create unique index if not exists tickets_session_id_key on public.tickets (session_id);

-- Only the server sets session_id, after checking access to the session. Otherwise any user
-- could claim another session's one ticket.
drop policy if exists "tickets_insert_own" on public.tickets;
create policy "tickets_insert_own"
  on public.tickets for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (profile_id is null or profile_id = any ((select private.profile_ids())::uuid[]))
    and status = 'open'
    and source = 'user'
    and session_id is null
  );
