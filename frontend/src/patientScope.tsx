import type { ReactNode } from 'react';
import { useParams } from 'react-router';
import { useMe, usePatient } from './api/hooks';
import { InfoBox, QueryState } from './components/ui';
import { t } from './i18n';
import { PatientScopeContext as Ctx } from './patientScopeContext';

function Provider({ patientId, basePath, children }: { patientId: string; basePath: string; children: ReactNode }) {
  const patient = usePatient(patientId);
  return (
    <QueryState query={patient}>
      {patient.data && (
        <Ctx.Provider
          value={{
            patientId,
            fullName: patient.data.patient.fullName,
            timezone: patient.data.patient.timezone,
            access: patient.data.access,
            canEdit: patient.data.access !== 'viewer',
            basePath,
          }}
        >
          {children}
        </Ctx.Provider>
      )}
    </QueryState>
  );
}

/** The signed-in patient's own profile (/app). */
export function OwnPatientScope({ children }: { children: ReactNode }) {
  const me = useMe();
  const patientId = me.data?.patientId;
  if (!patientId) return <InfoBox>{t('today.noPatient')}</InfoBox>;
  return (
    <Provider patientId={patientId} basePath="/app">
      {children}
    </Provider>
  );
}

/** A patient followed by a caregiver or doctor (/care/patients/:id). */
export function RoutePatientScope({ children }: { children: ReactNode }) {
  const { id = '' } = useParams();
  return (
    <Provider key={id} patientId={id} basePath={`/care/patients/${id}`}>
      {children}
    </Provider>
  );
}
