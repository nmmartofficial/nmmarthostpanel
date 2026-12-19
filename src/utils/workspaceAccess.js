import { roleForAdmin } from '../dbSchema.js';
import { matchesAdminStore } from './adminUser.js';
import { APP_TAB_IDS, getTabIdFromRouteSegment, getTabRouteSegment } from './tabRoutes.js';

export function mayOpenTab(role, tab, tenantMode) {
  if (!APP_TAB_IDS.includes(tab)) return false;
  if (tab === 'CompanyManagement' || tab === 'AI') {
    return !tenantMode && role === 'super_admin';
  }
  const { allowedTabs } = roleForAdmin(role);
  return allowedTabs.includes('*') || allowedTabs.includes(tab);
}

export function workspaceAccess({ user, company, session, slug, pathname, search }) {
  const tenantMode = slug !== undefined;
  if (!session?.user?.id || user?.auth_user_id !== session.user.id ||
      user.status !== 'active' || user.is_active === false || !matchesAdminStore(user, company)) {
    return { denied: true };
  }
  const allowed = tab => mayOpenTab(user.role, tab, tenantMode);
  const home = APP_TAB_IDS.find(allowed);
  if (!home || (tenantMode && !company.company_slug)) return { denied: true };

  const base = tenantMode ? '/' + encodeURIComponent(company.company_slug) : '';
  const route = tab => base + '/' + getTabRouteSegment(tab);
  const segments = pathname.split('/').filter(Boolean);
  const tab = getTabIdFromRouteSegment(segments.at(-1));
  if (tenantMode && slug !== company.company_slug) return { redirect: route(home) };
  if (new URLSearchParams(search).get('tab') === 'Orders' && allowed('Orders') && tab !== 'Orders') {
    return { redirect: route('Orders') + search };
  }
  if (segments.length !== (tenantMode ? 2 : 1) || !allowed(tab)) return { redirect: route(home) };

  // Remount the workspace and its local state on identity, role or store changes.
  const key = JSON.stringify([session.user.id, user.id, user.role, company.id, company.company_code, slug]);
  return { key, tab };
}
