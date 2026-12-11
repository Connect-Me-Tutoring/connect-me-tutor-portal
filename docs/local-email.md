# Email in local development

The portal sends two kinds of email:

- **Auth emails** are triggered by Supabase Auth: login codes (the login and
  forgot-password pages), signup confirmations, and invites or password resets started
  from the Supabase dashboard. In dev and prod, Auth hands them to the app's Send Email
  Hook (`app/api/auth/send-email-hook`), which renders the React Email templates in
  `components/emails/auth` and sends them through Resend.
- **App emails** are sent by the app itself through `sendMail` in `lib/email/mailer.ts`,
  which uses Resend by default. Besides reminders, notifications and enrollment emails,
  this includes two account emails that never pass through Auth: invites for accounts
  created in the portal (`lib/auth/provision-user.server.ts`) and email-change
  confirmations (`requestEmailChange`). Both make their links with `generateLink`, which
  sends nothing, and mail the React Email template themselves. Locally they follow the
  app-email rules below, so look for them where app emails go.

Locally you usually want both to land in [Mailpit](https://mailpit.axllent.org), a fake
inbox, instead of real inboxes.

## Which setup applies

| You run                                 | Needs                  | Auth emails go to                 | App emails go to                     |
| --------------------------------------- | ---------------------- | --------------------------------- | ------------------------------------ |
| Local Supabase (`npx supabase start`)   | Docker                 | Mailpit at http://127.0.0.1:54324 | Mailpit, with the `.env.local` below |
| Remote dev Supabase project             | Nothing                | A real inbox                      | A real inbox, unless you add Mailpit |
| Remote dev project + standalone Mailpit | `brew install mailpit` | A real inbox                      | Mailpit at http://localhost:8025     |

The Supabase CLI is a dev dependency, so `npx supabase` works after `npm install`; it
needs Docker running for `supabase start`.

## Local Supabase (recommended)

1. Start Supabase:

   ```bash
   npx supabase start
   ```

   Auth emails go to the Mailpit it runs, at http://127.0.0.1:54324, using the HTML
   templates in `supabase/templates/` (the hook is off locally by default; see below).
   Those templates cover invites, login codes and signup confirmations; anything else
   Auth sends locally, such as a dashboard password reset, uses Supabase's built-in
   template.

2. Send app emails to the same inbox. In `.env.local`:

   ```bash
   EMAIL_PROVIDER=mailpit
   MAILPIT_SMTP_PORT=54325
   NEXT_PUBLIC_SITE_URL=http://localhost:3000
   ```

   `MAILPIT_SMTP_PORT=54325` is the SMTP port of Supabase's Mailpit
   (`[inbucket] smtp_port` in `supabase/config.toml`). `NEXT_PUBLIC_SITE_URL` makes links
   in emails point at your local app instead of production.

3. `npm run dev`. Everything the app and Auth send now shows up at
   http://127.0.0.1:54324.

## Remote dev project, no Docker

If `.env.local` points `NEXT_PUBLIC_SUPABASE_URL` at the dev project, auth emails come
from that project and are sent for real (by the dev deployment's hook, or by Supabase
until the hook is set up there), so sign in with an address you can read. To catch app emails, run Mailpit on its own:

```bash
brew install mailpit
```

```bash
mailpit
```

and set `EMAIL_PROVIDER=mailpit` in `.env.local`, leaving `MAILPIT_SMTP_PORT` unset (the
mailer then uses Mailpit's default SMTP port, 1025). The inbox is at
http://localhost:8025. On Windows or Linux, download Mailpit from its GitHub releases.
`docker compose up -d mailpit` runs the same thing in Docker.

## Trying the Send Email Hook locally (optional)

Locally the hook is off, so auth emails use the HTML templates in `supabase/templates/`
(or Supabase's built-in ones for types those don't cover).
To test the React Email templates and the hook route end to end:

1. Generate a secret:

   ```bash
   echo "v1,whsec_$(openssl rand -base64 32)"
   ```

2. Add it to `.env.local`, next to the three settings above:

   ```bash
   SEND_EMAIL_HOOK_SECRET=v1,whsec_...
   ```

3. Give the Supabase CLI the same value, either in your shell or in `supabase/.env`
   (gitignored):

   ```bash
   export SEND_EMAIL_HOOK_SECRET='v1,whsec_...'
   ```

4. Uncomment the `[auth.hook.send_email]` block in `supabase/config.toml`. Don't commit
   that change: everyone else's `supabase start` would then need the secret and a running
   app.

5. Start the app, then restart Supabase:

   ```bash
   npm run dev
   ```

   ```bash
   npx supabase stop && npx supabase start
   ```

6. Request a code at http://localhost:3000/auth/otp-login and check
   http://127.0.0.1:54324 for the "Your Verification Code" email.

While the hook is on, local Auth can't send any email unless `npm run dev` is running. If
nothing arrives on Linux, Supabase may not be able to reach `host.docker.internal`: put
your machine's LAN IP in the hook's `uri` instead. Comment the block out again and
restart Supabase to go back to the HTML templates.

## Never commit

- Real keys (`RESEND_API_KEY`, `SEND_EMAIL_HOOK_SECRET` for dev or prod). They belong in
  `.env.local` and in Vercel.
- Env files. `.gitignore` ignores every `.env*` file on purpose.
