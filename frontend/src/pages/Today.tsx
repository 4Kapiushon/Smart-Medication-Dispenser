import { useState } from 'react';
import { useDoses, useMe } from '../api/hooks';
import { DoseList, NextDoseCard } from '../components/Doses';
import { isOpen, todaysDoses } from '../lib/doses';
import { QueryState, SectionTitle, SuccessBox } from '../components/ui';
import { t } from '../i18n';
import { localDaysRange } from '../lib/range';
import { formatDate } from '../lib/time';
import { usePatientScope } from '../patientScopeContext';

/** The patient's start page: next dose, today's doses, big "I took it" button. Polls every 15 s. */
export default function TodayPage() {
  const me = useMe();
  const { patientId, timezone, canEdit } = usePatientScope();
  // today and tomorrow, so "next dose" also works late in the evening
  const { from, to } = localDaysRange(timezone, 2);
  const doses = useDoses(patientId, from, to, true);
  const [message, setMessage] = useState<string | null>(null);

  const list = doses.data ?? [];
  const next = list.find(isOpen);
  const today = todaysDoses(list, timezone);
  const onDone = (applied: boolean) => setMessage(applied ? t('today.confirmed') : t('today.alreadyDone'));

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-4xl font-bold">{t('today.hello', { name: me.data?.user.name ?? '' })}</h1>
        <p className="mt-2 text-2xl">{formatDate(new Date().toISOString(), timezone)}</p>
        <p className="mt-1 text-base text-gray-700">
          {t('app.timesIn', { timezone })} {t('today.autoRefresh')}
        </p>
      </div>

      <div aria-live="polite">{message && <SuccessBox>{message}</SuccessBox>}</div>

      <QueryState query={doses}>
        <div className="flex flex-col gap-8">
          {next ? (
            <NextDoseCard dose={next} tz={timezone} patientId={patientId} canEdit={canEdit} onDone={onDone} />
          ) : (
            <p className="rounded-2xl border-4 border-blue-900 bg-blue-50 p-6 text-2xl">{t('today.noNext')}</p>
          )}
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
        </div>
      </QueryState>
    </div>
  );
}
