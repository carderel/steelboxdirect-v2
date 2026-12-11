# Lead CRM database (Supabase): local setup and cloud restore

The lead CRM is a Supabase Postgres `leads` table plus Supabase Auth, with three access levels
(owner, sales, viewer; see "Access levels" below).

- `src/pages/api/submit-quote.ts` inserts leads with the **service role** key (server side).
- `/admin/login`, `/admin/dashboard` (`src/components/AdminDashboard.tsx`), `/admin/reports`
  (`src/components/AdminReports.tsx`) and `/admin/reset` talk to
  Supabase **from the browser** with the publishable/anon key. RLS returns rows only to a signed-in user
  who has a level in `admin_users`. `/admin/users` (`src/components/AdminUsers.tsx`) is owner only.
- `.github/workflows/supabase-keepalive.yml` pings `leads` with the anon key every 3 days.

The schema lives in `supabase/migrations/`, applied in order:

| File | What |
|---|---|
| `20260518000000_initial_schema.sql` | `git show HEAD:supabase/schema.sql`, verbatim |
| `20260921000000_addendum_2026_09_21.sql` | `supabase/schema-addendum-2026-09-21.sql`, verbatim (wind_water_tight CHECK, trigger fix, views dropped, anon grants) |
| `20261117000000_lead_emails.sql` | `lead_emails`: history of emails sent to a lead from the dashboard. Authenticated may SELECT; only the service role writes; anon has no grant |
| `20261117010000_lost_reason_spam_scammer.sql` | `leads_lost_reason_check` also accepts `spam` and `scammer` (dashboard Reason Lost options) |
| `20261117020000_saved_reports.sql` | `saved_reports`: named report configs for `/admin/reports`. Authenticated may select/insert/update/delete; anon has no grant |
| `20261118000000_admin_roles.sql` | Access levels. `admin_users(user_id, role owner/sales/viewer)`, `current_role_level()` (SECURITY DEFINER, `search_path=''`), last-owner guard trigger, backfill of every existing auth user as **owner**. Rewrites the RLS on `leads`, `lead_status_history`, `lead_emails`, `saved_reports` (matrix below). Revokes TRUNCATE/TRIGGER/REFERENCES on `leads` from authenticated. anon's `SELECT` on `leads` (keep-alive) and both triggers on `leads` are unchanged |
| `20261117030000_lead_all_fields.sql` | Every seller-email field gets stored (owner ruling 2026-11-17). Nullable, no-CHECK columns on `leads`: `quantity`, `payment_intent`, `receive_method`, `rto_bulk_requested` (boolean), `utm_campaign`, `priority_label`, `raw_fields` (jsonb, every parsed field label -> value), `import_source` (`'email_import'` for imported rows, null for live form leads), `import_ref` (source email Message-ID). Trigger unchanged |

Never apply `supabase/schema.sql` on its own. Without the addendum it rebuilds the 2026-09 broken
database, which rejected every default quote. The migrations folder is the source of truth now.

The CLI is pinned and run through npx: `npx -y supabase@3.2.0`. It is deliberately **not** a
devDependency, because its postinstall downloads a native binary and would also run on every
Cloudflare Pages build.

## Two quirks on this machine

1. **The repo-root `.env` breaks the Supabase CLI.** Its last line is a stray `s` with no `=`.
   Vite ignores the line, but the CLI refuses to parse the file (`failed to parse environment file: .env`).
   Until that line is removed, run the CLI from a directory whose `supabase/` is a symlink to this one:
   ```bash
   SBWD=$(mktemp -d) && ln -s "$PWD/supabase" "$SBWD/supabase" && cd "$SBWD"
   ```
   `scripts/supabase-cloud-setup.sh` does this for you.
2. **Port 54321 is taken by CleanMyMac**, so `supabase/config.toml` moves every local port to 554xx
   (API `55421`, DB `55422`, Studio `55423`, Mailpit `55424`).

