#!/usr/bin/env bash
set -euo pipefail

# Writes types/database.types.ts from raw Supabase-generated types that came from
# somewhere other than the local CLI, such as the Supabase MCP connector's
# generate_typescript_types tool, applying the same formatting and PostgREST pin
# as gen:types. Needs no Supabase CLI or token.
#
#   npm run gen:types:write -- path/to/raw-types.ts
#   npm run gen:types:write < path/to/raw-types.ts
source "$(dirname "${BASH_SOURCE[0]}")/gen-types-lib.sh"

if [ $# -gt 0 ]; then
  format_types "$1"
else
  trap 'rm -f "$tmp_file"' EXIT
  cat > "$tmp_file"
  format_types "$tmp_file"
fi
