#!/usr/bin/env bash
set -euo pipefail

# Generates types from the dev Supabase project: SUPABASE_DEV_PROJECT_ID from the
# environment or .env.local, else the ref in supabase-projects.sh. Deliberately
# ignores `supabase link`: a local checkout is usually linked to prod, which would
# silently check the wrong database.
source "$(dirname "${BASH_SOURCE[0]}")/gen-types-lib.sh"

# Read only this key: the file's `KEY = value` lines aren't valid shell, so it can't be sourced.
if [ -z "${SUPABASE_DEV_PROJECT_ID:-}" ] && [ -f .env.local ]; then
  SUPABASE_DEV_PROJECT_ID="$(sed -nE "s/^[[:space:]]*SUPABASE_DEV_PROJECT_ID[[:space:]]*=[[:space:]]*[\"']?([^\"'[:space:]]*).*/\1/p" .env.local | tail -n 1)"
fi
SUPABASE_DEV_PROJECT_ID="${SUPABASE_DEV_PROJECT_ID:-$DEV_PROJECT_REF}"

if [ -z "$SUPABASE_DEV_PROJECT_ID" ]; then
  echo "No dev project ref: set DEV_PROJECT_REF in scripts/supabase-projects.sh, or SUPABASE_DEV_PROJECT_ID." >&2
  exit 1
fi

write_types --project-id "$SUPABASE_DEV_PROJECT_ID"
