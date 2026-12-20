import React from 'react'

import ReactDOM from 'react-dom/client'

import { BrowserRouter, Routes, Route, Navigate, useLocation, useParams, useNavigate } from 'react-router-dom'

const App = React.lazy(() => import('./App.jsx'))

import LandingPage from './pages/LandingPage.jsx'
const PublicInvoicePage = React.lazy(() => import('./pages/PublicInvoicePage.jsx'))

const LoginView = React.lazy(() => import('./pages/LoginView.jsx'))

const ForgotPasswordView = React.lazy(() => import('./pages/ForgotPasswordView.jsx'))

const ResetPasswordView = React.lazy(() => import('./pages/ResetPasswordView.jsx'))

import ErrorBoundary from './ErrorBoundary.jsx'

import { AuthProvider, useAuthContext } from './context/AuthContext'

import ProtectedRoute from './components/ProtectedRoute'

import { Toaster } from 'sonner'
import { getTabIdFromRouteSegment, getTabRouteSegment } from './utils/tabRoutes'
import { installChunkLoadRecovery } from './utils/chunkLoadRecovery'

import './index.css'

installChunkLoadRecovery();


/**

 * NM MART - Multi-Tenant SaaS Platform

 */

const SECRET_CLIENT_PATH = "nm-mart";

function RootAdminRoute() {
  const { companySlug } = useParams();
  const tabId = getTabIdFromRouteSegment(companySlug);

  if (companySlug === SECRET_CLIENT_PATH) {
    return <Navigate to="/dashboard" replace />;
  }

  if (!tabId) {
    return <AuthChecker isTenantMode={true} />;
  }

  return (
    <ProtectedRoute isTenantMode={false}>
      <App isTenantMode={false} />
    </ProtectedRoute>
  );
}

function LegacyAdminRedirect() {
  const location = useLocation();
  const legacySegment = location.pathname
    .slice(`/${SECRET_CLIENT_PATH}`.length)
    .split('/')
    .filter(Boolean)[0];

  const legacyAuthRoutes = {
    login: '/login',
    'forgot-password': '/forgot-password',
    'reset-password': '/reset-password'
  };
  const targetPath = legacyAuthRoutes[legacySegment] ||
    `/${getTabRouteSegment(getTabIdFromRouteSegment(legacySegment) || 'Dashboard')}`;

  return <Navigate to={`${targetPath}${location.search}${location.hash}`} replace />;
}



/**

 * Auth Checker Component - Handles automatic redirects

 */

function AuthChecker({ isTenantMode = false }) {

  const { isAuthenticated, authLoading, currentCompany, currentUser } = useAuthContext();

  const { companySlug } = useParams();

  const navigate = useNavigate();



  React.useEffect(() => {
    if (authLoading) return;

    const allowedPublicPaths = isTenantMode
      ? []
      : ['/login', '/forgot-password', '/reset-password'];
    if (isTenantMode) {
      allowedPublicPaths.push(`/${companySlug}/login`, `/${companySlug}/forgot-password`, `/${companySlug}/reset-password`);
    }

    if (!isAuthenticated || !currentUser) {
      const loginPath = isTenantMode
        ? `/${companySlug}/login`
        : '/login';

      if (window.location.pathname !== loginPath && !allowedPublicPaths.includes(window.location.pathname)) {
        navigate(loginPath, { replace: true });
      }
      return;
    }

    if (isTenantMode && currentCompany?.company_slug && currentCompany.company_slug !== companySlug) {
      navigate(`/${currentCompany.company_slug}/dashboard`, { replace: true });
      return;
    }

    const dashboardPath = isTenantMode
      ? `/${companySlug}/dashboard`
      : '/dashboard';

    if (window.location.pathname !== dashboardPath) {
      navigate(dashboardPath, { replace: true });
    }
  }, [isAuthenticated, authLoading, isTenantMode, companySlug, currentCompany, currentUser, navigate]);



  // Show clean loading screen while checking auth

  if (authLoading) {

    return (

      <div className="h-screen w-full flex items-center justify-center bg-white">

        <div className="text-center">

          <div className="w-12 h-12 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin mx-auto mb-4" />

          <p className="text-sm font-black text-slate-500 uppercase tracking-widest">Restoring Session...</p>

        </div>

      </div>

    );

  }



  return null;

}



// AuthProvider already resolved the store from the verified admin profile.
function TenantWrapper() {
  const { currentCompany } = useAuthContext();
  return <App company={currentCompany} isTenantMode={true} companySlug={currentCompany.company_slug} />;
}

const rootContainer = document.getElementById('root');

if (!rootContainer) {
  throw new Error('Root container not found');
}

let reactRoot = window.__reactRoot;

if (!reactRoot) {
  reactRoot = ReactDOM.createRoot(rootContainer);
  window.__reactRoot = reactRoot;
}

reactRoot.render(

  <>

    <Toaster position="top-right" richColors closeButton duration={4500} />

    <ErrorBoundary>

      <AuthProvider>

          <BrowserRouter>

            <React.Suspense fallback={<div role="status" className="p-8 text-center">Loading NM MART…</div>}>
            <Routes>

              {/* Public Landing Page */}

              <Route path="/" element={<LandingPage />} />
              <Route path="/bill/:token" element={<PublicInvoicePage />} />
              <Route path="/invoice/:token" element={<PublicInvoicePage />} />



              {/* Root admin routes keep page names directly in the URL. */}
              <Route path="/login" element={<LoginView />} />
              <Route path="/forgot-password" element={<ForgotPasswordView isTenantMode={false} />} />
              <Route path="/reset-password" element={<ResetPasswordView isTenantMode={false} />} />
              <Route path="/:companySlug" element={<RootAdminRoute />} />

              {/* Redirect older admin links to the root-level page routes. */}
              <Route path={`/${SECRET_CLIENT_PATH}`} element={<LegacyAdminRedirect />} />
              <Route path={`/${SECRET_CLIENT_PATH}/*`} element={<LegacyAdminRedirect />} />


              {/* Tenant-Specific Access via Company Slug */}
              <Route path="/:companySlug/login" element={<LoginView isTenantMode={true} />} />
              <Route path="/:companySlug/forgot-password" element={<ForgotPasswordView isTenantMode={true} />} />
              <Route path="/:companySlug/reset-password" element={<ResetPasswordView isTenantMode={true} />} />
              <Route path="/:companySlug/*" element={
                <ProtectedRoute>
                  <TenantWrapper />
                </ProtectedRoute>
              } />



              {/* Catch all - redirect to landing */}

              <Route path="*" element={<Navigate to="/" replace />} />

            </Routes>
            </React.Suspense>

          </BrowserRouter>

      </AuthProvider>

    </ErrorBoundary>

  </>,

)
