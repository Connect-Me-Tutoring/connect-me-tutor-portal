#!/usr/bin/env bash
# Shared by gen-types.sh (prod), gen-types-dev.sh (dev) and gen-types-write.sh
# (types generated elsewhere, e.g. by the Supabase MCP connector). Source it,
# then call write_types with the arguments that select the Supabase project, or
# format_types with a file of raw generated types.

source "$(dirname "${BASH_SOURCE[0]}")/supabase-projects.sh"

target="types/database.types.ts"
tmp_file="${target}.new"

# The dev and prod projects run different PostgREST versions, and the CLI writes
# the version of whichever project it reads into __InternalSupabase. Pin it to
# prod's so both CI checks agree and supabase-js types queries for prod. Bump
# this when prod's PostgREST is upgraded.
pinned_postgrest_version="12.2.3"

write_types() {
  trap 'rm -f "$tmp_file"' EXIT

  if ! supabase gen types typescript "$@" --schema public > "$tmp_file"; then
    cat >&2 <<'MSG'

Could not generate types with the Supabase CLI. It comes with `npm install`, and needs an access token:
  - set SUPABASE_ACCESS_TOKEN (create one at https://supabase.com/dashboard/account/tokens), or
  - run `npx supabase login` once.
Without a token: get the raw types elsewhere (e.g. the Supabase MCP connector's
generate_typescript_types tool), save them to a file and run
  npm run gen:types:write -- path/to/raw-types.ts
or push your migration in a PR and CI commits the regenerated types for you.
MSG
    exit 1
  fi

  format_types "$tmp_file"
}

# Moves a file of raw `supabase gen types` output into place and normalizes it
# the way CI expects.
format_types() {
  local src="$1"

  if [ ! -s "$src" ]; then
    echo "Generated types are empty; leaving $target untouched" >&2
    exit 1
  fi
  if ! grep -q "export type Database" "$src"; then
    echo "Input doesn't look like Supabase-generated types (no 'export type Database'); leaving $target untouched" >&2
    exit 1
  fi

  if ! [ "$src" -ef "$target" ]; then
    cp "$src" "$target"
  fi

  # Raw CLI output isn't Prettier-formatted, but the committed file is (format:check
  # enforces this repo-wide) - format the real path in place so the CI drift-check
  # diffs like-for-like instead of flagging cosmetic differences as schema drift.
  npx prettier --write "$target" >/dev/null

  # Runs after Prettier so the quoting is always the formatted double quotes.
  if ! grep -q 'PostgrestVersion: "' "$target"; then
    echo "PostgrestVersion not found in $target; update the pin in scripts/gen-types-lib.sh" >&2
    exit 1
  fi
  sed -i.bak -E "s/(PostgrestVersion: \")[^\"]*(\")/\1${pinned_postgrest_version}\2/" "$target"
  rm -f "${target}.bak"
}
