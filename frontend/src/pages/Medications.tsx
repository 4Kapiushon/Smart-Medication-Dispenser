import { useState, type FormEvent } from 'react';
import { useMedicationMutations, useMedications, type MedicationInput, type ScheduleInput } from '../api/hooks';
import { SLOTS, type Medication, type Schedule, type Slot } from '../api/types';
import { ScopedTitle } from '../components/ScopedTitle';
import {
  Button,
  Card,
  ConfirmButton,
  ErrorBox,
  InfoBox,
  QueryState,
  SelectField,
  TextField,
} from '../components/ui';
import { t } from '../i18n';
import { ALL_DAYS, scheduleSummary } from '../lib/schedule';
import { localDateStr } from '../lib/time';
import { usePatientScope } from '../patientScopeContext';

// ---- medication form -------------------------------------------------------------------------

function MedicationForm({
  initial,
  onSubmit,
  onCancel,
  pending,
  error,
  submitLabel,
}: {
  initial?: Medication;
  onSubmit: (body: MedicationInput) => void;
  onCancel?: () => void;
  pending: boolean;
  error: unknown;
  submitLabel: string;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [strength, setStrength] = useState(initial?.strength ?? '');
  const [instructions, setInstructions] = useState(initial?.instructions ?? '');
  const [compartment, setCompartment] = useState<Slot | ''>(initial?.compartmentSlot ?? '');

  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit({
      name,
      // the API cannot clear these optional fields (no null), so an empty field is sent as ''
      strength: strength.trim() === '' && !initial?.strength ? undefined : strength,
      instructions: instructions.trim() === '' && !initial?.instructions ? undefined : instructions,
      compartmentSlot: compartment || undefined,
    });
  }

  return (
    <form onSubmit={submit}>
      <TextField label={t('med.name')} value={name} onChange={setName} required maxLength={100} />
      <TextField
        label={t('med.strength')}
        hint={t('med.strengthHint')}
        value={strength}
        onChange={setStrength}
        maxLength={50}
      />
      <TextField
        label={t('med.instructions')}
        hint={t('med.instructionsHint')}
        value={instructions}
        onChange={setInstructions}
        maxLength={500}
      />
      <SelectField<Slot | ''>
        label={t('med.compartment')}
        value={compartment}
        onChange={setCompartment}
        options={[
          // once set, the API cannot unset the compartment, so "not set" is only offered for new medications
          ...(initial?.compartmentSlot ? [] : [{ value: '' as const, label: t('med.compartmentNone') }]),
          ...SLOTS.map((s) => ({ value: s, label: t(`slot.${s}`) })),
        ]}
      />
      <ErrorBox error={error} />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? t('action.saving') : submitLabel}
        </Button>
        {onCancel && (
          <Button variant="secondary" onClick={onCancel}>
            {t('action.cancel')}
          </Button>
        )}
      </div>
    </form>
  );
}

// ---- schedule form ---------------------------------------------------------------------------

