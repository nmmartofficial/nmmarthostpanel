// Persist only operation identifiers and a digest, never customer details or cart data.
export async function reserveRequest(user, operation, payload, candidate, storage = sessionStorage) {
  const scope = [user?.tenant_id, user?.company_code, user?.id];
  if (scope.some(part => part == null || part === '') || !candidate) throw new Error('Verify the store and cashier first.');
  const name = 'nm.pending.' + JSON.stringify([...scope, operation]);
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).join('.');
  const old = JSON.parse(storage.getItem(name) ?? 'null');
  if (old && (!old.key || !old.fingerprint)) throw new Error('Review the previous transaction before continuing.');
  const record = old || {key:candidate, fingerprint};
  const save = () => storage.setItem(name, JSON.stringify(record));
  if (!old) save();
  return {
    key:record.key,
    retry:Boolean(old),
    changed:record.fingerprint !== fingerprint,
    finish() {
      if (JSON.parse(storage.getItem(name) ?? 'null')?.key === record.key) storage.removeItem(name);
    }
  };
}
