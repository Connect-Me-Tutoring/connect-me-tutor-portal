#!/usr/bin/env bash
# DB tests for the substitute request migrations (20261120000000-000400).
#
# Starts a throwaway pgvector Postgres on port 55439, applies every migration
# (pg_cron line stripped; Supabase schemas stubbed), then runs test.sql and
# the two concurrency scenarios. The container is removed afterwards.
#
#   ./scripts/substitute-requests-db-test/run.sh
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$DIR/../.." && pwd)"
PORT=55439
NAME=subq-db-test
export PGPASSWORD=postgres
P="psql -h localhost -p $PORT -U postgres -q -v ON_ERROR_STOP=1"

docker run -d --rm --name "$NAME" -e POSTGRES_PASSWORD=postgres -p "$PORT:5432" pgvector/pgvector:pg17 >/dev/null
trap 'docker stop "$NAME" >/dev/null' EXIT
until pg_isready -h localhost -p "$PORT" -q; do sleep 1; done
sleep 1

$P -d postgres -c "create database t" >/dev/null
for r in anon authenticated service_role supabase_admin authenticator dashboard_user pgsodium_keyiduser supabase_auth_admin; do
  $P -d postgres -c "create role $r nologin" >/dev/null
done
$P -d postgres -c "alter role service_role bypassrls" >/dev/null
grep -v '^create role' "$DIR/supabase-stubs.sql" | $P -d t >/dev/null

for f in "$REPO"/supabase/migrations/*.sql; do
  sed 's/^create extension if not exists "pg_cron".*$//' "$f" | $P -d t >/dev/null 2>"$DIR/.err" \
    || { echo "migration failed: $(basename "$f")"; cat "$DIR/.err"; exit 1; }
done
rm -f "$DIR/.err"
echo "migrations applied"

$P -d t -f "$DIR/test.sql" 2>&1 | grep -E "NOTICE:  ok|ERROR|FAIL" | sed 's/^psql:[^ ]* //; s/NOTICE:  //'

# Concurrency: tutor C, two sessions in the same month, submitted at once.
Q="psql -h localhost -p $PORT -U postgres -d t -qAt"
AS="set role authenticated; select set_config('request.jwt.claims','{\"sub\":\"00000000-0000-0000-0000-0000000000c1\",\"role\":\"authenticated\"}',false) \\g /dev/null"
( printf '%s\nbegin;\nselect public.create_substitute_request(%s);\nselect pg_sleep(2) \\g /dev/null\ncommit;\n' "$AS" "'10000000-0000-0000-0000-000000000008'" | $Q >/dev/null ) &
sleep 1
r=$(printf '%s\nselect public.create_substitute_request(%s);\n' "$AS" "'10000000-0000-0000-0000-000000000009'" | $Q); wait
[[ "$r" == *monthly_limit* ]] && echo "ok  concurrent requests, same month: second gets monthly_limit" || { echo "FAIL concurrency (month): $r"; exit 1; }

$Q -c "delete from public.substitute_requests where requested_by='00000000-0000-0000-0000-0000000000c2'"
( printf '%s\nbegin;\nselect public.create_substitute_request(%s);\nselect pg_sleep(2) \\g /dev/null\ncommit;\n' "$AS" "'10000000-0000-0000-0000-000000000008'" | $Q >/dev/null ) &
sleep 1
r=$(printf '%s\nselect public.create_substitute_request(%s, null, true);\n' "$AS" "'10000000-0000-0000-0000-000000000008'" | $Q); wait
[[ "$r" == *already_requested* ]] && echo "ok  concurrent requests, same session: second gets already_requested" || { echo "FAIL concurrency (session): $r"; exit 1; }
