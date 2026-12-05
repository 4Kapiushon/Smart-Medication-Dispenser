# Pilot user test plan

A small pilot to check that people can use the dispenser and the app, and to collect the KPIs that
software cannot measure alone (adherence increase, satisfaction, reminders noticed; see
`docs/kpi-measurement.md`).

> **Safety rule: candy or placebo pills only. Never real medication.** This is a university prototype,
> not a certified medical device. Participants keep taking their real medication exactly as before,
> in their usual way, and never put it into the dispenser.

> **Before recruiting anyone: ask the supervisor whether ethics committee approval is needed.** Tests
> with people, especially older adults, often need approval from the university's ethics committee,
> even with candy. Also confirm which data protection rules (KVKK) apply. Do not start until the
> supervisor has answered in writing.

## 1. Goals and questions

1. Can a patient set up and use the dispenser and the app without help after a short introduction?
2. Can a caregiver follow the patient and react to a missed dose?
3. Does adherence (taking "doses" on time) change between a week without and a week with the device?
4. How satisfied are participants (1-5 questionnaire)?
5. Do participants notice the reminders (dispenser alert and phone notification)?

## 2. Participants

- **3 to 6 pairs**: one "patient" and one "caregiver" each (e.g. a student and a family member, or two
  volunteers). Adults (18+) who can give consent themselves.
- Exclude anyone with diabetes, food allergies or dietary limits that conflict with the candy, and anyone
  who might confuse the candy with real medicine (e.g. memory problems), unless the supervisor and the
  ethics committee approve a protocol for that.
- Each patient needs a smartphone with a recent browser. On iPhone, iOS 16.4 or newer is needed for
  notifications (Add to Home Screen first).
- Participation is voluntary and unpaid (or a small, equal thank-you agreed with the supervisor).

## 3. Materials

- One dispenser per patient, paired in the app; spare unit if available.
- **Candy or placebo pills** in sealed original packages, clearly different from any real medicine the
  participant uses (different colour/shape); labelled "CANDY – NOT MEDICINE".
- A normal weekly pill organiser (baseline week) and a paper diary (template below).
- The deployed app (HTTPS URL), test accounts created by the team, the printed consent form,
  questionnaire, and a short one-page instruction sheet.
- A pseudonym list (P1, P2, … / C1, C2, …) kept separately from all results.

## 4. Schedule

| Day | What happens |
|---|---|
| Day 0 (≈ 45 min, in person) | Consent. Install: register/sign in, add to Home Screen, turn on phone notifications, pair the dispenser, enter 2-3 "doses" per day (e.g. Morning 08:00 and Evening 20:00; 1 candy each). Run the tasks in section 6 with think-aloud. |
| **Baseline week** (7 days) | **No dispenser, no app reminders.** The patient takes 1 candy from the weekly organiser at each planned time and writes the actual time in the diary. The app is not used (turn notifications off or sign out). |
| **Device week** (7 days) | Dispenser and app. The patient takes the candy from the dispenser and confirms (device or "I took it"). The caregiver follows in the app. The patient also ticks in the diary whether they noticed the dispenser and the phone alert. |
| Day 15 (≈ 20 min) | Questionnaire, short interview, return the dispenser, collect the diary. |

