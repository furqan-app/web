# Deploy Furqan to Hostinger

Target: https://furqan.athar-group.com  
Stack: Next.js 14, MySQL (`furqan_app`), static Quran JSON (`public/quran/`), NextAuth Google OAuth

---

## Phase 1 — Create database in hPanel

1. hPanel → **Databases → MySQL Databases**
2. Create `furqan_app` with a dedicated user (e.g. `furqan_app_user`)
3. Save the database name, username, and password for `APP_DATABASE_URL` in Phase 4

> Hostinger prefixes DB names and usernames with your account ID (e.g. `u123456789_furqan_app`). Use the full names shown after creation.

---

## Phase 2 — Deploy the latest code

Deployment is **GitHub-connected** and **automatic**: Hostinger monitors the `prod`
branch and triggers a redeploy on every push to it — merging the release PR into
`prod` is sufficient. No manual "redeploy" click in hPanel is needed for routine
releases.

Hostinger automatically runs `npm install` (which fires the `postinstall` Prisma
client generation for `prisma/app/schema.prisma`) and your build (`npm run build`) — you don't
run these by hand.

### Where the app is installed & the SSH limitation

The deploy installs the Node.js app into a **`nodejs` folder outside `public_html`**,
at one of:

- `~/nodejs`, or
- `/home/<username>/domains/furqan.athar-group.com/nodejs`

`public_html` only holds the `.htaccess`/proxy that forwards requests to the Node
process. The `DO_NOT_UPLOAD_HERE` marker at the home root is Hostinger telling you
not to drop app files there.

**The catch:** on Business/Cloud shared plans you **cannot run `npm`/`npx` via SSH** —
npm only runs *automatically during a deploy*; the node/npm binaries aren't exposed
in the SSH shell. (The `mysql`/`mysqldump` clients used elsewhere in this runbook
*are* available over SSH — those are system binaries, unrelated to the managed Node
runtime.) So anything that needs npm — including the App DB push in Phase 3 — must
run either **during the deploy** or **from your local machine**, never via SSH on
the server.

---

## Phase 3 — Apply the App DB schema

The App DB schema is applied via **`prisma migrate deploy`**, which runs automatically
in the `build` npm script on every Hostinger deploy. For a brand-new empty App DB
(first-time setup), the first deploy after setting `APP_DATABASE_URL` in Phase 4 will
apply all migrations automatically — no manual step needed.

If the App DB was previously created with `prisma db push` (i.e. tables exist but have
no migration history), you must **baseline** it first before the first deploy. See
`docs/plans/adopt-prisma-migrations.md` for the one-time baselining procedure, which
involves running `prisma migrate resolve --applied` from your local machine against
the prod DB.

### Running migrate commands against the prod DB from your local machine

`prisma migrate resolve` and `prisma migrate status` only need a **connection to the
database** — they don't need to run on the server. Put the **production**
`APP_DATABASE_URL` in a local, git-ignored `.env.prod` file and run from your
laptop:

```bash
# .env.prod (git-ignored): APP_DATABASE_URL="mysql://u123456789_furqan_app_user:<password>@<prod-host>:3306/u123456789_furqan_app"
dotenv -e .env.prod -- npx prisma migrate status --schema prisma/app/schema.prisma
```

Shared-hosting MySQL is only reachable from whitelisted IPs — in hPanel go to
**Databases → Remote MySQL**, add your current IP, and use the **remote host** shown
there (not `localhost`, which only resolves for the app running on the server).

---

## Phase 4 — Set environment variables

On a GitHub-connected Business/Cloud deploy you **don't** hand-edit `.env.local`
over SSH — set these in hPanel → **Websites → your site → Node.js → Environment
variables** (the running app reads them from the platform):

