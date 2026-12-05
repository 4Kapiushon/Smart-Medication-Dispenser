import { Router } from 'express';
import { Slot } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db';
import { ah, HttpError } from '../lib/errors';
import { requireAccess } from '../lib/permissions';
import { localDateStr } from '../lib/time';
import { regenerateForPatient } from '../services/doseGenerator';

const router = Router();

// ---- medications -------------------------------------------------------------------------

const medicationSchema = z.object({
  name: z.string().trim().min(1).max(100),
  strength: z.string().trim().max(50).optional(),
  instructions: z.string().trim().max(500).optional(),
  compartmentSlot: z.nativeEnum(Slot).optional(),
});

router.get(
  '/patients/:id/medications',
  ah(async (req, res) => {
    await requireAccess(req.user!, req.params.id, 'view');
    const medications = await prisma.medication.findMany({
      where: { patientId: req.params.id, active: true },
      include: { schedules: { where: { active: true }, orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'asc' },
    });
    res.json({ medications });
  }),
);

router.post(
  '/patients/:id/medications',
  ah(async (req, res) => {
    await requireAccess(req.user!, req.params.id, 'edit');
    const body = medicationSchema.parse(req.body);
    const medication = await prisma.medication.create({ data: { ...body, patientId: req.params.id } });
    res.status(201).json({ medication });
  }),
);

async function loadMedication(id: string) {
  const med = await prisma.medication.findUnique({
    where: { id },
    include: { patient: { select: { timezone: true } } },
  });
  if (!med || !med.active) throw new HttpError(404, 'Medication not found');
  return med;
}

router.put(
  '/medications/:id',
  ah(async (req, res) => {
    const med = await loadMedication(req.params.id);
    await requireAccess(req.user!, med.patientId, 'edit');
    const body = medicationSchema.partial().parse(req.body);
    const medication = await prisma.medication.update({ where: { id: med.id }, data: body });
    await regenerateForPatient(med.patientId); // name change does not affect times, but keeps things consistent
    res.json({ medication });
  }),
);

// Soft delete: dose history must stay available for reports.
router.delete(
  '/medications/:id',
  ah(async (req, res) => {
    const med = await loadMedication(req.params.id);
    await requireAccess(req.user!, med.patientId, 'edit');
    await prisma.$transaction([
      prisma.schedule.updateMany({ where: { medicationId: med.id }, data: { active: false } }),
      prisma.medication.update({ where: { id: med.id }, data: { active: false } }),
    ]);
    await regenerateForPatient(med.patientId);
    res.status(204).end();
  }),
);

// ---- schedules ---------------------------------------------------------------------------

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

const scheduleBase = z.object({
  slot: z.nativeEnum(Slot),
  doseAmount: z.number().int().min(1).max(20).default(1),
  daysOfWeek: z
    .array(z.number().int().min(0).max(6))
    .min(1)
    .max(7)
    .default([0, 1, 2, 3, 4, 5, 6])
    .transform((a) => [...new Set(a)].sort()),
  startDate: dateStr.optional(),
  endDate: dateStr.nullable().optional(),
});
const endAfterStart = (d: { startDate?: string; endDate?: string | null }) =>
  !d.startDate || !d.endDate || d.endDate >= d.startDate;
const scheduleCreateSchema = scheduleBase.refine(endAfterStart, 'endDate must not be before startDate');
const scheduleUpdateSchema = scheduleBase.partial().refine(endAfterStart, 'endDate must not be before startDate');

const asDate = (s: string) => new Date(`${s}T00:00:00.000Z`);

router.get(
  '/medications/:id/schedules',
  ah(async (req, res) => {
    const med = await loadMedication(req.params.id);
    await requireAccess(req.user!, med.patientId, 'view');
    const schedules = await prisma.schedule.findMany({
      where: { medicationId: med.id, active: true },
      orderBy: { createdAt: 'asc' },
    });
    res.json({ schedules });
  }),
);

router.post(
  '/medications/:id/schedules',
  ah(async (req, res) => {
    const med = await loadMedication(req.params.id);
    await requireAccess(req.user!, med.patientId, 'edit');
    const body = scheduleCreateSchema.parse(req.body);
    const startDate = body.startDate ?? localDateStr(new Date(), med.patient.timezone);
    const schedule = await prisma.schedule.create({
      data: {
        medicationId: med.id,
        slot: body.slot,
        doseAmount: body.doseAmount,
        daysOfWeek: body.daysOfWeek,
        startDate: asDate(startDate),
        endDate: body.endDate ? asDate(body.endDate) : null,
      },
    });
    await regenerateForPatient(med.patientId);
    res.status(201).json({ schedule });
  }),
);

async function loadSchedule(id: string) {
  const schedule = await prisma.schedule.findUnique({
    where: { id },
    include: { medication: { select: { patientId: true } } },
  });
  if (!schedule || !schedule.active) throw new HttpError(404, 'Schedule not found');
  return schedule;
}

router.put(
  '/schedules/:id',
  ah(async (req, res) => {
    const existing = await loadSchedule(req.params.id);
    const patientId = existing.medication.patientId;
    await requireAccess(req.user!, patientId, 'edit');
    const body = scheduleUpdateSchema.parse(req.body);
    const schedule = await prisma.schedule.update({
      where: { id: existing.id },
      data: {
        ...(body.slot !== undefined && { slot: body.slot }),
        ...(body.doseAmount !== undefined && { doseAmount: body.doseAmount }),
        ...(body.daysOfWeek !== undefined && { daysOfWeek: body.daysOfWeek }),
        ...(body.startDate !== undefined && { startDate: asDate(body.startDate) }),
        ...(body.endDate !== undefined && { endDate: body.endDate ? asDate(body.endDate) : null }),
      },
    });
    await regenerateForPatient(patientId);
    res.json({ schedule });
  }),
);

router.delete(
  '/schedules/:id',
  ah(async (req, res) => {
    const existing = await loadSchedule(req.params.id);
    const patientId = existing.medication.patientId;
    await requireAccess(req.user!, patientId, 'edit');
    await prisma.schedule.update({ where: { id: existing.id }, data: { active: false } });
    await regenerateForPatient(patientId);
    res.status(204).end();
  }),
);

export default router;
