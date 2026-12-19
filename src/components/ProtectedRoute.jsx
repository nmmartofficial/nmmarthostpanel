import React from 'react';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import { useAuthContext } from '../context';
import { GlobalProvider } from '../context/GlobalContext';
import { workspaceAccess } from '../utils/workspaceAccess';

export default function ProtectedRoute({ children, isTenantMode = true }) {
  const { isAuthenticated, authLoading, currentCompany, currentUser, session, logout } = useAuthContext();
  const location = useLocation();
  const { companySlug } = useParams();
  const slug = isTenantMode ? companySlug : undefined;

  if (authLoading) return <div className="p-8 text-center" role="status">Checking your account…</div>;
  if (!isAuthenticated) {
    const login = slug ? '/' + encodeURIComponent(slug) + '/login' : '/login';
    return <Navigate to={login} state={{ from: location }} replace />;
  }

  const access = workspaceAccess({
    user: currentUser, company: currentCompany, session, slug,
    pathname: location.pathname, search: location.search
  });
  if (access.denied) {
    return (
      <main className="mx-auto max-w-md p-8 text-center">
        <p role="alert">Your account or store access could not be verified.</p>
        <button className="mt-4 rounded-lg bg-slate-900 px-5 py-3 text-white"
          onClick={() => logout('').catch(() => {})}>Sign out</button>
      </main>
    );
  }
  if (access.redirect) return <Navigate to={access.redirect} replace />;
  return <GlobalProvider key={access.key} currentUser={currentUser}>{children}</GlobalProvider>;
}
