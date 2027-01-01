// A closing reply can be lost after the shift is closed. Keep the original
// shift ID (not the cash amount); the existing journal verifies the exact retry.
const prefix = 'nm.shift.pending-close.';
const close = 'pos_cashier_shift_close';
const id = value => {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return null;
  const s = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  return /^[1-9]\d{0,18}$/.test(s) ? s : null;
};
const paise = value => {
  if (!['string', 'number'].includes(typeof value)) return null;
  const parts = /^(-?)(\d{1,10})(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!parts) return null;
  return (parts[1] ? -1 : 1) * (Number(parts[2]) * 100 + Number((parts[3] ?? '').padEnd(2, '0')));
};

export function readPendingShiftClose(scope, storage = globalThis.sessionStorage) {
  try {
    const raw = storage.getItem(prefix + scope);
    if (raw === null) return null;
    return id(raw) ?? false;
  } catch {
    return false;
  }
}

export function markPendingShiftClose(scope, shiftId, storage = globalThis.sessionStorage) {
  const target = id(shiftId);
  const existing = readPendingShiftClose(scope, storage);
  if (!target || existing === false || (existing && existing !== target)) {
    throw new Error('Review the earlier shift close before closing a different shift.');
  }
  storage.setItem(prefix + scope, target);
}

export function clearPendingShiftClose(scope, shiftId, storage = globalThis.sessionStorage) {
  if (readPendingShiftClose(scope, storage) === id(shiftId) && id(shiftId) !== null) {
    storage.removeItem(prefix + scope);
  }
}

export function confirmedShiftOperation(operation, parameters, row) {
  if (id(row?.id) === null) return false;
  if (operation === 'pos_cashier_shift_open') {
    const opening = paise(parameters.p_opening_cash);
    return opening !== null && opening >= 0 && ['open', 'closed'].includes(row.status) && paise(row.opening_cash) === opening;
  }
  if (operation === 'pos_cashier_shift_record_movement') {
    const amount = paise(parameters.p_amount);
    return amount > 0 && id(row.shift_id) !== null && id(row.shift_id) === id(parameters.p_shift_id) &&
      ['cash_in', 'cash_out'].includes(row.movement_type) && row.movement_type === parameters.p_movement_type &&
      paise(row.amount) === amount;
  }
  if (operation !== close) return false;
  const expected = paise(row.expected_cash);
  const counted = paise(parameters.p_counted_cash);
  return row.status === 'closed' && id(row.id) === id(parameters.p_shift_id) &&
    expected !== null && counted !== null && counted >= 0 &&
    paise(row.closing_cash) === counted && paise(row.variance) === counted - expected &&
    typeof row.closed_at === 'string' && Number.isFinite(Date.parse(row.closed_at));
}

export function shiftCloseTarget(value) {
  const target = id(value);
  if (!target) return null;
  const asNumber = Number(target);
  // Preserve the earlier digest for shift IDs previously sent as JSON numbers.
  return Number.isSafeInteger(asNumber) ? asNumber : target;
}
