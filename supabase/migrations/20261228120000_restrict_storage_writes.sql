-- Storage policies from 20260829225535_remote_schema.sql that let too many people in:
--   enrollment-chat-files      anyone, signed in or not, could upload any file
--   worksheets/private         any signed-in user could add, overwrite, or delete files
--   connect-me-data-analytics  any signed-in user could read every file
-- Reading worksheets and opening chat attachments work as before.

do $$
begin
  -- scripts/db-access-tests.sh runs on a Postgres image without the storage schema.
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'storage schema not present; skipping';
    return;
  end if;

  -- Chat attachments: into <room>/<own profile>/, for rooms the caller can post in. Mirrors
  -- messages_insert_participant. The first name really has two spaces.
  drop policy if exists "Authenticated Upload  r2ougb_0" on storage.objects;
  drop policy if exists "Authenticated Upload r2ougb_0" on storage.objects;
  drop policy if exists "Give anon users access to JPG images in folder r2ougb_0" on storage.objects;
  drop policy if exists "Chat files: participants upload" on storage.objects;
  create policy "Chat files: participants upload"
    on storage.objects for insert to authenticated
    with check (
      bucket_id = 'enrollment-chat-files'
      and (storage.foldername(name))[2] = any ((select private.profile_ids())::text[])
      and (
        (select private.is_admin())
        or (
          (storage.foldername(name))[1] = any ((select private.chat_room_ids())::text[])
          and (storage.foldername(name))[1] <> all ((select private.announcement_room_ids())::text[])
        )
      )
    );

  -- Same limits as ChatFileMaxBytes and ChatAllowedFileMimeTypes in constants/chat.ts.
  update storage.buckets
  set file_size_limit = 10485760,
      allowed_mime_types = array[
        'image/jpeg',
        'image/png',
        'image/gif',
        'image/webp',
        'image/heic',
        'application/pdf',
        'text/plain',
        'text/csv',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-powerpoint',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      ]
  where id = 'enrollment-chat-files';

  -- Worksheets: only admins change the library. Policies _0 and "authenticated can list
  -- worksheets" keep it readable.
  drop policy if exists "Give users authenticated access to folder 4mtz9_1" on storage.objects;
  drop policy if exists "Give users authenticated access to folder 4mtz9_2" on storage.objects;
  drop policy if exists "Give users authenticated access to folder 4mtz9_3" on storage.objects;
  drop policy if exists "Worksheets: admins write" on storage.objects;
  create policy "Worksheets: admins write"
    on storage.objects for all to authenticated
    using (bucket_id = 'worksheets' and (select private.is_admin()))
    with check (bucket_id = 'worksheets' and (select private.is_admin()));

  -- Analytics: only the admin dashboard reads these.
  drop policy if exists "Give users authenticated access to folder 13291w5_0" on storage.objects;
  drop policy if exists "Analytics files: admins read" on storage.objects;
  create policy "Analytics files: admins read"
    on storage.objects for select to authenticated
    using (bucket_id = 'connect-me-data-analytics' and (select private.is_admin()));
end
$$;
