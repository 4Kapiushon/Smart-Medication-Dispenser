# Device API contract (DRAFT v0.1)

Purpose: the single agreement between the **dispenser firmware (EEE)** and the **server (Software)**.
Status: **proposal from the software side.** Every item marked **[CONFIRM]** needs an answer from the
hardware team before it is final. Nothing here assumes a specific microcontroller.

## Principles

1. The dispenser **pulls** its schedule from the server over HTTPS (polling). The server never needs to reach into the device.
2. The dispenser **keeps working offline**: it stores the last schedule it received and uploads events when the connection returns.
3. Every event is **safe to repeat**. If an upload fails, retry it; the server ignores duplicates.
4. All timestamps are **UTC, ISO-8601** (`2026-12-05T05:00:00Z`). The device never needs timezone logic. **[CONFIRM]** the device has a trustworthy clock (NTP or RTC).

## Authentication

Header on every request: `X-Device-Key: dev_<random>`.
The key is generated when the device is registered by an admin (shown once) and flashed into the firmware configuration. **[CONFIRM]** where the firmware can store a secret.

Base URL: `https://<server>/device/v1` (HTTPS only in production). **[CONFIRM]** the device can do TLS/HTTPS.

## Pairing (web app side, for reference)

The device itself never pairs; a user does it in the web app with the serial and the pairing code
(printed on the box).

- **One device per patient** (patient safety: two paired devices would both release the same dose).
  `POST /api/devices/pair` returns `409` "This patient already has a paired device. Unpair it first."
  when the patient already has a different device. Pairing the same device with the same patient again is OK.
- A pairing code works once. `DELETE /api/patients/:id/device` unpairs and issues a **new** pairing code,
  shown once in the response, so the device can be paired again (same or another patient).
- After unpairing, the device keeps authenticating with its key, but `GET /schedule` and `POST /events`
  return `409` and the heartbeat says `"paired": false` until it is paired again. The firmware should then
  stop dispensing from its cached schedule. **[CONFIRM]** what the device shows in this state.

## Endpoints

### `GET /device/v1/schedule?hours=48`
Doses the device should handle (status `SCHEDULED` or `DISPENSED`), oldest first.

```json
{
  "serverTime": "2026-12-05T04:59:58.120Z",
  "doses": [
    {
      "doseId": "7c1f0d1e-...",
      "scheduledAt": "2026-12-05T05:00:00.000Z",
      "status": "SCHEDULED",
      "slot": "MORNING",
      "amount": 1,
      "medication": "Demo pill A",
      "strength": "10 mg"
    }
  ]
}
```
`slot` is one of `MORNING | NOON | EVENING | NIGHT` (the four compartments on the poster). **[CONFIRM]** how `slot` and `amount` map to the physical mechanism (one pill per release? several?).

Returns `409` while the device is not paired with a patient.

### `POST /device/v1/events`
Report what happened to one dose.

```json
{ "doseId": "7c1f0d1e-...", "type": "dispensed", "ts": "2026-12-05T05:00:04Z" }
```

| `type` | Meaning | Extra fields |
|---|---|---|
| `dispensed` | Medication was released | |
| `taken` | Intake confirmed on the device | |
| `missed` | Device gave up on this dose | |
| `error` | Mechanical/sensor problem | `errorCode` (string, <= 50 chars) |

Response: `{ "applied": true, "status": "DISPENSED" }`. `applied: false` means the server already had that information (a retry); this is **not** an error. **[CONFIRM]** the list of error codes (e.g. jam, empty compartment, low battery) with the Mechanical and EEE teams.

**How is "taken" confirmed? [CONFIRM]** Options: a button on the device, a sensor that detects the pill being removed, or only through the web app. Software cannot claim a sensor exists until EEE confirms it. Until then `dispensed` does **not** count as taken.

### `POST /device/v1/heartbeat`
"I am alive". Send every 30-60 s or with each schedule poll; **30 s is recommended**. The website shows the
dispenser as offline when it has heard nothing for 120 s, so at 60 s a single missed heartbeat can already
show it as offline for a moment.

```json
{ "firmwareVersion": "0.3.1", "message": "optional free text for the log" }
```
Response: `{ "serverTime": "...", "paired": true }`. Use `serverTime` to sanity-check the device clock.

## What the server does with events

```
SCHEDULED --dispensed--> DISPENSED --taken--> TAKEN
SCHEDULED/DISPENSED --(no confirmation within MISSED_GRACE_MIN)--> MISSED
SCHEDULED/DISPENSED --error--> ERROR
MISSED/ERROR --taken--> TAKEN (late confirmation is accepted and counted as "late")
```
Defaults (assumptions, to be agreed with Biomedical): grace period 60 min, "on time" window +/- 60 min.

## Errors

| Status | Meaning |
|---|---|
| 400 | Malformed body |
| 401 | Missing or wrong `X-Device-Key` |
| 404 | `doseId` is not one of this patient's doses |
| 409 | Device not paired |
| 429 | Too many requests (limit: 300/min) |
| 5xx | Server problem: **retry later**, keep the event queued |

## Open questions for the hardware team

1. Microcontroller and connectivity (Wi-Fi? other?), TLS support, clock source.
2. How is intake confirmed (button / sensor / app only)?
3. Can the device store the schedule offline, and for how many hours?
4. Which events can it detect (jam, empty compartment, door open, ...)? Agree the error codes.
5. What does the display/buzzer/LED need from the server (text to show, patient name, ...)?
6. Is a remote command needed (e.g. "dispense now")? Not in v0.1. It would add `GET /device/v1/commands`.
