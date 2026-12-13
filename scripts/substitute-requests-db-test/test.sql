-- Behaviour tests for the substitute request migrations (20261213000000-000500)
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = notice;

create schema t;
grant usage on schema t to authenticated, anon, service_role;

create function t.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', label; end if;
  raise notice 'ok  %', label;
end $$;
grant execute on function t.ok(boolean, text) to authenticated, anon, service_role;

-- act as a user: role + JWT claims, transaction-local
create function t.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
$$;

grant execute on function t.as_user(uuid) to authenticated, anon, service_role;

-- Expect SQLSTATE from a statement
create function t.expect_err(stmt text, code text, label text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'FAIL: % (no error raised)', label;
exception when others then
  if sqlstate = code then raise notice 'ok  %', label;
  else raise exception 'FAIL: % (got % %)', label, sqlstate, sqlerrm; end if;
end $$;
grant execute on function t.expect_err(text, text, text) to authenticated, anon, service_role;


-- Stand-in for the M3 claim RPC: security definer (bypasses Sessions RLS like
-- the real one), sets the flag, changes tutor_id, clears the flag.
create function t.fake_claim(sid uuid, new_tutor uuid) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  perform set_config('connectme.substitute_claim', 'on', true);
  update public."Sessions" set tutor_id = new_tutor where id = sid;
  get diagnostics n = row_count;
  perform set_config('connectme.substitute_claim', 'off', true);
  return n;
end $$;
create function t.fake_claim_student(sid uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform set_config('connectme.substitute_claim', 'on', true);
  update public."Sessions" set student_id = null where id = sid;
end $$;
create function t.flag_after_claim(out private_flag boolean) language sql as $$ select coalesce(current_setting('connectme.substitute_claim', true), '') = 'on' $$;
grant execute on all functions in schema t to authenticated;

-- ---------------------------------------------------------------------------
-- Fixtures (as postgres: no JWT claims = service call)
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@x'),
  ('00000000-0000-0000-0000-0000000000b1', 'b@x'),
  ('00000000-0000-0000-0000-0000000000c1', 'c@x'),
  ('00000000-0000-0000-0000-0000000000d1', 'adm@x'),
  ('00000000-0000-0000-0000-0000000000e1', 's@x');

insert into public."Profiles" (id, user_id, first_name, last_name, role, status, timezone) values
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a1', 'Ann',  'A', 'Tutor',   'Active', 'America/Los_Angeles'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1', 'Ben',  'B', 'Tutor',   'Active', 'EST'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c1', 'Cal',  'C', 'Tutor',   'Active', null),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d1', 'Ada',  'D', 'Admin',   'Active', 'America/New_York'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e1', 'Stu',  'S', 'Student', 'Active', null);

insert into public.user_settings (user_id, last_active_profile_id)
select user_id, id from public."Profiles"
where id::text like '00000000-0000-0000-0000-0000000000_2'
on conflict (user_id) do update set last_active_profile_id = excluded.last_active_profile_id;

-- M = first day of the month two months out (UTC), so the monthly tests don't
-- depend on today's date.
create table t.m as select (date_trunc('month', now() + interval '2 months'))::timestamptz as m;

insert into public."Sessions" (id, tutor_id, student_id, status, date, duration)
select v.id::uuid, v.tutor::uuid, '00000000-0000-0000-0000-0000000000e2', v.status::session_status, v.d, 1
from t.m, lateral (values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 'Active',    m + interval '10 days 20 hours'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a2', 'Active',    m + interval '12 days 20 hours'),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a2', 'Active',    m + interval '1 month 5 days 20 hours'),
  ('10000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000000a2', 'Active',    now() + interval '10 hours'),
  ('10000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-0000000000a2', 'Active',    now() + interval '3 hours'),
  ('10000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-0000000000a2', 'Cancelled', m + interval '14 days 20 hours'),
  ('10000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-0000000000b2', 'Active',    m + interval '10 days 20 hours'),
  -- B: same month as s7, for the stale-row test
  ('10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000000b2', 'Active',    m + interval '20 days 20 hours'),
  -- C: concurrency, same month
  ('10000000-0000-0000-0000-000000000008', '00000000-0000-0000-0000-0000000000c2', 'Active',    m + interval '3 days 20 hours'),
  ('10000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-0000000000c2', 'Active',    m + interval '4 days 20 hours'),
  -- A: 05:00 UTC on the 1st is still the previous month in Los Angeles
  ('10000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-0000000000a2', 'Active',    m + interval '3 months 5 hours')
) v(id, tutor, status, d);

grant select on t.m to authenticated;

-- ---------------------------------------------------------------------------
-- Auth
-- ---------------------------------------------------------------------------
set role anon;
select t.expect_err($$select public.create_substitute_request('10000000-0000-0000-0000-000000000001')$$, '42501', 'anon cannot call create');
reset role;

set role authenticated;
select t.expect_err($$select public.create_substitute_request('10000000-0000-0000-0000-000000000001')$$, '42501', 'no JWT -> not signed in');

select t.as_user('00000000-0000-0000-0000-0000000000b1');
select t.expect_err($$select public.create_substitute_request('10000000-0000-0000-0000-000000000001')$$, '42501', 'B cannot request A''s session');
select t.expect_err($$select public.create_substitute_request('99999999-0000-0000-0000-000000000000')$$, '42501', 'unknown session looks like not yours');

-- ---------------------------------------------------------------------------
-- Create rules (as A)
-- ---------------------------------------------------------------------------
select t.as_user('00000000-0000-0000-0000-0000000000a1');

select t.ok((public.create_substitute_request('10000000-0000-0000-0000-000000000001', '  dentist  ')->>'status') = 'open', 'A: s1 opens');
select t.ok((public.create_substitute_request('10000000-0000-0000-0000-000000000001')->>'error') = 'already_requested', 'A: s1 twice -> already_requested');

select t.ok(public.create_substitute_request('10000000-0000-0000-0000-000000000002')
            = '{"ok": false, "error": "rules_failed", "failed_rules": ["monthly_limit"]}'::jsonb, 'A: s2 same month -> monthly_limit');
select t.ok((select count(*) from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000002') = 0, 'A: failed request saves nothing');

select t.ok((public.create_substitute_request('10000000-0000-0000-0000-000000000002', null, true)->>'status') = 'pending_approval', 'A: s2 submitted for approval');
select t.ok((select rule_exemptions from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000002') = '{monthly_limit}', 'A: s2 pending exempt from monthly_limit');

select t.ok((public.create_substitute_request('10000000-0000-0000-0000-000000000003')->>'status') = 'open', 'A: s3 next month opens');
select t.ok(public.create_substitute_request('10000000-0000-0000-0000-000000000004')->'failed_rules' ? 'notice_24h', 'A: s4 <24h -> notice_24h');
select t.ok((public.create_substitute_request('10000000-0000-0000-0000-000000000005')->>'error') = 'too_late', 'A: s5 <4h -> too_late');
select t.ok((public.create_substitute_request('10000000-0000-0000-0000-000000000005', null, true)->>'error') = 'too_late', 'A: too_late is not overridable');
select t.ok((public.create_substitute_request('10000000-0000-0000-0000-000000000006')->>'error') = 'session_not_active', 'A: cancelled session -> session_not_active');

select t.ok((select reason from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000001') = 'dentist', 'A: reason trimmed');
select t.ok((select claim_deadline = session_start - interval '4 hours' from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000001'), 'A: deadline = start - 4h');

-- timezone: 05:00 UTC on the 1st = previous month in LA
select t.ok((public.create_substitute_request('10000000-0000-0000-0000-000000000010')->>'status') = 'open', 'A: s10 opens');
select t.ok((select cap_month = (m + interval '2 months')::date from public.substitute_requests, t.m where session_id = '10000000-0000-0000-0000-000000000010'),
            'A: cap_month uses tutor timezone (LA -> previous month)');

-- ---------------------------------------------------------------------------
-- RLS and direct writes
-- ---------------------------------------------------------------------------
select t.ok((select count(*) from public.substitute_requests) = 4, 'A sees own 4 requests');
select t.expect_err($$insert into public.substitute_requests (session_id, requested_by, status, session_start, claim_deadline, cap_month)
                      values ('10000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-0000000000a2', 'open', now() + interval '2 days', now() + interval '1 day', current_date)$$,
                    '42501', 'A cannot insert directly');
select t.expect_err($$update public.substitute_requests set status = 'claimed'$$, '42501', 'A cannot update directly');
select t.expect_err($$select public.expire_substitute_requests()$$, '42501', 'A cannot run expiry');

select t.as_user('00000000-0000-0000-0000-0000000000b1');
select t.ok((select count(*) from public.substitute_requests) = 0, 'B sees none of A''s requests');
select t.expect_err($$select public.withdraw_substitute_request((select id from public.substitute_requests limit 1))$$, '42501', 'B cannot withdraw (no row visible / not theirs)');
select t.expect_err($$select public.approve_substitute_request('00000000-0000-0000-0000-000000000000')$$, '42501', 'tutor cannot approve');
select t.expect_err($$select public.reject_substitute_request('00000000-0000-0000-0000-000000000000')$$, '42501', 'tutor cannot reject');
select t.expect_err($$select public.admin_create_substitute_request('10000000-0000-0000-0000-000000000007')$$, '42501', 'tutor cannot admin_create');

select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.ok((select count(*) from public.substitute_requests) = 4, 'admin sees all');

-- ---------------------------------------------------------------------------
-- Withdraw frees the month
-- ---------------------------------------------------------------------------
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.ok((public.withdraw_substitute_request((select id from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000001' and status = 'open'))->>'status') = 'withdrawn', 'A withdraws s1');
select t.ok((public.withdraw_substitute_request((select id from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000002'))->>'status') = 'withdrawn', 'A withdraws pending s2');
select t.ok((public.create_substitute_request('10000000-0000-0000-0000-000000000002')->>'status') = 'open', 'A: s2 opens now that the month is free');
select t.ok((public.withdraw_substitute_request((select id from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000001'))->>'error') = 'not_withdrawable', 'A: withdrawing twice -> not_withdrawable');

-- ---------------------------------------------------------------------------
-- Admin: approve / reject / create with override
-- ---------------------------------------------------------------------------
select t.ok((public.create_substitute_request('10000000-0000-0000-0000-000000000001', null, true)->>'status') = 'pending_approval', 'A: s1 pending (month taken by s2)');
select t.ok((public.create_substitute_request('10000000-0000-0000-0000-000000000004', null, true)->>'status') = 'pending_approval', 'A: s4 pending (<24h)');

select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.ok((public.approve_substitute_request((select id from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000001' and status = 'pending_approval'))->>'status') = 'open', 'admin approves s1');
select t.ok((select opened_at is not null and approved_by = '00000000-0000-0000-0000-0000000000d2' from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000001' and status = 'open'), 'approval records admin + opened_at');
select t.ok((public.reject_substitute_request((select id from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000004'), ' too short notice ')->>'status') = 'cancelled', 'admin rejects s4');
select t.ok((select close_reason = 'rejected' and admin_note = 'too short notice' and requester_notify_pending from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000004'), 'rejection: reason, note, notify flag');
select t.ok((public.approve_substitute_request((select id from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000004'))->>'error') = 'not_pending', 'cannot approve a rejected request');

select t.ok(public.admin_create_substitute_request('10000000-0000-0000-0000-000000000004')->'exempted_rules' = '["notice_24h"]', 'admin posts s4, exempting notice_24h');
select t.ok((select status = 'open' and created_by = '00000000-0000-0000-0000-0000000000d2' and requested_by = '00000000-0000-0000-0000-0000000000a2'
             from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000004' and status = 'open'), 'admin post: open, on A''s behalf');
select t.ok((public.admin_create_substitute_request('10000000-0000-0000-0000-000000000005')->>'error') = 'too_late', 'admin cannot override too_late');

-- ---------------------------------------------------------------------------
-- Session changes cancel the request
-- ---------------------------------------------------------------------------
select t.as_user('00000000-0000-0000-0000-0000000000a1');
update public."Sessions" set date = date + interval '1 day' where id = '10000000-0000-0000-0000-000000000003';
select t.ok((select status = 'cancelled' and close_reason = 'session_changed' and requester_notify_pending
             from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000003'), 'reschedule cancels s3 request + notify flag');
update public."Sessions" set summary = 'notes' where id = '10000000-0000-0000-0000-000000000002';
select t.ok((select status = 'open' from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000002' and status = 'open'), 'unrelated edit leaves s2 open');

-- ---------------------------------------------------------------------------
-- guard_session_columns: tutor_id only changes inside a claim
-- ---------------------------------------------------------------------------
select t.expect_err($$update public."Sessions" set tutor_id = '00000000-0000-0000-0000-0000000000b2' where id = '10000000-0000-0000-0000-000000000002'$$, '42501', 'tutor cannot reassign tutor_id');

begin;
select t.ok((select t.fake_claim('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000b2')) = 1, 'claim flag: definer can change tutor_id');
select t.ok((select count(*) = 1 from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000002' and status = 'open'), 'claim flag: request not cancelled by trigger');
select t.ok(not (select private_flag from t.flag_after_claim()), 'claim flag is off again after the claim');
rollback;
select t.expect_err($$select t.fake_claim_student('10000000-0000-0000-0000-000000000001')$$, '42501', 'claim flag does not unlock student_id');
reset role;

-- ---------------------------------------------------------------------------
-- Expiry (service role)
-- ---------------------------------------------------------------------------
update public.substitute_requests set claim_deadline = now() - interval '1 minute' where session_id = '10000000-0000-0000-0000-000000000004' and status = 'open';
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.ok((public.withdraw_substitute_request((select id from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000004' and status = 'open'))->>'error') = 'expired', 'past deadline counts as expired before the cron runs');
reset role;
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
select t.ok(public.expire_substitute_requests() = 1, 'expiry closes 1 request');
reset role;
select t.ok((select status = 'expired' and requester_notify_pending from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000004' and close_reason = 'expired'), 's4 expired with notify flag');

-- ---------------------------------------------------------------------------
-- Stale rows don't hold the month slot while the cron is late
-- ---------------------------------------------------------------------------
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000b1');
select t.ok((public.create_substitute_request('10000000-0000-0000-0000-000000000007')->>'status') = 'open', 'B: s7 opens');
reset role;
-- Time passes: s7's deadline is gone, but no cron has run.
update public.substitute_requests set claim_deadline = now() - interval '1 minute' where session_id = '10000000-0000-0000-0000-000000000007';
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000b1');
select t.ok((public.create_substitute_request('10000000-0000-0000-0000-000000000011')->>'status') = 'open', 'B: s11 opens; stale s7 no longer holds the month');
select t.ok((select status = 'expired' and close_reason = 'expired' and requester_notify_pending
             from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000007'), 'B: stale s7 expired by the create, with notify flag');
reset role;

-- ---------------------------------------------------------------------------
-- After a claim: substitute can't read the row; only an admin can repost
-- ---------------------------------------------------------------------------
-- Stand-in for the M3 claim: A's open s2 request is claimed by B, and the
-- session moves to B.
update public.substitute_requests
set status = 'claimed', claimed_by = '00000000-0000-0000-0000-0000000000b2', claimed_at = now(), admin_note = 'private'
where session_id = '10000000-0000-0000-0000-000000000002' and status = 'open';
select t.fake_claim('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000b2');

set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000b1');
select t.ok((select count(*) from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000002') = 0,
            'substitute cannot read the claimed row (reason, admin_note)');
select t.ok((public.create_substitute_request('10000000-0000-0000-0000-000000000002', null, true)->>'error') = 'already_substituted',
            'substitute cannot request again: claim is final');

select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.ok((select count(*) from public.substitute_requests where session_id = '10000000-0000-0000-0000-000000000002' and status = 'claimed') = 1,
            'requester still reads their claimed row');

select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.ok((public.admin_create_substitute_request('10000000-0000-0000-0000-000000000002')->>'status') = 'open',
            'admin can post again for a substituted session');
select t.ok((select requested_by = '00000000-0000-0000-0000-0000000000b2' from public.substitute_requests
             where session_id = '10000000-0000-0000-0000-000000000002' and status = 'open'),
            'admin repost is on behalf of the current tutor (the substitute)');
reset role;

-- ---------------------------------------------------------------------------
-- Profile foreign keys
-- ---------------------------------------------------------------------------
select t.ok((select string_agg(a.attname || ':' || c.confdeltype::text, ',' order by a.attname)
             from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
             where c.conrelid = 'public.substitute_requests'::regclass and c.contype = 'f'
               and c.confrelid = 'public."Profiles"'::regclass)
            = 'approved_by:n,claimed_by:a,closed_by:n,created_by:n,requested_by:a',
            'audit FKs set null; requested_by/claimed_by keep NO ACTION');
