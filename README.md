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
| Register / login, roles (patient, caregiver, doctor, admin) | built, **not yet run** |
| Caregiver invite codes and care links | built, not yet run |
| Medications, schedules, slot times (Morning/Noon/Evening/Night) | built, not yet run |
| Dose generation, reminders, missed-dose detection | built, not yet run |
| Adherence stats per day / period | built, not yet run |
| Admin key figures: reminder delay, API response time, adherence per patient (`/admin`) | built, e2e tested |
| Device API (`schedule`, `events`, `heartbeat`) + pairing | built, not yet run |
| Device simulator | built, not yet run |
| Unit tests for time zones, dose times, device state rules | **12 passing** |
| Web Push / email delivery | **not built**: notifications are stored in-app only (see `services/notifier.ts`) |
| React web app (PWA): patient, caregiver, doctor and admin pages | built; browser walkthrough passing (`npm run test:e2e`) |
| CSV/PDF export | not built |
| Web Push in the PWA, Turkish UI | not built (all texts are in `frontend/src/i18n/en.ts`, ready for `tr.ts`) |

"Not yet run" means the code was written without being able to install dependencies or start a database. Run the quick start below and report any error.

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
| `npm run test:e2e` | Playwright walkthrough of every page as patient, doctor, caregivers and admin. Needs steps 1-4 running and a fresh `npm run seed`. First time: `npx playwright install chromium`. It uses ~8 logins; the API allows 30 per 15 min per IP, so restart the API before a fourth run in a row. |

In production the web app and the API must share one origin (e.g. a reverse proxy that serves `frontend/dist`
and forwards `/api` to the backend), because the login cookie is `SameSite=Lax` and the app calls relative `/api` URLs.

Tests: `npm test` (from `backend/`). Type check: `npm run typecheck`. End-to-end: `npm run e2e` (see below).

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
| GET | `/patients/:id/adherence?days=7` | |
| POST | `/devices` | admin registers a device, key shown once |
| POST | `/devices/pair` | `{ serial, pairingCode, patientId }`; one device per patient (409 if another is paired) |
| GET | `/patients/:id/device` | paired, online, last seen |
| DELETE | `/patients/:id/device` | unpair (edit access); returns a NEW pairing code once |
| GET | `/notifications`, POST `/notifications/:id/read` | |

Dispenser, prefix `/device/v1`, header `X-Device-Key`: `GET /schedule`, `POST /events`, `POST /heartbeat`.
Full contract and open questions for the hardware team: [`docs/device-api-contract.md`](docs/device-api-contract.md).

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
This is a **university prototype and not a certified medical device**. Use fake data only. Ask your supervisor which
privacy rules (KVKK / GDPR) apply before using real patient data.

## Next steps

1. Run the quick start, fix whatever breaks, commit the Prisma migration.
2. Send `docs/device-api-contract.md` to the EEE team and collect answers to the open questions.
3. Turkish translation (`frontend/src/i18n/tr.ts`) and usability tests with elderly users.
4. Web Push and email delivery inside `services/notifier.ts`.
