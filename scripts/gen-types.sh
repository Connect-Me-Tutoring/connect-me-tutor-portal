#!/usr/bin/env bash
set -euo pipefail

# Generates types from the prod Supabase project. Uses the ref in
# supabase-projects.sh unless SUPABASE_PROJECT_ID overrides it. Deliberately
# ignores `supabase link`, so a checkout linked to another project can't
# silently generate from the wrong database.
source "$(dirname "${BASH_SOURCE[0]}")/gen-types-lib.sh"

write_types --project-id "${SUPABASE_PROJECT_ID:-$PROD_PROJECT_REF}"
