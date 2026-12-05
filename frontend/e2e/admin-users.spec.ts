// Admin "Users" section: reset a password, show the temporary password once, and force the user
// to choose a new one. Against a RUNNING stack with the seed data (see walkthrough.spec.ts).
//   npm run test:e2e -- admin-users
import { expect, test, type Page } from '@playwright/test';

const tag = `${Date.now().toString(36)}`;
const name = `Reset Caregiver ${tag}`;
const email = `reset_${tag}@example.com`;
const ORIGINAL = 'Walkthrough123!';
const NEW = 'After-reset-password-1';
const ADMIN = { email: 'admin@example.com', password: 'Admin12345!' };

async function login(page: Page, who: { email: string; password: string }) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(who.email);
  await page.getByLabel('Password').fill(who.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function logout(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
}

test('admin resets a password; the temporary one works once and forces a change', async ({ page }) => {
  await page.goto('/register');
  await page.getByRole('radio', { name: /^Caregiver/ }).check();
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(ORIGINAL);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/care$/);
  await logout(page);

  // admin: the Users table lists the account; no reset button on the admin's own row
  await login(page, ADMIN);
  await expect(page).toHaveURL(/\/admin$/);
  const table = page.getByRole('table', { name: 'Users' });
  const row = table.getByRole('row', { name: new RegExp(email) });
  await expect(row).toContainText(name);
  await expect(row).toContainText('Caregiver');
  await expect(row).toContainText('Active');
  const ownRow = table.getByRole('row', { name: /admin@example\.com/ });
  await expect(ownRow).toContainText('You (use Account');
  await expect(ownRow.getByRole('button', { name: 'Reset password' })).toHaveCount(0);

  // confirmation step, then the temporary password is shown once with a copy button
  await row.getByRole('button', { name: 'Reset password' }).click();
  await expect(row.getByRole('alert')).toContainText(`${name} will no longer be able to sign in`);
  await row.getByRole('button', { name: 'Yes, reset password' }).click();
  const result = page.getByRole('status').filter({ hasText: `Password of ${name} was reset.` });
  await expect(result).toContainText('It will not be shown again.');
  await expect(result.getByRole('button', { name: 'Copy' })).toBeVisible();
  const temp = (await result.locator('code').textContent())?.trim() ?? '';
  expect(temp.length).toBeGreaterThanOrEqual(16);
  await expect(row).toContainText('Must change password');
  await result.getByRole('button', { name: 'Done, hide it' }).click();
  await expect(page.getByText(temp)).toHaveCount(0);
  await logout(page);

  // the old password no longer works; the temporary one signs in and lands on the Account page
  await login(page, { email, password: ORIGINAL });
  await expect(page.getByRole('alert')).toContainText('Wrong email or password');
  await login(page, { email, password: temp });
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText('An administrator reset your password.')).toBeVisible();
  // other pages send the user back until the password is changed
  await page.goto('/care');
  await expect(page).toHaveURL(/\/account$/);

  await page.getByLabel('Current password').fill(temp);
  await page.getByLabel('New password', { exact: true }).fill(NEW);
  await page.getByLabel('Repeat new password').fill(NEW);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByRole('status')).toContainText('Your password was changed.');
  await expect(page.getByText('An administrator reset your password.')).toHaveCount(0);
  await page.getByRole('link', { name: 'Continue to the app' }).click();
  await expect(page).toHaveURL(/\/care$/);
  await logout(page);

  // the temporary password worked only once
  await login(page, { email, password: temp });
  await expect(page.getByRole('alert')).toContainText('Wrong email or password');
  await login(page, { email, password: NEW });
  await expect(page).toHaveURL(/\/care$/);
});