Use the **same planned times** in both weeks. If there are 4 or more pairs, let half of them do the device
week first (crossover), to reduce the "second week is easier" effect. One of the device-week days, the
team deliberately does not confirm one dose (with the patient's agreement) to check that the caregiver
gets the missed-dose notification.

## 5. Consent text (read aloud and sign; adapt with the supervisor)

> **Smart Medication Dispenser – pilot test (Istanbul Okan University, course project P07)**
>
> We are students testing a prototype medication dispenser and app. We ask you to use it for about two
> weeks and then answer a short questionnaire.
>
> - **You will only take candy (or placebo pills) from the dispenser. Never put real medication in it.**
>   Keep taking your real medication exactly as your doctor told you, as you do now.
> - The prototype is not a medical device. It can fail. Do not rely on it for anything important.
> - We record: the planned and actual times of the candy "doses", what the app and the dispenser logged,
>   your answers to the questionnaire, and notes from the session. We do not record your real
>   medication or any health information.
> - Your results are stored under a code (for example P3), not your name. Only the project team and the
>   supervisor see the data. It is used for the course report and poster only, and deleted when the
>   course ends ([date]). Results are reported only as group numbers or anonymous quotes.
> - The app account uses an email address. You may use a new address created only for this test.
> - Participation is voluntary. You can stop at any time, without giving a reason, and ask us to delete
>   your data until [date].
> - If you have allergies or dietary restrictions, tell us before you start.
> - Contact: [team member name, email, phone]. Supervisor: [name, email].
>
> I have read and understood this information, had the chance to ask questions, and agree to take part.
>
> Name: ____________ Signature: ____________ Date: ________
> Code (filled in by the team): ____

## 6. Tasks

Observe without helping; note time on task, errors and when help was needed. Ask the participant to
think aloud. A task counts as *completed without help* if they finish it without the observer stepping in.

**Patient**

1. Sign in on your phone and add the app to the Home Screen.
2. Turn on phone notifications.
3. Pair the dispenser with the serial number and pairing code on the box.
4. Add the medication "Test candy", 1 piece, Morning and Evening, every day.
5. Change the Evening time to 20:30.
6. When the next dose is due: take it from the dispenser and confirm it.
7. Find yesterday's doses in the history.
8. Create an invite code for your caregiver.

**Caregiver**

1. Create an account as a caregiver and connect with the invite code.
2. Open the patient: is today's dose taken?
3. Turn on phone notifications; open the notification settings and switch emails on or off.
4. When a missed-dose notification arrives: open it and find which dose was missed.
5. Read the patient's adherence for the last 7 days.

## 7. Diary (one line per planned dose)

| Date | Planned time | Actual time taken (or "not taken") | Dispenser alert noticed? (device week) | Phone notification noticed? (device week) | Note |
|---|---|---|---|---|---|
| | | | yes / no | yes / no | |

## 8. Questionnaire (end of the device week)

Answer each statement: 1 = strongly disagree, 2 = disagree, 3 = neutral, 4 = agree, 5 = strongly agree.

| # | Statement | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|
| Q1 | **Overall, I am satisfied with the dispenser and the app.** | | | | | |
| Q2 | The app was easy to use. | | | | | |
| Q3 | The reminders helped me take (or follow) the doses on time. | | | | | |
| Q4 | I trusted the dispenser to give the right dose at the right time. | | | | | |
| Q5 | I would like to use a system like this in daily life. | | | | | |

Open questions: What did you like most? What was difficult or annoying? What would you change first?

**How to compute "% satisfied".** Proposed definition: the share of participants who answer **4 or 5
on Q1** ("top-2-box"):

`% satisfied = (number of 4 and 5 answers to Q1) / (number of answers to Q1) × 100`

Report it for patients and caregivers separately and with the count (e.g. "5 of 6 participants, 83 %").
**Agree this definition with the team before the pilot** (alternative: mean of Q1-Q5 ≥ 4 per participant)
and write the agreed version into `docs/kpi-measurement.md`. Also report the median of each question.

## 9. Analysis

- **Adherence** per participant and week, using the app's definition (`docs/kpi-measurement.md` §3):
  on time = within ±60 min of the planned time. Baseline from the diary/pill count, device week from the
  app. Report both values and the difference for every participant, and the median difference.
- **Task success**: completed without help / attempted, per task; median time on task.
- **Reminders noticed**: share of device-week doses where the diary says "noticed".
- **Satisfaction**: as above.
- With 3-6 pairs, report numbers descriptively and be explicit that the sample is small; do not claim
  statistical significance.

## 10. Data handling

- Pseudonyms in every file; the name-to-code list is stored separately (password-protected) and deleted
  at the end of the course.
- Test accounts only on the team's deployment; delete them (and the database) after the analysis.
- No photos or recordings of faces without separate written consent.

## 11. Stop rules

Stop the test for a participant immediately if: any real medication ends up in the dispenser, the
participant feels unwell or uncomfortable, or the participant wants to stop. Record what happened and
inform the supervisor.
