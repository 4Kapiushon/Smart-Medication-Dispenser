import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useAcceptInvite, useAdherence, useCreatePatient, useMe, usePatients } from '../api/hooks';
import type { PatientSummary } from '../api/types';
import { AdherenceBadge } from '../components/AdherenceBadge';
import { Button, Card, ErrorBox, PageTitle, QueryState, SectionTitle, SelectField, SuccessBox, TextField } from '../components/ui';
import { t } from '../i18n';
import { allTimeZones, browserTimeZone } from '../lib/time';

function PatientRow({ patient }: { patient: PatientSummary }) {
  const adherence = useAdherence(patient.id, 7);
  return (
    <li>
      <Link
        to={`/care/patients/${patient.id}`}
        className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-gray-800 p-4 hover:bg-blue-50"
      >
        <span className="mr-auto text-2xl font-bold text-blue-950 underline">{patient.fullName}</span>
        <span className="text-lg">{t('care.adherence7')}:</span>
        {adherence.isPending ? (
          <span className="text-lg">{t('app.loading')}</span>
        ) : adherence.error ? (
          <span className="text-lg">–</span>
        ) : (
          <AdherenceBadge percent={adherence.data?.adherencePercent ?? null} />
        )}
        <span aria-hidden="true" className="text-2xl">
          →
        </span>
      </Link>
    </li>
  );
}

function AcceptInviteForm() {
  const accept = useAcceptInvite();
  const [code, setCode] = useState('');
  function submit(e: FormEvent) {
    e.preventDefault();
    accept.mutate(code.trim(), { onSuccess: () => setCode('') });
  }
  return (
    <form onSubmit={submit}>
      <TextField
        label={t('care.code')}
        hint={t('care.codeHint')}
        value={code}
        onChange={(v) => {
          accept.reset();
          setCode(v.toUpperCase());
        }}
        required
        minLength={4}
        maxLength={20}
        autoComplete="off"
      />
      <ErrorBox error={accept.error} />
      {accept.isSuccess && <SuccessBox>{t('care.joined')}</SuccessBox>}
      <Button type="submit" disabled={accept.isPending}>
        {accept.isPending ? t('action.saving') : t('care.join')}
      </Button>
    </form>
  );
}

function AddRelativeForm() {
  const create = useCreatePatient();
  const [fullName, setFullName] = useState('');
  const [timezone, setTimezone] = useState(browserTimeZone());
  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate({ fullName: fullName.trim(), timezone }, { onSuccess: () => setFullName('') });
  }
  return (
    <form onSubmit={submit}>
      <p className="mb-4 text-lg">{t('care.addRelativeHint')}</p>
      <TextField
        label={t('care.fullName')}
        value={fullName}
        onChange={(v) => {
          create.reset();
          setFullName(v);
        }}
        required
        maxLength={100}
      />
      <SelectField
        label={t('auth.timezone')}
        hint={t('auth.timezoneHint')}
        value={timezone}
        onChange={setTimezone}
        options={allTimeZones().map((z) => ({ value: z, label: z }))}
      />
      <ErrorBox error={create.error} />
      {create.data && (
        <SuccessBox>
          {t('care.added')}{' '}
          <Link className="font-semibold underline" to={`/care/patients/${create.data.patient.id}`}>
            {create.data.patient.fullName} →
          </Link>
        </SuccessBox>
      )}
      <Button type="submit" disabled={create.isPending}>
        {create.isPending ? t('action.saving') : t('action.add')}
      </Button>
    </form>
  );
}

/** Start page for caregivers and doctors. */
export default function CareHomePage() {
  const me = useMe();
  const patients = usePatients();
  const isCaregiver = me.data?.user.role === 'CAREGIVER';

  return (
    <div>
      <PageTitle>{t('care.title')}</PageTitle>
      <QueryState query={patients}>
        {patients.data && patients.data.length === 0 ? (
          <p className="text-xl">{t('care.none')}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {patients.data?.map((p) => <PatientRow key={p.id} patient={p} />)}
          </ul>
        )}
      </QueryState>

      <div className="mt-8 grid gap-6 md:grid-cols-2">
        <Card>
          <SectionTitle>{t('care.enterCode')}</SectionTitle>
          <AcceptInviteForm />
        </Card>
        {isCaregiver && (
          <Card>
            <SectionTitle>{t('care.addRelative')}</SectionTitle>
            <AddRelativeForm />
          </Card>
        )}
      </div>
    </div>
  );
}
