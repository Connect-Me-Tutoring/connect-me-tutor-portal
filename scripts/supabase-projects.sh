#!/usr/bin/env bash
# Supabase project refs used by the type-generation scripts. A ref is not a
# secret: it is part of each project's public API URL
# (https://<ref>.supabase.co), and alone it grants no access. Generating types
# still needs a Supabase access token (SUPABASE_ACCESS_TOKEN or `supabase login`).
# Override with SUPABASE_PROJECT_ID / SUPABASE_DEV_PROJECT_ID.

PROD_PROJECT_REF="wlmuulogxfhclsqxrlnq"
DEV_PROJECT_REF="kcobwdlcthrozetwfyhl"
