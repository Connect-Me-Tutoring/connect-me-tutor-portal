-- Zoom session transcripts (issue #1016). The files are conversations with minors, so only
-- the service role touches the table and bucket: there are no policies, and admins read
-- them through server actions that check the role first.

create table if not exists public.session_transcripts (
  id uuid primary key default gen_random_uuid(),
  zoom_file_id text not null unique,
  zoom_meeting_uuid text not null,
  zoom_meeting_number text not null,
  recording_start timestamptz,
  recording_end timestamptz,
  session_id uuid references public."Sessions" (id) on delete set null,
  -- Sessions an admin has to choose between while match_status is 'needs_review'.
  candidate_session_ids uuid[] not null default '{}',
  match_status text not null check (match_status in ('matched', 'needs_review', 'unmatched')),
  processing_status text not null default 'pending'
    check (processing_status in ('pending', 'processing', 'completed', 'failed', 'deleted')),
  storage_path text,
  attempts integer not null default 0,
  -- When a pending or failed download is next due, or a 'processing' claim runs out.
  next_attempt_at timestamptz not null default now(),
  last_error text,
  -- Zoom's one-day credentials for the file, cleared once it's stored or they expire.
  download_url text,
  download_token text,
  delete_requested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists session_transcripts_session_id_idx
  on public.session_transcripts (session_id);

alter table public.session_transcripts enable row level security;
revoke all on public.session_transcripts from public, anon, authenticated;
grant all on public.session_transcripts to service_role;

-- Deleting a session, by any path, queues its transcripts for removal. The cron deletes the
-- file through the Storage API, which SQL can't do. A row awaiting review stays while any
-- of its candidate sessions remain.
create or replace function private.release_session_transcripts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.session_transcripts
  set candidate_session_ids = array_remove(candidate_session_ids, old.id),
      delete_requested_at = case
        when session_id = old.id
          or (session_id is null
              and cardinality(array_remove(candidate_session_ids, old.id)) = 0)
          then coalesce(delete_requested_at, now())
        else delete_requested_at
      end,
      updated_at = now()
  where session_id = old.id or old.id = any (candidate_session_ids);
  return old;
end;
$$;

revoke all on function private.release_session_transcripts() from public, anon, authenticated;

drop trigger if exists sessions_release_transcripts on public."Sessions";
create trigger sessions_release_transcripts
  before delete on public."Sessions"
  for each row execute function private.release_session_transcripts();

-- The private bucket. Skipped where the storage schema doesn't exist (database tests).
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage schema not present; skipping the session-transcripts bucket';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('session-transcripts', 'session-transcripts', false, 5242880, array['text/vtt'])
  on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
end;
$$;
