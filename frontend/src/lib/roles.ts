import type { Role } from '../api/types';

/** Start page for each role. */
export function homeFor(role: Role): string {
  switch (role) {
    case 'PATIENT':
      return '/app';
    case 'CAREGIVER':
    case 'DOCTOR':
      return '/care';
    case 'ADMIN':
      return '/admin';
  }
}
