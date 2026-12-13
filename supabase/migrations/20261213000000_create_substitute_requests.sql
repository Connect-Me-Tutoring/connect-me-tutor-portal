-- Substitute request board
--
-- Split across five migrations:
--   20261213000000  this file: table, status enum, indexes, RLS
--   20261213000100  helpers: timezone, claim flag, shared rule check
--   20261213000200  tutor RPCs: create, withdraw
--   20261213000300  admin RPCs: admin_create, approve, reject, admin_cancel,
--                   plus expire_substitute_requests() for the cron
--   20261213000400  Sessions triggers: cancel a request when its session
--                   changes; let the claim RPC reassign tutor_id
--
-- This file: the indexes enforce "one active request per session" and "one
-- request per tutor per month". Requesters read their own rows and admins
-- read all; nobody writes the table directly. Every write goes through an RPC.
-- The substitute (claimed_by) can't read the row, because reason and
-- admin_note are for the requester and admins only. M3 gives the substitute
-- what they need through a definer RPC.
--
-- Lifecycle
--   pending_approval -> open | cancelled (rejected/session_changed) | withdrawn | expired
--   open             -> claimed (M3) | withdrawn | cancelled | expired
--   claimed          -> open (admin reopen, M5)
-- A claimed request is final: later changes to its session leave it claimed,
-- and it keeps the requester's month slot (they got their cover). Only an
-- admin can post a new request for a session that was already substituted.
--
-- Timing (T = session start): claimable until T-4h (claim_deadline). The
-- create RPC requires >= 24h notice unless an admin exempts it. A row still
-- marked pending/open after claim_deadline is treated as expired by every RPC,
-- and the create RPCs expire the tutor's stale rows before checking the month,
-- so the rules never depend on the cron. expire_substitute_requests() tidies
-- the rest.
--
-- Monthly limit: one request per tutor per calendar month of the *session*,
-- in the tutor's profile timezone. pending_approval/open/claimed rows hold the
-- month's slot; withdrawn/expired/cancelled rows release it. Rows an admin
-- exempted from the limit (rule_exemptions contains 'monthly_limit') don't
-- count. A partial unique index enforces this, so two concurrent
-- requests can't both take the slot.
--
-- Lock order: anything that touches both a session and its requests locks the
-- Sessions row first. Keep it that way in the claim RPC to avoid deadlocks.
--
-- Side effects (emails, QStash reminder resets) can't run inside a
-- transaction. Rows that need the requester emailed get
-- requester_notify_pending = true; the M4 cron sends and clears it.

begin;

create type public.substitute_request_status as enum (
  'pending_approval',
  'open',
  'claimed',
  'withdrawn',
  'expired',
  'cancelled'
);

create table public.substitute_requests (
  id                       uuid primary key default gen_random_uuid(),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),

  session_id               uuid not null references public."Sessions"(id) on delete cascade,
  -- The tutor the session belonged to when the request was made.
  requested_by             uuid not null references public."Profiles"(id),
  -- Who created the row: the tutor, or the admin who posted it for them.
  -- Profile references: requested_by/claimed_by keep the default NO ACTION,
  -- because a tutor with request history is deactivated, not deleted (see
  -- private.tutor_deletion_blocker). created_by, approved_by and closed_by
  -- are only an audit trail, so they go null if that profile is deleted.
  created_by               uuid references public."Profiles"(id) on delete set null,
  status                   public.substitute_request_status not null,
  -- Admins only; never shown on the board.
  reason                   text check (char_length(reason) <= 1000),

  -- Snapshots taken at creation. A session time change cancels the request,
  -- so these never drift from the session.
  session_start            timestamptz not null,
  claim_deadline           timestamptz not null,
  cap_month                date not null,

  -- Rules this request is exempt from. Set from the rules that failed when a
  -- tutor submits for approval (effective once approved) or an admin posts.
  rule_exemptions          text[] not null default '{}'
                           check (rule_exemptions <@ array['notice_24h', 'monthly_limit']),

  -- When the request last became claimable. Sub hotline tutors are emailed
  -- as soon as a request opens (eligible_notified_at records that it went).
  opened_at                timestamptz,
  approved_by              uuid references public."Profiles"(id) on delete set null,
  approved_at              timestamptz,
  claimed_by               uuid references public."Profiles"(id),
  claimed_at               timestamptz,
  closed_by                uuid references public."Profiles"(id) on delete set null,
  closed_at                timestamptz,
  close_reason             text check (close_reason in
                             ('withdrawn', 'rejected', 'admin_cancelled', 'session_changed', 'expired')),
  -- Shown to the requester (e.g. a rejection note).
  admin_note               text check (char_length(admin_note) <= 1000),

  -- Outbox flags for M4.
  requester_notify_pending boolean not null default false,
  eligible_notified_at     timestamptz,
  admin_alerted_at         timestamptz,

  constraint substitute_requests_deadline_before_start
    check (claim_deadline < session_start),
  constraint substitute_requests_claim_fields
    check ((status = 'claimed') = (claimed_by is not null)),
  constraint substitute_requests_no_self_claim
    check (claimed_by is distinct from requested_by),
  constraint substitute_requests_closed_fields
    check ((status in ('withdrawn', 'expired', 'cancelled')) = (close_reason is not null))
);

comment on table public.substitute_requests is
  'Substitute requests for a single session. Written only through the *_substitute_request RPCs.';

create unique index substitute_requests_one_active_per_session
  on public.substitute_requests (session_id)
  where status in ('pending_approval', 'open');

create unique index substitute_requests_one_per_month
  on public.substitute_requests (requested_by, cap_month)
  where status in ('pending_approval', 'open', 'claimed')
    and not ('monthly_limit' = any (rule_exemptions));

create index substitute_requests_board
  on public.substitute_requests (claim_deadline)
  where status = 'open';

create index substitute_requests_requested_by on public.substitute_requests (requested_by);
create index substitute_requests_claimed_by   on public.substitute_requests (claimed_by) where claimed_by is not null;
create index substitute_requests_notify
  on public.substitute_requests (id) where requester_notify_pending;

create or replace function private.touch_substitute_request()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

create trigger touch_substitute_request
  before update on public.substitute_requests
  for each row execute function private.touch_substitute_request();

-- RLS
alter table public.substitute_requests enable row level security;

revoke all on public.substitute_requests from public, anon, authenticated;
grant select on public.substitute_requests to authenticated;
grant all on public.substitute_requests to service_role;

-- The board and the substitute's view (M3) are served by definer RPCs that
-- return card fields only, so no other tutor reads reason/admin_note.
create policy "substitute_requests_select_own"
  on public.substitute_requests for select to authenticated
  using (
    (select private.is_admin())
    or requested_by = any ((select private.profile_ids())::uuid[])
  );

commit;
