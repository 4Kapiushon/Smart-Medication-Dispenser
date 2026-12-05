import { useState } from 'react';
import { Link } from 'react-router';
import { useNotificationSettings, useSaveNotificationSettings } from '../api/hooks';
import type { NotificationSettings } from '../api/types';
import { PushButton } from '../components/PushButton';
import { Card, Checkbox, ErrorBox, PageTitle, QueryState, SectionTitle } from '../components/ui';
import { t } from '../i18n';

type Switches = Pick<NotificationSettings, 'pushEnabled' | 'emailEnabled'>;

/** The checkboxes change at once (local state) and flip back if the server refuses. */
function Channels({ s }: { s: NotificationSettings }) {
  const save = useSaveNotificationSettings();
  const [on, setOn] = useState<Switches>({ pushEnabled: s.pushEnabled, emailEnabled: s.emailEnabled });
  function toggle(key: keyof Switches, value: boolean) {
    const before = on;
    setOn({ ...on, [key]: value });
    save.mutate({ [key]: value }, { onError: () => setOn(before) });
  }
  return (
    <>
      <Checkbox label={t('settings.pushEnabled')} checked={on.pushEnabled} onChange={(v) => toggle('pushEnabled', v)} />
      <p className="mb-4 text-base text-gray-700">
        {!s.pushAvailable
          ? t('push.serverOff')
          : s.subscriptions > 0
            ? t('settings.devices', { count: s.subscriptions })
            : t('settings.noDevices')}
      </p>
      {s.emailApplies && (
        <>
          <Checkbox label={t('settings.emailEnabled')} checked={on.emailEnabled} onChange={(v) => toggle('emailEnabled', v)} />
          <p className="text-base text-gray-700">{s.emailAvailable ? t('settings.emailHint') : t('settings.emailOff')}</p>
        </>
      )}
      <ErrorBox error={save.error} />
    </>
  );
}

export default function NotificationSettingsPage() {
  const settings = useNotificationSettings();
  const s = settings.data;

  return (
    <div>
      <p className="mb-2">
        <Link to="/notifications" className="text-lg text-blue-900 underline">
          ← {t('notif.title')}
        </Link>
      </p>
      <PageTitle sub={t('settings.intro')}>{t('settings.title')}</PageTitle>
      <div className="flex flex-col gap-6">
        <Card label={t('push.title')}>
          <SectionTitle>{t('push.title')}</SectionTitle>
          <p className="mb-4 text-lg">{t('push.intro')}</p>
          <PushButton />
        </Card>

        <Card label={t('settings.channels')}>
          <SectionTitle>{t('settings.channels')}</SectionTitle>
          <QueryState query={settings}>
            {s && <Channels s={s} />}
          </QueryState>
        </Card>
      </div>
    </div>
  );
}
