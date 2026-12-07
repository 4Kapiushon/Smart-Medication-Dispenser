import { useState } from 'react';
import { useDevice, useDoses, useMe, useMedications } from '../api/hooks';
import { DeviceBadge } from '../components/DeviceBadge';
import { DoseList, NextDoseCard } from '../components/Doses';
import { isOpen, todaysDoses } from '../lib/doses';
import { LinkButton, QueryState, SectionTitle, SuccessBox } from '../components/ui';
import { t } from '../i18n';
import { localDaysRange } from '../lib/range';
import { formatDate } from '../lib/time';
import { usePatientScope } from '../patientScopeContext';

/** First visit: no medications yet. Offers the next steps; "Pair dispenser" only while none is paired. */
function EmptyStart({ basePath, paired, canEdit }: { basePath: string; paired: boolean | undefined; canEdit: boolean }) {
  return (
    <section
      aria-labelledby="today-empty-title"
      className="rounded-2xl border-4 border-blue-900 bg-blue-50 p-6"
      data-testid="today-empty"
    >
      <h2 id="today-empty-title" className="text-3xl font-bold">
        {t('today.emptyTitle')}
      </h2>
      <p className="mt-2 text-xl">{paired ? t('today.emptyTextPaired') : t('today.emptyText')}</p>
      {canEdit && (
        <div className="mt-5 flex flex-wrap gap-3">
          <LinkButton to={`${basePath}/medications`}>{t('today.addMedication')}</LinkButton>
          {paired === false && (
            <LinkButton to={`${basePath}/device`} variant="secondary">
              {t('today.pairDispenser')}
            </LinkButton>
          )}
        </div>
      )}
    </section>
  );
}

/** The patient's start page: next dose, today's doses, big "I took it" button. Polls every 15 s. */
export default function TodayPage() {
  const me = useMe();
  const { patientId, timezone, canEdit, basePath } = usePatientScope();
  // today and tomorrow, so "next dose" also works late in the evening
  const { from, to } = localDaysRange(timezone, 2);
  const doses = useDoses(patientId, from, to, true);
  const meds = useMedications(patientId);
  const device = useDevice(patientId); // polls with the page, so the badge stays current
  const [message, setMessage] = useState<string | null>(null);

  const list = doses.data ?? [];
  const next = list.find(isOpen);
  const today = todaysDoses(list, timezone);
  const onDone = (applied: boolean) => setMessage(applied ? t('today.confirmed') : t('today.alreadyDone'));
  // undefined while loading: nothing is suggested until the answer is known
  const paired = device.data?.paired;
  const noMedications = meds.data?.length === 0;

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-4xl font-bold">{t('today.hello', { name: me.data?.user.name ?? '' })}</h1>
        <p className="mt-2 text-2xl">{formatDate(new Date().toISOString(), timezone)}</p>
        <p className="mt-1 text-base text-gray-700">
          {t('app.timesIn', { timezone })} {t('today.autoRefresh')}
        </p>
        {device.data && (
          <p className="mt-3">
            <DeviceBadge device={device.data} />
          </p>
        )}
      </div>

      <div aria-live="polite">{message && <SuccessBox>{message}</SuccessBox>}</div>

      <QueryState query={doses}>
        <div className="flex flex-col gap-8">
          {noMedications && !next ? (
            <EmptyStart basePath={basePath} paired={paired} canEdit={canEdit} />
          ) : (
            <>
              {next ? (
                <NextDoseCard dose={next} tz={timezone} patientId={patientId} canEdit={canEdit} onDone={onDone} />
              ) : (
                <p className="rounded-2xl border-4 border-blue-900 bg-blue-50 p-6 text-2xl">{t('today.noNext')}</p>
              )}
              {canEdit && paired === false && (
                <div className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-gray-700 bg-white p-4" data-testid="pair-hint">
                  <p className="text-lg">{t('today.pairHint')}</p>
                  <LinkButton to={`${basePath}/device`} variant="secondary">
                    {t('today.pairDispenser')}
                  </LinkButton>
                </div>
              )}
            </>
          )}
          {!(noMedications && today.length === 0) && (
            <section>
              <SectionTitle>{t('today.list')}</SectionTitle>
              <DoseList
                doses={today}
                tz={timezone}
                patientId={patientId}
                canEdit={canEdit}
                onDone={onDone}
                noButtonFor={next?.id}
              />
            </section>
          )}
        </div>
      </QueryState>
    </div>
  );
}
