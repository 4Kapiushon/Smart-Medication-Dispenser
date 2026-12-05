import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeDoseTimes, type ScheduleLike } from '../src/lib/doseTimes';
import { deviceTransitions, isTakenOnTime } from '../src/lib/doseState';
import { addDays, isValidHHmm, isValidTimeZone, localDateStr, localHHmm, localToUtc, weekdayOf } from '../src/lib/time';

const IST = 'Europe/Istanbul';
const SLOT_TIMES = { MORNING: '08:00', NOON: '13:00', EVENING: '19:00', NIGHT: '22:00' } as const;

describe('time helpers', () => {
  it('converts Istanbul local time to UTC (UTC+3, no DST)', () => {
    assert.equal(localToUtc('2026-12-05', '08:00', IST).toISOString(), '2026-12-05T05:00:00.000Z');
    assert.equal(localToUtc('2026-07-01', '08:00', IST).toISOString(), '2026-07-01T05:00:00.000Z');
  });

  it('handles daylight saving time in other zones', () => {
    assert.equal(localToUtc('2026-07-01', '09:00', 'America/New_York').toISOString(), '2026-07-01T13:00:00.000Z');
    assert.equal(localToUtc('2026-12-01', '09:00', 'America/New_York').toISOString(), '2026-12-01T14:00:00.000Z');
  });

  it('finds the local date across midnight', () => {
    assert.equal(localDateStr(new Date('2026-12-05T22:30:00Z'), IST), '2026-12-06');
    assert.equal(localHHmm(new Date('2026-12-05T22:30:00Z'), IST), '01:30');
  });

  it('does calendar arithmetic', () => {
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2026-03-01', -1), '2026-02-28');
    assert.equal(weekdayOf('2026-12-05'), 6); // Saturday
  });

  it('validates input', () => {
    assert.equal(isValidTimeZone('Europe/Istanbul'), true);
    assert.equal(isValidTimeZone('Mars/Olympus'), false);
    assert.equal(isValidHHmm('08:30'), true);
    assert.equal(isValidHHmm('24:00'), false);
    assert.equal(isValidHHmm('8:30'), false);
  });
});

describe('computeDoseTimes', () => {
  const everyDay: ScheduleLike = {
    slot: 'MORNING',
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    startDate: new Date('2026-12-01T00:00:00Z'),
    endDate: null,
  };
  // 09:00 in Istanbul on Saturday 2026-12-05, so today's 08:00 dose is already in the past
  const now = new Date('2026-12-05T06:00:00Z');

  it('skips doses in the past and covers the horizon', () => {
    const times = computeDoseTimes(everyDay, SLOT_TIMES, IST, now, 2).map((d) => d.toISOString());
    assert.deepEqual(times, ['2026-12-06T05:00:00.000Z', '2026-12-07T05:00:00.000Z']);
  });

  it('respects days of week (Sunday only)', () => {
    const sundayOnly = { ...everyDay, daysOfWeek: [0] };
    const times = computeDoseTimes(sundayOnly, SLOT_TIMES, IST, now, 2).map((d) => d.toISOString());
    assert.deepEqual(times, ['2026-12-06T05:00:00.000Z']);
  });

  it('respects start and end dates', () => {
    const ended = { ...everyDay, endDate: new Date('2026-12-05T00:00:00Z') };
    assert.deepEqual(computeDoseTimes(ended, SLOT_TIMES, IST, now, 2), []);
    const notStarted = { ...everyDay, startDate: new Date('2026-12-07T00:00:00Z') };
    assert.deepEqual(
      computeDoseTimes(notStarted, SLOT_TIMES, IST, now, 2).map((d) => d.toISOString()),
      ['2026-12-07T05:00:00.000Z'],
    );
  });

  it('uses the patient slot time', () => {
    const times = computeDoseTimes(everyDay, { ...SLOT_TIMES, MORNING: '07:30' }, IST, now, 1);
    assert.equal(times[0].toISOString(), '2026-12-06T04:30:00.000Z');
  });
});

describe('deviceTransitions', () => {
  const ts = new Date('2026-12-05T05:00:00Z');

  it('dispensed only moves SCHEDULED forward; late reports just record the time', () => {
    const rules = deviceTransitions('dispensed', ts);
    assert.deepEqual(rules[0].from, ['SCHEDULED']);
    assert.equal(rules[0].data.status, 'DISPENSED');
    assert.deepEqual(rules[1].from, ['MISSED']);
    assert.equal(rules[1].data.status, undefined);
  });

  it('taken can come from any open or missed state but never from TAKEN (idempotent)', () => {
    const [rule] = deviceTransitions('taken', ts);
    assert.ok(rule.from.includes('MISSED'));
    assert.ok(!rule.from.includes('TAKEN'));
    assert.equal(rule.data.confirmedVia, 'DEVICE');
  });

  it('on time = inside the window and before the dose would be MISSED', () => {
    const at = (min: number) => new Date(ts.getTime() + min * 60_000);
    // defaults: window 60, grace 60
    assert.equal(isTakenOnTime(ts, at(-30), 60, 60), true);
    assert.equal(isTakenOnTime(ts, at(60), 60, 60), true);
    assert.equal(isTakenOnTime(ts, at(61), 60, 60), false);
    assert.equal(isTakenOnTime(ts, at(-61), 60, 60), false);
    assert.equal(isTakenOnTime(ts, null, 60, 60), false);
    // grace shorter than the window: confirmed after it was marked MISSED -> late
    assert.equal(isTakenOnTime(ts, at(2), 60, 2), true);
    assert.equal(isTakenOnTime(ts, at(4), 60, 2), false);
    assert.equal(isTakenOnTime(ts, at(-30), 60, 2), true);
  });

  it('error keeps the error code', () => {
    const [rule] = deviceTransitions('error', ts, 'JAM');
    assert.equal(rule.data.errorCode, 'JAM');
    assert.equal(deviceTransitions('error', ts)[0].data.errorCode, 'UNKNOWN');
  });
});
