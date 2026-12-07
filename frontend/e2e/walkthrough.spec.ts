// Clicks through every page as patient, doctor, caregivers and admin against a RUNNING stack
// with the seed data (backend `npm run seed`). Each run uses new emails, so it can be repeated;
// the auth rate limit (30 per 15 min per IP) allows about three runs in a row.
//   npm run test:e2e
import { expect, test, type Page } from '@playwright/test';

const tag = `${Date.now().toString(36)}`;
const PATIENT = { email: 'patient@example.com', password: 'Patient12345!' };
const CAREGIVER = { email: 'caregiver@example.com', password: 'Caregiver12345!' };
const ADMIN = { email: 'admin@example.com', password: 'Admin12345!' };
const SHOTS = 'test-results/shots';

const shared: { viewCode?: string; editCode?: string; relativeDeviceUrl?: string } = {};

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

async function login(page: Page, who: { email: string; password: string }) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(who.email);
  await page.getByLabel('Password').fill(who.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function register(
  page: Page,
  role: 'Patient' | 'Caregiver' | 'Doctor',
  name: string,
  email: string,
  timezone?: string,
) {
  await page.goto('/register');
  await page.getByRole('radio', { name: new RegExp(`^${role}`) }).check();
  if (timezone) await page.getByLabel('Time zone').selectOption(timezone);
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('Walkthrough123!');
  await page.getByRole('button', { name: 'Create account' }).click();
}

async function logout(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
}

test.describe.serial('walkthrough', () => {
  test('login errors are readable', async ({ page }) => {
    await login(page, { email: PATIENT.email, password: 'wrong-password' });
    await expect(page.getByRole('alert')).toContainText('Wrong email or password');
    // protected page without a session goes to the login page
    await page.goto('/app/medications');
    await expect(page).toHaveURL(/\/login$/);
    await shot(page, '00-login-error');
  });

  test('patient: today, medications, dose times, history, device, sharing, notifications', async ({ page }) => {
    await login(page, PATIENT);
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole('heading', { name: /Hello, Demo Patient/ })).toBeVisible();
    await expect(page.getByText('Times are shown in Europe/Istanbul.', { exact: false })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Today’s doses' })).toBeVisible();
    await shot(page, '01-patient-today');

    // "I took it" when a dose is due (depends on timing and on the simulator)
    const took = page.getByRole('button', { name: 'I took it' }).first();
    if (await took.isVisible()) {
      await took.click();
      await page.getByRole('button', { name: 'Yes, I took it' }).click();
      await expect(page.getByRole('status').filter({ hasText: /Marked as taken|already recorded/ })).toBeVisible();
      await shot(page, '02-patient-confirmed');
    } else {
      test.info().annotations.push({ type: 'note', description: 'no due dose to confirm at this moment' });
    }

    // medications: add, edit, schedule add/edit/remove, delete
    await page.getByRole('link', { name: 'Medications', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Medications', level: 1 })).toBeVisible();
    await page.getByRole('button', { name: '+ Add a medication' }).click();
    await page.getByLabel('Name').fill(`Walkthrough pill ${tag}`);
    await page.getByLabel('Strength').fill('5 mg');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    const card = page.getByRole('region', { name: `Walkthrough pill ${tag}` });
    await expect(card).toBeVisible();

    await card.getByRole('button', { name: 'Edit', exact: true }).first().click();
    await card.getByLabel('Strength').fill('7.5 mg');
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(card.getByRole('heading', { name: /7\.5 mg/ })).toBeVisible();

    // optional fields can be cleared again (PUT with null)
    await card.getByRole('button', { name: 'Edit', exact: true }).first().click();
    await card.getByLabel('Instructions').fill('with water');
    await card.getByLabel('Dispenser compartment').selectOption('MORNING');
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(card.getByText('Dispenser compartment: Morning')).toBeVisible();
    await expect(card.getByText('with water')).toBeVisible();
    await card.getByRole('button', { name: 'Edit', exact: true }).first().click();
    await expect(card.getByText('To remove the strength or the instructions', { exact: false })).toBeVisible();
    await card.getByLabel('Strength').fill('');
    await card.getByLabel('Instructions').fill('');
    await card.getByLabel('Dispenser compartment').selectOption('');
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(card.getByRole('heading', { name: `Walkthrough pill ${tag}`, exact: true })).toBeVisible();
    await expect(card.getByText('Dispenser compartment', { exact: false })).toHaveCount(0);
    await expect(card.getByText('with water')).toHaveCount(0);

    await card.getByRole('button', { name: '+ Add a time' }).click();
    await card.getByLabel('Time of day').selectOption('EVENING');
    await card.getByLabel('Amount (pills)').fill('2');
    await card.locator('label', { hasText: 'Sunday' }).click(); // untick Sunday
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(card.getByText(/2 pill\(s\), Evening, Mon, Tue, Wed, Thu, Fri, Sat/)).toBeVisible();

    await card.getByRole('button', { name: 'Edit', exact: true }).nth(1).click();
    await card.getByLabel('Amount (pills)').fill('3');
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(card.getByText(/3 pill\(s\), Evening/)).toBeVisible();
    await shot(page, '03-patient-medications');

    await card.getByRole('button', { name: 'Remove' }).click();
    await card.getByRole('button', { name: 'Yes, remove' }).click();
    await expect(card.getByText('No times yet', { exact: false })).toBeVisible();
    await card.getByRole('button', { name: 'Delete' }).click();
    await card.getByRole('button', { name: 'Yes, delete' }).click();
    await expect(page.getByText(`Walkthrough pill ${tag}`)).toHaveCount(0);

    // dose times
    await page.getByRole('link', { name: 'Dose times', exact: true }).click();
    const evening = page.getByLabel('Evening');
    await expect(evening).toBeVisible();
    const before = await evening.inputValue();
    await evening.fill(before === '19:00' ? '19:30' : '19:00');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Saved. Planned doses were updated.')).toBeVisible();
    await evening.fill('19:00');
    await page.getByRole('button', { name: 'Save' }).click();
    await shot(page, '04-patient-slot-times');

    // history with a date range
    await page.getByRole('link', { name: 'History', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'History' })).toBeVisible();
    await expect(page.getByRole('table')).toBeVisible();
    const from = page.getByLabel('From');
    const to = page.getByLabel('To');
    await from.fill('2026-12-10');
    await to.fill('2026-12-01');
    await page.getByRole('button', { name: 'Show' }).click();
    await expect(page.getByText('The start date must be before the end date.')).toBeVisible();
    await from.fill('2026-11-01');
    await to.fill('2026-12-31');
    await page.getByRole('button', { name: 'Show' }).click();
    await expect(page.getByRole('table')).toBeVisible();
    await shot(page, '05-patient-history');

    // device: shows the paired simulator; unpair then pair again with the new code
    await page.getByRole('link', { name: 'Dispenser', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Paired dispenser' })).toBeVisible();
    await expect(page.getByText('SIM-0001')).toBeVisible();
    // online/offline is decided by the server; the simulator may or may not be running
    await expect(page.getByTestId('device-badge')).toHaveText(/^Dispenser status: [✓✕](Online|Offline \(.+\))$/);
    await shot(page, '06-patient-device');
    await page.getByRole('button', { name: 'Unpair dispenser' }).click();
    await page.getByRole('alert').getByRole('button', { name: 'Unpair dispenser' }).click();
    const newCode = page.getByRole('status').filter({ hasText: 'New pairing code' }).locator('strong');
    await expect(newCode).toBeVisible();
    const code = (await newCode.textContent())!.trim();
    await expect(page.getByText('No dispenser is paired yet.')).toBeVisible();
    // wrong code: readable API error
    await page.getByLabel('Serial number').fill('SIM-0001');
    await page.getByLabel('Pairing code').fill('WRONG123');
    await page.getByRole('button', { name: 'Pair dispenser' }).click();
    await expect(page.getByRole('alert')).toContainText('Wrong serial or pairing code');
    await page.getByLabel('Pairing code').fill(code);
    await page.getByRole('button', { name: 'Pair dispenser' }).click();
    await expect(page.getByRole('heading', { name: 'Paired dispenser' })).toBeVisible();

    // sharing: a view-only code (doctor) and an edit code (second caregiver)
    await page.getByRole('link', { name: 'Sharing', exact: true }).click();
    await page.getByLabel('Who is it for?').fill('doctor');
    await page.getByRole('button', { name: 'Create invite code' }).click();
    const codeEl = page.locator('strong.font-mono');
    await expect(codeEl).toBeVisible();
    shared.viewCode = (await codeEl.textContent())!.trim();
    await page.getByLabel('Who is it for?').fill('daughter');
    await page.getByLabel('Allow them to change medications and settings').check();
    await page.getByRole('button', { name: 'Create invite code' }).click();
    await expect(codeEl).not.toHaveText(shared.viewCode);
    shared.editCode = (await codeEl.textContent())!.trim();
    await expect(page.getByText('Waiting for the code to be used').first()).toBeVisible();
    await shot(page, '07-patient-sharing');

    // notifications page and bell
    await page.getByRole('link', { name: /^Notifications/ }).click();
    await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible();
    await shot(page, '08-patient-notifications');

    // notification settings: push switch and the phone button state; email is for caregivers only
    await page.getByRole('link', { name: /Notification settings/ }).click();
    await expect(page.getByRole('heading', { name: 'Notification settings', level: 1 })).toBeVisible();
    await expect(page.getByLabel('Send notifications to my phones and browsers')).toBeVisible();
    await expect(page.getByLabel('Email me about missed doses', { exact: false })).toHaveCount(0);
    // the dev server has no service worker; without VAPID keys the server is "not set up" first
    await expect(page.locator('[data-push-state]')).toHaveText(
      /need the installed app|not set up on this server|off on this device|on for this device/,
    );
    await shot(page, '09-patient-notification-settings');
    await logout(page);
  });

  test('doctor: joins with a code and sees the patient read-only', async ({ page }) => {
    await register(page, 'Doctor', `Dr Walk ${tag}`, `walk_doc_${tag}@example.com`);
    await expect(page).toHaveURL(/\/care$/);
    await expect(page.getByText('No patients yet', { exact: false })).toBeVisible();
    // doctors cannot add relatives
    await expect(page.getByRole('heading', { name: 'Add a relative' })).toHaveCount(0);
    await page.getByLabel('Invite code').fill('NOPE1234');
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.getByRole('alert')).toContainText('Invalid or expired invite code');
    await page.getByLabel('Invite code').fill(shared.viewCode!);
    await page.getByRole('button', { name: 'Connect' }).click();
    await expect(page.getByText('Connected.', { exact: false })).toBeVisible();
    await expect(page.getByRole('link', { name: /Demo Patient/ })).toBeVisible();
    await shot(page, '10-doctor-care');

    await page.getByRole('link', { name: /Demo Patient/ }).click();
    await expect(page.getByRole('heading', { name: 'Demo Patient', level: 1 })).toBeVisible();
    await expect(page.getByText('You can view this patient but not change anything.')).toBeVisible();
    await expect(page.getByText('Doses per day')).toBeVisible();
    await expect(page.locator('.recharts-surface').first()).toBeVisible();
    await page.getByRole('button', { name: '30 days' }).click();
    await expect(page.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'I took it' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Sharing', exact: true })).toHaveCount(0);
    await shot(page, '11-doctor-patient');

    await page.getByRole('link', { name: 'Medications', exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Medications', level: 2 })).toBeVisible();
    await expect(page.getByText('Demo pill A')).toBeVisible();
    await expect(page.getByRole('button', { name: /Edit|Delete|Add/ })).toHaveCount(0);
    await page.getByRole('link', { name: 'Dose times', exact: true }).click();
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await page.getByRole('link', { name: 'Dispenser', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Paired dispenser' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Unpair dispenser' })).toHaveCount(0);
    await page.getByRole('link', { name: 'History', exact: true }).click();
    await expect(page.getByRole('table')).toBeVisible();
    // typing the sharing URL directly: the API's 403 is shown, nothing breaks
    await page.goto(page.url().replace(/\/history$/, '/sharing'));
    await expect(page.getByRole('alert').first()).toContainText('Not allowed');
    await shot(page, '12-doctor-403');
    // a doctor cannot open patient-only or admin pages
    await page.goto('/app');
    await expect(page).toHaveURL(/\/care$/);
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/care$/);
    await logout(page);
  });

  test('read-only caregiver (seed) and a new relative', async ({ page }) => {
    await login(page, CAREGIVER);
    await expect(page).toHaveURL(/\/care$/);
    const row = page.getByRole('link', { name: /Demo Patient/ });
    await expect(row).toBeVisible();
    await expect(row.getByText(/% on time|No data yet/)).toBeVisible();
    await page.getByLabel('Full name').fill(`Relative ${tag}`);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Added.' })).toBeVisible();
    await shot(page, '20-caregiver-care');

    await row.click();
    await expect(page.getByText('You can view this patient but not change anything.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'I took it' })).toHaveCount(0);
    await page.getByRole('link', { name: '← My patients' }).click();

    // the relative is fully editable by the caregiver who created them
    await page.getByRole('link', { name: new RegExp(`Relative ${tag}`) }).click();
    await expect(page.getByText('Can edit', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Medications', exact: true }).first().click();
    await page.getByRole('button', { name: '+ Add a medication' }).click();
    await page.getByLabel('Name').fill('Relative pill');
    await page.getByLabel('dispenser compartment', { exact: false }).selectOption('NIGHT');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Relative pill' })).toBeVisible();
    await page.getByRole('link', { name: 'Sharing', exact: true }).click();
    await expect(page.getByText('Demo Caregiver', { exact: false })).toBeVisible();
    await page.getByRole('link', { name: 'Dispenser', exact: true }).click();
    await expect(page.getByText('No dispenser is paired yet.')).toBeVisible();
    shared.relativeDeviceUrl = page.url(); // the admin step pairs a new dispenser here
    await shot(page, '21-caregiver-relative-device');
    await logout(page);
  });

  test('admin registers a dispenser; the caregiver pairs it with the relative', async ({ page }) => {
    await login(page, ADMIN);
    await expect(page).toHaveURL(/\/admin$/);
    const serial = `WALK-${tag}`.toUpperCase();
    // key figures measured by the server
    await expect(page.getByRole('heading', { name: 'Key figures (last 7 days)' })).toBeVisible();
    const response = page.getByRole('region', { name: 'API response time' });
    await expect(response.getByText(/^\d+(\.\d+)? ms$/).first()).toBeVisible();
    await expect(page.getByRole('region', { name: 'Reminder delay' })).toBeVisible();
    const adherenceTable = page.getByRole('table');
    await expect(adherenceTable.getByRole('row', { name: /Demo Patient/ }).first()).toBeVisible();
    await shot(page, '31-admin-kpis');

    await page.getByLabel('Serial number').fill(serial);
    await page.getByRole('button', { name: 'Register' }).click();
    await expect(page.getByText(`Dispenser ${serial} registered.`)).toBeVisible();
    const codes = page.locator('code');
    await expect(codes.first()).toHaveText(/^dev_/);
    const pairing = (await codes.nth(1).textContent())!.trim();
    await shot(page, '30-admin');
    // same serial again: readable conflict
    await page.getByLabel('Serial number').fill(serial);
    await page.getByRole('button', { name: 'Register' }).click();
    await expect(page.getByRole('alert')).toContainText('Already exists');
    // admin has no care pages
    await page.goto('/care');
    await expect(page).toHaveURL(/\/admin$/);
    await logout(page);

    await login(page, CAREGIVER);
    await expect(page).toHaveURL(/\/care$/);
    await page.goto(shared.relativeDeviceUrl!);
    await page.getByLabel('Serial number').fill(serial);
    await page.getByLabel('Pairing code').fill(pairing);
    await page.getByRole('button', { name: 'Pair dispenser' }).click();
    await expect(page.getByRole('heading', { name: 'Paired dispenser' })).toBeVisible();
    await expect(page.getByText('Not seen yet', { exact: true })).toBeVisible();
    await logout(page);
  });

  test('caregiver with edit access sees edit buttons', async ({ page }) => {
    await register(page, 'Caregiver', `Daughter ${tag}`, `walk_cg_${tag}@example.com`);
    await expect(page).toHaveURL(/\/care$/);
    await expect(page.getByRole('heading', { name: 'Add a relative' })).toBeVisible();
    await page.getByLabel('Invite code').fill(shared.editCode!.toLowerCase()); // lower case is accepted
    await page.getByRole('button', { name: 'Connect' }).click();
    await page.getByRole('link', { name: /Demo Patient/ }).click();
    await expect(page.getByText('Can edit', { exact: true })).toBeVisible();
    await expect(page.getByText('You can view this patient', { exact: false })).toHaveCount(0);
    await page.getByRole('link', { name: 'Medications', exact: true }).first().click();
    await expect(page.getByRole('button', { name: '+ Add a medication' })).toBeVisible();
    await page.getByRole('link', { name: 'Sharing', exact: true }).click();
    await expect(page.getByRole('main').getByText(`Daughter ${tag}`, { exact: false })).toBeVisible();
    await shot(page, '40-editor-sharing');
    await logout(page);
  });

  test('new patient (other time zone): empty start, then a due dose confirmed with "I took it"', async ({ page }) => {
    // the browser runs in New York (playwright.config.ts); this patient lives in Tokyo:
    // every time on the page must be Tokyo time
    await register(page, 'Patient', `New Patient ${tag}`, `walk_pt_${tag}@example.com`, 'Asia/Tokyo');
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByText('Times are shown in Asia/Tokyo.', { exact: false })).toBeVisible();
    // no medications yet: the empty state offers the next steps instead of "No more doses planned"
    await expect(page.getByRole('heading', { name: 'No medications yet' })).toBeVisible();
    const tz = (await page.getByText(/Times are shown in /).textContent())!.match(/shown in (\S+)\./)![1];

    // "I took it" only appears CONFIRM_EARLY_MIN (GET /api/config) before the dose
    const { confirmEarlyMin } = (await (await page.request.get('/api/config')).json()) as { confirmEarlyMin: number };
    const hhmm = (ms: number) =>
      new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms);
    const laterMs = Date.now() + (confirmEarlyMin + 15) * 60_000;
    const later = hhmm(laterMs);
    await page.getByRole('link', { name: 'Dose times', exact: true }).click();
    await page.getByLabel('Night').fill(later);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Saved. Planned doses were updated.')).toBeVisible();
    await page.getByRole('link', { name: 'Medications', exact: true }).click();
    await page.getByRole('button', { name: '+ Add a medication' }).click();
    await page.getByLabel('Name').fill('Evening test pill');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    const card = page.getByRole('region', { name: 'Evening test pill' });
    await card.getByRole('button', { name: '+ Add a time' }).click();
    await card.getByLabel('Time of day').selectOption('NIGHT');
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(card.getByText(/1 pill\(s\), Night, Every day/)).toBeVisible();
    await page.getByRole('link', { name: 'Today', exact: true }).click();
    const next = page.getByRole('region', { name: 'Next dose' });
    await expect(next.getByText(later)).toBeVisible();
    // the slot time drops the seconds, so "from" is the slot minute minus confirmEarlyMin
    const slotMs = laterMs - (laterMs % 60_000);
    await expect(next.getByText(`You can tap “I took it” from ${hhmm(slotMs - confirmEarlyMin * 60_000)}.`)).toBeVisible();
    await expect(page.getByRole('button', { name: 'I took it' })).toHaveCount(0);
    await shot(page, '50-new-patient-not-yet');

    // a dose due in 10 minutes (inside the window): Night slot = now + 10 min
    const soon = hhmm(Date.now() + Math.min(10, confirmEarlyMin) * 60_000);
    await page.getByRole('link', { name: 'Dose times', exact: true }).click();
    await page.getByLabel('Night').fill(soon);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Saved. Planned doses were updated.')).toBeVisible();
    await page.getByRole('link', { name: 'Today', exact: true }).click();
    await expect(next.getByText(soon)).toBeVisible();
    await expect(next.getByText('Planned')).toBeVisible();
    await shot(page, '51-new-patient-due');
    await next.getByRole('button', { name: 'I took it' }).click();
    await next.getByRole('button', { name: 'Yes, I took it' }).click();
    await expect(page.getByText('Thank you. Marked as taken.')).toBeVisible();
    // "Taken at" is shown in today's list; just before midnight in Tokyo the dose is tomorrow's
    const day = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(ms);
    if (day(Date.now()) === day(Date.now() + Math.min(10, confirmEarlyMin) * 60_000)) {
      await expect(page.getByText('Taken at', { exact: false })).toBeVisible();
    }
    await shot(page, '52-new-patient-taken');

    await page.getByRole('link', { name: 'Dispenser', exact: true }).click();
    await expect(page.getByText('No dispenser is paired yet.')).toBeVisible();
    // a patient cannot open caregiver pages
    await page.goto('/care');
    await expect(page).toHaveURL(/\/app$/);
    await shot(page, '50-new-patient');
    await logout(page);
  });
});