## Local (Docker)

```bash
# from the symlinked workdir above
npx -y supabase@3.2.0 start          # first run pulls images; applies both migrations
npx -y supabase@3.2.0 db reset       # rebuild from migrations at any time
npx -y supabase@3.2.0 status -o env  # URLs and keys
npx -y supabase@3.2.0 stop
```

Studio: http://127.0.0.1:55423. Auth mail (password resets) lands in Mailpit: http://127.0.0.1:55424.

**App env.** Put the local values in `.env.development.local` at the repo root (gitignored by
`.env.*.local`). `astro dev` loads it ahead of `.env`. `npm run build` does not load it, which is
the point: `src/lib/aeo/supabaseCspIntegration.mjs` reads `PUBLIC_SUPABASE_URL` in production mode
and would otherwise bake `127.0.0.1` into `dist/_headers`.

```
PUBLIC_SUPABASE_URL=http://127.0.0.1:55421
PUBLIC_SUPABASE_ANON_KEY=<PUBLISHABLE_KEY from status>
SUPABASE_SERVICE_ROLE_KEY=<SECRET_KEY from status>
RESEND_API_KEY=re_local_dummy_not_a_real_key
SELLER_EMAIL=seller-local@example.com
EMAIL_DRY_RUN=true
```

The dummy Resend key is deliberate. `submit-quote` refuses to run without a key, and the dummy one
means local test leads never send real mail. Expect `sellerNotified:false, buyerConfirmed:false`.

**Owner user** (idempotent: an existing user keeps its password; either way it gets the `owner`
level in `admin_users`):

```bash
SUPABASE_URL=http://127.0.0.1:55421 SUPABASE_SERVICE_ROLE_KEY=<SECRET_KEY> \
ADMIN_EMAIL=admin@steelboxdirect.local ADMIN_PASSWORD='<throwaway>' \
  node scripts/supabase-create-admin.mjs
```

**Smoke test.** `npm run dev`, then POST a lead with `condition_preference: "wind_water_tight"` to
`http://localhost:4321/api/submit-quote`. The response must say `"saved":true`, then log in at
`http://localhost:4321/admin/login`. To rehearse the cloud script's checks against local:
`ADMIN_EMAIL=... ADMIN_PASSWORD=... bash scripts/supabase-cloud-setup.sh --local-rehearsal`.

## Access levels (2026-11-18)

Owner-approved spec. Levels live in `public.admin_users`; a signed-in user with **no row gets nothing**
(no leads, no history, no reports), so a stray signup is harmless. Signups should still be off.

| | owner | sales | viewer | no level | anon |
|---|---|---|---|---|---|
| Read leads (incl. name, email, phone), status history, email history, saved reports | yes | yes | yes | no (`[]`) | no (`[]` on leads, keep-alive) |
| Update leads (status, notes, lost reason, sale amount) | yes | yes | no | no | no |
| Insert leads from the browser | yes | no | no | no | no |
| Delete leads | **yes** | no | no | no | no |
| Send lead email (`/api/admin/send-lead-email`) | yes | yes | 403 | 403 | 401 |
| Save / update / delete saved reports | yes | yes | no | no | no |
| Manage users (`/admin/users`, `/api/admin/users`) | yes | 403 | 403 | 403 | 401 |

- `lead_emails` rows are written **only** by the send endpoint with the service role, after it checks
  the caller is owner or sales. No level can insert a history row from the browser, so the log cannot
  be forged.
- Nobody can change their own level: `authenticated` has `SELECT` only on `admin_users` (own row;
  owners see all). All writes go through `/api/admin/users`, which verifies the owner level server
  side with the service-role key (read the same way as `send-lead-email`, never sent to the browser),
  and refuses edits or removal of the caller's own account.
- **Last owner:** the `admin_users_guard` trigger refuses any update or delete (including the cascade
  from deleting the auth user) that would leave zero owners. The endpoint turns that into a 409.
