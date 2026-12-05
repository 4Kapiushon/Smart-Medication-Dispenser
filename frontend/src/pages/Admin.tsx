import { useState, type FormEvent } from 'react';
import { useRegisterDevice } from '../api/hooks';
import { Button, Card, ErrorBox, PageTitle, TextField } from '../components/ui';
import { t } from '../i18n';

function Secret({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mb-4">
      <p className="text-lg font-semibold">{label}</p>
      <div className="mt-1 flex flex-wrap items-center gap-3">
        <code className="rounded-lg border-2 border-gray-800 bg-gray-50 px-3 py-2 text-xl break-all">{value}</code>
        <Button
          variant="secondary"
          onClick={() =>
            navigator.clipboard
              ?.writeText(value)
              .then(() => setCopied(true))
              .catch(() => setCopied(false))
          }
        >
          {copied ? t('admin.copied') : t('admin.copy')}
        </Button>
      </div>
    </div>
  );
}

export default function AdminPage() {
  const registerDevice = useRegisterDevice();
  const [serial, setSerial] = useState('');

  function submit(e: FormEvent) {
    e.preventDefault();
    registerDevice.mutate(serial.trim(), { onSuccess: () => setSerial('') });
  }

  const result = registerDevice.data;
  return (
    <div>
      <PageTitle sub={t('admin.intro')}>{t('admin.title')}</PageTitle>
      <Card className="mb-6">
        <form onSubmit={submit}>
          <TextField
            label={t('admin.serial')}
            value={serial}
            onChange={setSerial}
            required
            minLength={3}
            maxLength={64}
            autoComplete="off"
          />
          <ErrorBox error={registerDevice.error} />
          <Button type="submit" disabled={registerDevice.isPending}>
            {registerDevice.isPending ? t('action.saving') : t('admin.register')}
          </Button>
        </form>
      </Card>
      {result && (
        <section role="status" className="rounded-2xl border-4 border-amber-700 bg-amber-50 p-5">
          <h2 className="mb-2 text-2xl font-bold">{t('admin.done', { serial: result.device.serial })}</h2>
          <p className="mb-4 text-xl font-semibold">⚠ {t('admin.onceWarning')}</p>
          <Secret label={t('admin.apiKey')} value={result.apiKey} />
          <Secret label={t('admin.pairingCode')} value={result.pairingCode} />
        </section>
      )}
    </div>
  );
}
