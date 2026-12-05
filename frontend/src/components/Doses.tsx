import { useState } from 'react';
import { useAppConfig, useConfirmDose } from '../api/hooks';
import type { Dose } from '../api/types';
import { t } from '../i18n';
import { canConfirm } from '../lib/doses';
import { formatDateTime, formatTime, localDateStr } from '../lib/time';
import { Button, ErrorBox, StatusBadge, SuccessBox } from './ui';

function medLabel(d: Dose) {
  return d.medication.strength ? `${d.medication.name} (${d.medication.strength})` : d.medication.name;
}

/** "I took it" with a second, explicit "Yes" step, so a stray tap does not record a dose. */
export function ConfirmDose({
  dose,
  patientId,
  big = false,
  onDone,
}: {
  dose: Dose;
  patientId: string;
  big?: boolean;
  /** Called after a successful confirmation, so the page can keep a message visible. */
  onDone?: (applied: boolean) => void;
}) {
  const confirm = useConfirmDose(patientId);
  const [asking, setAsking] = useState(false);

  if (confirm.isSuccess) {
    if (onDone) return null; // the page shows the message
    return <SuccessBox>{confirm.data.applied ? t('today.confirmed') : t('today.alreadyDone')}</SuccessBox>;
  }

  return (
    <div className="mt-3">
      {!asking ? (
        <Button variant="success" big={big} onClick={() => setAsking(true)}>
          <span aria-hidden="true">✓</span> {t('today.tookIt')}
        </Button>
      ) : (
        <div className="rounded-xl border-2 border-green-800 bg-green-50 p-4">
          <p className="mb-3 text-xl font-semibold">{t('today.confirmQuestion', { medication: dose.medication.name })}</p>
          <div className="flex flex-wrap gap-3">
            <Button
              variant="success"
              big={big}
              disabled={confirm.isPending}
              onClick={() =>
                confirm.mutate(dose.id, {
                  onSuccess: (r) => onDone?.(r.applied),
                  onSettled: () => setAsking(false),
                })
              }
            >
              {confirm.isPending ? t('action.saving') : t('today.confirmYes')}
            </Button>
            <Button variant="secondary" big={big} onClick={() => setAsking(false)}>
              {t('action.cancel')}
            </Button>
          </div>
        </div>
      )}
      <ErrorBox error={confirm.error} />
    </div>
  );
}

export function NextDoseCard({
  dose,
  tz,
  patientId,
  canEdit,
  onDone,
}: {
  dose: Dose;
  tz: string;
  patientId: string;
  canEdit: boolean;
  onDone?: (applied: boolean) => void;
}) {
  const { confirmEarlyMin } = useAppConfig();
  const sameDay = localDateStr(dose.scheduledAt, tz) === localDateStr(new Date(), tz);
  return (
    <section
      aria-labelledby="next-dose-title"
      className="rounded-2xl border-4 border-blue-900 bg-blue-50 p-6"
    >
      <h2 id="next-dose-title" className="text-2xl font-bold text-blue-950">
        {t('today.next')}
      </h2>
      <p className="mt-3 text-5xl font-bold">
        {sameDay ? formatTime(dose.scheduledAt, tz) : formatDateTime(dose.scheduledAt, tz)}
      </p>
      <p className="mt-1 text-xl">{t(`slot.${dose.slot}`)}</p>
      <p className="mt-3 text-3xl font-semibold">
        {t('today.amount', { amount: dose.doseAmount, medication: medLabel(dose) })}
      </p>
      <div className="mt-3">
        <StatusBadge status={dose.status} />
      </div>
      {canEdit &&
        (canConfirm(dose, confirmEarlyMin) ? (
          <ConfirmDose key={dose.id} dose={dose} patientId={patientId} big onDone={onDone} />
        ) : (
          <p className="mt-3 text-xl">
            {t('today.confirmFrom', {
              time: formatTime(new Date(new Date(dose.scheduledAt).getTime() - confirmEarlyMin * 60_000).toISOString(), tz),
            })}
          </p>
        ))}
    </section>
  );
}

export function DoseList({
  doses,
  tz,
  patientId,
  canEdit,
  onDone,
  noButtonFor,
}: {
  doses: Dose[];
  tz: string;
  patientId: string;
  canEdit: boolean;
  onDone?: (applied: boolean) => void;
  /** A dose that already has a big button elsewhere on the page (the "next dose" card). */
  noButtonFor?: string;
}) {
  const { confirmEarlyMin } = useAppConfig();
  if (doses.length === 0) return <p className="text-xl">{t('today.none')}</p>;
  return (
    <ul className="flex flex-col gap-3">
      {doses.map((d) => (
        <li key={d.id} className="rounded-xl border-2 border-gray-800 p-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="text-3xl font-bold tabular-nums">{formatTime(d.scheduledAt, tz)}</span>
            <span className="text-lg">{t(`slot.${d.slot}`)}</span>
            <StatusBadge status={d.status} />
          </div>
          <p className="mt-2 text-2xl">{t('today.amount', { amount: d.doseAmount, medication: medLabel(d) })}</p>
          {d.status === 'TAKEN' && d.takenAt && (
            <p className="mt-1 text-lg">{t('today.takenAt', { time: formatTime(d.takenAt, tz) })}</p>
          )}
          {d.status === 'ERROR' && d.errorCode && <p className="mt-1 text-lg">⚠ {d.errorCode}</p>}
          {canEdit && canConfirm(d, confirmEarlyMin) && d.id !== noButtonFor && (
            <>
              {(d.status === 'MISSED' || d.status === 'ERROR') && <p className="mt-2 text-lg">{t('today.lateHint')}</p>}
              <ConfirmDose key={`${d.id}-${d.status}`} dose={d} patientId={patientId} onDone={onDone} />
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
