/// <reference lib="webworker" />
// Service worker (built by vite-plugin-pwa, strategy injectManifest).
//  - precaches the app shell, so the installed app opens offline
//  - shows Web Push notifications sent by the server (backend/src/services/notifier.ts)
//  - opens the app on the right page when a notification is tapped
import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare let self: ServiceWorkerGlobalScope;

// registerType 'autoUpdate': a new version takes over right away
void self.skipWaiting();
clientsClaim();

// Only the app shell is cached. API data (doses, medications) is never served from a cache:
// an old dose list could make someone take a dose twice.
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/api\//, /^\/device\//, /^\/health$/],
  }),
);

interface PushData {
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
}

self.addEventListener('push', (event) => {
  let data: PushData;
  try {
    data = event.data?.json() ?? {};
  } catch {
    data = { body: event.data?.text() };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Medication Dispenser', {
      body: data.body ?? '',
      icon: '/pwa-192.png',
      badge: '/pwa-192.png',
      tag: data.tag,
      data: { url: data.url || '/' },
    }),
  );
});

/** Only same-origin paths are opened, never a URL from somewhere else. */
function safePath(url: unknown): string {
  return typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') ? url : '/';
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(safePath((event.notification.data as { url?: unknown } | null)?.url), self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // reuse an open window of the app if there is one
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin) {
          const focused = await client.focus();
          await focused.navigate(target).catch(() => undefined);
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
