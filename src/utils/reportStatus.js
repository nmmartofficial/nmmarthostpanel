import { DB_SCHEMA as db } from '../dbSchema.js';

const inventory = [db.PRODUCTS, db.CATEGORIES, db.ORDERS, db.ORDER_ITEMS];
const inputs = {
  Dashboard: [...inventory, db.DELIVERY_CUSTOMERS, db.PURCHASES, db.INVENTORY_LOGS],
  ProfitLoss: [db.ORDERS, db.PURCHASES, db.EXPENSES],
  Analytics: [db.PRODUCTS, db.ORDERS, db.ORDER_ITEMS]
};
const resources = new Set(Object.values(inputs).flat().map(entry => entry.table));

export function refreshStatus(previous, table, ok, now = Date.now()) {
  if (!resources.has(table)) return previous;
  const lastSuccess = ok ? now : previous[table]?.lastSuccess;
  return { ...previous, [table]: { ok, lastSuccess } };
}

export function failedInputs(tab, status) {
  return (inputs[tab] || []).filter(({ table }) => status[table]?.ok === false)
    .map(({ table, label }) => ({ name: label || table, lastSuccess: status[table].lastSuccess }));
}
