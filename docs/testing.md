# Testing

How the software is tested, the latest results, and what has not been verified yet.

## Latest results

Measured on **2026-12-05** on a local stack (never against production), with the code that is now on
`main` (commit `6c85fb6`; the end-to-end and Playwright runs were done on the `feat/admin-users` branch,
which has exactly the same files).

| Test | Result |
|---|---|
| Unit tests (`npm test` in `backend/`) | **47 passed**, 0 failed |
| API end-to-end test (`npm run e2e`, with `MISSED_GRACE_MIN=2` so the dose-timing part runs) | **180 checks passed**, 0 failed |
| Playwright, project `desktop` | **10 passed** |
| Playwright, project `pwa` (phone notifications) | 3 skipped: they run only when the API has VAPID keys |
| Type check and lint (`npm run typecheck`, `npm run lint`) | pass |

Measured by the team on the live Railway site, 2026-12-05: API response time median about **19 ms**
(Administration page, key figures).

## Feature status in detail

| Feature | State |
|---|---|
| Register / login, roles (patient, caregiver, doctor, admin), change password | built, e2e tested, **live** |
| Admin user list and password reset (forced change at next sign-in) | built, e2e and Playwright tested |
| Caregiver invite codes and care links | built, e2e tested |
| Medications, schedules, slot times (Morning/Noon/Evening/Night) | built, e2e tested |
| Dose generation, reminders, missed-dose detection | built, e2e tested |
| Early-confirmation rule (`CONFIRM_EARLY_MIN=15`) | built, tested |
| Adherence stats per day / period | built, e2e tested (late-after-missed bug fixed) |
| Admin key figures: reminder delay, API response time, adherence per patient (`/admin`) | built, tested on the live site |
| Device API (`schedule`, `events`, `heartbeat`) + pairing | built, e2e tested; one device per patient (409 otherwise) |
| Device simulator | built, tested against the live HTTPS deployment |
| Web Push (phone notifications) | built, tested on a real Android phone against the live deployment; **not yet tested on iPhone** (needs Add to Home Screen) |
| Email to caregivers | built, tested with a mocked sender only; **not tested with real SMTP** |
| React web app (PWA): patient, caregiver, doctor and admin pages | built; Playwright walkthrough passing |
| Production Docker image (API + web app + scheduler) + Railway deployment | deployed and running on Railway, with `/health` and UptimeRobot monitoring |
| Real hardware integration | **not done**; waiting on answers to the **[CONFIRM]** questions in [device-api-contract.md](device-api-contract.md) |
| CSV/PDF export | not built |
| Turkish UI | not planned (English only, by decision) |

**Not yet verified:** real dispenser hardware, push on iPhone, email over real SMTP.
Details for notifications: [push-notifications.md](push-notifications.md).

## Commands

From `backend/`:

| Command | What it does |
|---|---|
| `npm test` | Unit tests, plus notifier tests against the development database (skipped when it is not running) |
| `npm run typecheck` | TypeScript check |
| `npm run e2e` | API end-to-end test against a **running** API (see below) |

From `frontend/`:

| Command | What it does |
|---|---|
| `npm run dev` | Dev server on :5173 with the `/api` proxy |
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint |
| `npm run build` / `npm run preview` | Production build in `dist/` (with service worker) and a local preview on :4173 |
| `npm run test:e2e` | Playwright browser tests (see below) |

## Unit tests

`npm test` in `backend/`. They cover time zones, dose times, device state rules, the change-password and
admin-reset rules, and notification delivery with mocked senders. The notifier tests use the development
database and are skipped when it is not running.

## API end-to-end test

`backend/tests/e2e.mjs` calls every endpoint of a **running** API (web API and device API), including
permission and error cases, and plays the dispenser itself. Each run creates its own users, patients and
devices with unique emails and serials. Only the seeded admin account (`npm run seed`) is reused.

```bash
cd backend
npm run dev                                   # terminal 1
npm run e2e                                   # terminal 2 (API_URL defaults to http://localhost:4000)
API_URL=http://localhost:4001 npm run e2e     # another server
```

- **Dose-timing checks need `MISSED_GRACE_MIN=2`.** The missed-dose part (reminder, dispensed, taken,
  missed, late confirmation, adherence) waits for the scheduler. It runs only when `MISSED_GRACE_MIN` is
  5 or less: set it to 2 in `backend/.env` (or in the environment of both the API and the test) and
  restart the API. It then takes about 4-5 minutes. With the default 60 it is skipped.
  `E2E_SKIP_WAIT=1` always skips it.
- Rate limits are per IP and kept in memory (login: 30 per 15 min, pairing: 10 per 15 min). One run stays
  under them. For a second run within 15 minutes, restart the API first.
- The admin login can be changed with `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD` (default: the seeded admin).
- Every response is checked for a password hash: none may ever contain one.
- The test data stays in the database, so run it against a development database only. **Never run it
  against the live site**: it would fill the production database with test data.

## Playwright browser tests

`npm run test:e2e` in `frontend/`. Projects:

- `desktop`: walkthrough of every page as patient, doctor, caregivers and admin, changing the password on
  the Account page, and the admin password reset. Uses the dev server on :5173.
- `pwa`: phone notifications in the **built** app, served by `vite preview` on :4173 (started automatically).
  Skipped unless the API has VAPID keys. Headless test browsers cannot subscribe to a real push service,
  so `PushManager.subscribe` is stubbed here.
- `prod`: smoke test of the production Docker image for every role. Skipped unless `PROD_URL` is set (see
  [deployment.md](deployment.md)).

Before running:

1. Start the database, the API and the web app (see the [README quick start](../README.md#quick-start)).
2. Run a fresh `npm run seed` in `backend/`.
3. First time only: `npx playwright install chromium`.

A run uses about 10 logins. The API allows 30 per 15 minutes per IP, so restart the API before a third
run in a row. Screenshots of every page are saved in `frontend/test-results/shots/`.
