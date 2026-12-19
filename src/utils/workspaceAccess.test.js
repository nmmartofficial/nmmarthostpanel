import test from 'node:test';
import assert from 'node:assert/strict';
import { mayOpenTab, workspaceAccess } from './workspaceAccess.js';
import { APP_TAB_IDS, getTabRouteSegment } from './tabRoutes.js';
import { USER_ROLES } from '../dbSchema.js';

const user = { id: 12, auth_user_id: 'a', role: 'admin', status: 'active', tenant_id: 1, company_code: 'A' };
const company = { id: 1, company_code: 'A', company_slug: 'alpha', status: 'active' };
const session = { user: { id: 'a' } };
const route = overrides => workspaceAccess({ user, company, session, pathname: '/dashboard', ...overrides });

test('reject incomplete, disabled, stale or mismatched account and store data', () => {
  for (const input of [
    { user: null }, { company: null }, { session: null }, { session: { user: { id: 'other' } } },
    { user: { ...user, role: 'unknown' } }, { user: { ...user, status: 'disabled' } },
    { company: { ...company, company_code: 'B' } }, { company: { ...company, id: 2 } },
    { company: { ...company, status: 'suspended' } }, { company: { ...company, is_active: false } }
  ]) assert.deepEqual(route(input), { denied: true });
});

test('a different slug redirects to the verified store and identity changes remount the workspace', () => {
  assert.deepEqual(route({ slug: 'beta', pathname: '/beta/orders' }), { redirect: '/alpha/dashboard' });
  const first = route({ slug: 'alpha', pathname: '/alpha/orders' });
  assert.equal(first.tab, 'Orders');
  assert.notEqual(first.key, route({ slug: 'alpha', pathname: '/alpha/orders', user: { ...user, role: 'manager' } }).key);
  const second = route({ user: { ...user, tenant_id: 2, company_code: 'B' },
    company: { ...company, id: 2, company_code: 'B', company_slug: 'beta' } });
  assert.equal(second.tab, 'Dashboard');
  assert.notEqual(second.key, route().key);
});

test('direct routes agree with configured tab permissions in both modes', () => {
  for (const role of Object.values(USER_ROLES)) {
    for (const tab of APP_TAB_IDS) {
      for (const tenant of [false, true]) {
        const platform = ['CompanyManagement', 'AI'].includes(tab);
        const expected = platform ? !tenant && role.id === 'super_admin'
          : role.allowedTabs.includes('*') || role.allowedTabs.includes(tab);
        assert.equal(mayOpenTab(role.id, tab, tenant), expected);
        const pathname = (tenant ? '/alpha/' : '/') + getTabRouteSegment(tab);
        const result = route({ pathname, user: { ...user, role: role.id }, slug: tenant ? 'alpha' : undefined });
        if (expected) assert.equal(result.tab, tab, pathname);
        else assert.equal(typeof result.redirect, 'string', pathname);
      }
    }
  }
});

test('cashier lands on POS and only allowed roles follow order notifications', () => {
  const cashier = { ...user, role: 'cashier' };
  assert.deepEqual(route({ user: cashier, search: '?tab=Orders' }), { redirect: '/sale-entry' });
  assert.deepEqual(route({ slug: 'alpha', pathname: '/alpha/dashboard', user: cashier }), { redirect: '/alpha/sale-entry' });
  assert.equal(route({ search: '?tab=Orders&mode=app' }).redirect, '/orders?tab=Orders&mode=app');
  assert.equal(route({ pathname: '/orders', search: '?tab=Orders' }).tab, 'Orders');
  assert.equal(route({ pathname: '/brand-master' }).tab, 'Brands');
});
