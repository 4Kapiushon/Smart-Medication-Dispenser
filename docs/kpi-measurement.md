# How to measure the poster KPIs

For each KPI: what it means, how to measure it, where the numbers come from, what counts as success,
and whether software can measure it alone.

**Targets:** use the targets printed on the project poster. Where this file gives a number, it is a
**proposal** for the team to confirm (or replace) before the pilot, not a decided value. Write the agreed
targets into the table at the end before any measurement starts, so nobody picks the target after seeing
the result.

| KPI | Software alone? | Main source |
|---|---|---|
| Dispensing accuracy | **No**: needs observation of the hardware | bench test sheet + device events |
| Reminder success rate | Partly: "sent on time" yes, "seen by the user" no | database + pilot questionnaire |
| Adherence increase | **No**: needs a baseline without the device | pilot: diary (baseline) + app (device week) |
| Satisfaction | **No** | pilot questionnaire |
| Uptime | Yes, with an external monitor | UptimeRobot on `/health` |
| Response time | Yes | `/admin` page + UptimeRobot |
| Cost per unit | **No** | bill of materials + hosting invoice |

SQL below runs in `psql` against the database (`docker compose exec db psql -U dispenser dispenser`
locally; Railway: *Postgres* service > *Data* / *Connect*). Replace the dates with the measurement period
(UTC).

---

## 1. Dispensing accuracy

**Definition.** Share of dispense attempts where the dispenser released **exactly the planned number of
pills from the planned compartment** at the planned time.

`accuracy % = correct dispenses / all dispense attempts × 100`

**How to measure.** A bench test by the Mechanical/EEE team, with candy or placebo pills only:

1. Fill all four compartments. Plan at least 25 doses per compartment (100 in total), including doses
   of 2 pills, using a test patient whose dose times are a few minutes apart.
2. For every dose an observer writes down: compartment, pills expected, pills that came out, jam (yes/no).
3. A dispense is *correct* only if the right number came out of the right compartment with no help.

The software contributes the event log, which shows what the device *reported*:

```sql
-- what the dispenser reported for the test patient
SELECT d."scheduledAt", s.slot, s."doseAmount", d.status, d."dispensedAt", d."errorCode"
FROM "DoseEvent" d JOIN "Schedule" s ON s.id = d."scheduleId"
WHERE d."patientId" = '<test patient id>' AND d."scheduledAt" BETWEEN '2026-12-01' AND '2026-12-08'
ORDER BY d."scheduledAt";

-- error codes reported by dispensers
SELECT "errorCode", count(*) FROM "DoseEvent" WHERE status = 'ERROR' GROUP BY 1 ORDER BY 2 DESC;
```

**Why software cannot measure it alone.** The server only knows that the device *said* "dispensed". It
cannot see how many pills fell or from which compartment (no sensor for that is confirmed; see
`docs/device-api-contract.md`, open questions).

**Success (proposal):** ≥ 98 % correct over ≥ 100 attempts, and every failure reported by the device as
an `error` event (no silent failures).

---

## 2. Reminder success rate

**Definition.** Share of due doses for which a reminder was sent **within 2 minutes** of the planned time.

The server sends the app reminder (in-app + Web Push) when a dose becomes due and is still `SCHEDULED`.
Two cases get no app reminder by design and are excluded: doses the dispenser had already released
(the device itself alerts), and patients without their own login (their caregiver manages them).

```sql
WITH due AS (
  SELECT d.*
  FROM "DoseEvent" d JOIN "Patient" p ON p.id = d."patientId"
  WHERE d."scheduledAt" BETWEEN '2026-12-01' AND '2026-12-08'
    AND d."scheduledAt" <= now() - interval '2 minutes'                    -- only doses already due
    AND d.status <> 'SKIPPED'
    AND p."userId" IS NOT NULL                                              -- patient has a login
    AND (d."dispensedAt" IS NULL OR d."dispensedAt" > d."scheduledAt" + interval '2 minutes')
)
SELECT count(*) AS doses_needing_a_reminder,
       count(*) FILTER (WHERE "reminderSentAt" <= "scheduledAt" + interval '2 minutes') AS reminded_within_2_min,
       round(100.0 * count(*) FILTER (WHERE "reminderSentAt" <= "scheduledAt" + interval '2 minutes')
             / nullif(count(*), 0), 1) AS reminder_success_percent
FROM due;
```

The `/admin` page also shows the median and 95th percentile reminder delay for the last 7 days
(the scheduler runs once a minute, so 0-60 s is normal).

**What software cannot measure.** "Sent" is not "seen". The server does not record whether a push
reached the phone (only failures are logged as `[push] sending failed`). Measure "seen" in the pilot:
the participant ticks in the diary whether the phone or the dispenser alerted them for each dose.

