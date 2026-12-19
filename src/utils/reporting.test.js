import test from 'node:test';
import assert from 'node:assert/strict';
import { dayKey, inPeriod, monthlyBreakdown, reportPeriod, stockAlerts, storeZone } from './reporting.js';
import { failedInputs, refreshStatus } from './reportStatus.js';
import { buildSalesTrendData, filterRowsToCurrentStore } from './analyticsHelpers.js';
import { DB_SCHEMA } from '../dbSchema.js';

const zone = 'Asia/Kolkata';
test('store midnight and ledger dates are independent of device timezone', () => {
  assert.equal(dayKey('2026-03-31T18:29:59Z', zone), '2026-03-31');
  assert.equal(dayKey('2026-03-31T18:30:00Z', zone), '2026-04-01');
  assert.equal(dayKey('2026-04-01', 'America/New_York'), '2026-04-01');
  assert.equal(dayKey('2026-02-31', zone), null);
  assert.equal(dayKey(null, zone), null);
  assert.equal(storeZone('invalid'), zone);
  assert.equal(reportPeriod('Week', '2026-03-01', zone).start, '2026-02-23');
  assert.equal(reportPeriod('Month', '2026-03-31', zone).start, '2026-03-01');
  assert.equal(reportPeriod('Year', '2026-04-01', zone).start, '2026-04-01');
  assert.ok(!inPeriod('2026-03-30', reportPeriod('Today', '2026-03-31', zone)));
});

test('Indian financial year keeps chronological zero and adjustment months', () => {
  const period = reportPeriod('Year', '2026-02-04', zone);
  const rows = monthlyBreakdown({ period,
    orders: [{ created_at: '2025-04-10', total_amount: 12.34 }, { created_at: '2026-02-05', total_amount: 90 }],
    purchases: [{ invoice_date: '2025-04-11', total_amount: 10.12 }],
    expenses: [{ date: '2025-04-11', amount: 0.11 }, { date: '2026-01-01', amount: -20 }]
  });
  assert.equal(rows.length, 11);
  assert.match(rows[0].name, /Apr.*2025/);
  assert.equal(rows[0].periodBalance, 2.11);
  assert.equal(rows[1].sales, 0);
  assert.match(rows[9].name, /Jan.*2026/);
  assert.equal(rows[9].periodBalance, 20);
  assert.equal(rows[10].sales, 0);
});

test('trend matches paid orders in this store only, excludes cancelled and returned orders', () => {
  const store = { tenant_id: 1, company_code: 'A' };
  const row = { ...store, payment_status: 'paid', total_amount: 0.1, created_at: '2026-03-31T18:30:00Z' };
  const orders = filterRowsToCurrentStore([row, { ...row, total_amount: 0.2 },
    { ...row, company_code: 'B' }, { ...row, order_status: 'returned' },
    { ...row, order_status: 'cancelled' }, { ...row, payment_status: 'pending' }], store);
  const days = buildSalesTrendData(orders, '2026-04-01', zone);
  assert.equal(days[6].revenue, 0.3);
  assert.equal(days[5].orders, 0);
});

test('stock alerts preserve zero thresholds and separate missing counts', () => {
  const groups = stockAlerts([{ stock: 0 }, { stock: -1 }, {}, { stock: ' ' }, { stock: 'n/a' },
    { stock: 2, low_stock_threshold: 0, min_qty: 5 }, { opstock: 1, min_qty: 1 }]);
  assert.equal(groups.outOfStock.length, 2);
  assert.equal(groups.lowStock.length, 1);
  assert.equal(groups.unknown.length, 3);
});

test('failed report inputs retain last success until the same resource recovers', () => {
  const expenses = DB_SCHEMA.EXPENSES.table;
  let state = refreshStatus({}, expenses, true, 100);
  state = refreshStatus(state, expenses, false);
  state = refreshStatus(state, DB_SCHEMA.ORDERS.table, true);
  assert.equal(failedInputs('ProfitLoss', state)[0].lastSuccess, 100);
  assert.deepEqual(failedInputs('Dashboard', state), []);
  state = refreshStatus(state, expenses, true);
  assert.deepEqual(failedInputs('ProfitLoss', state), []);
  state = refreshStatus(state, DB_SCHEMA.DELIVERY_CUSTOMERS.table, false);
  assert.equal(failedInputs('Dashboard', state).length, 1);
});
