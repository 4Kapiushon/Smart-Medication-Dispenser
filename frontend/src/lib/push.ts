// Web Push in the browser: feature checks, subscribe and unsubscribe this device.
import { api } from '../api/client';

export type PushState =
  | 'loading'
  | 'unsupported' // this browser cannot do Web Push at all
  | 'iosInstall' // iPhone/iPad: works only after "Add to Home Screen"
  | 'noWorker' // no service worker (development server): use the built app
  | 'serverOff' // the server has no VAPID keys
  | 'blocked' // the user denied notifications for this site
  | 'off'
  | 'on';

export function isIos(): boolean {
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac; touch support gives it away
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

export function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function pushSupported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/** VAPID public key (base64url) to the bytes PushManager.subscribe expects. */
export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  if (!('serviceWorker' in navigator)) return undefined;
  return navigator.serviceWorker.getRegistration();
}

export async function getPushState(publicKey: string | null): Promise<PushState> {
  if (!pushSupported()) return isIos() && !isStandalone() ? 'iosInstall' : 'unsupported';
  if (!publicKey) return 'serverOff';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await registration();
  if (!reg) return 'noWorker';
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return 'off';
  // Tell the server again: this also moves the device to the account that is signed in now.
  await api('POST', '/push/subscribe', sub.toJSON());
  return 'on';
}

/** Asks for permission (must run from a tap), subscribes this device and registers it with the server. */
export async function turnPushOn(publicKey: string): Promise<PushState> {
  const permission = await Notification.requestPermission();
  if (permission === 'denied') return 'blocked';
  if (permission !== 'granted') return 'off'; // dismissed: ask again next time
  const reg = await navigator.serviceWorker.ready;
  const key = urlBase64ToUint8Array(publicKey);
  let sub = await reg.pushManager.getSubscription();
  // a subscription made with another server key (keys were changed) must be replaced
  const oldKey = sub?.options.applicationServerKey;
  if (sub && oldKey && !sameBytes(new Uint8Array(oldKey), key)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await api('POST', '/push/subscribe', sub.toJSON());
  return 'on';
}

/** Unsubscribes this device (browser and server). Safe to call when nothing is subscribed. */
export async function turnPushOff(): Promise<void> {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await api('DELETE', '/push/subscribe', { endpoint: sub.endpoint }).catch(() => undefined);
  await sub.unsubscribe();
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}
