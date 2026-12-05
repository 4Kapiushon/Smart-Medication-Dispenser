import { useState } from 'react';
import { useMarkNotificationRead, useMe, useNotifications, usePatient } from '../api/hooks';
import type { Notification } from '../api/types';
import { Button, ErrorBox, LinkButton, PageTitle, QueryState } from '../components/ui';
import { t, locale } from '../i18n';

const typeIcon: Record<Notification['type'], string> = {
  REMINDER: '⏰',
  MISSED_DOSE: '✕',
  DEVICE_ERROR: '⚠',
};

export function NotificationItem({ n, time }: { n: Notification; time: string }) {
  const markRead = useMarkNotificationRead();
  const unread = !n.readAt;
  return (
    <li
      className={`flex flex-wrap items-center gap-3 rounded-xl border-2 p-4 ${
        unread ? 'border-blue-900 bg-blue-50' : 'border-gray-400'
      }`}
    >
      <div className="mr-auto">
        <p className="text-lg font-semibold">
          <span aria-hidden="true">{typeIcon[n.type]} </span>
          {t(`notif.type.${n.type}`)}
          {unread && (
            <span className="ml-2 rounded-full bg-yellow-300 px-2 py-0.5 text-base font-bold text-gray-950">
              {t('notif.new')}
            </span>
          )}
        </p>
        <p className="text-xl">{n.message}</p>
        <p className="text-base text-gray-700">{time}</p>
      </div>
      {unread && (
        <Button variant="secondary" disabled={markRead.isPending} onClick={() => markRead.mutate(n.id)}>
          {t('notif.markRead')}
        </Button>
      )}
      {markRead.error ? (
        <div className="w-full">
          <ErrorBox error={markRead.error} />
        </div>
      ) : null}
    </li>
  );
}

/**
 * All notifications of the signed-in user. For a patient, times are in their own time zone.
 * Caregivers may follow patients in several time zones, so they see their browser's time zone.
 */
export default function NotificationsPage() {
  const me = useMe();
  const ownPatient = usePatient(me.data?.patientId ?? undefined);
  const timeZone = ownPatient.data?.patient.timezone;
  const notifications = useNotifications();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const list = (notifications.data ?? []).filter((n) => !unreadOnly || !n.readAt);
  const fmt = new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div>
      <PageTitle>{t('notif.title')}</PageTitle>
      <LinkButton to="/notifications/settings" variant="secondary" className="mb-4">
        ⚙ {t('notif.settings')}
      </LinkButton>
      <div role="group" aria-label={t('notif.title')} className="mb-4 flex gap-2">
        {[false, true].map((u) => (
          <button
            key={String(u)}
            type="button"
            aria-pressed={unreadOnly === u}
            onClick={() => setUnreadOnly(u)}
            className={`min-h-12 rounded-lg border-2 border-blue-900 px-4 text-lg font-semibold ${
              unreadOnly === u ? 'bg-blue-900 text-white' : 'bg-white text-blue-900 hover:bg-blue-50'
            }`}
          >
            {u ? t('notif.unreadOnly') : t('notif.all')}
          </button>
        ))}
      </div>
      <QueryState query={notifications}>
        {list.length === 0 ? (
          <p className="text-xl">{t('notif.none')}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {list.map((n) => (
              <NotificationItem key={n.id} n={n} time={fmt.format(new Date(n.createdAt))} />
            ))}
          </ul>
        )}
      </QueryState>
    </div>
  );
}
