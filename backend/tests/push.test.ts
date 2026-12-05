import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { sendMail, setMailSender } from '../src/services/mail';
import { pushUrl, shouldEmail } from '../src/services/notifier';
import { isPushConfigured, pushToTargets, setPushSender, type PushTarget } from '../src/services/push';

const target = (id: string): PushTarget => ({ id, endpoint: `https://push.example/${id}`, p256dh: 'p', auth: 'a' });
const payload = { title: 'T', body: 'B', url: '/app' };
const httpError = (statusCode: number) => Object.assign(new Error(`HTTP ${statusCode}`), { statusCode });

describe('pushToTargets (mocked sender)', () => {
  afterEach(() => setPushSender());

  it('sends the JSON payload to every subscription', async () => {
    const calls: [string, unknown][] = [];
    setPushSender(async (t, body) => calls.push([t.endpoint, JSON.parse(body)]));
    const r = await pushToTargets([target('a'), target('b')], payload);
    assert.deepEqual(r, { sent: 2, failed: 0, gone: [] });
    assert.deepEqual(calls, [
      ['https://push.example/a', payload],
      ['https://push.example/b', payload],
    ]);
  });

  it('reports 404 and 410 as gone, other errors as failed, and never throws', async () => {
    setPushSender(async (t) => {
      if (t.id === 'gone410') throw httpError(410);
      if (t.id === 'gone404') throw httpError(404);
      if (t.id === 'server') throw httpError(500);
      if (t.id === 'sync') throw new Error('thrown synchronously'); // async fn: becomes a rejection
      return 'ok';
    });
    const r = await pushToTargets(
      [target('ok'), target('gone410'), target('gone404'), target('server'), target('sync')],
      payload,
    );
    assert.equal(r.sent, 1);
    assert.equal(r.failed, 2);
    assert.deepEqual(r.gone.sort(), ['gone404', 'gone410']);
  });

  it('a sender that throws before returning a promise is caught too', async () => {
    setPushSender(((): Promise<unknown> => {
      throw new Error('boom');
    }) as never);
    const r = await pushToTargets([target('x')], payload);
    assert.deepEqual(r, { sent: 0, failed: 1, gone: [] });
  });

  it('a mock sender counts as configured', () => {
    setPushSender(async () => undefined);
    assert.equal(isPushConfigured(), true);
  });
});

describe('email rules', () => {
  afterEach(() => setMailSender());

  it('only MISSED_DOSE and DEVICE_ERROR, only caregivers, only when switched on', () => {
    const cg = { role: 'CAREGIVER' as const, emailEnabled: true };
    assert.equal(shouldEmail('MISSED_DOSE', cg), true);
    assert.equal(shouldEmail('DEVICE_ERROR', cg), true);
    assert.equal(shouldEmail('REMINDER', cg), false);
    assert.equal(shouldEmail('MISSED_DOSE', { ...cg, emailEnabled: false }), false);
    assert.equal(shouldEmail('MISSED_DOSE', { role: 'PATIENT', emailEnabled: true }), false);
    assert.equal(shouldEmail('MISSED_DOSE', { role: 'DOCTOR', emailEnabled: true }), false);
  });

  it('sendMail never throws', async () => {
    setMailSender(async () => {
      throw new Error('SMTP down');
    });
    assert.equal(await sendMail({ to: 'x@example.com', subject: 's', text: 't' }), false);
    setMailSender(async () => undefined);
    assert.equal(await sendMail({ to: 'x@example.com', subject: 's', text: 't' }), true);
  });

  it('tapping a notification opens the right page per role', () => {
    assert.equal(pushUrl('PATIENT', 'p1'), '/app');
    assert.equal(pushUrl('CAREGIVER', 'p1'), '/care/patients/p1');
    assert.equal(pushUrl('ADMIN', 'p1'), '/notifications');
  });
});
