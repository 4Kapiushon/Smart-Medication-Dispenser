# Smart Medication Dispenser (P07)

Software for the **P07 Smart Medication Dispenser**, an interdisciplinary course project at Istanbul Okan University
(Faculty of Engineering and Natural Sciences). A countertop dispenser with four compartments (Morning, Noon, Evening,
Night) reminds the patient, dispenses the dose, and reports to a web app where caregivers and doctors can follow adherence.

This repository holds the **software side**: backend API, scheduler, device API, a device simulator and the web app (installable PWA).

| Area | Owner | Where |
|---|---|---|
| Backend, database, scheduler, device API | Software | `backend/` |
| Device contract (shared with hardware team) | Software + EEE | `docs/device-api-contract.md` |
| Firmware, circuits, mechanism | EEE / Mechanical | not in this repo |
| Web app (React PWA) | Software | `frontend/` |

## Status

| Feature | State |
|---|---|
| Register / login, roles (patient, caregiver, doctor, admin), change password | built, e2e tested, **live** |
| Caregiver invite codes and care links | built, e2e tested |
| Medications, schedules, slot times (Morning/Noon/Evening/Night) | built, e2e tested |
| Dose generation, reminders, missed-dose detection | built, e2e tested |
| Early-confirmation rule (`CONFIRM_EARLY_MIN=15`) | built, tested |
| Adherence stats per day / period | built, e2e tested (late-after-missed bug fixed) |
| Admin key figures: reminder delay, API response time, adherence per patient (`/admin`) | built, tested on the live site (API median about 19 ms) |
| Device API (`schedule`, `events`, `heartbeat`) + pairing | built, e2e tested; one device per patient (409 otherwise) |
| Device simulator | built, tested against the live HTTPS deployment |
| Unit tests (`npm test` in `backend/`) | **43 passing** |
| API end-to-end test (`npm run e2e`, including the dose-timing part) | **158 checks passing** |
| Web Push (phone notifications) | built, tested on a real Android phone against the live deployment; **not yet tested on iPhone** (needs Add to Home Screen) |
| Email to caregivers | built, tested with a mocked sender only; **not tested with real SMTP** |
| React web app (PWA): patient, caregiver, doctor and admin pages | built; Playwright walkthrough passing (9 tests; the 3 phone-notification tests run only when the API has VAPID keys) |
| Production Docker image (API + web app + scheduler) + Railway deployment | deployed and running on Railway, with `/health` and UptimeRobot monitoring |
| Real hardware integration | **not done**; waiting on answers to the **[CONFIRM]** questions in [`docs/device-api-contract.md`](docs/device-api-contract.md) |
| CSV/PDF export | not built |
| Turkish UI | not planned (English only, by decision) |

Verified: everything above marked tested, on a local stack and on the live Railway deployment. Not yet verified: real dispenser hardware, push on iPhone, email over real SMTP.

### Known assumptions (to agree with the Biomedical team)

- `MISSED_GRACE_MIN=60`: a dose not confirmed within 60 minutes becomes MISSED.
- `ON_TIME_WINDOW_MIN=60`: a dose taken within 60 minutes before or after its time (and before it would be MISSED) counts as on time.
- `CONFIRM_EARLY_MIN=15`: "I took it" is accepted at most 15 minutes before the dose time.
- Adherence badge: green at 90% or more, amber at 70% or more, red below 70%.

## Quick start

Requirements: Node 20+, Docker (for PostgreSQL).

```bash
docker compose up -d db            # PostgreSQL on localhost:5432

cd backend
cp .env.example .env               # then set JWT_SECRET
npm install
npx prisma migrate dev --name init # creates tables; commit the generated prisma/migrations folder
npm run seed                       # demo users + a simulated device; prints DEVICE_KEY
npm run dev                        # API on http://localhost:4000
```

In a second terminal, run the simulated dispenser with the key printed by the seed:

```bash
cd backend
DEVICE_KEY=dev_xxxxxxxx npm run simulator
```

Within ~2 minutes the simulator dispenses the first demo dose. Check the result:

```bash
curl -s -X POST localhost:4000/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"caregiver@example.com","password":"Caregiver12345!"}'      # copy the token
curl -s localhost:4000/api/patients -H "Authorization: Bearer <token>"      # copy a patient id
curl -s localhost:4000/api/patients/<id>/adherence -H "Authorization: Bearer <token>"
```

