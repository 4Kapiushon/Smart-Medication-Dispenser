import { defineConfig, devices } from '@playwright/test';

// Browser walkthrough of every page. It needs the whole stack running (see README "Run everything"):
// database, `npm run seed` + `npm run dev` in backend/, and `npm run dev` here.
export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.WEB_URL ?? 'http://localhost:5173',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    actionTimeout: 15_000,
    // deliberately NOT the patients' time zone: pages must show the patient's time, not the browser's
    timezoneId: 'America/New_York',
    locale: 'en-GB',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
  ],
});