function ScheduleForm({
  initial,
  timezone,
  onSubmit,
  onCancel,
  pending,
  error,
}: {
  initial?: Schedule;
  timezone: string;
  onSubmit: (body: ScheduleInput) => void;
  onCancel: () => void;
  pending: boolean;
  error: unknown;
}) {
  const [slot, setSlot] = useState<Slot>(initial?.slot ?? 'MORNING');
  const [amount, setAmount] = useState(String(initial?.doseAmount ?? 1));
  const [days, setDays] = useState<number[]>(initial?.daysOfWeek ?? [0, 1, 2, 3, 4, 5, 6]);
  const [startDate, setStartDate] = useState(
    initial ? initial.startDate.slice(0, 10) : localDateStr(new Date(), timezone),
  );
  const [endDate, setEndDate] = useState(initial?.endDate ? initial.endDate.slice(0, 10) : '');
  const [localError, setLocalError] = useState<string | null>(null);

  function toggle(day: number) {
    setDays((d) => (d.includes(day) ? d.filter((x) => x !== day) : [...d, day]));
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (days.length === 0) {
      setLocalError(t('sched.pickDay'));
      return;
    }
    setLocalError(null);
    onSubmit({
      slot,
      doseAmount: Number(amount),
      daysOfWeek: [...days].sort(),
      startDate,
      endDate: endDate || null,
    });
  }

  return (
    <form onSubmit={submit} className="mt-3 rounded-xl border-2 border-blue-900 bg-blue-50 p-4">
      <SelectField<Slot>
        label={t('sched.slot')}
        value={slot}
        onChange={setSlot}
        options={SLOTS.map((s) => ({ value: s, label: t(`slot.${s}`) }))}
      />
      <TextField
        label={t('sched.amount')}
        type="number"
        min={1}
        max={20}
        value={amount}
        onChange={setAmount}
        required
      />
      <fieldset className="mb-4">
        <legend className="text-lg font-semibold">{t('sched.days')}</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {ALL_DAYS.map((d) => {
            const on = days.includes(d);
            return (
              <label
                key={d}
                className={`flex min-h-12 min-w-16 cursor-pointer items-center justify-center gap-2 rounded-lg border-2 px-3 text-lg font-semibold ${
                  on ? 'border-blue-900 bg-blue-900 text-white' : 'border-gray-800 bg-white'
                }`}
              >
                <input type="checkbox" className="sr-only" checked={on} onChange={() => toggle(d)} />
                <span aria-hidden="true">{on ? '✓' : ''}</span>
                <span className="sr-only">{t(`weekday.long.${d}` as 'weekday.long.0')}</span>
                <span aria-hidden="true">{t(`weekday.${d}` as 'weekday.0')}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <TextField label={t('sched.startDate')} type="date" value={startDate} onChange={setStartDate} required />
      <TextField
        label={t('sched.endDate')}
        hint={t('sched.endDateHint')}
        type="date"
        value={endDate}
        onChange={setEndDate}
        min={startDate}
      />
      {localError && <ErrorBox error={localError} />}
      <ErrorBox error={error} />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? t('action.saving') : t('action.save')}
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          {t('action.cancel')}
        </Button>
      </div>
    </form>
  );
}

// ---- one medication --------------------------------------------------------------------------

function ScheduleRow({
  schedule,
  patientId,
  canEdit,
  timezone,
}: {
  schedule: Schedule;
  patientId: string;
  canEdit: boolean;
  timezone: string;
}) {
  const m = useMedicationMutations(patientId);
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <li>
        <h4 className="sr-only">{t('sched.editTitle')}</h4>
        <ScheduleForm
          initial={schedule}
          timezone={timezone}
          pending={m.updateSchedule.isPending}
          error={m.updateSchedule.error}
          onCancel={() => setEditing(false)}
          onSubmit={(body) =>
            m.updateSchedule.mutate({ id: schedule.id, body }, { onSuccess: () => setEditing(false) })
          }
        />
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-lg border-2 border-gray-300 p-3">
      <span className="mr-auto text-lg">{scheduleSummary(schedule)}</span>
      {canEdit && (
        <>
          <Button variant="secondary" onClick={() => setEditing(true)}>
            {t('action.edit')}
          </Button>
          <ConfirmButton
            label={t('action.remove')}
            confirmLabel={t('action.confirmRemove')}
            disabled={m.removeSchedule.isPending}
            onConfirm={() => m.removeSchedule.mutate(schedule.id)}
          />
        </>
      )}
      {m.removeSchedule.error ? (
        <div className="w-full">
          <ErrorBox error={m.removeSchedule.error} />
        </div>
      ) : null}
    </li>
  );
}

function MedicationCard({ med, canEdit, timezone }: { med: Medication; canEdit: boolean; timezone: string }) {
  const m = useMedicationMutations(med.patientId);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);

  return (
    <Card label={med.name}>
      {editing ? (
        <>
          <h3 className="mb-3 text-2xl font-bold">{t('med.editTitle')}</h3>
          <MedicationForm
            initial={med}
            submitLabel={t('action.save')}
            pending={m.update.isPending}
            error={m.update.error}
            onCancel={() => setEditing(false)}
            onSubmit={(body) => m.update.mutate({ id: med.id, body }, { onSuccess: () => setEditing(false) })}
          />
        </>
      ) : (
        <div className="flex flex-wrap items-start gap-3">
          <div className="mr-auto">
            <h3 className="text-2xl font-bold">
              {med.name}
              {med.strength && <span className="font-normal"> · {med.strength}</span>}
            </h3>
            {med.instructions && <p className="mt-1 text-lg">{med.instructions}</p>}
            {med.compartmentSlot && (
              <p className="mt-1 text-lg">
                {t('med.compartment')}: {t(`slot.${med.compartmentSlot}`)}
              </p>
            )}
          </div>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setEditing(true)}>
                {t('action.edit')}
              </Button>
              <ConfirmButton
                label={t('action.delete')}
                confirmLabel={t('action.confirmDelete')}
                warning={t('med.deleteHint')}
                disabled={m.remove.isPending}
                onConfirm={() => m.remove.mutate(med.id)}
              />
            </div>
          )}
        </div>
      )}
      <ErrorBox error={m.remove.error} />

      <h4 className="mt-5 mb-2 text-xl font-semibold">{t('med.schedules')}</h4>
      {med.schedules.length === 0 ? (
        <p className="text-lg">{t('med.noSchedules')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {med.schedules.map((s) => (
            <ScheduleRow key={s.id} schedule={s} patientId={med.patientId} canEdit={canEdit} timezone={timezone} />
          ))}
        </ul>
      )}
      {canEdit &&
        (adding ? (
          <ScheduleForm
            timezone={timezone}
            pending={m.createSchedule.isPending}
            error={m.createSchedule.error}
            onCancel={() => setAdding(false)}
            onSubmit={(body) =>
              m.createSchedule.mutate({ medicationId: med.id, body }, { onSuccess: () => setAdding(false) })
            }
          />
        ) : (
          <Button className="mt-3" onClick={() => setAdding(true)}>
            + {t('med.addSchedule')}
          </Button>
        ))}
    </Card>
  );
}

