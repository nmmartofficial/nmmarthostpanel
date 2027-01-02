import assert from 'node:assert/strict';
import test from 'node:test';
import { APP_TAB_IDS } from '../../utils/tabRoutes.js';
import { COUNTER_HOME_QUERY, COUNTER_SALE_VIEW_QUERY, counterWorkspacePath, getCounterHomeMenus, isCounterHome, isCounterSaleView } from './counterHome.js';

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

test('Master preserves the 32 photo options in order without inventing missing workflows', () => {
  const master = getCounterHomeMenus(tab => APP_TAB_IDS.includes(tab)).find(x => x.label === 'Master').entries;
  assert.equal(master.length, 32);
  assert.deepEqual(master.slice(0, 6).map(e => e[0]), [
    'Item Master', 'Size Master', 'Item Unit Master', 'Item Brand Master',
    'Item Sub Category Master', 'Item Main Category Master'
  ]);
  assert.deepEqual(master.filter(e => e[0] === 'Branch Master').map(e => e[1]), ['CompanyManagement','CompanyManagement']);
  assert.equal(master.find(e => e[0] === 'Buy X Get Y')[1], 'Offers');
  assert.equal(master.find(e => e[0] === 'Printer Setting')[1], null);
});

test('saved bills use a stable in-workspace URL separate from Touch Sale', () => {
  assert.equal(isCounterHome(COUNTER_SALE_VIEW_QUERY), true);
  assert.equal(isCounterSaleView(COUNTER_SALE_VIEW_QUERY), true);
  assert.equal(isCounterSaleView(COUNTER_HOME_QUERY), false);
  assert.equal(isCounterSaleView('?workspace=analytics&view=saved-bills'), false);
  assert.equal(isCounterSaleView('?view=saved-bills'), false);
});
