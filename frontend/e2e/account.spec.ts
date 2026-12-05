// Account page: change the password, against a RUNNING stack with the seed data (see walkthrough.spec.ts).
// A new doctor account is registered each run, so the seed accounts keep their passwords.
//   npm run test:e2e -- account
import { expect, test, type Page } from '@playwright/test';

const tag = `${Date.now().toString(36)}`;
const email = `account_${tag}@example.com`;
const OLD = 'Walkthrough123!';
const NEW = 'Changed-password-456';
const ADMIN = { email: 'admin@example.com', password: 'Admin12345!' };

async function login(page: Page, who: { email: string; password: string }) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(who.email);
  await page.getByLabel('Password').fill(who.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function fillForm(page: Page, current: string, next: string, repeat = next) {
  await page.getByLabel('Current password').fill(current);
  await page.getByLabel('New password', { exact: true }).fill(next);
  await page.getByLabel('Repeat new password').fill(repeat);
  await page.getByRole('button', { name: 'Change password' }).click();
}

test.describe.serial('account', () => {
  test('a doctor changes the password; only the new one works afterwards', async ({ page }) => {
    await page.goto('/register');
    await page.getByRole('radio', { name: /^Doctor/ }).check();
    await page.getByLabel('Your name').fill(`Account Doctor ${tag}`);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(OLD);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL(/\/care$/);

    await page.getByRole('link', { name: 'Account', exact: true }).click();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole('heading', { name: 'Account', level: 1 })).toBeVisible();

    // the two new passwords differ: checked in the page, nothing is sent
    await fillForm(page, OLD, NEW, `${NEW}x`);
    await expect(page.getByRole('alert')).toContainText('The two new passwords are not the same.');

    // wrong current password: readable error, and the user stays signed in
    await fillForm(page, 'not-my-password', NEW);
    await expect(page.getByRole('alert')).toContainText('Current password is wrong');
    await expect(page).toHaveURL(/\/account$/);

    await fillForm(page, OLD, NEW);
    await expect(page.getByRole('status')).toContainText('Your password was changed.');
    await expect(page.getByLabel('Current password')).toHaveValue('');

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await login(page, { email, password: OLD });
    await expect(page.getByRole('alert')).toContainText('Wrong email or password');
    await login(page, { email, password: NEW });
    await expect(page).toHaveURL(/\/care$/);
  });

  test('the admin also has the Account page', async ({ page }) => {
    await login(page, ADMIN);
    await expect(page).toHaveURL(/\/admin$/);
    await page.getByRole('link', { name: 'Account', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Change password' })).toBeVisible();
  });
});
