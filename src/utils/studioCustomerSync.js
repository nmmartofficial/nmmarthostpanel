import {storeHoursProblem} from './studioStoreHours.js';

function stableConfig(value) {
  if (Array.isArray(value)) return value.map(stableConfig);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, stableConfig(value[key])]));
  }
  return value;
}

export function compareCustomerStudioConfig(published, expected) {
  if (!Number.isInteger(published?.revision) || published.revision < 0 ||
      storeHoursProblem(published?.store_hours)) return {status:'invalid'};
  if (published.revision !== expected?.revision || storeHoursProblem(expected?.store_hours) ||
      JSON.stringify(stableConfig(published.store_hours)) !== JSON.stringify(stableConfig(expected.store_hours))) {
    return {status:'mismatch', revision:published.revision};
  }
  return {status:'match', revision:published.revision, hoursEnabled:published.store_hours.enabled};
}

export async function checkCustomerStudioConfig({config, mock, tenant, company, expected, request=fetch, signal}) {
  if (mock || !config?.isConfigured || !expected || !Number.isSafeInteger(Number(tenant)) ||
      Number(tenant) <= 0 || typeof company !== 'string' || !company.trim()) return {status:'unavailable'};
  // Make the public read without the admin access token or session. A JWT-format
  // legacy anon key also needs the public Authorization header on older gateways.
  const key = config.anonKey;
  const headers = {apikey:key, 'Content-Type':'application/json'};
  if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key;
  try {
    const response = await request(config.url.replace(/\/$/u,'') + '/rest/v1/rpc/read_studio_config', {
      method:'POST', headers, body:JSON.stringify({p_tenant:Number(tenant),p_company:company}),
      cache:'no-store', credentials:'omit', redirect:'error', signal,
    });
    if (!response.ok) return {status:'unavailable'};
    return compareCustomerStudioConfig(await response.json(), expected);
  } catch {
    return {status:'unavailable'};
  }
}