## Run everything (development)

Four terminals, from the repository root. The web app talks to the API through the Vite dev proxy
(`/api` -> `http://localhost:4000`), so the httpOnly login cookie works without any CORS setup.

```bash
# 1. database
docker compose up -d db

# 2. API (first time: npm install, .env, prisma migrate, see Quick start)
cd backend && npm run seed && npm run dev        # http://localhost:4000, prints DEVICE_KEY

# 3. simulated dispenser, with the DEVICE_KEY printed by the seed
cd backend && DEVICE_KEY=dev_xxxxxxxx npm run simulator
#   PowerShell: $env:DEVICE_KEY="dev_xxxxxxxx"; npm run simulator

# 4. web app
cd frontend && npm install && npm run dev        # http://localhost:5173
```

Open http://localhost:5173 and sign in with a demo account (below), or create one under "Create one".
There is no demo doctor: register one, then enter an invite code that the patient creates under "Sharing".
The API must run on port 4000; another address can be set with `API_TARGET=http://host:port npm run dev`.

Frontend scripts (from `frontend/`):

| Command | What it does |
|---|---|
| `npm run dev` | dev server on :5173 with the `/api` proxy |
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint |
| `npm run build` / `npm run preview` | production build in `dist/` (with service worker) and a local preview on :4173 |
| `npm run test:e2e` | Playwright: walkthrough of every page as patient, doctor, caregivers and admin, and changing the password on the Account page (project `desktop`, dev server :5173), and phone notifications in the built app (project `pwa`, `vite preview` on :4173, started automatically). Needs steps 1-4 running and a fresh `npm run seed`; the `pwa` tests are skipped unless the API has VAPID keys. First time: `npx playwright install chromium`. About 10 logins per run; the API allows 30 per 15 min per IP, so restart the API before a third run in a row. |

