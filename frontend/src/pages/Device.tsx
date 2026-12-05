import { useState, type FormEvent } from 'react';
import { useDevice, usePairDevice, useUnpairDevice } from '../api/hooks';
import { ScopedTitle } from '../components/ScopedTitle';
import { Button, Card, ConfirmButton, ErrorBox, InfoBox, QueryState, SuccessBox, TextField } from '../components/ui';
import { t } from '../i18n';
import { formatDateTime } from '../lib/time';
import { usePatientScope } from '../patientScopeContext';

function PairForm() {
  const { patientId } = usePatientScope();
  const pair = usePairDevice(patientId);
  const [serial, setSerial] = useState('');
  const [code, setCode] = useState('');

  function submit(e: FormEvent) {
    e.preventDefault();
    pair.mutate({ serial: serial.trim(), pairingCode: code.trim() });
  }

  return (
    <form onSubmit={submit}>
      <p className="mb-4 text-lg">{t('device.pairingHint')}</p>
      <TextField label={t('device.serial')} value={serial} onChange={setSerial} required minLength={3} maxLength={64} />
      <TextField
        label={t('device.pairingCode')}
        value={code}
        onChange={(v) => setCode(v.toUpperCase())}
        required
        minLength={4}
        maxLength={20}
        autoComplete="off"
      />
      <ErrorBox error={pair.error} />
      <Button type="submit" disabled={pair.isPending}>
        {pair.isPending ? t('device.pairing') : t('device.pair')}
      </Button>
    </form>
  );
}

export default function DevicePage() {
  const { patientId, timezone, canEdit } = usePatientScope();
  const device = useDevice(patientId);
  const unpair = useUnpairDevice(patientId);
  const d = device.data;

  return (
    <div>
      <ScopedTitle>{t('device.title')}</ScopedTitle>

      {unpair.data && (
        <SuccessBox>
          {unpair.data.unpaired.map((u) => (
            <span key={u.serial} className="block">
              {t('device.unpaired', { serial: u.serial })}{' '}
              <strong className="font-mono text-2xl tracking-widest">{u.pairingCode}</strong>
            </span>
          ))}
          <span className="mt-2 block font-semibold">{t('device.unpairedNote')}</span>
        </SuccessBox>
      )}

      <Card>
        <QueryState query={device}>
          {d && !d.paired && (
            <>
              <p className="mb-4 text-2xl">{t('device.notPaired')}</p>
              {canEdit && <PairForm />}
            </>
          )}
          {d && d.paired && (
            <div>
              <h2 className="text-2xl font-bold">{t('device.paired')}</h2>
              <p className="mt-2 text-xl">
                {t('device.serial')}: <strong className="font-mono">{d.serial}</strong>
              </p>
              <p className="mt-3">
                <span
                  className={`inline-flex items-center gap-2 rounded-full border-2 px-4 py-1 text-xl font-bold ${
                    d.online ? 'border-green-800 bg-green-100 text-green-950' : 'border-red-800 bg-red-100 text-red-950'
                  }`}
                >
                  <span aria-hidden="true">{d.online ? '●' : '○'}</span>
                  {d.online ? t('device.online') : t('device.offline')}
                </span>
              </p>
              <p className="mt-3 text-lg">
                {d.lastSeenAt
                  ? t('device.lastSeen', { time: formatDateTime(d.lastSeenAt, timezone) })
                  : t('device.neverSeen')}
              </p>
              {d.firmwareVersion && <p className="text-lg">{t('device.firmware', { version: d.firmwareVersion })}</p>}
              {canEdit && (
                <div className="mt-6">
                  <ConfirmButton
                    label={t('device.unpair')}
                    confirmLabel={t('device.unpair')}
                    warning={t('device.unpairWarning')}
                    disabled={unpair.isPending}
                    onConfirm={() => unpair.mutate()}
                  />
                </div>
              )}
            </div>
          )}
        </QueryState>
        <ErrorBox error={unpair.error} />
      </Card>
      {!canEdit && <InfoBox>{t('patient.viewOnly')}</InfoBox>}
    </div>
  );
}
