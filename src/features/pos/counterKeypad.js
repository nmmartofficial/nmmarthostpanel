export const TOUCH_WEIGHTS = Object.freeze(['.05', '.25', '.100', '.125', '.250', '.500']);
const digits = /^\d{0,9}(?:\.\d{0,3})?$/;

export function editCounterQuantity(value, key) {
  const old = typeof value === 'string' ? value : '';
  if (key === '<-') return old.slice(0,-1);
  if (!/^[0-9.]$/.test(key)) return old;
  let next = old + key;
  if (next.startsWith('.')) next = '0'+next;
  return digits.test(next) ? next : old;
}

export function readCounterQuantity(value) {
  const raw = String(value ?? '').trim();
  if (!raw || !digits.test(raw) || !/\d/.test(raw)) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}