In production the API serves the built web app itself (one origin), because the login cookie is
`SameSite=Lax` and the app calls relative `/api` URLs. See [Production](#production).

Tests: `npm test` (from `backend/`; unit tests, plus notifier tests against the development database that are skipped when it is not running). Type check: `npm run typecheck`. End-to-end: `npm run e2e` (see below).

Every signed-in user (patient, caregiver, doctor, admin) can change their password on the **Account** page (`/account`, link in the menu).

Demo accounts (development only, created by `npm run seed`): `admin@example.com`, `patient@example.com`,
`caregiver@example.com`. Passwords are printed by the seed script. Never use them in production.

## End-to-end test

`backend/tests/e2e.mjs` calls every endpoint of a **running** API (web API and device API), including
permission and error cases, and plays the dispenser itself. Each run creates its own users, patients and
devices with unique emails/serials; only the seeded admin account (`npm run seed`) is reused.

```bash
cd backend
npm run dev                                   # terminal 1
npm run e2e                                   # terminal 2 (API_URL defaults to http://localhost:4000)
API_URL=http://localhost:4001 npm run e2e     # another server
```

- The missed-dose part (reminder, dispensed, taken, missed, late confirmation, adherence) waits for the
  scheduler. It runs only when `MISSED_GRACE_MIN` in `backend/.env` is 5 or less (use 2, restart the API)
  and then takes about 4-5 minutes. With the default 60 it is skipped. `E2E_SKIP_WAIT=1` skips it always.
- Rate limits are per IP and kept in memory (pairing: 10 per 15 min). One run stays under them; for a
  second run within 15 minutes restart the API first.
- Admin login can be changed with `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD`.
- The test data stays in the database (development only).

## How it works

```
Web app (PWA)  --HTTPS/cookie--> Express API --> PostgreSQL
                                    ^   |
                  Dispenser/simulator   +-- scheduler (every minute): reminders, missed doses
                  --HTTPS/device key-->     (every 10 min): generate upcoming dose events
```

- A **schedule** says "medication X, slot MORNING, 1 pill, these weekdays".
- Each patient has **slot times** (e.g. MORNING = 08:00, in the patient's timezone).
- The scheduler turns schedules into concrete **dose events** (UTC timestamps) for the next days.
- A dose goes `SCHEDULED -> DISPENSED -> TAKEN`, or becomes `MISSED` when nobody confirms within the grace period, or `ERROR`.
- Adherence = doses taken on time / (taken + late + missed). Device errors and still-open doses are not counted against the patient.
- The dispenser **pulls** its schedule and **pushes** events. It keeps working offline. Events are safe to repeat.

## API overview

Web app, prefix `/api`, JWT in an httpOnly cookie or `Authorization: Bearer`:

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/register`, `/auth/login`, `/auth/logout` | public; roles PATIENT, CAREGIVER, DOCTOR |
| GET | `/auth/me` | |
| POST | `/auth/change-password` | signed in, any role: `{ currentPassword, newPassword }`; new password 12-72 characters and different from the current one; 400 "Current password is wrong"; 204 on success; rate limited like login (30 per 15 min per IP). Other open sessions stay signed in until their token expires |
| GET / POST | `/patients` | POST: caregiver registers a relative |
| GET | `/patients/:id` | |
| GET / PUT | `/patients/:id/slot-times` | `{ "MORNING": "08:00", ... }` |
| POST | `/patients/:id/invite` | returns a one-time code |
| POST | `/care-links/accept` | caregiver/doctor enters the code |
| GET | `/patients/:id/care-links` | |
| DELETE | `/care-links/:id` | |
| GET / POST | `/patients/:id/medications` | |
| PUT / DELETE | `/medications/:id` | PUT: `null` (or `""`) clears `strength`, `instructions`, `compartmentSlot`; delete = soft delete (history is kept) |
| GET / POST | `/medications/:id/schedules` | |
| PUT / DELETE | `/schedules/:id` | |
| GET | `/patients/:id/doses?from=&to=` | |
| POST | `/doses/:id/confirm` | manual "I took it"; refused (400) more than `CONFIRM_EARLY_MIN` minutes before the dose |
| GET | `/config` | public: `{ confirmEarlyMin, onTimeWindowMin, missedGraceMin }` (the web app shows "I took it" from these) |
| GET | `/admin/kpis` | admin only: reminder delay and API response time (median, p95) and adherence per patient, last 7 days |
| GET | `/admin/users` | admin only (403 otherwise): `id, name, email, role, createdAt, mustChangePassword`; never the password hash |
| POST | `/admin/users/:id/reset-password` | admin only: sets a random 20-character temporary password, returns it **once** (`temporaryPassword`), stores only its hash and writes an `[audit]` line to the server log (admin id, user id, time; never the password). Not for the admin's own account (400: use Change password). The user must then change it: until then every `/api` route except `/api/auth/*` answers 403 "Password change required", and the web app opens the Account page |
| GET | `/patients/:id/adherence?days=7` | |
| POST | `/devices` | admin registers a device, key shown once |
| POST | `/devices/pair` | `{ serial, pairingCode, patientId }`; one device per patient (409 if another is paired) |
| GET | `/patients/:id/device` | paired, online, last seen |
| DELETE | `/patients/:id/device` | unpair (edit access); returns a NEW pairing code once |
| GET | `/notifications`, POST `/notifications/:id/read` | |
| GET | `/push/public-key` | public: `{ publicKey }` (VAPID), `null` when Web Push is off |
| POST / DELETE | `/push/subscribe` | POST the browser's `PushSubscription.toJSON()`; DELETE `{ endpoint }` |
| GET / PUT | `/notification-settings` | `{ pushEnabled, emailEnabled }` per user, plus what the server supports |

Dispenser, prefix `/device/v1`, header `X-Device-Key`: `GET /schedule`, `POST /events`, `POST /heartbeat`.
Full contract and open questions for the hardware team: [`docs/device-api-contract.md`](docs/device-api-contract.md).

## Phone notifications (Web Push) and email

Every notification is stored in the app (bell icon). On top of that, `backend/src/services/notifier.ts`
sends it in the background:

- **Web Push** to every phone/browser where the user tapped "Turn on phone notifications"
  (Notifications > Notification settings). Reminders go to the patient, missed doses and dispenser
  problems to caregivers. Tapping the notification opens the app on the right page. Subscriptions
  that the push service reports as gone (HTTP 404/410) are deleted. A failing push service is logged
  and never stops the scheduler or the dispenser's request.
- **Email** only for `MISSED_DOSE` and `DEVICE_ERROR`, only to caregivers, only when SMTP is configured.
- Each user can switch push and email off on the settings page (`pushEnabled`, `emailEnabled` on the user).

Set up (backend):

```bash
cd backend
npm run vapid          # prints VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT: paste into .env
# optional email: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM, APP_URL (see .env.example)
```

Generate the keys once per environment and keep the private key secret. New keys invalidate all
existing subscriptions (everyone has to turn notifications on again).

Notes for users:

- **iPhone / iPad (iOS 16.4+): open the app in Safari, tap Share > "Add to Home Screen", open it from the
  new icon, then turn notifications on.** In a normal Safari tab iOS offers no Web Push at all; the app says so.
- Push needs HTTPS (or `localhost`) and the built app: the development server (`npm run dev`) has no
  service worker, so the button explains that instead. Use `npm run build && npm run preview`.
- If the user blocked notifications, the app explains how to allow them again in the browser settings.
- Signing out turns push off on that device, so a shared phone does not get the previous user's alerts.

What was verified and what was not:

- Verified automatically: subscribe/unsubscribe/settings API (API e2e), delivery rules with a mocked push
  sender and mail sender (which users get push, who gets email, 404/410 cleanup, failures do not break the
  scheduler; `tests/push.test.ts`, `tests/notifier.db.test.ts`), the real `web-push` library attempting a
  send and failing safely, and in Chromium: the button states (off, on, blocked, unsupported, iPhone
  without Home Screen), and the service worker receiving a push and showing the notification.
- **Not verified:** delivery through a real push service (Google FCM, Mozilla, Apple) to a real phone,
  the notification tap opening the app, Safari/iOS behaviour after "Add to Home Screen", and real email
  through an SMTP server. Headless test browsers cannot subscribe to a push service, so the browser's
  `PushManager.subscribe` is stubbed in the Playwright test. Please try it on an Android phone (Chrome) and
  an iPhone (Home Screen app) over HTTPS before relying on it, and report what happens.

## Production

One Docker image (`Dockerfile`, multi-stage) runs the API, the scheduler and the built web app on one
HTTPS origin. On start it applies database migrations (`prisma migrate deploy`) and, if `ADMIN_EMAIL`
and `ADMIN_PASSWORD` are set, creates the first admin. **The host must be always on**, because the
scheduler runs inside the server.

- Step-by-step guide for Railway (or Fly.io), every environment variable, health checks, graceful
  shutdown: [`docs/deployment.md`](docs/deployment.md)
- Local production test: `docker compose -f docker-compose.prod.yml --env-file .env.prod up --build`
  (copy `.env.prod.example` first), then open http://localhost:8080
- Admin account in any environment (the demo seed refuses production):
  `ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run create-admin` (from `backend/`, or inside the container)
- How to measure each poster KPI: [`docs/kpi-measurement.md`](docs/kpi-measurement.md)
- Pilot with users (candy/placebo only): [`docs/user-test-plan.md`](docs/user-test-plan.md)

## Assumptions to confirm (not on the project poster)

- Grace period before a dose is `MISSED` (60 min) and the "on time" window (+/- 60 min): agree with Biomedical.
- "I took it" in the web app is accepted from 15 min before the dose (`CONFIRM_EARLY_MIN`), so a pill cannot be
  confirmed hours early by mistake. Late confirmations stay possible and count as "late".
- How intake is confirmed (device button, sensor, or app): agree with EEE.
- Default slot times (08:00, 13:00, 19:00, 22:00) are only defaults; patients can change them.
- Hardware, connectivity, clock source and error codes are **unknown** and deliberately not assumed.

## Security notes

Passwords hashed with bcrypt, role and ownership checks on every patient route (no access returns 404), per-device API
keys stored only as hashes, rate limiting on login, pairing and device routes, input validation with zod.
Admins can reset a user's password (Administration → Users): the temporary password is shown once, works until the user
picks a new one, and each reset is written to the server log as an `[audit]` line without the password.
This is a **university prototype and not a certified medical device**. Use fake data only. Ask your supervisor which
privacy rules (KVKK / GDPR) apply before using real patient data.

## Next steps

1. Run the quick start, fix whatever breaks, commit the Prisma migration.
2. Send `docs/device-api-contract.md` to the EEE team and collect answers to the open questions.
3. Turkish translation (`frontend/src/i18n/tr.ts`) and usability tests with elderly users.
4. Try phone notifications on real Android and iPhone devices over HTTPS (see above).
5. Deploy (`docs/deployment.md`), set up UptimeRobot, agree the KPI targets and run the pilot
   (`docs/kpi-measurement.md`, `docs/user-test-plan.md`) after the supervisor has confirmed the ethics question.