```env
NEXT_PUBLIC_BASE_URL=https://furqan.athar-group.com
NEXTAUTH_URL=https://furqan.athar-group.com
NEXTAUTH_SECRET=<run `openssl rand -base64 32` locally to generate>

GOOGLE_CLIENT_ID=<your Google client ID>
GOOGLE_CLIENT_SECRET=<your Google client secret>
NEXT_PUBLIC_GOOGLE_CLIENT_ID=<same as GOOGLE_CLIENT_ID; build-time, public>

APP_DATABASE_URL="mysql://u123456789_furqan_app_user:<password>@localhost:3306/u123456789_furqan_app?connection_limit=1"

# Notification system (ADR 0037) — Web Push
VAPID_PUBLIC_KEY=<generate once via `npx web-push generate-vapid-keys`>
VAPID_PRIVATE_KEY=<same command, private half>
VAPID_SUBJECT=mailto:support@furqan.app
NEXT_PUBLIC_VAPID_PUBLIC_KEY=<same value as VAPID_PUBLIC_KEY — exposed client-side>

# Notification system — email (falls back to a log-only transport if unset)
SMTP_HOST=<your SMTP host>
SMTP_PORT=587
SMTP_USER=<your SMTP user>
SMTP_PASS=<your SMTP password>
EMAIL_FROM=no-reply@furqan.app

# Notification system — cron reminder dispatch
CRON_SECRET=<run `openssl rand -base64 32` locally to generate>
```

> Rotating `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` invalidates every stored push
> subscription — users must re-enable push notifications after a rotation.

> The app runs **on** the Hostinger server, so its DB host is `localhost:3306`
> (standard port — no Docker port offset). The `<prod-host>` in Phase 3 is
> different: that's the external Remote-MySQL host you connect to from your laptop.

After saving, push any change to `prod` (or manually trigger a redeploy in hPanel → **Websites → your site → Node.js → Git**) so the new values take effect.

---

## Phase 5 — Configure Node.js in hPanel

1. hPanel → **Websites** → your site → **Node.js**
2. Set:
   - **Node.js version**: 20.x (latest LTS)
   - **Application root**: path to your site folder
   - **Application startup file**: leave as default or point to `server.js`
   - **Start command**: `npm start`
3. Click **Restart** / **Enable Node.js**

---

## Phase 6 — Update Google OAuth callback URL

[Google Cloud Console](https://console.cloud.google.com) → APIs & Services → Credentials → your OAuth client:

Add to **Authorized redirect URIs**:
```
https://furqan.athar-group.com/api/auth/callback/google
```

---

## Phase 7 — Verify

- [ ] `https://furqan.athar-group.com` loads
- [ ] A Quran page renders with real data
- [ ] Google login completes successfully

---

## Phase 8 — Set up the notification reminders cron job

The base notification system (ADR 0037) dispatches scheduled reminders via a
secret-guarded Route Handler, polled by an external cron trigger — there is no
in-process worker or queue.

1. hPanel → **Advanced** → **Cron Jobs**
2. Add a new job, every 5 minutes:
   ```
   curl -fsS -H "x-cron-secret: <CRON_SECRET value>" https://furqan.athar-group.com/api/cron/reminders
   ```
3. Verify: check the job's run log after the first execution, or curl it manually
   and confirm the response is `{ "data": { "claimed": 0, "dispatched": 0, "failed": 0 } }`
   (or nonzero `claimed`/`dispatched` if a reminder was due).

---

## Ongoing — deploying App DB schema changes

The App DB uses versioned Prisma migrations ([ADR 0051](../architecture/adr/0051-prisma-migrations-app-db.md)). Schema changes follow this
workflow:

1. **Edit `prisma/app/schema.prisma`** locally.
2. **Run `npm run app-migrate-dev -- --name <descriptive_name>`** — creates
   `prisma/app/migrations/TIMESTAMP_<name>/migration.sql`, applies it to your local
   dev DB, and regenerates the app Prisma client.
3. **Commit both** `schema.prisma` and the new `migrations/` file.
4. **Push to `prod`** — Hostinger runs `npm run build`, which starts with
   `prisma migrate deploy --schema prisma/app/schema.prisma`. This applies any pending
   migration files in order, silently, with no prompts and no risk of accidental
   column drops. It is a no-op if no migrations are pending.

**`migrate deploy` is safe to run on every deploy** — it only applies SQL from
committed migration files; it cannot drop anything that isn't in a migration you wrote.

**Before any schema-changing deploy, back up the App DB:**
```bash
mysqldump -u u123456789_furqan_app_user -p --no-tablespaces \
  u123456789_furqan_app > ~/furqan_app_backup_$(date +%F).sql
```

**Never** use `--force-reset` on `furqan_app` — it drops the entire user database.
