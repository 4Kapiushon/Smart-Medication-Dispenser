// Smoke test of the PRODUCTION build served by the API (Docker image), for every role.
// Fails on any CSP violation, JavaScript error or unexpected console error.
//   docker compose -f docker-compose.prod.yml --env-file .env.prod up --build
//   PROD_URL=http://localhost:8080 PROD_ADMIN_EMAIL=... PROD_ADMIN_PASSWORD=... npx playwright test --project prod
// The demo seed does not run in production, so this test creates its own users.
import { expect, test, type Page } from '@playwright/test';

const PROD_URL = process.env.PROD_URL;
const tag = `${Date.now().toString(36)}`;
const PASSWORD = 'ProdSmoke12345!';

test.skip(!PROD_URL, 'Set PROD_URL to the production server (see docs/deployment.md).');

/** Collects problems on a page. Expected 401s (not signed in yet, wrong password) are allowed. */
function watch(page: Page) {
  const problems: string[] = [];
  page.on('pageerror', (err) => problems.push(`page error: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() !== 'error' && msg.type() !== 'warning') return;
    const text = msg.text();
    const url = msg.location().url;
    const expected401 = /status of 401/.test(text) && /\/api\/auth\/(me|login)$/.test(url);
    if (!expected401) problems.push(`console ${msg.type()}: ${text} (${url})`);
  });
  void page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      console.error(`CSP violation: ${e.violatedDirective} blocked ${e.blockedURI}`);
    });
  });
  return problems;
}

async function register(page: Page, role: 'Patient' | 'Caregiver', name: string, email: string) {
  await page.goto('/register');
  await page.getByRole('radio', { name: new RegExp(`^${role}`) }).check();
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
}

const shared: { code?: string } = {};

test.describe.serial('production build', () => {
  test('patient pages, service worker, secure cookie', async ({ page, context }) => {
    const problems = watch(page);
    await register(page, 'Patient', `Prod Patient ${tag}`, `prod_pt_${tag}@example.com`);
    await expect(page).toHaveURL(/\/app$/);

    // login cookie: httpOnly (invisible to scripts) and Secure
    const cookie = (await context.cookies()).find((c) => c.name === 'token');
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.secure).toBe(true);
    expect(cookie?.sameSite).toBe('Lax');
    expect(await page.evaluate(() => document.cookie)).not.toContain('token=');

    await page.getByRole('link', { name: 'Medications', exact: true }).click();
    await page.getByRole('button', { name: '+ Add a medication' }).click();
    await page.getByLabel('Name').fill('Prod pill');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    const card = page.getByRole('region', { name: 'Prod pill' });
    await card.getByRole('button', { name: '+ Add a time' }).click();
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(card.getByText(/1 pill\(s\), Morning, Every day/)).toBeVisible();

    for (const [link, heading] of [
      ['Dose times', 'Dose times'],
      ['History', 'History'],
      ['Dispenser', 'Dispenser'],
      ['Sharing', 'Sharing'],
      ['Today', /Hello/],
    ] as const) {
      await page.getByRole('link', { name: link, exact: true }).click();
      await expect(page.getByRole('heading', { name: heading, level: 1 }).first()).toBeVisible();
    }
    await page.getByRole('link', { name: 'Sharing', exact: true }).click();
    await page.getByLabel('Who is it for?').fill('caregiver');
    await page.getByRole('button', { name: 'Create invite code' }).click();
    shared.code = (await page.locator('strong.font-mono').textContent())!.trim();

    await page.getByRole('link', { name: /^Notifications/ }).click();
    await page.getByRole('link', { name: /Notification settings/ }).click();
    await expect(page.locator('[data-push-state]')).not.toHaveText('Loading…');

    // a deep link loads directly (SPA fallback on the server)
    await page.goto('/app/history');
    await expect(page.getByRole('heading', { name: 'History', level: 1 })).toBeVisible();

    // the service worker of the built app is active
    await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.active)).toBe(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'History', level: 1 })).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('caregiver overview with the chart', async ({ page }) => {
    const problems = watch(page);
    await register(page, 'Caregiver', `Prod Caregiver ${tag}`, `prod_cg_${tag}@example.com`);
    await expect(page).toHaveURL(/\/care$/);
    await page.getByLabel('Invite code').fill(shared.code!);
    await page.getByRole('button', { name: 'Connect' }).click();
    await page.getByRole('link', { name: new RegExp(`Prod Patient ${tag}`) }).click();
    await expect(page.locator('.recharts-surface').first()).toBeVisible();
    await page.getByRole('button', { name: '30 days' }).click();
    await page.getByRole('link', { name: 'History', exact: true }).click();
    await expect(page.getByText('No doses in this period.')).toBeVisible(); // a brand-new patient
    expect(problems).toEqual([]);
  });

  test('admin page with key figures', async ({ page }) => {
    test.skip(!process.env.PROD_ADMIN_EMAIL || !process.env.PROD_ADMIN_PASSWORD, 'PROD_ADMIN_EMAIL / PROD_ADMIN_PASSWORD not set');
    const problems = watch(page);
    await page.goto('/login');
    await page.getByLabel('Email').fill(process.env.PROD_ADMIN_EMAIL!);
    await page.getByLabel('Password').fill(process.env.PROD_ADMIN_PASSWORD!);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('heading', { name: 'Key figures (last 7 days)' })).toBeVisible();
    await expect(page.getByRole('table').getByRole('row', { name: new RegExp(`Prod Patient ${tag}`) })).toBeVisible();
    expect(problems).toEqual([]);
  });
});