- The UI hides what a level cannot use (viewer: seller fields read-only, email history without the
  compose form, no save/delete on reports; Users link for owners only) and shows the signed-in level
  next to the admin nav. That is cosmetic; RLS and the endpoints are the control.

**Deploy order.** Push `20261118000000_admin_roles.sql` (`db push`) before or with the code. Without
`admin_users` the pages show "No access", the send endpoint answers 500 (role lookup fails) and
`/admin/users` cannot list anyone. After the push, run `supabase-create-admin.mjs` (or the cloud setup
script) once so the owner has its row; existing users at push time are backfilled as owner, so check
`/admin/users` and demote anyone who should not be an owner.

**Adding Doug (sales) or anyone else.** Sign in as the owner, open `/admin/users`, "Add a user":
email, a temporary password (12+ characters), level. Give the password to the person privately; they
can change it with "Forgot password" on `/admin/login`. Change a level with the dropdown, or Remove
(deletes the login). There is no command-line path for non-owners on purpose.

**Verify locally** (stack running, `npm run dev` on :4321, `EMAIL_DRY_RUN=true`):

```bash
OWNER_EMAIL=admin@steelboxdirect.local OWNER_PASSWORD='<local password>' node scripts/verify-local-roles.mjs
```

It creates throwaway sales / viewer / no-level users and one fixture lead per level, checks the
matrix above through PostgREST and the dev-server endpoints (97 checks, 2026-11-18: all pass), then
deletes everything it created. Real leads are counted, never changed.

## Emailing a lead from the dashboard

The lead detail pane has an **Email lead** form (`src/components/LeadEmailPanel.tsx`) that posts to
`src/pages/api/admin/send-lead-email.ts`. The endpoint:

- requires `Authorization: Bearer <Supabase access token>` and checks it with `auth.getUser` on the
  service client (no token or a bad token is a 401), then requires level owner or sales (viewer or no
  level is a 403);
- accepts only `{leadId, subject, body}` (any other key, such as `to`, is a 400), and reads the
  recipient from `leads.email` itself, so it cannot be used as an open relay;
- sends plain text from `Steel Box Direct <noreply@steelboxdirect.com>` (the buyer-confirmation
  address) with **Reply-To = `SELLER_EMAIL`**, so buyer replies reach Doug. It refuses to send if
  `SELLER_EMAIL` is unset, because replies would otherwise go to noreply@ and be lost;
- writes every attempt to `lead_emails` with status `sent`, `failed` (with the Resend error) or
  `dry_run`. The form shows the history under the lead, newest first.

**`EMAIL_DRY_RUN`** (local only). With `EMAIL_DRY_RUN=true` in `.env.development.local`, the
endpoint skips Resend and records `status = 'dry_run'`, `resend_id = 'dry-run'`; the UI says
"Dry run ... NOT delivered". It is honoured **only when `import.meta.env.DEV` is true** (`astro
dev`, vitest). A production build compiles `DEV` to `false`, so setting it in Cloudflare cannot
switch real sending off; the endpoint logs a loud error and sends for real. Do not set it in any
committed file or in Cloudflare.

Cloud: no new env var is needed. The endpoint uses the existing `SUPABASE_SERVICE_ROLE_KEY`,
`RESEND_API_KEY` and `SELLER_EMAIL`. The new migration goes up with `db push`.

## Reports (`/admin/reports`)

A report builder over the leads table: date range (Eastern time), group by one field or two (cross-tab),
filters (is any of / is none of), metrics (leads, % of total, avg score, won, win rate, lost, emails
sent, leads emailed %), sortable table with bars and a totals row, CSV download, seven one-click presets,
and saved reports (`saved_reports` table). The browser reads leads with the admin session under RLS and
selects only non-PII columns (no name, email, phone or notes); aggregation is client side in
`src/lib/reports.ts` (unit tests in `src/lib/reports.test.ts`).

