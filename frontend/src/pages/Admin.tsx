import { useState, type FormEvent } from 'react';
import { useAdminUsers, useKpis, useMe, useRegisterDevice, useResetPassword } from '../api/hooks';
import type { AdminUser, KpiSummary } from '../api/types';
import {
  Button,
  Card,
  ConfirmButton,
  ErrorBox,
  PageTitle,
  QueryState,
  SectionTitle,
  TextField,
} from '../components/ui';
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

function SummaryCard({ title, hint, value, unit }: { title: string; hint: string; value: KpiSummary; unit: string }) {
  const fmt = (n: number | null) => (n === null ? t('admin.kpiNoData') : `${n} ${unit}`);
  return (
    <Card label={title}>
      <h3 className="text-xl font-bold">{title}</h3>
      <dl className="mt-2 grid grid-cols-2 gap-2 text-lg">
        <dt>{t('admin.kpiMedian')}</dt>
        <dd className="text-2xl font-bold tabular-nums">{fmt(value.median)}</dd>
        <dt>{t('admin.kpiP95')}</dt>
        <dd className="text-2xl font-bold tabular-nums">{fmt(value.p95)}</dd>
      </dl>
      <p className="mt-2 text-base text-gray-700">{hint}</p>
    </Card>
  );
}

function KpiSection() {
  const kpis = useKpis();
  const k = kpis.data;
  return (
    <section aria-labelledby="kpi-title" className="mt-8">
      <h2 id="kpi-title" className="mb-1 text-2xl font-bold">
        {t('admin.kpiTitle', { days: k?.days ?? 7 })}
      </h2>
      <p className="mb-4 text-lg text-gray-800">{t('admin.kpiIntro')}</p>
      <QueryState query={kpis}>
        {k && (
          <>
            <div className="mb-6 grid gap-4 md:grid-cols-2">
              <SummaryCard
                title={t('admin.kpiReminder')}
                hint={t('admin.kpiReminderHint', { count: k.reminderDelaySec.count })}
                value={k.reminderDelaySec}
                unit="s"
              />
              <SummaryCard
                title={t('admin.kpiResponse')}
                hint={t('admin.kpiResponseHint', { count: k.apiResponseMs.count, hours: k.apiResponseMs.windowHours })}
                value={k.apiResponseMs}
                unit="ms"
              />
            </div>
            <SectionTitle>{t('admin.kpiAdherence')}</SectionTitle>
            {k.adherence.length === 0 ? (
              <p className="text-xl">{t('admin.kpiNoPatients')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-lg">
                  <thead>
                    <tr className="border-b-2 border-gray-800">
                      <th className="py-2 pr-4">{t('admin.kpiPatient')}</th>
                      <th className="py-2 pr-4 text-right">{t('admin.kpiOnTime')}</th>
                      <th className="py-2 pr-4 text-right">{t('admin.kpiLate')}</th>
                      <th className="py-2 pr-4 text-right">{t('admin.kpiMissed')}</th>
                      <th className="py-2 text-right">{t('admin.kpiPercent')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {k.adherence.map((a) => (
                      <tr key={a.patientId} className="border-b border-gray-300">
                        <td className="py-2 pr-4">{a.fullName}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">{a.onTime}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">{a.late}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">{a.missed}</td>
                        <td className="py-2 text-right font-semibold tabular-nums">
                          {a.adherencePercent === null ? '–' : `${a.adherencePercent}%`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </QueryState>
    </section>
  );
}

const dateFmt = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

function UsersSection() {
  const users = useAdminUsers();
  const myId = useMe().data?.user.id;
  const reset = useResetPassword();
  // shown once: kept only in this component's state, gone after "hide" or leaving the page
  const [shown, setShown] = useState<{ name: string; password: string } | null>(null);

  function resetFor(user: AdminUser) {
    setShown(null);
    reset.mutate(user.id, {
      onSuccess: (r) => {
        setShown({ name: user.name, password: r.temporaryPassword });
        reset.reset(); // do not keep the password in the mutation state
      },
    });
  }

  return (
    <section aria-labelledby="users-title" className="mt-8">
      <h2 id="users-title" className="mb-1 text-2xl font-bold">
        {t('admin.usersTitle')}
      </h2>
      <p className="mb-4 text-lg text-gray-800">{t('admin.usersIntro')}</p>
      {shown && (
        <section role="status" className="mb-6 rounded-2xl border-4 border-amber-700 bg-amber-50 p-5">
          <h3 className="mb-2 text-2xl font-bold">{t('admin.resetDone', { name: shown.name })}</h3>
          <p className="mb-4 text-xl font-semibold">⚠ {t('admin.tempOnce', { name: shown.name })}</p>
          <Secret label={t('admin.tempPassword')} value={shown.password} />
          <Button variant="secondary" onClick={() => setShown(null)}>
            {t('admin.tempHide')}
          </Button>
        </section>
      )}
      <ErrorBox error={reset.error} />
      <QueryState query={users}>
        {users.data &&
          (users.data.length === 0 ? (
            <p className="text-xl">{t('admin.noUsers')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table aria-labelledby="users-title" className="w-full border-collapse text-left text-lg">
                <thead>
                  <tr className="border-b-2 border-gray-800">
                    <th className="py-2 pr-4">{t('admin.userName')}</th>
                    <th className="py-2 pr-4">{t('admin.userEmail')}</th>
                    <th className="py-2 pr-4">{t('admin.userRole')}</th>
                    <th className="py-2 pr-4">{t('admin.userCreated')}</th>
                    <th className="py-2 pr-4">{t('admin.userStatus')}</th>
                    <th className="py-2">{t('admin.userActions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {users.data.map((u) => (
                    <tr key={u.id} className="border-b border-gray-300 align-top">
                      <td className="py-2 pr-4">{u.name}</td>
                      <td className="py-2 pr-4 break-all">{u.email}</td>
                      <td className="py-2 pr-4">{t(`role.${u.role}`)}</td>
                      <td className="py-2 pr-4 tabular-nums">{dateFmt.format(new Date(u.createdAt))}</td>
                      <td className="py-2 pr-4">{u.mustChangePassword ? t('admin.userMustChange') : t('admin.userOk')}</td>
                      <td className="py-2">
                        {u.id === myId ? (
                          <span className="text-base text-gray-700">{t('admin.you')}</span>
                        ) : (
                          <ConfirmButton
                            label={t('admin.resetPassword')}
                            confirmLabel={t('admin.resetConfirm')}
                            warning={t('admin.resetWarning', { name: u.name })}
                            disabled={reset.isPending}
                            onConfirm={() => resetFor(u)}
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
      </QueryState>
    </section>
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
      <PageTitle>{t('admin.pageTitle')}</PageTitle>
      <Card className="mb-6" label={t('admin.title')}>
        <h2 className="mb-1 text-2xl font-bold">{t('admin.title')}</h2>
        <p className="mb-4 text-lg text-gray-800">{t('admin.intro')}</p>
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
      <KpiSection />
      <UsersSection />
    </div>
  );
}
