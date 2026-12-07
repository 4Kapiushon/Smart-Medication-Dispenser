import { useState } from 'react';
import { Link } from 'react-router';
import { useAdherence, useDevice, useDoses, useMedications, useNotifications } from '../api/hooks';
import { AdherenceBadge } from '../components/AdherenceBadge';
import { AdherenceChart } from '../components/AdherenceChart';
import { DeviceBadge } from '../components/DeviceBadge';
import { DoseList } from '../components/Doses';
import { Card, InfoBox, QueryState, SectionTitle } from '../components/ui';
import { t } from '../i18n';
import { todaysDoses } from '../lib/doses';
import { localDaysRange } from '../lib/range';
import { scheduleSummary } from '../lib/schedule';
import { formatDateTime } from '../lib/time';
import { usePatientScope } from '../patientScopeContext';
import { NotificationItem } from './Notifications';

const DAY_OPTIONS = [7, 30] as const;

/** Overview of one patient for caregivers and doctors. */
export default function CarePatientPage() {
  const { patientId, timezone, canEdit, basePath } = usePatientScope();
  const [days, setDays] = useState<(typeof DAY_OPTIONS)[number]>(7);
  const adherence = useAdherence(patientId, days, true);
  const today = localDaysRange(timezone, 1);
  const todayDoses = useDoses(patientId, today.from, today.to, true);
  // notifications only carry a dose id: match them to this patient's recent doses
  const recent = localDaysRange(timezone, 33, -30);
  const recentDoses = useDoses(patientId, recent.from, recent.to);
  const meds = useMedications(patientId);
  const notifications = useNotifications();
  const device = useDevice(patientId); // polls every 15 s like the rest of the page

  const doseIds = new Set((recentDoses.data ?? []).map((d) => d.id));
  const patientNotifications = (notifications.data ?? []).filter((n) => n.doseEventId && doseIds.has(n.doseEventId));

  return (
    <div className="flex flex-col gap-6">
      {!canEdit && <InfoBox>{t('patient.viewOnly')}</InfoBox>}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        {device.data && <DeviceBadge device={device.data} />}
        <p className="text-base text-gray-700">{t('app.timesIn', { timezone })}</p>
      </div>

      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <h2 className="mr-auto text-2xl font-bold">{t('patient.adherence')}</h2>
          <div role="group" aria-label={t('patient.adherence')} className="flex gap-2">
            {DAY_OPTIONS.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={days === d}
                onClick={() => setDays(d)}
                className={`min-h-12 rounded-lg border-2 border-blue-900 px-4 text-lg font-semibold ${
                  days === d ? 'bg-blue-900 text-white' : 'bg-white text-blue-900 hover:bg-blue-50'
                }`}
              >
                {t(d === 7 ? 'patient.days7' : 'patient.days30')}
              </button>
            ))}
          </div>
        </div>
        <QueryState query={adherence}>
          {adherence.data && (
            <>
              <p className="mb-2">
                <AdherenceBadge percent={adherence.data.adherencePercent} />
              </p>
              <p className="mb-4 text-lg">
                {t('patient.counts', {
                  onTime: adherence.data.onTime,
                  late: adherence.data.late,
                  missed: adherence.data.missed,
                  error: adherence.data.error,
                })}
              </p>
              <AdherenceChart data={adherence.data} />
              <p className="mt-3 text-base text-gray-700">{t('patient.chartNote')}</p>
            </>
          )}
        </QueryState>
      </Card>

      <Card>
        <SectionTitle>{t('patient.today')}</SectionTitle>
        <QueryState query={todayDoses}>
          <DoseList
            doses={todaysDoses(todayDoses.data ?? [], timezone)}
            tz={timezone}
            patientId={patientId}
            canEdit={canEdit}
          />
        </QueryState>
      </Card>

      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <h2 className="mr-auto text-2xl font-bold">{t('patient.medications')}</h2>
          <Link to={`${basePath}/medications`} className="text-lg font-semibold text-blue-900 underline">
            {canEdit ? t('action.edit') : t('nav.medications')} →
          </Link>
        </div>
        <QueryState query={meds}>
          {meds.data && meds.data.length === 0 ? (
            <p className="text-lg">{t('med.none')}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {meds.data?.map((m) => (
                <li key={m.id} className="rounded-lg border-2 border-gray-300 p-3">
                  <p className="text-xl font-semibold">
                    {m.name}
                    {m.strength && <span className="font-normal"> · {m.strength}</span>}
                  </p>
                  {m.schedules.length === 0 ? (
                    <p className="text-lg">{t('med.noSchedules')}</p>
                  ) : (
                    m.schedules.map((s) => (
                      <p key={s.id} className="text-lg">
                        {scheduleSummary(s)}
                      </p>
                    ))
                  )}
                </li>
              ))}
            </ul>
          )}
        </QueryState>
      </Card>

      <Card>
        <SectionTitle>{t('patient.notifications')}</SectionTitle>
        <QueryState query={notifications}>
          {patientNotifications.length === 0 ? (
            <p className="text-lg">{t('patient.noNotifications')}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {patientNotifications.map((n) => (
                <NotificationItem key={n.id} n={n} time={formatDateTime(n.createdAt, timezone)} />
              ))}
            </ul>
          )}
        </QueryState>
      </Card>
    </div>
  );
}
