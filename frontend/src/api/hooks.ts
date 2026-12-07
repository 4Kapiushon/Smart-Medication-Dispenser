import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { turnPushOff } from '../lib/push';
import { ApiError, api } from './client';
import type {
  AdminUser,
  Adherence,
  AppConfig,
  CareLink,
  DeviceInfo,
  Dose,
  Invite,
  Kpis,
  Me,
  Medication,
  Notification,
  NotificationSettings,
  PatientDetail,
  PatientSummary,
  Role,
  Schedule,
  Slot,
  SlotTimes,
} from './types';

export const POLL_MS = 15_000;

// ---- auth ----------------------------------------------------------------------------------

/** The signed-in user, or null when not signed in. */
export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api<Me>('GET', '/auth/me');
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 5 * 60_000,
  });
}

interface AuthResponse {
  user: Me['user'];
  patientId?: string | null;
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; password: string }) => api<AuthResponse>('POST', '/auth/login', body),
    // /auth/login does not return patientId: ask /auth/me for the full picture
    onSuccess: async () => {
      qc.clear();
      await qc.fetchQuery({ queryKey: ['me'], queryFn: () => api<Me>('GET', '/auth/me') });
    },
  });
}

/** With EMAIL_VERIFICATION_REQUIRED the account is created but not signed in until the email is confirmed. */
export type RegisterResponse = AuthResponse | { verificationRequired: true; email: string };

export function useRegister() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; password: string; name: string; role: Role; timezone?: string }) =>
      api<RegisterResponse>('POST', '/auth/register', body),
    onSuccess: (data) => {
      if ('verificationRequired' in data) return;
      qc.clear();
      qc.setQueryData<Me>(['me'], { user: data.user, patientId: data.patientId ?? null });
    },
  });
}

export function useVerifyEmail() {
  return useMutation({
    mutationFn: (token: string) => api<{ verified: true }>('POST', '/auth/verify-email', { token }),
  });
}

/** The answer is the same whether or not the address has an account. */
export function useResendVerification() {
  return useMutation({
    mutationFn: (email: string) => api<{ message: string }>('POST', '/auth/resend-verification', { email }),
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      // A shared phone must not keep receiving the previous user's notifications.
      await turnPushOff().catch(() => undefined);
      await api<void>('POST', '/auth/logout');
    },
    onSettled: () => {
      qc.clear();
      qc.setQueryData(['me'], null);
    },
  });
}

// ---- server config ------------------------------------------------------------------------

/** Timing rules of the server. Until it has loaded, the server defaults are assumed. */
export const DEFAULT_CONFIG: AppConfig = { confirmEarlyMin: 15, onTimeWindowMin: 60, missedGraceMin: 60 };

export function useAppConfig(): AppConfig {
  const q = useQuery({
    queryKey: ['config'],
    queryFn: () => api<AppConfig>('GET', '/config'),
    staleTime: Infinity,
  });
  return q.data ?? DEFAULT_CONFIG;
}

// ---- admin ---------------------------------------------------------------------------------

export function useKpis() {
  return useQuery({
    queryKey: ['kpis'],
    queryFn: () => api<Kpis>('GET', '/admin/kpis'),
    refetchInterval: 60_000,
  });
}

export function useAdminUsers() {
  return useQuery({
    queryKey: ['adminUsers'],
    queryFn: () => api<{ users: AdminUser[] }>('GET', '/admin/users').then((r) => r.users),
  });
}

/** The temporary password in the result is shown once and never stored in the query cache. */
export function useResetPassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) =>
      api<{ user: AdminUser; temporaryPassword: string }>('POST', `/admin/users/${userId}/reset-password`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['adminUsers'] }),
  });
}

// ---- patients ------------------------------------------------------------------------------

export function usePatients() {
  return useQuery({
    queryKey: ['patients'],
    queryFn: () => api<{ patients: PatientSummary[] }>('GET', '/patients').then((r) => r.patients),
  });
}

