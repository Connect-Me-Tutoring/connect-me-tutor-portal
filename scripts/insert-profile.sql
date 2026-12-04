-- Insert a Profiles row for an existing auth user.
--
-- Triggers on Profiles create the linked rows automatically:
--   BEFORE INSERT  "Automatically_set_default_settings_for_new_profiles" -> user_notification_settings (fills settings_id)
--   AFTER  INSERT  "insert_user_settings_from_profiles"                  -> user_settings
--
-- Run locally:
--   psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -f scripts/insert-profile.sql
--
-- Edit v_user_id and the name/role/status values below before running.

do $$
declare
  v_user_id    uuid := '32354bde-7127-4d9f-9810-4b2988fd2283';
  v_email      text;
  v_profile_id uuid;
begin
  select email into v_email from auth.users where id = v_user_id;
  if not found then
    raise exception 'auth.users row % does not exist; create the auth user first', v_user_id;
  end if;

  if exists (select 1 from public."Profiles" where user_id = v_user_id) then
    raise notice 'Profile already exists for user %, skipping', v_user_id;
    return;
  end if;

  insert into public."Profiles" (
    user_id, first_name, last_name, email, role, status, timezone, start_date
  ) values (
    v_user_id, 'Test', 'User', v_email, 'Admin', 'Active', 'America/New_York', current_date
  )
  returning id into v_profile_id;

  raise notice 'Created profile % for user %', v_profile_id, v_user_id;
end $$;
