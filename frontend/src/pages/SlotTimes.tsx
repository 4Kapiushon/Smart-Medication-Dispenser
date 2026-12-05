import { useState, type FormEvent } from 'react';
import { useSaveSlotTimes, useSlotTimes } from '../api/hooks';
import { SLOTS, type SlotTimes } from '../api/types';
import { ScopedTitle } from '../components/ScopedTitle';
import { Button, Card, ErrorBox, QueryState, SuccessBox, TextField } from '../components/ui';
import { t } from '../i18n';
import { usePatientScope } from '../patientScopeContext';

function SlotTimesForm({ initial, canEdit }: { initial: SlotTimes; canEdit: boolean }) {
  const { patientId } = usePatientScope();
  const save = useSaveSlotTimes(patientId);
  const [values, setValues] = useState<SlotTimes>(initial);

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate(values);
  }

  if (!canEdit) {
    return (
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-2xl">
        {SLOTS.map((slot) => (
          <div key={slot} className="contents">
            <dt className="font-semibold">{t(`slot.${slot}`)}</dt>
            <dd className="tabular-nums">{initial[slot]}</dd>
          </div>
        ))}
      </dl>
    );
  }

  return (
    <form onSubmit={submit}>
      <div className="grid gap-x-6 sm:grid-cols-2">
        {SLOTS.map((slot) => (
          <TextField
            key={slot}
            label={t(`slot.${slot}`)}
            type="time"
            required
            value={values[slot]}
            onChange={(v) => {
              save.reset();
              setValues((old) => ({ ...old, [slot]: v }));
            }}
          />
        ))}
      </div>
      <ErrorBox error={save.error} />
      {save.isSuccess && <SuccessBox>{t('slotTimes.saved')}</SuccessBox>}
      <Button type="submit" disabled={save.isPending}>
        {save.isPending ? t('action.saving') : t('action.save')}
      </Button>
    </form>
  );
}

export default function SlotTimesPage() {
  const { patientId, canEdit } = usePatientScope();
  const slotTimes = useSlotTimes(patientId);
  return (
    <div>
      <ScopedTitle sub={t('slotTimes.intro')}>{t('slotTimes.title')}</ScopedTitle>
      <Card>
        <QueryState query={slotTimes}>
          {slotTimes.data && <SlotTimesForm initial={slotTimes.data} canEdit={canEdit} />}
        </QueryState>
      </Card>
    </div>
  );
}
