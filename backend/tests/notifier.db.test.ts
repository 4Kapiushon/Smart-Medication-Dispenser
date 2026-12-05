// Integration test against the development database (DATABASE_URL). Skipped when the database
// cannot be reached. Push and email senders are mocked: nothing leaves the machine.
// Note: markMissedDoses() works on the whole database, like the real scheduler would a minute later.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { prisma } from '../src/db';
import { setMailSender, type MailMessage } from '../src/services/mail';
import { flushDeliveries, notifyPatientCircle } from '../src/services/notifier';
import { setPushSender } from '../src/services/push';
import { markMissedDoses } from '../src/services/scheduler';

const tag = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let dbUp = false;

describe('notifier delivery (database, mocked push + email)', () => {
  const ids = { patientUser: '', patient: '', cgMail: '', cgNoMail: '', doctor: '' };
  const pushed: { endpoint: string; body: { title: string; body: string; url: string } }[] = [];
  const mailed: MailMessage[] = [];

  before(async () => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbUp = true;
    } catch {
      return;
    }
    const user = (kind: string, role: 'PATIENT' | 'CAREGIVER' | 'DOCTOR', extra = {}) =>
      prisma.user.create({ data: { email: `${kind}_${tag}@example.com`, passwordHash: 'x', name: `${kind} ${tag}`, role, ...extra } });
    const pu = await user('patient', 'PATIENT');
    const cg1 = await user('cg1', 'CAREGIVER');
    const cg2 = await user('cg2', 'CAREGIVER', { emailEnabled: false, pushEnabled: false });
    const doc = await user('doc', 'DOCTOR');
    const patient = await prisma.patient.create({ data: { userId: pu.id, fullName: `Patient ${tag}`, createdById: pu.id } });
    for (const m of [cg1, cg2, doc]) {
      await prisma.careLink.create({ data: { patientId: patient.id, memberUserId: m.id, status: 'ACTIVE' } });
    }
    Object.assign(ids, { patientUser: pu.id, patient: patient.id, cgMail: cg1.id, cgNoMail: cg2.id, doctor: doc.id });

    const sub = (userId: string, name: string) =>
      prisma.pushSubscription.create({ data: { userId, endpoint: `https://push.example/${tag}/${name}`, p256dh: 'p', auth: 'a' } });
    await sub(pu.id, 'patient-phone');
    await sub(cg1.id, 'cg1-phone');
    await sub(cg1.id, 'cg1-expired'); // the mock answers 410 Gone for this one
    await sub(cg2.id, 'cg2-phone'); // push switched off for this user

    setPushSender(async (t, body) => {
      if (t.endpoint.endsWith('/cg1-expired')) throw Object.assign(new Error('Gone'), { statusCode: 410 });
      pushed.push({ endpoint: t.endpoint, body: JSON.parse(body) });
    });
    setMailSender(async (m) => void mailed.push(m));
  });

  after(async () => {
    setPushSender();
    setMailSender();
    if (!ids.patient) return void (await prisma.$disconnect());
    await prisma.doseEvent.deleteMany({ where: { patientId: ids.patient } });
    await prisma.schedule.deleteMany({ where: { medication: { patientId: ids.patient } } });
    await prisma.medication.deleteMany({ where: { patientId: ids.patient } });
    await prisma.patient.delete({ where: { id: ids.patient } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `_${tag}@example.com` } } });
    await prisma.$disconnect();
  });

  it('MISSED_DOSE: stored for caregivers, pushed to their phones, emailed to caregivers who want it, 410 removed', async (t) => {
    if (!dbUp) return t.skip('database not reachable');
    await notifyPatientCircle(ids.patient, { caregivers: true }, { type: 'MISSED_DOSE', message: `missed ${tag}` });
    await flushDeliveries();

    const stored = await prisma.notification.findMany({ where: { message: `missed ${tag}` } });
    assert.deepEqual(stored.map((n) => n.userId).sort(), [ids.cgMail, ids.cgNoMail].sort()); // not the doctor

    assert.deepEqual(pushed.map((p) => p.endpoint), [`https://push.example/${tag}/cg1-phone`]);
    assert.equal(pushed[0].body.title, 'Missed dose');
    assert.equal(pushed[0].body.body, `missed ${tag}`);
    assert.equal(pushed[0].body.url, `/care/patients/${ids.patient}`);

    assert.deepEqual(mailed.map((m) => m.to), [`cg1_${tag}@example.com`]);
    assert.match(mailed[0].subject, /Missed dose/);

    const left = await prisma.pushSubscription.findMany({ where: { userId: ids.cgMail } });
    assert.deepEqual(left.map((s) => s.endpoint), [`https://push.example/${tag}/cg1-phone`]);
  });

  it('REMINDER: pushed to the patient, never emailed', async (t) => {
    if (!dbUp) return t.skip('database not reachable');
    pushed.length = 0;
    mailed.length = 0;
    await notifyPatientCircle(ids.patient, { patient: true }, { type: 'REMINDER', message: `reminder ${tag}` });
    await flushDeliveries();
    assert.deepEqual(pushed.map((p) => [p.endpoint, p.body.url]), [[`https://push.example/${tag}/patient-phone`, '/app']]);
    assert.equal(mailed.length, 0);
  });

  it('a failing push service and mail server do not break the scheduler', async (t) => {
    if (!dbUp) return t.skip('database not reachable');
    setPushSender(async () => {
      throw new Error('push service down');
    });
    setMailSender(async () => {
      throw new Error('SMTP down');
    });
    const med = await prisma.medication.create({ data: { patientId: ids.patient, name: `Pill ${tag}` } });
    const schedule = await prisma.schedule.create({
      data: { medicationId: med.id, slot: 'MORNING', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startDate: new Date('2026-01-01') },
    });
    const now = new Date();
    const dose = await prisma.doseEvent.create({
      data: { patientId: ids.patient, scheduleId: schedule.id, scheduledAt: new Date(now.getTime() - 3 * 3600_000) },
    });

    await markMissedDoses(now); // must not throw
    await flushDeliveries();
    assert.equal((await prisma.doseEvent.findUniqueOrThrow({ where: { id: dose.id } })).status, 'MISSED');
    const notes = await prisma.notification.count({ where: { doseEventId: dose.id, type: 'MISSED_DOSE' } });
    assert.equal(notes, 2); // both caregivers still get the in-app notification
  });
});
