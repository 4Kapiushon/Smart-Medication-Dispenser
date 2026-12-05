# Phone notifications (Web Push) and email

Every notification is stored in the app (bell icon). On top of that, `backend/src/services/notifier.ts`
sends it in the background.

## Who gets what

- **Web Push** goes to every phone or browser where the user tapped "Turn on phone notifications"
  (Notifications > Notification settings). Web Push means the browser shows a notification even when the
  app is closed.
  - Reminders go to the patient. Missed doses and dispenser problems go to caregivers.
  - Tapping the notification opens the app on the right page.
  - Subscriptions that the push service reports as gone (HTTP 404/410) are deleted.
  - A failing push service is logged and never stops the scheduler or the dispenser's request.
- **Email** is sent only for `MISSED_DOSE` and `DEVICE_ERROR`, only to caregivers, and only when SMTP is
  configured.
- Each user can switch push and email off on the settings page (`pushEnabled`, `emailEnabled` on the user).

## Setup (backend)

```bash
cd backend
npm run vapid          # prints VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT: paste into .env
# optional email: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM, APP_URL (see .env.example)
```

VAPID keys are the key pair that identifies this server to the push services.

- Generate the keys once per environment and keep the private key secret.
- New keys invalidate all existing subscriptions: everyone has to turn notifications on again.
- Set all three VAPID values or none. With none, Web Push is off.
- Email is on only when `SMTP_HOST` and `MAIL_FROM` are set. All variables: [configuration.md](configuration.md).

## Notes for users

- **iPhone / iPad (iOS 16.4+): open the app in Safari, tap Share > "Add to Home Screen", open it from the
  new icon, then turn notifications on.** In a normal Safari tab, iOS offers no Web Push at all. The app
  says so.
- Push needs HTTPS (or `localhost`) and the built app. The development server (`npm run dev`) has no
  service worker, so the button explains that instead. Use `npm run build && npm run preview`.
- If the user blocked notifications, the app explains how to allow them again in the browser settings.
- Signing out turns push off on that device, so a shared phone does not get the previous user's alerts.

## What was verified and what was not

Verified automatically (see [testing.md](testing.md)):

- the subscribe, unsubscribe and settings API (API end-to-end test);
- the delivery rules with a mocked push sender and mail sender: which users get push, who gets email,
  404/410 cleanup, and failures that do not break the scheduler (`tests/push.test.ts`,
  `tests/notifier.db.test.ts`);
- the real `web-push` library attempting a send and failing safely;
- in Chromium: the button states (off, on, blocked, unsupported, iPhone without Home Screen) and the
  service worker receiving a push and showing the notification. Headless test browsers cannot subscribe
  to a push service, so `PushManager.subscribe` is stubbed in the Playwright test.

Verified by hand:

- **Android (Chrome):** push delivered to a real Android phone against the live Railway deployment
  (reported by the team, 2026-12-05).

**Not verified yet:**

- **iPhone:** Safari/iOS behaviour after "Add to Home Screen", and delivery through Apple's push service.
- **Real email:** sending through a real SMTP server.
- Other push services than the one used by the Android test (for example Mozilla for Firefox).
- Tapping a notification on a real phone and landing on the right page (not part of the Android report).

Please try iPhone (Home Screen app) over HTTPS and a real SMTP server before relying on them, and report
what happens.