// ---- page ------------------------------------------------------------------------------------

export default function MedicationsPage() {
  const { patientId, canEdit, timezone } = usePatientScope();
  const meds = useMedications(patientId);
  const m = useMedicationMutations(patientId);
  const [adding, setAdding] = useState(false);

  return (
    <div>
      <ScopedTitle>{t('med.title')}</ScopedTitle>
      {canEdit && <InfoBox>{t('med.prescriptionNote')}</InfoBox>}

      {canEdit &&
        (adding ? (
          <Card className="mb-6">
            <h2 className="mb-3 text-2xl font-bold">{t('med.add')}</h2>
            <MedicationForm
              submitLabel={t('action.add')}
              pending={m.create.isPending}
              error={m.create.error}
              onCancel={() => setAdding(false)}
              onSubmit={(body) => m.create.mutate(body, { onSuccess: () => setAdding(false) })}
            />
          </Card>
        ) : (
          <Button className="mb-6" onClick={() => setAdding(true)}>
            + {t('med.add')}
          </Button>
        ))}

      <QueryState query={meds}>
        {meds.data && meds.data.length === 0 ? (
          <p className="text-xl">{t('med.none')}</p>
        ) : (
          <div className="flex flex-col gap-5">
            {meds.data?.map((med) => (
              <MedicationCard key={med.id} med={med} canEdit={canEdit} timezone={timezone} />
            ))}
          </div>
        )}
      </QueryState>
    </div>
  );
}
