import { useState, type FormEvent } from 'react';
import { useDoses } from '../api/hooks';
import { ScopedTitle } from '../components/ScopedTitle';
import { Button, Card, ErrorBox, QueryState, StatusBadge, TextField } from '../components/ui';
import { t } from '../i18n';
import { addDays, formatDate, formatTime, localDateStr, localToUtc } from '../lib/time';
import { usePatientScope } from '../patientScopeContext';

const MAX_ROWS = 500; // the API returns at most 500 doses

/** From/to are local calendar dates in the patient's time zone, both included. */
function toRange(from: string, to: string, tz: string) {
  return {
    from: localToUtc(from, '00:00', tz).toISOString(),
    to: new Date(localToUtc(addDays(to, 1), '00:00', tz).getTime() - 1).toISOString(),
  };
}

export default function HistoryPage() {
  const { patientId, timezone } = usePatientScope();
  const today = localDateStr(new Date(), timezone);
  const [fromInput, setFromInput] = useState(addDays(today, -6));
  const [toInput, setToInput] = useState(today);
  const [range, setRange] = useState({ from: addDays(today, -6), to: today });
  const [rangeError, setRangeError] = useState<string | null>(null);

  const iso = toRange(range.from, range.to, timezone);
  const doses = useDoses(patientId, iso.from, iso.to);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!fromInput || !toInput || fromInput > toInput) {
      setRangeError(t('history.badRange'));
      return;
    }
    setRangeError(null);
    setRange({ from: fromInput, to: toInput });
  }

  // newest first is easier to read in a history
  const rows = [...(doses.data ?? [])].reverse();

  return (
    <div>
      <ScopedTitle>{t('history.title')}</ScopedTitle>
      <Card className="mb-6">
        <form onSubmit={submit} className="flex flex-wrap items-end gap-x-6">
          <div className="min-w-56">
            <TextField label={t('history.from')} type="date" value={fromInput} onChange={setFromInput} required />
          </div>
          <div className="min-w-56">
            <TextField label={t('history.to')} type="date" value={toInput} onChange={setToInput} required />
          </div>
          <div className="mb-4">
            <Button type="submit">{t('history.show')}</Button>
          </div>
        </form>
        {rangeError && <ErrorBox error={new Error(rangeError)} />}
      </Card>

      <QueryState query={doses}>
        {rows.length === 0 ? (
          <p className="text-xl">{t('history.none')}</p>
        ) : (
          <>
            {rows.length >= MAX_ROWS && <p className="mb-3 text-lg">{t('history.limit')}</p>}
            <div className="overflow-x-auto rounded-xl border-2 border-gray-800">
              <table className="w-full border-collapse text-left text-lg">
                <thead className="bg-gray-100">
                  <tr>
                    <th scope="col" className="p-3">{t('history.date')}</th>
                    <th scope="col" className="p-3">{t('history.time')}</th>
                    <th scope="col" className="p-3">{t('history.medication')}</th>
                    <th scope="col" className="p-3">{t('history.amount')}</th>
                    <th scope="col" className="p-3">{t('history.status')}</th>
                    <th scope="col" className="p-3">{t('history.takenAt')}</th>
                    <th scope="col" className="p-3">{t('history.via')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((d) => (
                    <tr key={d.id} className="border-t-2 border-gray-300">
                      <td className="p-3 whitespace-nowrap">{formatDate(d.scheduledAt, timezone)}</td>
                      <td className="p-3 tabular-nums">{formatTime(d.scheduledAt, timezone)}</td>
                      <td className="p-3">
                        {d.medication.name}
                        {d.medication.strength && <span className="text-gray-700"> · {d.medication.strength}</span>}
                      </td>
                      <td className="p-3">{d.doseAmount}</td>
                      <td className="p-3">
                        <StatusBadge status={d.status} />
                        {d.errorCode && <div className="mt-1 text-base">{d.errorCode}</div>}
                      </td>
                      <td className="p-3 tabular-nums">{d.takenAt ? formatTime(d.takenAt, timezone) : '–'}</td>
                      <td className="p-3">{d.confirmedVia ? t(`history.via.${d.confirmedVia}`) : '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </QueryState>
    </div>
  );
}