The group-by fields are the seller-email fields the table stores, plus status and lost reason and a few
derived ones (ZIP3, state from the ZIP prefix, priority band, created month/week/weekday). Since
`20261117030000_lead_all_fields.sql` that includes Quantity, Payment intent, Delivery or pickup,
Rent-to-own bulk request, Campaign (utm_campaign), Priority label (as shown in email, so including
`BULK - Priority`) and Import source (Live form / Email import); leads saved before 2026-11-17 read
`(blank)` for them. `raw_fields` is never selected by the page because it repeats name, email and phone.
"Emails sent" counts `lead_emails` rows with status `sent`; dry
runs only count with the "Count dry-run emails" toggle; `failed` never counts.

**Demo data (local only).** `scripts/seed-local-demo-leads.mjs` inserts 40 fake leads
("Demo Lead N", `demo-N@example.com`, spread over six months) plus some `lead_emails` rows. It refuses
any `SUPABASE_URL` whose host is not 127.0.0.1/localhost and never reads `.env`:

```bash
SUPABASE_URL=http://127.0.0.1:55421 SUPABASE_SERVICE_ROLE_KEY=<local SECRET_KEY> \
  node scripts/seed-local-demo-leads.mjs            # insert
SUPABASE_URL=http://127.0.0.1:55421 SUPABASE_SERVICE_ROLE_KEY=<local SECRET_KEY> \
  node scripts/seed-local-demo-leads.mjs --remove   # delete them (lead_emails cascade)
```

Cloud: `saved_reports` goes up with `db push` like any migration; no env var is needed.

**Importing historical lead emails (local only).** `scripts/import-lead-emails.mjs <folder>` parses
seller notification `.eml` files (the `[ACTION NEEDED] New Quote Request - ...` emails sent when the
DB save failed) into `leads`, with `import_source = 'email_import'`, every field in `raw_fields`, and
the email's own Lead ID as the row id when it has one. It skips buyer confirmations, callbacks,
replies, unrelated mail and internal test leads, dedupes same email + Eastern day + size, and is
idempotent. Same local-only guard as the seed script; `--dry-run` writes nothing; output is redacted.
Tests: `node --test scripts/import-lead-emails.test.mjs` (synthetic fixtures in
`scripts/fixtures/lead-emails/`). Imported rows: `select ... from leads where import_source = 'email_import'`.

## Every quote field is stored (2026-11-17)

`src/pages/api/submit-quote.ts` writes the `20261117030000_lead_all_fields.sql` columns on every
live quote: `quantity`, `payment_intent` (after the rent-to-own quantity rule, as the email shows it),
`receive_method`, `rto_bulk_requested`, `utm_campaign`, `priority_label`, and `raw_fields`:

- `raw_fields.submission`: the request body exactly as parsed, before any rewrite;
- `raw_fields.computed`: score, priority label, bulk flags, service area, distance, time on site,
  the seller subject (as saved), receive time;
- `raw_fields.email`: every `Label: value` the seller email shows, in the same shape the email
  import stores. The email body is rendered from this map, so the two cannot drift.

The client (`src/lib/attribution.ts`, first touch) now also captures `utm_campaign`, `utm_term`,
`utm_content`, `gclid`, `fbclid` and `msclkid`; the seller email shows Campaign always and
Term / Content / Click IDs / Referrer when present. Only `utm_campaign` has a column; the rest are in
`raw_fields`.

**Safety net.** If the full insert is rejected for any reason (for example a cloud database that has
not had the migration pushed yet), the endpoint retries once with the core columns only, the insert
that always worked, and logs `lead saved WITHOUT the extra columns`. The lead is never lost; the
extra fields are then only in the seller email. Push the migration before or with the deploy.

## Cloud restore (one run)

**Before you start:** create the project in the Supabase dashboard (free tier is fine) and note the
20-letter **project ref** (from `https://<ref>.supabase.co`) and the **database password** you set.

