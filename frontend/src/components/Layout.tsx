import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { useLogout, useMe, useNotifications } from '../api/hooks';
import type { Role } from '../api/types';
import { t, type MessageKey } from '../i18n';
import { usePatientScope } from '../patientScopeContext';

const navByRole: Record<Role, { to: string; label: MessageKey; end?: boolean }[]> = {
  PATIENT: [
    { to: '/app', label: 'nav.today', end: true },
    { to: '/app/medications', label: 'nav.medications' },
    { to: '/app/slot-times', label: 'nav.slotTimes' },
    { to: '/app/history', label: 'nav.history' },
    { to: '/app/device', label: 'nav.device' },
    { to: '/app/sharing', label: 'nav.sharing' },
  ],
  CAREGIVER: [{ to: '/care', label: 'nav.patients', end: true }],
  DOCTOR: [{ to: '/care', label: 'nav.patients', end: true }],
  ADMIN: [{ to: '/admin', label: 'nav.admin', end: true }],
};

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  [
    'inline-flex min-h-12 items-center rounded-lg px-4 py-2 text-lg font-semibold border-2',
    isActive ? 'bg-white text-blue-950 border-white' : 'text-white border-transparent hover:border-white',
  ].join(' ');

function NotificationBell() {
  const notifications = useNotifications();
  const unread = notifications.data?.filter((n) => !n.readAt).length ?? 0;
  const label = unread > 0 ? t('nav.notificationsUnread', { count: unread }) : t('nav.notifications');
  return (
    <NavLink to="/notifications" className={navLinkClass} aria-label={label} title={label}>
      <span aria-hidden="true" className="text-2xl">
        🔔
      </span>
      {unread > 0 && (
        <span
          aria-hidden="true"
          className="ml-1 inline-flex min-w-8 items-center justify-center rounded-full bg-yellow-300 px-2 text-lg font-bold text-gray-950"
        >
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </NavLink>
  );
}

export function Layout() {
  const me = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  const user = me.data?.user;

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-yellow-300 focus:p-3">
        {t('app.skipToContent')}
      </a>
      <header className="bg-blue-950 text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-4 py-3">
          <Link to="/" className="mr-auto text-2xl font-bold">
            <span aria-hidden="true">💊 </span>
            {t('app.name')}
          </Link>
          {user && (
            <>
              <span className="text-lg">
                {user.name} · {t(`role.${user.role}`)}
              </span>
              <button
                type="button"
                className="min-h-12 rounded-lg border-2 border-white px-4 text-lg font-semibold hover:bg-blue-900"
                onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/login') })}
              >
                {t('nav.logout')}
              </button>
            </>
          )}
        </div>
        {user && (
          <nav aria-label={t('nav.menu')} className="mx-auto max-w-5xl px-4 pb-3">
            <ul className="flex flex-wrap gap-2">
              {navByRole[user.role].map((item) => (
                <li key={item.to}>
                  <NavLink to={item.to} end={item.end} className={navLinkClass}>
                    {t(item.label)}
                  </NavLink>
                </li>
              ))}
              <li>
                <NavLink to="/account" className={navLinkClass}>
                  {t('nav.account')}
                </NavLink>
              </li>
              <li>
                <NotificationBell />
              </li>
            </ul>
          </nav>
        )}
      </header>

      <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
        <Outlet />
      </main>

      <footer className="border-t-2 border-gray-800 bg-gray-100">
        <p className="mx-auto max-w-5xl px-4 py-4 text-base text-gray-900">{t('app.disclaimer')}</p>
      </footer>
    </div>
  );
}

/** Tabs for one followed patient (caregiver / doctor view). */
export function PatientTabs() {
  const { basePath, fullName, canEdit, access } = usePatientScope();
  const tabs: { to: string; label: MessageKey; end?: boolean }[] = [
    { to: basePath, label: 'nav.overview', end: true },
    { to: `${basePath}/medications`, label: 'nav.medications' },
    { to: `${basePath}/slot-times`, label: 'nav.slotTimes' },
    { to: `${basePath}/history`, label: 'nav.history' },
    { to: `${basePath}/device`, label: 'nav.device' },
    // the care-link list is not available to view-only members (API returns 403)
    ...(access !== 'viewer' ? [{ to: `${basePath}/sharing`, label: 'nav.sharing' as const }] : []),
  ];
  const tabClass = ({ isActive }: { isActive: boolean }) =>
    [
      'inline-flex min-h-12 items-center rounded-lg border-2 px-4 py-2 text-lg font-semibold',
      isActive ? 'bg-blue-900 text-white border-blue-900' : 'bg-white text-blue-900 border-blue-900 hover:bg-blue-50',
    ].join(' ');
  return (
    <div className="mb-6">
      <p className="mb-2">
        <Link to="/care" className="text-lg text-blue-900 underline">
          ← {t('nav.patients')}
        </Link>
      </p>
      <h1 className="text-4xl font-bold">{fullName}</h1>
      <p className="mt-1 text-lg">
        {canEdit ? t('care.canEdit') : t('care.readOnly')}
      </p>
      <nav aria-label={fullName} className="mt-4">
        <ul className="flex flex-wrap gap-2">
          {tabs.map((tab) => (
            <li key={tab.to}>
              <NavLink to={tab.to} end={tab.end} className={tabClass}>
                {t(tab.label)}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

export function PatientSection() {
  return (
    <>
      <PatientTabs />
      <Outlet />
    </>
  );
}
