-- #968: ban terminated users instead of deleting them.
--
-- Deactivating (#807) keeps everything but leaves the login working, and
-- Delete Tutor (#889) is only for untouched onboarding accounts. For someone
-- who was terminated, admins need to cut off sign-in without deleting their
-- sessions, hours or history. Banning a profile's login:
--   * marks the profile Inactive, so the 20260926000000 triggers pause their
--     enrollments, take them out of the pairing queue and hand pending matches
--     to someone else, exactly like Deactivate;
--   * sets auth.users.banned_until, so Supabase Auth refuses password, emailed
--     code and refresh-token sign-ins for the login;
--   * deletes the login's auth sessions (their refresh tokens cascade), so an
--     open tab is signed out on its next request instead of when the access
--     token expires;
--   * records who banned them and why in public.login_bans.
-- Reactivating any profile on the login (the existing admin Reactivate button)
-- lifts the ban, so an Active profile can always sign in.

-- ===========================================================================
-- 1. History
-- ===========================================================================
-- One row per ban. lifted_at stays NULL while the ban is in force, and the
-- partial unique index allows only one such row per login.
-- No foreign keys on purpose: this record must outlive the login or profile.
create table if not exists public.login_bans (
  id          bigint generated always as identity primary key,
  user_id     uuid        not null,
  profile_id  uuid        not null,
  reason      text        not null check (char_length(btrim(reason)) between 10 and 1000),
  banned_by   uuid        not null,
  banned_at   timestamptz not null default now(),
  lifted_by   uuid,
  lifted_at   timestamptz
);

create unique index if not exists login_bans_one_active_per_user
  on public.login_bans (user_id)
  where lifted_at is null;
create index if not exists login_bans_profile_id_idx
  on public.login_bans (profile_id);

-- Admin read-only. Only the security-definer functions below write here.
alter table public.login_bans enable row level security;
revoke all on public.login_bans from anon, authenticated;
grant select on public.login_bans to authenticated;
grant all on public.login_bans to service_role;

drop policy if exists "login_bans_admin_read" on public.login_bans;
create policy "login_bans_admin_read"
  on public.login_bans for select to authenticated
  using ((select private.is_admin()));

-- ===========================================================================
-- 2. ban_profile_login: what the admin Ban button calls
-- ===========================================================================
-- Called with the admin's own (cookie-bound) session, like setProfileStatus:
-- guard_profile_columns only lets an admin change status, and auth.uid() is
-- what records who did it. Every refusal is raised as P0001 with a message
-- the app shows to the admin as-is.
--
-- A login can hold several profiles (siblings on a parent's email). Banning
-- the login locks all of them out, so it is refused while any other profile
-- on it is still Active, and always refused for a login with an Admin profile.
create or replace function public.ban_profile_login(p_profile_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  reason text := btrim(coalesce(p_reason, ''));
  p      public."Profiles"%rowtype;
  others text;
begin
  if caller is null or not private.is_admin() then
    raise exception 'Only admins can ban a login.' using errcode = '42501';
  end if;
  if char_length(reason) < 10 or char_length(reason) > 1000 then
    raise exception 'Give a reason between 10 and 1000 characters.' using errcode = 'P0001';
  end if;

  select * into p from public."Profiles" where id = p_profile_id for update;
  if not found or p.role is null or p.role not in ('Tutor', 'Student') then
    raise exception 'Select a tutor or student profile.' using errcode = 'P0001';
  end if;
  if p.user_id is null then
    raise exception 'This profile has no login to ban. Deactivate it instead.'
      using errcode = 'P0001';
  end if;

  -- Lock every profile on the login so a reactivation can't slip in between
  -- the checks below and the ban.
  perform 1 from public."Profiles" where user_id = p.user_id for update;

  if exists (
    select 1 from public."Profiles" where user_id = p.user_id and role = 'Admin'
  ) then
    raise exception 'This login has an admin profile and can''t be banned from here.'
      using errcode = 'P0001';
  end if;

  select string_agg(
           btrim(coalesce(o.first_name, '') || ' ' || coalesce(o.last_name, ''))
             || ' (' || o.role || ')',
           ', ' order by o.created_at
         )
    into others
    from public."Profiles" o
   where o.user_id = p.user_id
     and o.id <> p.id
     and o.status = 'Active';
  if others is not null then
    raise exception 'This login is shared with active profiles: %. Deactivate them first, or deactivate this profile instead of banning it.',
      others
      using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.login_bans where user_id = p.user_id and lifted_at is null
  ) then
    raise exception 'This login is already banned.' using errcode = 'P0001';
  end if;

  if p.status is distinct from 'Inactive' then
    update public."Profiles" set status = 'Inactive' where id = p.id;
  end if;

  insert into public.login_bans (user_id, profile_id, reason, banned_by)
  values (p.user_id, p.id, reason, caller);

  -- 100 years, the same thing Auth's own ban_duration = '876000h' stores.
  -- Not 'infinity': Auth reads this column into a Go time and can't parse it.
  update auth.users
     set banned_until = now() + interval '100 years'
   where id = p.user_id;
  if not found then
    raise exception 'The login for this profile no longer exists.' using errcode = 'P0001';
  end if;

  delete from auth.sessions where user_id = p.user_id;
end;
$$;

revoke all on function public.ban_profile_login(uuid, text) from public, anon;
grant execute on function public.ban_profile_login(uuid, text) to authenticated;

-- ===========================================================================
-- 3. Reactivating lifts the ban
-- ===========================================================================
-- Only admins can set a profile Active (guard_profile_columns), so this runs
-- for the admin Reactivate button. It lifts only bans recorded in login_bans;
-- a ban set some other way (the Supabase dashboard) is left alone.
create or replace function private.lift_login_ban_on_reactivation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'Active'
     and old.status is distinct from 'Active'
     and new.user_id is not null
  then
    update public.login_bans
       set lifted_at = now(),
           lifted_by = (select auth.uid())
     where user_id = new.user_id
       and lifted_at is null;
    if found then
      update auth.users set banned_until = null where id = new.user_id;
    end if;
  end if;
  return null;
end;
$$;

revoke all on function private.lift_login_ban_on_reactivation() from public, anon, authenticated;

drop trigger if exists lift_login_ban_on_reactivation on public."Profiles";
create trigger lift_login_ban_on_reactivation
  after update of status on public."Profiles"
  for each row execute function private.lift_login_ban_on_reactivation();

-- ===========================================================================
-- 4. No new active profiles on a banned login
-- ===========================================================================
-- Add user attaches a new profile to an existing login with the same email.
-- On a banned login that profile couldn't sign in, and adding it must not
-- quietly undo the ban either. The admin reactivates the banned profile first.
create or replace function private.block_profiles_on_banned_login()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.user_id is not null
     and new.status is distinct from 'Inactive'
     and exists (
       select 1 from public.login_bans
        where user_id = new.user_id and lifted_at is null
     )
  then
    raise exception 'This email belongs to a banned login. Reactivate their existing profile to lift the ban before adding another.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function private.block_profiles_on_banned_login() from public, anon, authenticated;

drop trigger if exists block_profiles_on_banned_login on public."Profiles";
create trigger block_profiles_on_banned_login
  before insert on public."Profiles"
  for each row execute function private.block_profiles_on_banned_login();
