// Shapes of the backend responses (see backend/src/routes).

export type Role = 'PATIENT' | 'CAREGIVER' | 'DOCTOR' | 'ADMIN';
export type Slot = 'MORNING' | 'NOON' | 'EVENING' | 'NIGHT';
export const SLOTS: Slot[] = ['MORNING', 'NOON', 'EVENING', 'NIGHT'];
export type DoseStatus = 'SCHEDULED' | 'DISPENSED' | 'TAKEN' | 'MISSED' | 'SKIPPED' | 'ERROR';
export type Access = 'owner' | 'editor' | 'viewer';

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  /** true after an admin reset: the user must pick a new password on the Account page */
  mustChangePassword: boolean;
}

/** Row of GET /api/admin/users (never contains the password hash). */
export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  createdAt: string;
  mustChangePassword: boolean;
}

export interface Me {
  user: User;
  patientId: string | null;
}

export interface PatientSummary {
  id: string;
  fullName: string;
  timezone: string;
}

export interface PatientDetail {
  patient: PatientSummary & { createdAt: string };
  access: Access;
}

export type SlotTimes = Record<Slot, string>;

export interface Schedule {
  id: string;
  medicationId: string;
  slot: Slot;
  doseAmount: number;
  daysOfWeek: number[];
  startDate: string; // ISO, calendar date at UTC midnight
  endDate: string | null;
  active: boolean;
}

export interface Medication {
  id: string;
  patientId: string;
  name: string;
  strength: string | null;
  instructions: string | null;
  compartmentSlot: Slot | null;
  schedules: Schedule[];
}

export interface Dose {
  id: string;
  scheduledAt: string;
  status: DoseStatus;
  dispensedAt: string | null;
  takenAt: string | null;
  confirmedVia: 'DEVICE' | 'APP' | null;
  errorCode: string | null;
  slot: Slot;
  doseAmount: number;
  medication: { id: string; name: string; strength: string | null };
}

export interface DayStats {
  date: string;
  onTime: number;
  late: number;
  missed: number;
  error: number;
  pending: number;
}

export interface Adherence {
  days: number;
  from: string;
  to: string;
  timezone: string;
  onTime: number;
  late: number;
  missed: number;
  error: number;
  pending: number;
  adherencePercent: number | null;
  byDay: DayStats[];
}

/** GET /patients/:id/device. Online/offline is decided by the server (DEVICE_ONLINE_WINDOW_SEC). */
export type DeviceInfo =
  | { paired: false; status: 'unpaired'; online: false; onlineWindowSec: number }
  | {
      paired: true;
      status: 'online' | 'offline';
      online: boolean;
      /** seconds since the server last heard from the dispenser, null if never */
      secondsSinceSeen: number | null;
      onlineWindowSec: number;
      serial: string;
      lastSeenAt: string | null;
      firmwareVersion: string | null;
    };

export interface CareLink {
  id: string;
  relation: string;
  canEdit: boolean;
  status: 'PENDING' | 'ACTIVE';
  member: { id: string; name: string; role: Role } | null;
}

export interface Invite {
  id: string;
  inviteCode: string;
  inviteExpiresAt: string;
  canEdit: boolean;
}

export interface Notification {
  id: string;
  type: 'REMINDER' | 'MISSED_DOSE' | 'DEVICE_ERROR';
  message: string;
  doseEventId: string | null;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationSettings {
  pushEnabled: boolean;
  emailEnabled: boolean;
  pushAvailable: boolean;
  emailAvailable: boolean;
  emailApplies: boolean;
  subscriptions: number;
}

/** GET /api/config: timing rules of the server (minutes). */
export interface AppConfig {
  confirmEarlyMin: number;
  onTimeWindowMin: number;
  missedGraceMin: number;
}

export interface KpiSummary {
  count: number;
  median: number | null;
  p95: number | null;
}

export interface Kpis {
  generatedAt: string;
  days: number;
  reminderDelaySec: KpiSummary;
  apiResponseMs: KpiSummary & { windowHours: number };
  adherence: {
    patientId: string;
    fullName: string;
    onTime: number;
    late: number;
    missed: number;
    adherencePercent: number | null;
  }[];
}
