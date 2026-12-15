# UI & Design: Use shadcn/ui

Whenever you work on design or UI, build with shadcn/ui components rather than hand-rolling your own.

- **Reuse what's already installed.** Check `components/ui/` first (button, card, dialog, dropdown-menu, form, input, select, sheet, sidebar, table, tabs, toast, tooltip, etc.) and compose from those.
- **Add missing components with the CLI**, e.g. `npx shadcn@latest add accordion`. Config lives in `components.json` (default style, neutral base color, CSS variables, aliases `@/components` and `@/lib/utils`).
- **Don't fork primitives for one-off tweaks.** Customize via `className` and `cn()` from `@/lib/utils`, or add a variant to the component, instead of copying it or building a new one from scratch.
- **Use the custom Connect Me colors whenever possible.** `tailwind.config.ts` defines the brand palette. Reach for these first for brand color, accents, and text (e.g. `bg-connect-me-blue-3`, `text-connect-me-gray-2`, `hover:bg-connect-me-blue-4`):
  - Blues, light → dark: `connect-me-blue-1` `#B7E2F2`, `connect-me-blue-2` `#6AB2D7`, `connect-me-blue-3` `#0E5B94`, `connect-me-blue-4` `#104A75`, `connect-me-blue-5` `#0B3967`
  - Grays, light → dark: `connect-me-gray-1` `#8494A8`, `connect-me-gray-2` `#495860`, `connect-me-gray-3` `#30302F`
  - `connect-me-black` `#040405`
- **Fall back to shadcn theme tokens for everything else.** For surfaces, borders, and states the brand palette doesn't cover, use `bg-background`, `text-muted-foreground`, `border-border`, `bg-destructive`, etc. (CSS variables in `app/globals.css`). Never hardcode hex/rgb values or use arbitrary color classes like `bg-[#0E5B94]`. If a brand color is missing, add it to `tailwind.config.ts`.
- **Forms** use the shadcn `Form` components (react-hook-form); **notifications** use the existing `toast` / `use-toast`.
- Keep shadcn's accessibility behavior intact (Radix primitives, labels, focus states); don't swap them for plain `div`s.

# Git: Branch Names

Name every branch after the change it holds, using only the topic.

- **Format:** short kebab-case topic with no prefix, e.g. `tutor-enrollment-error-messages`, `tutor-dashboard-advance-cancellation`, `waitlist-email-cc`.
- **Rename generated names** to a descriptive one before pushing or opening a PR.
- Keep it to a few words that describe the change, so the branch list reads as a list of features.

# Before Committing: Format

Run `npm run format` (Prettier) before every commit so the committed code matches the project's formatting. `npm run format:check` checks formatting without changing files.

# Supabase Types

`types/database.types.ts` is generated from the database; never edit it by hand. CI fails if it doesn't match the dev project. Ways to regenerate it, easiest first:

- **Do nothing (PRs with migrations).** Once a non-draft PR's migrations reach dev, the `Supabase types` workflow commits the regenerated file to the PR branch and reruns CI. Pull before pushing again. It generates with `dev`'s scripts and tool versions, so if your PR changes those (the `scripts/gen-types*` files, Prettier config, or the `prettier`/`supabase` versions), or your branch is behind `dev` on them, it stops: merge `dev` in, or regenerate locally.
- **Run it in GitHub.** Actions → `Supabase types` → Run workflow, on your branch. It needs no local setup.
- **Supabase MCP connector (agents).** Call `generate_typescript_types` with `schemas: ["public"]` on the right project, save the `types` string to a file in a scratch directory (not in the repo), then `npm run gen:types:write -- <file>`. That applies the same formatting and PostgREST pin as the CLI. Check which project the connector points at: the project refs are in `scripts/supabase-projects.sh`.
- **Local CLI.** `npm run gen:types:dev` (dev) or `npm run gen:types` (prod). The CLI comes with `npm install` and the project refs are committed, so the only setup is a Supabase access token: `SUPABASE_ACCESS_TOKEN` or a one-time `npx supabase login`. In Claude cloud sessions, save the token as a network secret for `api.supabase.com` rather than an environment variable.
