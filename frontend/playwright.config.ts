import { defineConfig, devices } from '@playwright/test';

// Browser walkthrough of every page. It needs the whole stack running (see README "Quick start" and docs/testing.md):
// database, `npm run seed` + `npm run dev` in backend/, and `npm run dev` here.
// The "pwa" project tests phone notifications in the BUILT app (service worker), served by
// `vite preview` on :4173, which is started here when it is not running yet.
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
    // channel 'chromium' = full Chromium in new headless mode. The default headless shell always
    // reports Notification.permission as "denied", which would hide the real notification states.
    { name: 'desktop', testIgnore: /(push|prod)\.spec\.ts/, use: { ...devices['Desktop Chrome'], channel: 'chromium' } },
    {
      name: 'pwa',
      testMatch: /push\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], channel: 'chromium', baseURL: process.env.PREVIEW_URL ?? 'http://localhost:4173' },
    },
    // production Docker image (docs/deployment.md); skipped unless PROD_URL is set
    {
      name: 'prod',
      testMatch: /prod\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], channel: 'chromium', baseURL: process.env.PROD_URL ?? 'http://localhost:8080' },
    },
  ],
  webServer: {
    command: 'npm run build && npm run preview',
    url: process.env.PREVIEW_URL ?? 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
