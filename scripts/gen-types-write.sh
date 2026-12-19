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
  src="$1"
  # npm runs scripts from the package root; resolve a relative path against the
  # directory the command was typed in (npm sets INIT_CWD to it).
  if [[ "$src" != /* && -n "${INIT_CWD:-}" ]]; then
    src="$INIT_CWD/$src"
  fi
  format_types "$src"
else
  if [ -t 0 ]; then
    echo "Usage: npm run gen:types:write -- path/to/raw-types.ts (or pipe the types on stdin)" >&2
    exit 1
  fi
  trap 'rm -f "$tmp_file"' EXIT
  cat > "$tmp_file"
  format_types "$tmp_file"
fi