export function usePatient(id: string | undefined) {
  return useQuery({
    queryKey: ['patient', id],
    queryFn: () => api<PatientDetail>('GET', `/patients/${id}`),
    enabled: !!id,
    staleTime: 60_000,
  });
}

export function useCreatePatient() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { fullName: string; timezone: string }) =>
      api<{ patient: PatientSummary }>('POST', '/patients', body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['patients'] }),
  });
}

// ---- doses & adherence ---------------------------------------------------------------------

export function useDoses(patientId: string | undefined, from: string, to: string, poll = false) {
  return useQuery({
    queryKey: ['doses', patientId, from, to],
    queryFn: () =>
      api<{ doses: Dose[] }>(
        'GET',
        `/patients/${patientId}/doses?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      ).then((r) => r.doses),
    enabled: !!patientId,
    refetchInterval: poll ? POLL_MS : false,
  });
}

export function useConfirmDose(patientId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (doseId: string) =>
      api<{ applied: boolean; dose: Pick<Dose, 'id' | 'status' | 'takenAt' | 'confirmedVia'> }>(
        'POST',
        `/doses/${doseId}/confirm`,
      ),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['doses', patientId] });
      void qc.invalidateQueries({ queryKey: ['adherence', patientId] });
    },
  });
}

export function useAdherence(patientId: string | undefined, days: number, poll = false) {
  return useQuery({
    queryKey: ['adherence', patientId, days],
    queryFn: () => api<Adherence>('GET', `/patients/${patientId}/adherence?days=${days}`),
    enabled: !!patientId,
    refetchInterval: poll ? POLL_MS : false,
  });
}

// ---- medications & schedules ---------------------------------------------------------------

/** For an update, `null` clears a field and a missing key leaves it unchanged. */
export interface MedicationInput {
  name: string;
  strength?: string | null;
  instructions?: string | null;
  compartmentSlot?: Slot | null;
}

export interface ScheduleInput {
  slot: Slot;
  doseAmount: number;
  daysOfWeek: number[];
  startDate?: string;
  endDate?: string | null;
}

export function useMedications(patientId: string | undefined) {
  return useQuery({
    queryKey: ['medications', patientId],
    queryFn: () =>
      api<{ medications: Medication[] }>('GET', `/patients/${patientId}/medications`).then((r) => r.medications),
    enabled: !!patientId,
  });
}

/** Medication/schedule changes regenerate planned doses on the server: refresh those too. */
function invalidatePlan(qc: QueryClient, patientId: string | undefined) {
  void qc.invalidateQueries({ queryKey: ['medications', patientId] });
  void qc.invalidateQueries({ queryKey: ['doses', patientId] });
}

export function useMedicationMutations(patientId: string | undefined) {
  const qc = useQueryClient();
  const done = () => invalidatePlan(qc, patientId);
  return {
    create: useMutation({
      mutationFn: (body: MedicationInput) =>
        api<{ medication: Medication }>('POST', `/patients/${patientId}/medications`, body),
      onSuccess: done,
    }),
    update: useMutation({
      mutationFn: ({ id, body }: { id: string; body: Partial<MedicationInput> }) =>
        api<{ medication: Medication }>('PUT', `/medications/${id}`, body),
      onSuccess: done,
    }),
    remove: useMutation({
      mutationFn: (id: string) => api<void>('DELETE', `/medications/${id}`),
      onSuccess: done,
    }),
    createSchedule: useMutation({
      mutationFn: ({ medicationId, body }: { medicationId: string; body: ScheduleInput }) =>
        api<{ schedule: Schedule }>('POST', `/medications/${medicationId}/schedules`, body),
      onSuccess: done,
    }),
    updateSchedule: useMutation({
      mutationFn: ({ id, body }: { id: string; body: Partial<ScheduleInput> }) =>
        api<{ schedule: Schedule }>('PUT', `/schedules/${id}`, body),
      onSuccess: done,
    }),
    removeSchedule: useMutation({
      mutationFn: (id: string) => api<void>('DELETE', `/schedules/${id}`),
      onSuccess: done,
    }),
  };
}

// ---- slot times ----------------------------------------------------------------------------

export function useSlotTimes(patientId: string | undefined) {
  return useQuery({
    queryKey: ['slotTimes', patientId],
    queryFn: () => api<{ slotTimes: SlotTimes }>('GET', `/patients/${patientId}/slot-times`).then((r) => r.slotTimes),
    enabled: !!patientId,
  });
}

export function useChangePassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { currentPassword: string; newPassword: string }) =>
      api<void>('POST', '/auth/change-password', body),
    // ends a forced change after an admin reset (me.user.mustChangePassword becomes false)
    onSuccess: () => qc.invalidateQueries({ queryKey: ['me'] }),
  });
}

export function useSaveSlotTimes(patientId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<SlotTimes>) =>
      api<{ slotTimes: SlotTimes }>('PUT', `/patients/${patientId}/slot-times`, body).then((r) => r.slotTimes),
    onSuccess: (slotTimes) => {
      qc.setQueryData(['slotTimes', patientId], slotTimes);
      void qc.invalidateQueries({ queryKey: ['doses', patientId] });
    },
  });
}

// ---- device --------------------------------------------------------------------------------

export function useDevice(patientId: string | undefined) {
  return useQuery({
    queryKey: ['device', patientId],
    queryFn: () => api<DeviceInfo>('GET', `/patients/${patientId}/device`),
    enabled: !!patientId,
    refetchInterval: POLL_MS,
  });
}

export function usePairDevice(patientId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { serial: string; pairingCode: string }) =>
      api<{ paired: true; serial: string }>('POST', '/devices/pair', { ...body, patientId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['device', patientId] }),
  });
}

export function useUnpairDevice(patientId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<{ unpaired: { serial: string; pairingCode: string }[] }>('DELETE', `/patients/${patientId}/device`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['device', patientId] }),
  });
}

export function useRegisterDevice() {
  return useMutation({
    mutationFn: (serial: string) =>
      api<{ device: { id: string; serial: string }; apiKey: string; pairingCode: string }>('POST', '/devices', {
        serial,
      }),
  });
}

// ---- care links ----------------------------------------------------------------------------

export function useCareLinks(patientId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['careLinks', patientId],
    queryFn: () =>
      api<{ careLinks: CareLink[] }>('GET', `/patients/${patientId}/care-links`).then((r) => r.careLinks),
    enabled: !!patientId && enabled,
  });
}

export function useCreateInvite(patientId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { relation: string; canEdit: boolean }) =>
      api<{ invite: Invite }>('POST', `/patients/${patientId}/invite`, body).then((r) => r.invite),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['careLinks', patientId] }),
  });
}

export function useRemoveCareLink(patientId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (linkId: string) => api<void>('DELETE', `/care-links/${linkId}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['careLinks', patientId] });
      void qc.invalidateQueries({ queryKey: ['patients'] });
    },
  });
}

export function useAcceptInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (code: string) =>
      api<{ careLink: { id: string; patientId: string; canEdit: boolean } }>('POST', '/care-links/accept', { code }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['patients'] }),
  });
}

// ---- notifications -------------------------------------------------------------------------

export function useNotifications(enabled = true) {
  return useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<{ notifications: Notification[] }>('GET', '/notifications').then((r) => r.notifications),
    enabled,
    refetchInterval: POLL_MS,
  });
}

export function usePushPublicKey() {
  return useQuery({
    queryKey: ['pushPublicKey'],
    queryFn: () => api<{ publicKey: string | null }>('GET', '/push/public-key').then((r) => r.publicKey),
    staleTime: Infinity,
  });
}

export function useNotificationSettings() {
  return useQuery({
    queryKey: ['notificationSettings'],
    queryFn: () => api<NotificationSettings>('GET', '/notification-settings'),
  });
}

export function useSaveNotificationSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { pushEnabled?: boolean; emailEnabled?: boolean }) =>
      api<NotificationSettings>('PUT', '/notification-settings', body),
    onSuccess: (data) => qc.setQueryData(['notificationSettings'], data),
  });
}

export function useMarkNotificationRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>('POST', `/notifications/${id}/read`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
}
