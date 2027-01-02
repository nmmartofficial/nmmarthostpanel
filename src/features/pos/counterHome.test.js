import assert from 'node:assert/strict';
import test from 'node:test';
import { APP_TAB_IDS } from '../../utils/tabRoutes.js';
import { COUNTER_HOME_QUERY, counterWorkspacePath, getCounterHomeMenus, isCounterHome } from './counterHome.js';

test('POS Home is separate from normal dashboard and retains the current store route', () => {
  assert.equal(isCounterHome(COUNTER_HOME_QUERY), true);
  assert.equal(isCounterHome(''), false);
  assert.equal(isCounterHome('?workspace=analytics'), false);
  assert.equal(counterWorkspacePath('/dashboard', 'sale-entry'), '/sale-entry');
  assert.equal(counterWorkspacePath('/store-slug/dashboard/', 'sale-entry'), '/store-slug/sale-entry');
  assert.equal(counterWorkspacePath('/store-slug/sale-entry', 'dashboard'), '/store-slug/dashboard');
});

test('home menus include only existing routes authorized for the current user', () => {
  const menus = getCounterHomeMenus(tab => APP_TAB_IDS.includes(tab));
  assert.deepEqual(menus.map(({ label }) => label), [
    'Master', 'Sale View', 'Purchase Entry', 'Other', 'Touch Sale', 'SMS', 'Report',
    'Voucher', 'Settings', 'Support', 'Exit'
  ]);
  assert.deepEqual(menus.find(x => x.label === 'Sale View').entries[0], ['Saved Customer Bills', 'POS', true]);
  assert.deepEqual(menus.find(x => x.label === 'SMS'), { label: 'SMS', unavailable: true, entries: [] });
  assert.deepEqual(getCounterHomeMenus(tab => tab === 'POS' || tab === 'Dashboard').flatMap(x => x.entries.map(e => e[1])),
    ['POS', 'POS', 'Dashboard']);
});
