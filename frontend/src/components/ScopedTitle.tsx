import type { ReactNode } from 'react';
import { t } from '../i18n';
import { usePatientScope } from '../patientScopeContext';

/**
 * Page heading inside a patient scope. On /app it is the page's h1; on /care/patients/:id the
 * patient's name is the h1 (see PatientTabs), so the page title becomes an h2.
 */
export function ScopedTitle({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  const { basePath, timezone } = usePatientScope();
  const own = basePath === '/app';
  const Heading = own ? 'h1' : 'h2';
  return (
    <div className="mb-6">
      <Heading className={own ? 'text-4xl font-bold' : 'text-3xl font-bold'}>{children}</Heading>
      {sub && <p className="mt-2 text-xl text-gray-800">{sub}</p>}
      <p className="mt-1 text-base text-gray-700">{t('app.timesIn', { timezone })}</p>
    </div>
  );
}
