import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { describe, it } from 'node:test';
import type { NextFunction, Request, Response } from 'express';
import { isTooEarlyToConfirm } from '../src/lib/doseState';
import { medicationSchema } from '../src/lib/medicationSchema';
import { percentile, summarize } from '../src/lib/stats';
import { recordResponseTime, ResponseTimeWindow } from '../src/middleware/responseTime';

describe('percentile / summarize', () => {
  it('interpolates between ranks', () => {
    assert.equal(percentile([1, 2, 3, 4], 50), 2.5);
    assert.equal(percentile([5, 1, 3], 50), 3); // unsorted input
    assert.equal(percentile([10], 95), 10);
    const hundred = Array.from({ length: 100 }, (_, i) => i + 1); // 1..100
    assert.equal(percentile(hundred, 95), 95.05);
    assert.equal(percentile(hundred, 0), 1);
    assert.equal(percentile(hundred, 100), 100);
  });

  it('handles empty input and rounds', () => {
    assert.equal(percentile([], 50), null);
    assert.deepEqual(summarize([]), { count: 0, median: null, p95: null });
    assert.deepEqual(summarize([1.234, 2.345]), { count: 2, median: 1.8, p95: 2.3 });
    assert.throws(() => percentile([1], 101));
  });
});

describe('ResponseTimeWindow', () => {
  it('drops samples older than the window', () => {
    const w = new ResponseTimeWindow(1000, 100);
    w.record(5, 0);
    w.record(7, 900);
    w.record(9, 1500);
    assert.deepEqual(w.durations(1500), [7, 9]);
    assert.deepEqual(w.durations(5000), []);
  });

  it('keeps at most maxSamples', () => {
    const w = new ResponseTimeWindow(60_000, 3);
    for (let i = 1; i <= 5; i++) w.record(i, 100);
    assert.deepEqual(w.durations(100), [3, 4, 5]);
  });

  it('middleware records one duration when the response finishes', () => {
    const w = new ResponseTimeWindow();
    const res = new EventEmitter() as unknown as Response;
    let nextCalled = false;
    recordResponseTime(w)({} as Request, res, (() => (nextCalled = true)) as NextFunction);
    assert.equal(nextCalled, true);
    assert.equal(w.durations().length, 0);
    (res as unknown as EventEmitter).emit('finish');
    const d = w.durations();
    assert.equal(d.length, 1);
    assert.ok(d[0] >= 0 && d[0] < 1000);
  });
});

describe('isTooEarlyToConfirm', () => {
  const due = new Date('2026-12-05T05:00:00Z');
  const at = (min: number) => new Date(due.getTime() + min * 60_000);
  it('accepts from CONFIRM_EARLY_MIN before the dose, and any time later', () => {
    assert.equal(isTooEarlyToConfirm(due, at(-16), 15), true);
    assert.equal(isTooEarlyToConfirm(due, at(-15), 15), false);
    assert.equal(isTooEarlyToConfirm(due, at(0), 15), false);
    assert.equal(isTooEarlyToConfirm(due, at(600), 15), false);
    assert.equal(isTooEarlyToConfirm(due, at(-1), 0), true);
  });
});

describe('medication schema', () => {
  const update = medicationSchema.partial();
  it('null and empty string clear optional fields', () => {
    assert.deepEqual(update.parse({ strength: null, instructions: '  ', compartmentSlot: null }), {
      strength: null,
      instructions: null,
      compartmentSlot: null,
    });
  });
  it('missing keys stay missing (unchanged)', () => {
    assert.deepEqual(update.parse({ strength: ' 5 mg ' }), { strength: '5 mg' });
  });
  it('name cannot be cleared', () => {
    assert.equal(update.safeParse({ name: null }).success, false);
    assert.equal(update.safeParse({ name: '' }).success, false);
  });
  it('rejects unknown compartments', () => {
    assert.equal(update.safeParse({ compartmentSlot: 'LUNCH' }).success, false);
  });
});
