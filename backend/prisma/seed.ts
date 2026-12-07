/**
 * Demo data for development ONLY. Creates a patient, a caregiver, an admin, two medications and a
 * simulated device. Slot times are set to "2 and 4 minutes from now" so a demo shows doses quickly.
 *   npm run seed
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomCode, randomToken, sha256Hex } from '../src/lib/crypto';
import { localHHmm, localDateStr } from '../src/lib/time';
import { regenerateForPatient } from '../src/services/doseGenerator';

const prisma = new PrismaClient();
const TZ = 'Europe/Istanbul';

async function upsertUser(email: string, name: string, role: 'PATIENT' | 'CAREGIVER' | 'ADMIN', password: string) {
  return prisma.user.upsert({
    where: { email },
    update: {},
    create: { email, name, role, passwordHash: await bcrypt.hash(password, 10), emailVerifiedAt: new Date() },
  });
}

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed demo data in production.');

  const admin = await upsertUser('admin@example.com', 'Demo Admin', 'ADMIN', 'Admin12345!');
  const patientUser = await upsertUser('patient@example.com', 'Demo Patient', 'PATIENT', 'Patient12345!');
  const caregiver = await upsertUser('caregiver@example.com', 'Demo Caregiver', 'CAREGIVER', 'Caregiver12345!');

  let patient = await prisma.patient.findUnique({ where: { userId: patientUser.id } });
  if (!patient) {
    patient = await prisma.patient.create({
      data: { userId: patientUser.id, fullName: 'Demo Patient', timezone: TZ, createdById: patientUser.id },
    });
  }

  await prisma.careLink.upsert({
    where: { patientId_memberUserId: { patientId: patient.id, memberUserId: caregiver.id } },
    update: {},
    create: { patientId: patient.id, memberUserId: caregiver.id, status: 'ACTIVE', canEdit: false },
  });

  // Slot times: two near-future ones for the demo, sensible defaults for the rest.
  const now = new Date();
  const soon = (minutes: number) => localHHmm(new Date(now.getTime() + minutes * 60_000), TZ);
  const slotTimes = { MORNING: soon(2), NOON: soon(4), EVENING: '19:00', NIGHT: '22:00' } as const;
  for (const [slot, localTime] of Object.entries(slotTimes)) {
    await prisma.slotTime.upsert({
      where: { patientId_slot: { patientId: patient.id, slot: slot as keyof typeof slotTimes } },
      update: { localTime },
      create: { patientId: patient.id, slot: slot as keyof typeof slotTimes, localTime },
    });
  }

  if ((await prisma.medication.count({ where: { patientId: patient.id } })) === 0) {
    const today = new Date(`${localDateStr(now, TZ)}T00:00:00.000Z`);
    const every = [0, 1, 2, 3, 4, 5, 6];
    const a = await prisma.medication.create({
      data: { patientId: patient.id, name: 'Demo pill A', strength: '10 mg', compartmentSlot: 'MORNING' },
    });
    const b = await prisma.medication.create({
      data: { patientId: patient.id, name: 'Demo pill B', strength: '500 mg', compartmentSlot: 'NOON' },
    });
    await prisma.schedule.create({
      data: { medicationId: a.id, slot: 'MORNING', doseAmount: 1, daysOfWeek: every, startDate: today },
    });
    await prisma.schedule.create({
      data: { medicationId: b.id, slot: 'NOON', doseAmount: 2, daysOfWeek: every, startDate: today },
    });
  }

  // The key is only stored as a hash, so an existing device gets a NEW key on every seed
  // (development only): the DEVICE_KEY is never lost. Any running simulator must use the new key.
  const apiKey = `dev_${randomToken(24)}`;
  let deviceInfo: string;
  if (await prisma.device.findUnique({ where: { serial: 'SIM-0001' } })) {
    await prisma.device.update({ where: { serial: 'SIM-0001' }, data: { apiKeyHash: sha256Hex(apiKey) } });
    deviceInfo = `Device SIM-0001 already existed: its key was rotated (the old key no longer works).\n  DEVICE_KEY=${apiKey}`;
  } else {
    await prisma.device.create({
      data: { serial: 'SIM-0001', apiKeyHash: sha256Hex(apiKey), patientId: patient.id, pairingCode: randomCode(8) },
    });
    deviceInfo = `Device SIM-0001 created and paired.\n  DEVICE_KEY=${apiKey}`;
  }

  await regenerateForPatient(patient.id);

  console.log(`
Seed finished (demo data, development only).
  admin      admin@example.com      Admin12345!
  patient    patient@example.com    Patient12345!
  caregiver  caregiver@example.com  Caregiver12345!
  patient id ${patient.id}
  ${deviceInfo}

Doses are due about 2 and 4 minutes from now. Start the API and the simulator to watch them.
(admin id ${admin.id})
`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
