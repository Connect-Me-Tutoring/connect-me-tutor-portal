-- Daily cap for self-service email changes.
--
-- requestEmailChange sends its own emails (generateLink + our mailer), so
-- Auth's project-wide email rate limit no longer applies. The 60s slot alone
-- would let one signed-in account send ~1,400 emails a day from our domain to
-- addresses it picks. This adds a per-user cap over 24 hours, enforced in the
-- same claim that does the 60s limit.
--
-- claim_email_change_slot now returns 'ok', 'too_soon' (60s limit) or
-- 'daily_limit', so the app can say which. Changing the return type needs a
-- drop; the function is only used by requestEmailChange in this release.

create table if not exists private.email_change_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists email_change_requests_user_created_idx
  on private.email_change_requests (user_id, created_at desc);

alter table private.email_change_requests enable row level security;
revoke all on table private.email_change_requests from public, anon, authenticated;

drop function if exists public.claim_email_change_slot(uuid, integer);

create function public.claim_email_change_slot(
  p_user_id uuid,
  p_min_interval_seconds integer default 60,
  p_max_per_day integer default 5
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $function$
begin
  if (
    select count(*)
      from private.email_change_requests
     where user_id = p_user_id
       and created_at > now() - interval '24 hours'
  ) >= p_max_per_day then
    return 'daily_limit';
  end if;

  -- One UPDATE claims the 60s slot. Its row lock also serializes concurrent
  -- claims for the same user, so the count above can't be raced past the cap:
  -- a second request waits here, then finds the slot taken.
  update auth.users
     set email_change_sent_at = now()
   where id = p_user_id
     and (
       email_change_sent_at is null
       or email_change_sent_at < now() - make_interval(secs => p_min_interval_seconds)
     );
  if not found then
    return 'too_soon';
  end if;

  insert into private.email_change_requests (user_id) values (p_user_id);
  return 'ok';
end;
$function$;

revoke execute on function public.claim_email_change_slot(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_email_change_slot(uuid, integer, integer) to service_role;

-- Releasing (nothing was sent) also takes back the request from the daily count.
create or replace function public.release_email_change_slot(p_user_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $function$
begin
  delete from private.email_change_requests
   where id = (
     select id
       from private.email_change_requests
      where user_id = p_user_id
      order by created_at desc, id desc
      limit 1
   );

  update auth.users
     set email_change_sent_at = null
   where id = p_user_id;
  return found;
end;
$function$;

revoke execute on function public.release_email_change_slot(uuid) from public, anon, authenticated;
grant execute on function public.release_email_change_slot(uuid) to service_role;
