const formats = new Map();
export function storeZone(zone) {
  const requested = zone || 'Asia/Kolkata';
  if (!formats.has(requested)) {
    try {
      formats.set(requested, new Intl.DateTimeFormat('en-CA', {
        timeZone: requested, year: 'numeric', month: '2-digit', day: '2-digit'
      }));
    } catch {
      return storeZone('Asia/Kolkata');
    }
  }
  return requested;
}

// Date-only ledger fields already represent a business day.
export function dayKey(value, zone) {
  if (value == null || value === '') return null;
  if (typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value)) {
    const day = new Date(value);
    return Number.isFinite(day.getTime()) && day.toISOString().startsWith(value) ? value : null;
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = formats.get(storeZone(zone)).formatToParts(date);
  const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return [fields.year, fields.month, fields.day].join('-');
}

export function shiftDay(key, days) {
  const d = new Date(key);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function reportPeriod(range, now, zone) {
  const end = dayKey(now, zone);
  const year = Number(end.slice(0, 4));
  let start = end.slice(0, 8) + '01';
  if (range === 'Today') start = end;
  if (range === 'Week') start = shiftDay(end, -((new Date(end).getUTCDay() + 6) % 7));
  if (range === 'Year') start = (year - (end.slice(5, 7) < '04' ? 1 : 0)) + '-04-01';
  return { start, end, zone };
}

export function inPeriod(value, { start, end, zone }) {
  const day = dayKey(value, zone);
  return day !== null && day >= start && day <= end;
}

export function monthlyBreakdown({ orders, purchases, expenses, period }) {
  const months = new Map();
  const cursor = new Date(period.start.slice(0, 7) + '-01');
  while (cursor.toISOString().slice(0, 10) <= period.end) {
    months.set(cursor.toISOString().slice(0, 7), {
      name: cursor.toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }),
      sales: 0, purchase: 0, expenses: 0
    });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  const add = (value, field, amount) => {
    if (!inPeriod(value, period) || !Number.isFinite(Number(amount))) return;
    months.get(dayKey(value, period.zone).slice(0, 7))[field] += Math.round(Number(amount) * 100);
  };
  orders.forEach(row => add(row.created_at, 'sales', row.total_amount));
  purchases.forEach(row => add(row.created_at || row.invoice_date, 'purchase', row.total_amount));
  expenses.forEach(row => add(row.date || row.created_at, 'expenses', row.amount));
  return Array.from(months.values(), ({ name, sales, purchase, expenses }) => ({
    name, sales: sales / 100, purchase: purchase / 100, expenses: expenses / 100,
    periodBalance: (sales - purchase - expenses) / 100
  }));
}

export function stockAlerts(products) {
  const alerts = { lowStock: [], outOfStock: [], unknown: [] };
  for (const product of products) {
    const state = stockState(product);
    if (state !== 'healthy') alerts[state].push(product);
  }
  return alerts;
}

export function stockState(product) {
  const raw = product.stock ?? product.opstock;
  const stock = Number(raw);
  const threshold = Number(product.low_stock_threshold ?? product.min_qty ?? 0);
  if (raw == null || String(raw).trim() === '' || !Number.isFinite(stock)) return 'unknown';
  else if (stock <= 0) return 'outOfStock';
  else if (stock <= threshold) return 'lowStock';
  return 'healthy';
}

export function inventoryAlerts(product, today, zone) {
  if (product.is_active === false) return [];
  const labels = [];
  const expiry = dayKey(product.expiry_date, zone);
  if (expiry && expiry <= today) labels.push('expired');
  else if (expiry && expiry <= shiftDay(today, 7)) labels.push('expiring');
  const stock = stockState(product);
  if (stock !== 'healthy') labels.push(stock);
  return labels;
}