**Success (proposal):** ≥ 99 % reminded within 2 minutes (server side) and ≥ 90 % of reminders noticed
by participants (pilot diary).

---

## 3. Adherence increase

**Definition (same as the app).** Adherence = doses taken on time / (on time + late + missed).
"On time" = confirmed within ±60 min of the planned time (`ON_TIME_WINDOW_MIN`) and before the dose was
marked missed. Device errors and still-open doses do not count against the patient.

**Increase** = adherence in the device week − adherence in the baseline week, in percentage points, per
participant; report every participant's pair and the median of the differences.

**How to measure.** Only in the pilot (`docs/user-test-plan.md`):

- Baseline week (no dispenser, no app): the participant takes candy "doses" from a normal weekly pill
  organiser at the planned times and writes the actual time in a paper diary. An observer counts the
  remaining candies at the end of each day.
- Device week: the dispenser and the app. Adherence comes from the app: caregiver overview, the
  `/admin` table, or `GET /api/patients/<id>/adherence?days=7`.

Use the **same** definition and the same planned times in both weeks.

**Why software cannot measure it alone.** There is no data from before the device. Also, with a handful
of participants and one week each, the result shows a direction, not statistical proof; say so on the
poster. Learning effects (week 2 is easier because it is week 2) are possible: if there are enough
participants, let half of them start with the device week.

**Success (proposal):** median increase ≥ 10 percentage points, or ≥ 90 % adherence in the device week
when the baseline is already high.

---

## 4. Satisfaction

**Definition.** "% satisfied" = share of participants who answer **4 or 5** on the overall question
("Overall, I am satisfied with the dispenser and the app", 1 = strongly disagree … 5 = strongly agree).
This is the usual "top-2-box" definition. **Agree this definition with the team before the pilot**; an
alternative is "mean of all five questions ≥ 4". The questionnaire is in `docs/user-test-plan.md`.

`% satisfied = participants answering 4 or 5 on Q1 / participants who answered Q1 × 100`

Report patients and caregivers separately, plus the number of participants (e.g. "5 of 6, 83 %").

**Why software cannot measure it.** It is an opinion; only the questionnaire measures it.

**Success (proposal):** ≥ 80 % satisfied.

---

## 5. Uptime

**Definition.** Share of time the service answered `/health` correctly during the measurement period.
`/health` also checks the database, so "up" means the app can really work.

**How to measure.** UptimeRobot (free plan): *Add New Monitor* > *HTTP(s)* >
`https://<your-domain>/health`, interval 5 minutes (keyword `"ok":true` for a strict check). After the
period, read the uptime % for exactly those dates from the monitor (or export the log). Planned
maintenance still counts as downtime unless the team agreed otherwise beforehand.

Because the scheduler runs inside the server, downtime also means missed reminders, so the host must
be always on (see `docs/deployment.md`).

**Success (proposal):** ≥ 99 % over the pilot (≈ 1 h 40 min of downtime allowed per week).

---

## 6. Response time

**Definition.** Time the server needs to answer web API requests (`/api/...`), as median and 95th
percentile (p95: 95 % of requests are faster).

**How to measure.**

- Server side: the `/admin` page shows median and p95 of all `/api` requests since the last restart
  (rolling window: last 24 h, at most 10 000 requests, kept in memory only, so a restart empties it).
  Take a screenshot at the end of the pilot, before any redeploy.
- From outside: UptimeRobot shows the response time of `/health` as seen from the internet (includes
  network time).

**Success (proposal):** server p95 < 500 ms and median < 100 ms during the pilot; UptimeRobot average
< 1 s.

---

## 7. Cost per unit

**Definition.** What one dispenser costs to build, plus its share of running costs.

`cost per unit = hardware bill of materials per unit + (monthly hosting cost × months) / number of units`

**How to measure.** The Mechanical/EEE team keeps the bill of materials (part, supplier, price, quantity,
date) for one unit; include shipping and 3D-printing material. Software adds the hosting invoice
(Railway/Fly bill per month; the database is part of it) and any domain or email service cost.

**Why software cannot measure it.** Prices are not in the system.

**Success:** below the target on the poster.

---

## Agreed targets (fill in before the pilot)

| KPI | Agreed definition (link) | Target | Agreed by / date |
|---|---|---|---|
| Dispensing accuracy | section 1 | | |
| Reminder success rate | section 2 | | |
| Adherence increase | section 3 | | |
| Satisfaction | section 4 (top-2-box?) | | |
| Uptime | section 5 | | |
| Response time | section 6 | | |
| Cost per unit | section 7 | | |
