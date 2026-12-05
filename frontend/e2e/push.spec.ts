// Phone notifications in the BUILT app (service worker only exists there): `npm run build && npm run preview`
// on :4173 (started automatically by playwright.config.ts) and the API on :4000 with VAPID keys set
// (see docs/push-notifications.md). Headless browsers have no push service, so PushManager.subscribe is replaced by a stub
// that returns a fake subscription. Everything else is real: the app's states, the API calls, and
// the service worker's push handler, which receives a push through the Chrome DevTools Protocol.
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const tag = `${Date.now().toString(36)}`;
const EMAIL = `push_cg_${tag}@example.com`;
const PASSWORD = 'Walkthrough123!';

/** Fake PushManager.subscribe/getSubscription; the state survives reloads (sessionStorage). */
function stubPushManager() {
  const KEY = 'fake-push-sub';
  const fake = (endpoint: string) => ({
    endpoint,
    options: { applicationServerKey: null },
    toJSON: () => ({ endpoint, keys: { p256dh: 'BFakeP256dhKeyFromPlaywright', auth: 'fakeAuthKey' } }),
    unsubscribe: async () => {
      sessionStorage.removeItem(KEY);
      return true;
    },
  });
  PushManager.prototype.subscribe = async function () {
    const endpoint = `https://push.invalid/playwright-${Date.now()}`;
    sessionStorage.setItem(KEY, endpoint);
    return fake(endpoint) as unknown as PushSubscription;
  };
  PushManager.prototype.getSubscription = async function () {
    const endpoint = sessionStorage.getItem(KEY);
    return (endpoint ? fake(endpoint) : null) as unknown as PushSubscription | null;
  };
}

async function settingsOf(page: Page) {
  return (await (await page.request.get('/api/notification-settings')).json()) as {
    emailEnabled: boolean;
    subscriptions: number;
    pushAvailable: boolean;
  };
}

async function openSettings(page: Page) {
  await page.goto('/notifications');
  await page.getByRole('link', { name: /Notification settings/ }).click();
  await expect(page.getByRole('heading', { name: 'Notification settings', level: 1 })).toBeVisible();
}

const pushStatus = (page: Page) => page.locator('[data-push-state]');