```bash
cd ~/Documents/Projects/Container-Site
npx -y supabase@3.2.0 login                       # once; opens the browser

SUPABASE_PROJECT_REF=<ref> \
SUPABASE_DB_PASSWORD='<db password>' \
ADMIN_EMAIL='<Doug or owner login email>' \
ADMIN_PASSWORD='<strong password, 12+ chars>' \
  bash scripts/supabase-cloud-setup.sh
```

The script links the project, runs `db push --remote` (a dry run first), fetches the API keys into
`supabase/.temp/cloud-keys.env` (mode 600, gitignored), creates the admin **and gives it the `owner`
level** (on a fresh project `db push` runs before any user exists, so the migration's backfill finds
nobody; `supabase-create-admin.mjs` is what makes the first owner), and verifies anon gets `[]`,
history and `admin_users` are denied to anon, an owner exists, the views are gone and **signups are
disabled**. It then prints these steps:

1. **Turn signups OFF** if the script flagged them: Authentication > Sign In / Providers > "Allow new
   users to sign up" off. Since `20261118000000_admin_roles.sql` a signed-up account with no level sees
   nothing (before it, any account could read and edit every lead, proven locally 2026-11-17), but
   strangers should not be able to create logins at all. Rerun the script afterwards and it will say OK.
2. **Auth URLs:** Authentication > URL Configuration. Site URL `https://steelboxdirect.com`; redirect
   URL `https://steelboxdirect.com/admin/reset`.
3. **Cloudflare Pages** > Settings > Variables and Secrets > Production. Overwrite
   `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` (as a Secret)
   with the values in the keys file.
4. **GitHub secrets for the keep-alive** (rotate, they already exist):
   ```bash
   gh auth switch --user carderel
   set -a; . supabase/.temp/cloud-keys.env; set +a
   gh secret set SUPABASE_URL      -R carderel/steelboxdirect-v2 --body "$PUBLIC_SUPABASE_URL"
   gh secret set SUPABASE_ANON_KEY -R carderel/steelboxdirect-v2 --body "$PUBLIC_SUPABASE_ANON_KEY"
   gh workflow run "Supabase keep-alive" -R carderel/steelboxdirect-v2
   gh run list --workflow "Supabase keep-alive" -R carderel/steelboxdirect-v2 --limit 1   # success
   ```
5. **Redeploy** (Cloudflare Pages > Deployments > Retry deployment, or push a commit). The `PUBLIC_*`
   values and the CSP's Supabase origin are set at build time, so nothing changes until this runs.
6. **Add Doug as Sales** on `https://steelboxdirect.com/admin/users` (after step 5, signed in as
   the owner). See "Access levels" above.
7. **Production test lead.** Warn Doug first, because he gets a real seller email. The script prints
   the exact curl. The response must contain `"saved":true`; `"success":true` alone proves nothing,
   since it is true whenever either the DB or the email worked. Then log in at
   `https://steelboxdirect.com/admin/login`, see the lead, and delete it with the printed command.

## Why the 2026-09-21 project died (and what the keep-alive can and cannot do)

The keep-alive succeeded on 2026-09-22, 09-25 and 09-28. On 2026-10-01 it failed with
`curl: (6) Could not resolve host: kfxxuzxetirdikhubnsp.supabase.co`, and it has failed on every run
since (17 in a row through 2026-11-16). The project lost its DNS record **within three days of a
successful ping**, so this was not the free-tier inactivity pause (that needs 7 idle days, and a paused
project still resolves). Something removed the project. Check the Supabase account (org, billing,
email from Supabase around 2026-09-28 to 10-01) before relying on a free project again.

Nothing alerted anyone for 47 days. The workflow has no alarm of its own. Its only signal is GitHub's
default failed-scheduled-run email to the account that last edited the cron (carderel), and nothing in
the project state shows that email was seen. `geo-pricing-watchdog.yml` already opens a GitHub issue
when it fails; the keep-alive should do the same.
