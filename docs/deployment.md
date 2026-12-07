# Deployment guide

One container runs everything: the API, the scheduler (reminders, missed doses) and the built web app,
all on one HTTPS origin. A PostgreSQL database sits next to it.

```
phone / browser ──HTTPS──┐
dispenser ──────HTTPS────┤──> container (Dockerfile): Express API + scheduler + frontend/dist ──> PostgreSQL
UptimeRobot ──/health────┘
```

> **The host must be ALWAYS ON.** The scheduler runs inside the server process. If the platform puts the
> app to sleep when nobody visits it (Railway "App Sleeping"/serverless, Fly.io auto-stop, Render free
> tier), no reminders are sent and no dose is marked missed while it sleeps. Keep exactly **one** instance
> running at all times. (Two instances would not send duplicates, because every reminder and "missed"
> update is claimed in the database first, but there is no reason to run more for a pilot.)

Contents: [Environment variables](#environment-variables) ·
[Railway (recommended)](#railway-recommended) · [Fly.io (alternative)](#flyio-alternative) ·
[Local production test](#local-production-test-docker-composeprodyml) ·
[Health checks and monitoring](#health-checks-and-monitoring) · [Graceful shutdown](#graceful-shutdown) ·
[After every deploy](#checklist-after-every-deploy)

## What the container does on start

`docker/entrypoint.sh`:

1. `prisma migrate deploy`: applies new database migrations (safe to repeat; it never deletes data).
2. If `ADMIN_EMAIL` and `ADMIN_PASSWORD` are set: creates that admin account **if it does not exist yet**
   (an existing account is never changed).
3. Starts the API (`node dist/src/server.js`) with the scheduler, serving the web app from `/app/public`.

The demo seed (`npm run seed`) refuses to run in production. Use `npm run create-admin` instead (below).

## Environment variables

Set these in the platform's dashboard (Railway "Variables", Fly.io `fly secrets set`). Never commit them.
`backend/.env.example` and `.env.prod.example` list the same names.

| Variable | Required | Default | What it is |
|---|---|---|---|
| `DATABASE_URL` | **yes** | | PostgreSQL connection string. Railway: `${{Postgres.DATABASE_URL}}` |
| `JWT_SECRET` | **yes** | | Signs login tokens. At least 32 random characters: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. Changing it signs everyone out. |
| `TRUST_PROXY` | **yes on Railway/Fly** | `0` | Number of proxies in front of the app: `1`. Needed for correct client IPs (rate limits). |
| `PORT` | no | `8080` | Railway and Fly set or use it automatically. |
| `NODE_ENV` | no | `production` (in the image) | |
| `STATIC_DIR` | no | `/app/public` (in the image) | Folder of the built web app. |
| `COOKIE_SECURE` | no | `1` in production | Login cookie only over HTTPS. Leave on. |
| `CORS_ORIGIN` | no | off in production | Only if a web app on **another** origin must call the API. Not needed here. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | first deploy | | Creates the first admin on start. Password 12-72 characters. Remove `ADMIN_PASSWORD` afterwards. |
| `ADMIN_NAME` | no | `Administrator` | Display name of that admin. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | for phone notifications | off | Web Push. Generate with `cd backend && npm run vapid`. Subject: `mailto:team@example.org`. All three or none. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | for email | off | Email to caregivers (missed dose, dispenser problem). Port 587 = STARTTLS, 465 = TLS. |
| `APP_URL` | with email | | Public address, e.g. `https://dispenser-production.up.railway.app`, used for the link in emails. |
| `EMAIL_VERIFICATION_REQUIRED` | no | `false` | New accounts must confirm their email before signing in. Needs working SMTP and `APP_URL`, otherwise it stays off with a startup warning. See [configuration.md](configuration.md). |
| `MISSED_GRACE_MIN` | no | `60` | Minutes after the dose time before it counts as missed (agree with Biomedical). |
| `ON_TIME_WINDOW_MIN` | no | `60` | +/- minutes that count as "on time" (agree with Biomedical). |
| `CONFIRM_EARLY_MIN` | no | `15` | "I took it" is accepted from this many minutes before the dose. |
| `DOSE_HORIZON_DAYS` | no | `3` | How many days ahead doses are planned. |
| `SHUTDOWN_TIMEOUT_MS` | no | `10000` | Maximum time for a graceful shutdown before the process exits anyway. |

## Railway (recommended)

Railway builds the `Dockerfile` at the repository root (configured in `railway.json`: Dockerfile build,
health check on `/health`, restart on failure, one replica). Menu names can change slightly over time;
the steps stay the same.

1. **Project.** Sign in at railway.com with GitHub. *New Project* > *Deploy from GitHub repo* > choose
   `Smart-Medication-Dispenser`. The first build may fail because variables are missing: that is expected.
2. **Database.** In the project canvas: *Create* (or *+ New*) > *Database* > *PostgreSQL*.
3. **Variables.** Open the app service > *Variables* and add:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` (a reference to the database service; Railway fills it in)
   - `JWT_SECRET` = a new random value (command in the table above)
   - `TRUST_PROXY` = `1`
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD` = the first admin (a long password)
   - optional: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (run `npm run vapid` in `backend/` on your computer)
   - optional: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, `APP_URL`
4. **Public address.** App service > *Settings* > *Networking* > *Generate Domain*. You get
   `https://<name>.up.railway.app`. Railway terminates HTTPS and forwards to the `PORT` it sets.
5. **Always on.** App service > *Settings*: make sure *App Sleeping* (serverless) is **off**, and replicas = 1.
   A trial account's credit can run out, which stops the app: check the plan before a pilot.
6. **Deploy.** Click *Deploy* (or push to `main`). In *Deployments* > *View logs* you should see
   `All migrations have been successfully applied.`, `[create-admin] admin ... created.` and
   `[api] listening on ...`. The deployment turns green when `/health` answers.
7. **Remove `ADMIN_PASSWORD`** from the variables (the account stays). To reset a forgotten admin
   password later, set both variables again and run `npm run create-admin` in the container
   (*railway ssh* or the service's shell), which resets the password of that admin.
8. **Graceful deploys.** Optional variable `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=15` gives the old
   container time to finish after SIGTERM (see [Graceful shutdown](#graceful-shutdown)).
9. **Dispensers** use `https://<name>.up.railway.app/device/v1` as base URL (see `docs/device-api-contract.md`).
10. **Backups.** Enable backups on the PostgreSQL service (Railway *Backups* tab) before real pilot data exists.

Every push to `main` deploys again; new migrations run automatically on start.

## Fly.io (alternative)

Install `flyctl`, then from the repository root:

```bash
fly launch --no-deploy                 # uses the Dockerfile; pick a region close to the users (e.g. fra / ams)
fly postgres create                    # or Fly's managed Postgres; then attach it:
fly postgres attach <db-app-name>      # sets DATABASE_URL as a secret
fly secrets set JWT_SECRET=... TRUST_PROXY=1 ADMIN_EMAIL=... ADMIN_PASSWORD=...
fly secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:...   # optional
fly deploy
fly secrets unset ADMIN_PASSWORD
```

Edit the generated `fly.toml` so the machine never stops (the scheduler must keep running):

```toml
kill_signal = "SIGTERM"
kill_timeout = 15

[http_service]
  internal_port = 8080
  force_https = true
  auto_stop_machines = "off"
  auto_start_machines = true
  min_machines_running = 1

[[http_service.checks]]
  method = "GET"
  path = "/health"
  interval = "30s"
  timeout = "5s"
  grace_period = "40s"
```

Run exactly one machine (`fly scale count 1`). Reset an admin password with
`fly ssh console -C "sh -c 'cd /app/backend && ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run create-admin'"`.

## Local production test (docker-compose.prod.yml)

Runs the real image with its own database on http://localhost:8080. It uses the project name
`dispenser-prod`, so it never touches the development database of `docker-compose.yml`.

```bash
cp .env.prod.example .env.prod        # fill in POSTGRES_PASSWORD, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
docker compose -f docker-compose.prod.yml --env-file .env.prod up --build -d
docker compose -f docker-compose.prod.yml logs -f app
```

Browsers accept the `Secure` login cookie on `http://localhost`, so sign-in works without HTTPS here.
From another device on the network (phone) it does not; use a deployed HTTPS URL for phone tests.

Tests against it (from `backend/` and `frontend/`):

```bash
API_URL=http://localhost:8080 E2E_ADMIN_EMAIL=<admin> E2E_ADMIN_PASSWORD=<password> npm run e2e
PROD_URL=http://localhost:8080 PROD_ADMIN_EMAIL=<admin> PROD_ADMIN_PASSWORD=<password> npx playwright test --project prod
```

The Playwright `prod` test signs in as every role and fails on any Content-Security-Policy violation,
JavaScript error or unexpected console error. Stop with `docker compose -f docker-compose.prod.yml down`
(add `-v` to delete the test database).

## Health checks and monitoring

- `GET /health` returns `{"ok":true,...}` with status 200 when the API **and the database** answer, and
  500 otherwise. Used by the Docker `HEALTHCHECK`, Railway (`railway.json`) and Fly (`fly.toml`).
- **UptimeRobot** (free): *Add New Monitor* > *HTTP(s)* > URL `https://<your-domain>/health`, interval
  5 minutes, keyword monitor on `"ok":true` if you want to be strict. Add the team's email as alert
  contact. Its uptime % and response times are the poster's uptime KPI (see `docs/kpi-measurement.md`).
- Logs: `[scheduler]`, `[notify]`, `[push]`, `[mail]` lines show reminders and delivery problems.
- Admin page (`/admin`): reminder delay, API response time, adherence per patient for the last 7 days.

## Graceful shutdown

On a new deploy or restart the platform sends `SIGTERM` (Docker: `docker stop`). The server then
(`backend/src/server.ts`):

1. stops accepting new connections and finishes requests in progress,
2. stops the scheduler timers and waits for a run that already started (no half-done minute tick),
3. waits for background push/email deliveries,
4. closes the database connection and exits with code 0.

If this takes longer than `SHUTDOWN_TIMEOUT_MS` (10 s) it exits anyway. The platform must wait at least
that long before killing the container: `stop_grace_period: 20s` in `docker-compose.prod.yml`,
`kill_timeout = 15` on Fly, `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=15` on Railway. A minute tick that is
cut off is not lost: the next tick (on the new container) picks up the same doses, and every update is
claimed in the database first, so nothing is sent twice.

## Security notes for production

- Same origin: the API serves the web app, so CORS is off and the `SameSite=Lax` login cookie works.
- Helmet sets a strict Content-Security-Policy (`script-src 'self'`, no inline scripts, `frame-ancestors 'none'`),
  HSTS, `X-Content-Type-Options` and more. If you add an external script, font or analytics, the CSP in
  `backend/src/webApp.ts` must allow it, otherwise the browser blocks it.
- Login cookie: `HttpOnly; Secure; SameSite=Lax`. Passwords: bcrypt. Device keys: stored as hashes only.
- The image runs as the unprivileged `node` user and contains no secrets; everything comes from variables.
- Use fake data only until your supervisor confirms which privacy rules (KVKK / GDPR) apply.

## Checklist after every deploy

- [ ] `https://<domain>/health` shows `"ok":true`
- [ ] Sign in as admin, `/admin` shows the key figures
- [ ] Register a test patient, add a medication with a time a few minutes ahead, see the reminder arrive
- [ ] If Web Push is on: turn on phone notifications on an Android phone and on an iPhone (after
      *Add to Home Screen*), and check that the reminder appears on the lock screen
- [ ] A dispenser (or `npm run simulator` with `API_URL=https://<domain>`) gets its schedule
- [ ] UptimeRobot monitor is green
