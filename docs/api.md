# API overview

The backend has two APIs:

- the **web app API** under `/api`, used by the web app and by test tools;
- the **device API** under `/device/v1`, used by the dispenser (or the simulator).

## Web app API

Prefix `/api`. A signed-in user sends a login token: either the httpOnly cookie that the web app gets on
sign-in, or an `Authorization: Bearer <token>` header (for API tools and tests). The token is a JWT
(JSON Web Token, a signed string that says who you are).

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/register`, `/auth/login`, `/auth/logout` | public; roles PATIENT, CAREGIVER, DOCTOR. With `EMAIL_VERIFICATION_REQUIRED` in effect, register answers `201 { verificationRequired: true, email }` without signing in, and login of an unconfirmed account (correct password only) answers `403 { code: "EMAIL_NOT_VERIFIED" }` |
| POST | `/auth/verify-email` | public: `{ token }` from the emailed link; `200 { verified: true }`; a used, replaced, unknown or expired (24 h) token answers `400 { code: "INVALID_TOKEN" }` |
| POST | `/auth/resend-verification` | public: `{ email }`; always `202` with the same message, whether or not the address has an account (one email per account per 60 s, 5 requests per 15 min per IP) |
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
| GET | `/patients/:id/device` | `paired`, `status` (`online` / `offline` / `unpaired`), `online`, `secondsSinceSeen` (null if never seen), `onlineWindowSec` (120), `serial`, `lastSeenAt`, `firmwareVersion`. Online = heard from within 120 s, decided by the server |
| DELETE | `/patients/:id/device` | unpair (edit access); returns a NEW pairing code once |
| GET | `/notifications`, POST `/notifications/:id/read` | |
| GET | `/push/public-key` | public: `{ publicKey }` (VAPID), `null` when Web Push is off |
| POST / DELETE | `/push/subscribe` | POST the browser's `PushSubscription.toJSON()`; DELETE `{ endpoint }` |
| GET / PUT | `/notification-settings` | `{ pushEnabled, emailEnabled }` per user, plus what the server supports |

Access rules: role and ownership are checked on every patient route. A user without access to a patient
gets 404, so patient ids cannot be guessed.

## Device API

Prefix `/device/v1`, header `X-Device-Key` (the per-device key that an admin gets once when registering the
dispenser): `GET /schedule`, `POST /events`, `POST /heartbeat`.

Full contract and open questions for the hardware team: [device-api-contract.md](device-api-contract.md).

## Try it with curl

With the local stack running (see the [README quick start](../README.md#quick-start)). Use one of the demo
accounts that `npm run seed` prints.

```bash
curl -s -X POST localhost:4000/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"<demo email>","password":"<demo password>"}'                  # copy the token
curl -s localhost:4000/api/patients -H "Authorization: Bearer <token>"      # copy a patient id
curl -s localhost:4000/api/patients/<id>/adherence -H "Authorization: Bearer <token>"
```

Use the caregiver account to see a patient's adherence. Within about 2 minutes of starting the simulator,
it dispenses the first demo dose.
