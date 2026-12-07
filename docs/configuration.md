# Configuration

All settings are environment variables. Locally they live in `backend/.env` (copy `backend/.env.example`).
On Railway they are set in the dashboard (see [deployment.md](deployment.md)). Never commit real values.

## Server

| Variable | Default | What it is |
|---|---|---|
| `DATABASE_URL` | (required) | PostgreSQL connection string. Railway: `${{Postgres.DATABASE_URL}}` |
| `JWT_SECRET` | (required) | Signs login tokens. At least 32 random characters in production: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. Changing it signs everyone out. |
| `PORT` | `4000` (`8080` in the Docker image) | Port of the API. Railway and Fly set or use it automatically. |
| `NODE_ENV` | `development` (`production` in the image) | |
| `TRUST_PROXY` | `0` | Number of reverse proxies in front of the API: `1` on Railway / Fly / Render, `0` locally. Needed for correct client IPs (rate limits) and secure cookies behind HTTPS proxies. |
| `COOKIE_SECURE` | on when `NODE_ENV=production` | Login cookie only over HTTPS. Leave on in production. |
| `CORS_ORIGIN` | `http://localhost:5173` in development, off in production | Only needed when the web app runs on **another** origin. Not needed in production, where the API serves the app. |
| `STATIC_DIR` | unset (`/app/public` in the image) | Folder with the built web app (`frontend/dist`). Unset = API only (development). |
| `SHUTDOWN_TIMEOUT_MS` | `10000` | Maximum time for a graceful shutdown before the process exits anyway. |

## Dose rules

| Variable | Default | What it is |
|---|---|---|
| `MISSED_GRACE_MIN` | `60` | Minutes after the scheduled time before an unconfirmed dose becomes MISSED. |
| `ON_TIME_WINDOW_MIN` | `60` | A dose counts as "on time" if taken within this many minutes before or after its time (and before it would be MISSED). |
| `CONFIRM_EARLY_MIN` | `15` | "I took it" in the web app is accepted from this many minutes **before** the scheduled time. |
| `DOSE_HORIZON_DAYS` | `3` | How many days ahead dose events are planned. |

## Settings that are not environment variables

| Setting | Current value | Where to change it |
|---|---|---|
| Slot times (Morning, Noon, Evening, Night) | `08:00`, `13:00`, `19:00`, `22:00` by default | Per patient, in the app ("Dose times"). Defaults in `backend/src/lib/doseTimes.ts`. |
| Dispenser online window | `120` seconds (`DEVICE_ONLINE_WINDOW_SEC`) | A dispenser is "Online" when the server heard from it within this time (it sends a heartbeat every 30-60 s). `backend/src/lib/deviceStatus.ts`. Replaces the former `DEVICE_ONLINE_SEC` variable, which is no longer read. |
| Email verification link | valid 24 hours, once; a new link at most every 60 s per account (and 5 requests per 15 min per IP) | `backend/src/lib/emailVerification.ts` |
| Adherence badge colours | green at 90% or more, amber at 70% or more, red below 70% | `frontend/src/components/AdherenceBadge.tsx` |

## Notifications (optional)

| Variable | Default | What it is |
|---|---|---|
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | off | Web Push (phone notifications). Generate with `cd backend && npm run vapid`. Subject: a contact such as `mailto:team@example.org` or `https://your-site`. All three or none. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | off (`SMTP_PORT` 587) | Email to caregivers (missed dose, dispenser problem). On only when `SMTP_HOST` and `MAIL_FROM` are set. Port 587 = STARTTLS, 465 = TLS. |
| `APP_URL` | | Public address of the web app (no trailing slash), used for the link in emails. |
| `EMAIL_VERIFICATION_REQUIRED` | `false` | `true`: a new account must confirm its email address before it can sign in (a single-use link, valid 24 hours, is emailed; only a hash of it is stored). Takes effect **only when email works** (`SMTP_HOST` + `MAIL_FROM`) **and `APP_URL` is set**; otherwise the server logs a warning at startup and leaves it off, so nobody is locked out. Accounts that existed before, accounts created while it was off, admins created with `create-admin` and accounts whose password an admin reset are never held back. `false`: everything works exactly as before. |

