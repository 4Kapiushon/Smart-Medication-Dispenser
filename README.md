# Smart Medication Dispenser (P07)

A countertop pill dispenser with a web app that reminds patients to take their medication and lets
caregivers and doctors follow how well they keep to the plan. It is an interdisciplinary course project
(P07) at Istanbul Okan University, Faculty of Engineering and Natural Sciences.

**Live demo:** https://smart-medication-dispenser-production.up.railway.app

This repository holds the software. The firmware, circuits and mechanism are built by the EEE and
Mechanical teams and are not in this repository.

## What it does

- **The dispenser** has four compartments: Morning, Noon, Evening and Night. At each dose time it releases
  the pills and reports to the server.
- **Patients** see today's doses, get a reminder on their phone, and tap "I took it". They can change their
  dose times and share their data with family or a doctor.
- **Caregivers** join a patient with an invite code. They follow how often doses are taken and get an alert
  when a dose is missed or the dispenser has a problem.
- **Doctors** join with an invite code too and follow their patients' adherence over time.
- **Admins** register new dispensers, see key figures (reminder delay, response time, adherence), and can
  reset a user's password.
- **Everyone** can change their password on the Account page. The web app can be installed on a phone like
  an app.

## Project status

| Group | What |
|---|---|
| Working and tested | Accounts and roles, sharing, medications and dose times, reminders, missed-dose detection, adherence statistics, admin page, device API with the simulated dispenser, push notifications on Android, live deployment on Railway |
| Needs real-world testing | Real dispenser hardware, push notifications on iPhone, email through a real mail server |
| Not done | CSV/PDF export, real hardware integration (waiting on answers to the open hardware questions) |

Test results with dates: [docs/testing.md](docs/testing.md).

## Quick start

You need Node 20 or newer and Docker (for the PostgreSQL database).

```bash
docker compose up -d db          # 1. database on localhost:5432

cd backend                       # 2. API, in a first terminal
cp .env.example .env             #    then set JWT_SECRET in .env
npm install
npx prisma migrate deploy        #    creates the tables
npm run seed                     #    demo data; prints the demo accounts and a DEVICE_KEY
npm run dev                      #    http://localhost:4000

cd frontend                      # 3. web app, in a second terminal
npm install
npm run dev                      #    open http://localhost:5173

cd backend                       # 4. optional: a simulated dispenser, in a third terminal
DEVICE_KEY=dev_xxxxxxxx npm run simulator
```

**Demo accounts (local development only):** the seed prints an admin, a patient and a caregiver account
with their passwords. Never use them on a real server. There is no demo doctor: register one, then enter
an invite code that the patient creates under "Sharing". More options: [docs/configuration.md](docs/configuration.md).

## How it works

```
Web app (PWA)  --HTTPS/cookie--> Express API --> PostgreSQL
                                    ^   |
                  Dispenser/simulator   +-- scheduler (every minute): reminders, missed doses
                  --HTTPS/device key-->     (every 10 min): generate upcoming dose events
```

A **schedule** says "medication X, Morning slot, 1 pill, these weekdays". Each patient has **slot times**
(for example Morning = 08:00 in their time zone). The scheduler turns schedules into **dose events** (exact
times, stored in UTC) for the next days. The dispenser pulls its schedule, keeps working offline, and sends events that are safe to
repeat.

Each dose event has a status:

| Status | Meaning |
|---|---|
| `SCHEDULED` | Planned, not due yet. |
| `DISPENSED` | The dispenser released the pills. **Dispensed is not taken:** the patient has not confirmed yet. |
| `TAKEN` | The patient confirmed, on the device or with "I took it" in the app. |
| `MISSED` | Nobody confirmed within the grace period. A later confirmation still counts, as "late". |
| `ERROR` | The dispenser reported a problem. Not counted against the patient. |
| `SKIPPED` | Reserved for doses that should not count. Nothing sets it yet. |

Usual path: `SCHEDULED -> DISPENSED -> TAKEN`. Adherence = doses taken on time / (on time + late + missed).

## Settings you can change

These are current defaults, **to agree with the Biomedical team**.

| Setting | Value | What it means |
|---|---|---|
| `MISSED_GRACE_MIN` | 60 | Minutes after the dose time before an unconfirmed dose becomes missed. |
| `ON_TIME_WINDOW_MIN` | 60 | A dose taken up to 60 minutes before or after its time counts as on time. |
| `CONFIRM_EARLY_MIN` | 15 | "I took it" is accepted at most 15 minutes before the dose time. |
| Slot times | 08:00, 13:00, 19:00, 22:00 | Default Morning, Noon, Evening and Night times. Each patient can change them in the app. |
| Adherence badge | 90% / 70% | Green at 90% or more, amber at 70% or more, red below 70%. |
| Dispenser online window | 120 s | The dispenser shows as "Online" if it was heard from in the last 2 minutes (it reports every 30-60 s). |
| `EMAIL_VERIFICATION_REQUIRED` | off | When on, new accounts must confirm their email (link valid 24 hours) before signing in. Needs a working mail server and `APP_URL`; otherwise it stays off. Existing accounts are not affected. |

All settings: [docs/configuration.md](docs/configuration.md).

## Documentation

- [API overview](docs/api.md): every endpoint of the web app API and the device API.
- [Device API contract](docs/device-api-contract.md): the agreement between the software and EEE (hardware)
  teams, with open questions.
- [Testing](docs/testing.md): unit, API end-to-end and browser tests, latest results.
- [Configuration](docs/configuration.md): all environment variables and assumptions.
- [Push notifications and email](docs/push-notifications.md): setup and what was verified.
- [Deployment](docs/deployment.md): Railway step by step, health checks, monitoring.
- [KPI measurement](docs/kpi-measurement.md) and [pilot user test plan](docs/user-test-plan.md).

Code: `backend/` (API, scheduler, device API, simulator) and `frontend/` (web app).

## Roadmap

1. Get answers to the open questions in the device API contract from the EEE team, then connect the real
   dispenser.
2. Test push notifications on an iPhone (Home Screen app) and email through a real mail server.
3. Agree the KPI targets and the settings above with the Biomedical team.
4. Run the pilot with users, including usability tests with elderly users, after the supervisor has
   confirmed the ethics question.
5. CSV/PDF export.

## Safety and security

This is a **university prototype, not a certified medical device**, and not medical advice. Use fake data
only. Ask your supervisor which privacy rules (KVKK / GDPR) apply before using real patient data.

Security in short: passwords are stored as bcrypt hashes, every patient route checks role and ownership,
dispenser keys are stored only as hashes, sign-in, pairing and device routes are rate limited, and all
input is validated. Admin password resets are written to an audit log without the password.
