import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useMe } from './api/hooks';
import type { Role } from './api/types';
import { homeFor } from './lib/roles';
import { QueryState } from './components/ui';

/** Renders children only for a signed-in user with one of `roles` (any role if omitted). */
export function RequireAuth({ roles, children }: { roles?: Role[]; children: ReactNode }) {
  const me = useMe();
  const location = useLocation();
  return (
    <QueryState query={me}>
      {!me.data ? (
        <Navigate to="/login" replace state={{ from: location.pathname }} />
      ) : me.data.user.mustChangePassword && location.pathname !== '/account' ? (
        // after an admin reset the API refuses everything else until the password is changed
        <Navigate to="/account" replace />
      ) : roles && !roles.includes(me.data.user.role) ? (
        <Navigate to={homeFor(me.data.user.role)} replace />
      ) : (
        children
      )}
    </QueryState>
  );
}

/** Redirects to the start page when already signed in. */
export function PublicOnly({ children }: { children: ReactNode }) {
  const me = useMe();
  if (me.data) return <Navigate to={homeFor(me.data.user.role)} replace />;
  return <>{children}</>;
}

export function HomeRedirect() {
  const me = useMe();
  return (
    <QueryState query={me}>
      <Navigate to={me.data ? homeFor(me.data.user.role) : '/login'} replace />
    </QueryState>
  );
}