Details: [push-notifications.md](push-notifications.md).

## First admin (production)

| Variable | What it is |
|---|---|
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Creates the first admin when the container starts, if that account does not exist yet. Password 12-72 characters. Remove `ADMIN_PASSWORD` afterwards; the account stays. |
| `ADMIN_NAME` | Display name of that admin. Default `Administrator`. |

The same variables work with `npm run create-admin` in `backend/` (or inside the container), in any
environment. The demo seed (`npm run seed`) refuses to run in production.

## Local production test (docker-compose.prod.yml)

`.env.prod.example` lists the variables for `docker compose -f docker-compose.prod.yml`. Copy it to
`.env.prod`. Besides the variables above it has `POSTGRES_PASSWORD` (password of the bundled database) and
`APP_PORT` (port on your computer, default `8080`).

## Development tools

| Variable | Used by | What it is |
|---|---|---|
| `API_TARGET` | web app dev server (`frontend/`) | Where the `/api` proxy sends requests. Default `http://localhost:4000`. |
| `API_URL` | simulator, API e2e test | Address of the API. Default `http://localhost:4000`. |
| `DEVICE_KEY` | simulator | The device key printed by `npm run seed` (required). |
| `POLL_SECONDS` | simulator | How often it asks for the schedule. Default `10`. |
| `SIM_TAKE_PROBABILITY` | simulator | Chance that the simulated patient confirms intake. Default `0.8`. |
| `SIM_TAKE_DELAY_SECONDS` | simulator | Delay before confirming, as `min-max`. Default `5-20`. |
| `E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD` | API e2e test | Admin login. Default: the seeded admin. |
| `E2E_SKIP_WAIT` | API e2e test | `1` skips the dose-timing part. |
| `E2E_SKIP_VERIFICATION` | API e2e test | `1` skips the email-verification part (which starts a second API from the checkout for a few seconds). |
| `MAIL_OUTBOX_DIR` | API (tests only) | Writes each email as a JSON file into this folder instead of sending it; counts as "email configured". Refused when `NODE_ENV=production`. The API e2e test sets it on its second API. |
| `WEB_URL`, `PREVIEW_URL` | Playwright | Web app addresses. Defaults `http://localhost:5173` and `http://localhost:4173`. |
| `PROD_URL`, `PROD_ADMIN_EMAIL`, `PROD_ADMIN_PASSWORD` | Playwright `prod` project | Production image to smoke-test. Skipped unless `PROD_URL` is set. |

On PowerShell, set a variable like this: `$env:DEVICE_KEY="dev_xxxxxxxx"; npm run simulator`.

## How the local setup fits together

- The web app talks to the API through the Vite dev proxy (`/api` -> `http://localhost:4000`), so the
  httpOnly login cookie works without any CORS setup. The API must run on port 4000, or set `API_TARGET`.
- In production the API serves the built web app itself, on one origin. This is needed because the login
  cookie is `SameSite=Lax` and the app calls relative `/api` URLs.

## Assumptions to agree with the other teams

These are not on the project poster. They are current defaults, to be agreed with the **Biomedical team**
(dose rules) and the **EEE team** (hardware):

- Grace period before a dose is MISSED (`MISSED_GRACE_MIN`, 60 min) and the "on time" window
  (`ON_TIME_WINDOW_MIN`, +/- 60 min): agree with Biomedical.
- "I took it" in the web app is accepted from 15 min before the dose (`CONFIRM_EARLY_MIN`), so a pill
  cannot be confirmed hours early by mistake. Late confirmations stay possible and count as "late".
- Adherence badge thresholds (90% / 70%): agree with Biomedical.
- How intake is confirmed (device button, sensor, or app): agree with EEE.
- Default slot times (08:00, 13:00, 19:00, 22:00) are only defaults; patients can change them.
- Hardware, connectivity, clock source and error codes are **unknown** and deliberately not assumed.
