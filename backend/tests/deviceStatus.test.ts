import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEVICE_ONLINE_WINDOW_SEC, deviceStatus } from '../src/lib/deviceStatus';

const now = new Date('2026-12-07T12:00:00.000Z');
const secondsAgo = (s: number) => new Date(now.getTime() - s * 1000);

describe('device online/offline', () => {
  it('uses a 2-minute window', () => {
    assert.equal(DEVICE_ONLINE_WINDOW_SEC, 120);
  });

  it('is online right after a heartbeat', () => {
    assert.deepEqual(deviceStatus(now, now), { status: 'online', online: true, secondsSinceSeen: 0 });
  });

  it('is online just inside the window (exactly 120 s, and 119 s)', () => {
    assert.equal(deviceStatus(secondsAgo(DEVICE_ONLINE_WINDOW_SEC), now).status, 'online');
    assert.deepEqual(deviceStatus(secondsAgo(119), now), { status: 'online', online: true, secondsSinceSeen: 119 });
  });

  it('is offline just outside the window (120.001 s and 121 s)', () => {
    const justOut = new Date(now.getTime() - DEVICE_ONLINE_WINDOW_SEC * 1000 - 1);
    assert.deepEqual(deviceStatus(justOut, now), { status: 'offline', online: false, secondsSinceSeen: 120 });
    assert.equal(deviceStatus(secondsAgo(121), now).online, false);
  });

  it('reports how long ago it was seen when offline', () => {
    assert.equal(deviceStatus(secondsAgo(5 * 60), now).secondsSinceSeen, 300);
  });

  it('is offline when it was never seen', () => {
    assert.deepEqual(deviceStatus(null, now), { status: 'offline', online: false, secondsSinceSeen: null });
  });

  it('treats a lastSeenAt slightly in the future as just seen', () => {
    assert.deepEqual(deviceStatus(new Date(now.getTime() + 2000), now), { status: 'online', online: true, secondsSinceSeen: 0 });
  });
});