test.describe.serial('phone notifications (built app)', () => {
  let context: BrowserContext;
  let page: Page;

  test.beforeAll(async ({ browser, baseURL }) => {
    const key = (await (await fetch(`${baseURL}/api/push/public-key`)).json()) as { publicKey: string | null };
    test.skip(!key.publicKey, 'The API has no VAPID keys: start it with VAPID_* set (npm run vapid).');
    context = await browser.newContext();
    await context.grantPermissions(['notifications'], { origin: baseURL! });
    await context.addInitScript(stubPushManager);
    page = await context.newPage();
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test('turn on, receive a push in the service worker, turn off', async ({ baseURL }) => {
    await page.goto('/register');
    await page.getByRole('radio', { name: /^Caregiver/ }).check();
    await page.getByLabel('Your name').fill(`Push Caregiver ${tag}`);
    await page.getByLabel('Email').fill(EMAIL);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL(/\/care$/);

    // the built app registers its service worker
    await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())), { timeout: 15_000 }).toBe(true);

    await openSettings(page);
    await expect(pushStatus(page)).toHaveText('Phone notifications are off on this device.');
    await expect(page.getByText('notifications only work after you add the app to the Home Screen', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: /Turn on phone notifications/ }).click();
    await expect(pushStatus(page)).toHaveText('✓ Phone notifications are on for this device.');
    await expect.poll(async () => (await settingsOf(page)).subscriptions).toBe(1);
    await expect(page.getByText('Active on 1 phone(s) or browser(s).')).toBeVisible();
    await page.screenshot({ path: 'test-results/shots/60-push-on.png', fullPage: true });

    // still "on" after a reload (and the device is registered again, without a duplicate)
    await page.reload();
    await expect(pushStatus(page)).toHaveText('✓ Phone notifications are on for this device.');
    expect((await settingsOf(page)).subscriptions).toBe(1);

    // a push message reaches the service worker, which shows the notification with the page to open
    const cdp = await context.newCDPSession(page);
    let registrationId: string | undefined;
    cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => {
      const r = e.registrations.find((x) => x.scopeURL.startsWith(baseURL!) && !x.isDeleted);
      if (r) registrationId = r.registrationId;
    });
    await cdp.send('ServiceWorker.enable');
    await expect.poll(() => registrationId).toBeDefined();
    const shown = () =>
      page.evaluate(async () =>
        (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ title: n.title, body: n.body, data: n.data })),
      );
    const expected = { title: 'Missed dose', body: `Test ${tag} missed a dose.`, data: { url: '/care' } };
    // DevTools sometimes drops a push sent while the worker is starting: send again, up to 5 times
    await expect(async () => {
      await cdp.send('ServiceWorker.deliverPushMessage', {
        origin: new URL(baseURL!).origin,
        registrationId: registrationId!,
        data: JSON.stringify({ title: expected.title, body: expected.body, url: '/care', tag: `t-${tag}` }),
      });
      await expect.poll(shown, { timeout: 2_000 }).toContainEqual(expected);
    }).toPass({ intervals: [500], timeout: 15_000 });

    await page.getByRole('button', { name: 'Turn off on this device' }).click();
    await expect(pushStatus(page)).toHaveText('Phone notifications are off on this device.');
    await expect.poll(async () => (await settingsOf(page)).subscriptions).toBe(0);
  });

  test('switch email and push on or off', async () => {
    await openSettings(page);
    const email = page.getByLabel('Email me about missed doses and dispenser problems');
    const push = page.getByLabel('Send notifications to my phones and browsers');
    await expect(email).toBeChecked();
    await expect(push).toBeChecked();
    await email.uncheck();
    await expect.poll(async () => (await settingsOf(page)).emailEnabled).toBe(false);
    await page.reload();
    await expect(email).not.toBeChecked();
    await email.check();
    await expect.poll(async () => (await settingsOf(page)).emailEnabled).toBe(true);
  });

  test('blocked, unsupported and iPhone states', async ({ browser, baseURL }) => {
    // blocked: the user said "Block" for this site
    const cdp = await context.newCDPSession(page);
    const { targetInfo } = await cdp.send('Target.getTargetInfo');
    await cdp.send('Browser.setPermission', {
      permission: { name: 'notifications' },
      setting: 'denied',
      origin: baseURL!,
      browserContextId: targetInfo.browserContextId,
    });
    await page.reload();
    await expect(pushStatus(page)).toContainText('Notifications are blocked for this site.');
    await expect(page.getByRole('button', { name: /Turn on phone notifications/ })).toHaveCount(0);

    // a browser without the Push API
    const state = await context.storageState();
    const old = await browser.newContext({ storageState: state });
    await old.addInitScript(() => {
      delete (globalThis as { PushManager?: unknown }).PushManager;
    });
    const oldPage = await old.newPage();
    await openSettings(oldPage);
    await expect(pushStatus(oldPage)).toHaveText('This browser cannot show phone notifications. Try Chrome, Edge, Firefox or Safari.');
    await old.close();

    // iPhone Safari in a normal tab (not added to the Home Screen): no PushManager
    const iphone = await browser.newContext({
      storageState: state,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      viewport: { width: 390, height: 844 },
    });
    await iphone.addInitScript(() => {
      delete (globalThis as { PushManager?: unknown }).PushManager;
    });
    const phone = await iphone.newPage();
    await openSettings(phone);
    await expect(pushStatus(phone)).toHaveText(
      'On iPhone and iPad, add this app to the Home Screen first (see below), then open it from there.',
    );
    await phone.screenshot({ path: 'test-results/shots/61-push-iphone.png', fullPage: true });
    await iphone.close();
  });
});
