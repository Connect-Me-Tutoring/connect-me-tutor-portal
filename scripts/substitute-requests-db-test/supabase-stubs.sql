-- Minimal stand-ins for the Supabase-managed schemas (auth, storage) so the
-- migration chain applies to a plain pgvector Postgres. Test use only.
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create role supabase_admin; create role authenticator noinherit; create role dashboard_user; create role pgsodium_keyiduser;
create schema auth; create schema extensions; create schema storage; create schema graphql_public;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb, created_at timestamptz default now(), updated_at timestamptz, email_confirmed_at timestamptz, last_sign_in_at timestamptz, phone text, encrypted_password text, email_change text, email_change_sent_at timestamptz, email_change_token_new text, email_change_token_current text, email_change_confirm_status smallint);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claims', true)::jsonb->>'sub','')::uuid $$;
create function auth.role() returns text language sql stable as $$ select current_setting('request.jwt.claims', true)::jsonb->>'role' $$;
create function auth.jwt() returns jsonb language sql stable as $$ select current_setting('request.jwt.claims', true)::jsonb $$;
grant usage on schema auth to anon, authenticated, service_role;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[], created_at timestamptz, updated_at timestamptz, owner uuid);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb, created_at timestamptz);
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name,'/') $$;
create function storage.extension(name text) returns text language sql immutable as $$ select split_part(name,'.',-1) $$;
