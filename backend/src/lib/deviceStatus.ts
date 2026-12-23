/**
 * A dispenser sends POST /device/v1/heartbeat every 30-60 s (30 s recommended). It counts as online when the
 * server heard from it within this window. At 30 s, two missed heartbeats in a row are tolerated; at 60 s,
 * one missed heartbeat plus a small delay already shows it as offline.
 */
export const DEVICE_ONLINE_WINDOW_SEC = 120;

export type DeviceConnection = 'online' | 'offline' | 'unpaired';

export interface DeviceStatus {
  status: DeviceConnection;
  online: boolean;
  /** Whole seconds since the last request from the device; null when it was never seen. */
  secondsSinceSeen: number | null;
}

/**
 * Online/offline for a paired dispenser. Computed on the server so the web app and the tests agree,
 * and so a wrong clock on the patient's phone cannot change the answer.
 * Exactly DEVICE_ONLINE_WINDOW_SEC seconds ago still counts as online; one millisecond later does not.
 */
export function deviceStatus(lastSeenAt: Date | null, now: Date = new Date()): DeviceStatus {
  if (!lastSeenAt) return { status: 'offline', online: false, secondsSinceSeen: null };
  // a device clock is never used here, but guard against a lastSeenAt slightly in the future anyway
  const ageMs = Math.max(0, now.getTime() - lastSeenAt.getTime());
  const online = ageMs <= DEVICE_ONLINE_WINDOW_SEC * 1000;
  return { status: online ? 'online' : 'offline', online, secondsSinceSeen: Math.floor(ageMs / 1000) };
}
