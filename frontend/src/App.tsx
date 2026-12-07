import { lazy, Suspense } from 'react';
import { Link, Outlet, Route, Routes } from 'react-router';
import { HomeRedirect, PublicOnly, RequireAuth } from './auth';
import { Layout, PatientSection } from './components/Layout';
import { Loading, PageTitle } from './components/ui';
import { t } from './i18n';
import AccountPage from './pages/Account';
import AdminPage from './pages/Admin';
import { CheckEmailPage, LoginPage, RegisterPage, VerifyEmailPage } from './pages/Auth';
import CareHomePage from './pages/CareHome';
import DevicePage from './pages/Device';
import HistoryPage from './pages/History';
import MedicationsPage from './pages/Medications';
import NotificationSettingsPage from './pages/NotificationSettings';
import NotificationsPage from './pages/Notifications';
import SharingPage from './pages/Sharing';
import SlotTimesPage from './pages/SlotTimes';
import TodayPage from './pages/Today';
import { OwnPatientScope, RoutePatientScope } from './patientScope';

// The chart library is large and only caregivers/doctors need it: load it on demand.
const CarePatientPage = lazy(() => import('./pages/CarePatient'));

function NotFound() {
  return (
    <div>
      <PageTitle>{t('notFound.title')}</PageTitle>
      <Link to="/" className="text-xl font-semibold text-blue-900 underline">
        {t('notFound.home')}
      </Link>
    </div>
  );
}

/** Pages that exist both for the patient (/app/...) and for a followed patient (/care/patients/:id/...). */
const patientPages = (
  <>
    <Route path="medications" element={<MedicationsPage />} />
    <Route path="slot-times" element={<SlotTimesPage />} />
    <Route path="history" element={<HistoryPage />} />
    <Route path="device" element={<DevicePage />} />
    <Route path="sharing" element={<SharingPage />} />
  </>
);

export default function App() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <PublicOnly>
            <LoginPage />
          </PublicOnly>
        }
      />
      <Route
        path="/register"
        element={
          <PublicOnly>
            <RegisterPage />
          </PublicOnly>
        }
      />
      <Route
        path="/check-email"
        element={
          <PublicOnly>
            <CheckEmailPage />
          </PublicOnly>
        }
      />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/" element={<HomeRedirect />} />

      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route
          path="/app"
          element={
            <RequireAuth roles={['PATIENT']}>
              <OwnPatientScope>
                <Outlet />
              </OwnPatientScope>
            </RequireAuth>
          }
        >
          <Route index element={<TodayPage />} />
          {patientPages}
        </Route>

        <Route
          path="/care"
          element={
            <RequireAuth roles={['CAREGIVER', 'DOCTOR']}>
              <CareHomePage />
            </RequireAuth>
          }
        />
        <Route
          path="/care/patients/:id"
          element={
            <RequireAuth roles={['CAREGIVER', 'DOCTOR']}>
              <RoutePatientScope>
                <PatientSection />
              </RoutePatientScope>
            </RequireAuth>
          }
        >
          <Route
            index
            element={
              <Suspense fallback={<Loading />}>
                <CarePatientPage />
              </Suspense>
            }
          />
          {patientPages}
        </Route>

        <Route path="/account" element={<AccountPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/notifications/settings" element={<NotificationSettingsPage />} />
        <Route
          path="/admin"
          element={
            <RequireAuth roles={['ADMIN']}>
              <AdminPage />
            </RequireAuth>
          }
        />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
