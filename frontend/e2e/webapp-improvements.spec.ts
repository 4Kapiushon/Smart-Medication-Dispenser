// Today's empty state, the dispenser badge, pairing placeholders and the show/hide password button.
// Needs the running stack with the seed data, like walkthrough.spec.ts. About 6 sign-ins / registrations.
import { expect, test, type Page } from '@playwright/test';

const tag = `${Date.now().toString(36)}`;
const PASSWORD = 'Improve12345!';
const ADMIN = { email: 'admin@example.com', password: 'Admin12345!' };
const SHOTS = 'test-results/shots';
const API_URL = (process.env.API_URL ?? 'http://localhost:4000').replace(/\/$/, '');

async function registerPatient(page: Page, name: string, email: string) {
  await page.goto('/register');
  await page.getByRole('radio', { name: /^Patient/ }).check();
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

test.describe.serial('web app improvements', () => {
  test('show/hide password: hidden by default, keyboard toggle, accessible name', async ({ page }) => {
    await page.goto('/login');
    const field = page.getByLabel('Password', { exact: true });
    await expect(field).toHaveAttribute('type', 'password');
    await field.fill('secret-value-1');
    // the button sits right after the field in the tab order
    await field.focus();
    await page.keyboard.press('Tab');
    const show = page.getByRole('button', { name: 'Show password' });
    await expect(show).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(field).toHaveAttribute('type', 'text');
    const hide = page.getByRole('button', { name: 'Hide password' });
    await expect(hide).toBeFocused();
    await expect(field).toHaveValue('secret-value-1');
    await page.keyboard.press('Space');
    await expect(field).toHaveAttribute('type', 'password');
    await expect(page.getByRole('button', { name: 'Show password' })).toBeVisible();
    await shot(page, '60-login-password-toggle');

    await page.goto('/register');
    const reg = page.getByLabel('Password', { exact: true });
    await expect(reg).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(reg).toHaveAttribute('type', 'text');
  });

  test('new patient: empty state with both buttons, then only the pairing hint', async ({ page }) => {
    await registerPatient(page, `Empty ${tag}`, `improve_empty_${tag}@example.com`);
    const empty = page.getByTestId('today-empty');
    await expect(empty.getByRole('heading', { name: 'No medications yet' })).toBeVisible();
    await expect(empty.getByRole('link', { name: 'Add medication' })).toHaveAttribute('href', '/app/medications');
    await expect(empty.getByRole('link', { name: 'Pair dispenser' })).toHaveAttribute('href', '/app/device');
    await expect(page.getByText('No more doses planned for now.')).toHaveCount(0);
    // badge: text + icon, not colour alone
    await expect(page.getByTestId('device-badge')).toHaveText('Dispenser status: –No dispenser paired');
    await shot(page, '61-today-empty');

    // "Pair dispenser" opens the pairing form: labels stay, placeholders show the real formats
    await empty.getByRole('link', { name: 'Pair dispenser' }).click();
    await expect(page).toHaveURL(/\/app\/device$/);
    await expect(page.getByLabel('Serial number')).toHaveAttribute('placeholder', 'e.g. SIM-0001');
    await expect(page.getByLabel('Pairing code')).toHaveAttribute('placeholder', 'e.g. K7MP3QXH');
    await expect(page.getByText('Serial number', { exact: true })).toBeVisible();
    await expect(page.getByTestId('device-badge')).toHaveAttribute('data-status', 'unpaired');
    await shot(page, '62-device-placeholders');

    // a medication without a time: normal message, plus the gentle pairing hint only
    await page.getByRole('link', { name: 'Today', exact: true }).click();
    await page.getByTestId('today-empty').getByRole('link', { name: 'Add medication' }).click();
    await expect(page).toHaveURL(/\/app\/medications$/);
    await page.getByRole('button', { name: '+ Add a medication' }).click();
    await page.getByLabel('Name').fill('Improve pill');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Improve pill' })).toBeVisible();
    await page.getByRole('link', { name: 'Today', exact: true }).click();
    await expect(page.getByText('No more doses planned for now.')).toBeVisible();
    await expect(page.getByTestId('today-empty')).toHaveCount(0);
    const hint = page.getByTestId('pair-hint');
    await expect(hint.getByRole('link', { name: 'Pair dispenser' })).toHaveAttribute('href', '/app/device');
    await expect(page.getByRole('link', { name: 'Add medication' })).toHaveCount(0);
    await shot(page, '63-today-pair-hint');
  });

  test('patient with a paired dispenser and no medications: only "Add medication"', async ({ page, request }) => {
    // set up through the API: a new dispenser, paired with a new patient
    const admin = await request.post('/api/auth/login', { data: ADMIN });
    expect(admin.ok()).toBeTruthy();
    const dev = await request.post('/api/devices', { data: { serial: `IMPROVE-${tag}`.toUpperCase() } });
    expect(dev.status()).toBe(201);
    const { pairingCode, apiKey } = (await dev.json()) as { pairingCode: string; apiKey: string };
    await request.post('/api/auth/logout');
    const email = `improve_paired_${tag}@example.com`;
    const reg = await request.post('/api/auth/register', {
      data: { email, password: PASSWORD, name: `Paired ${tag}`, role: 'PATIENT' },
    });
    const { patientId } = (await reg.json()) as { patientId: string };
    expect((await request.post('/api/devices/pair', { data: { serial: `IMPROVE-${tag}`.toUpperCase(), pairingCode, patientId } })).ok()).toBeTruthy();
    await request.post('/api/auth/logout');

    await page.goto('/login');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/app$/);
    const empty = page.getByTestId('today-empty');
    await expect(empty.getByRole('link', { name: 'Add medication' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Pair dispenser' })).toHaveCount(0);
    // paired but never heard from
    await expect(page.getByTestId('device-badge')).toHaveText('Dispenser status: ✕Offline (not seen yet)');

    // a heartbeat from the dispenser: the badge turns online with the page's own refresh (15 s)
    // the dev proxy only forwards /api: the dispenser talks to the API directly
    const hb = await request.post(`${API_URL}/device/v1/heartbeat`, { headers: { 'X-Device-Key': apiKey }, data: {} });
    expect(hb.ok()).toBeTruthy();
    await expect(page.getByTestId('device-badge')).toHaveText('Dispenser status: ✓Online', { timeout: 25_000 });
    await shot(page, '64-today-paired-empty');
  });

  test('show/hide on the Account page (change password)', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill(`improve_empty_${tag}@example.com`);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/app$/);
    await page.goto('/account');
    for (const label of ['Current password', 'New password', 'Repeat new password']) {
      await expect(page.getByLabel(label, { exact: true })).toHaveAttribute('type', 'password');
    }
    const toggles = page.getByRole('button', { name: 'Show password' });
    await expect(toggles).toHaveCount(3);
    await toggles.nth(1).click();
    await expect(page.getByLabel('New password', { exact: true })).toHaveAttribute('type', 'text');
    await expect(page.getByLabel('Current password', { exact: true })).toHaveAttribute('type', 'password');
    await shot(page, '65-account-password-toggle');
  });
});

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}
