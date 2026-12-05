import { createContext, useContext } from 'react';
import type { Access } from './api/types';

export interface PatientScope {
  patientId: string;
  fullName: string;
  timezone: string;
  access: Access;
  /** owner or editor: show edit buttons. Viewers (doctors, read-only caregivers) see none. */
  canEdit: boolean;
  /** '/app' for the patient themself, '/care/patients/:id' for caregivers and doctors. */
  basePath: string;
}

export const PatientScopeContext = createContext<PatientScope | null>(null);

export function usePatientScope(): PatientScope {
  const scope = useContext(PatientScopeContext);
  if (!scope) throw new Error('usePatientScope must be used inside <PatientScopeProvider>');
  return scope;
}
