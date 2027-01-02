// Catalog changes are executed by the trusted coordinator, never by browser keys.
const tables = new Set(['products','brands','categories','subcategories']);
const destinations = new Set(['primary','standby','both']);
export function validateCatalogWrite(input) {
  if (!input || typeof input !== 'object' || !tables.has(input.table) ||
      !destinations.has(input.destination) || typeof input.recordId !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(input.recordId) ||
      typeof input.operationId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.operationId) ||
      typeof input.revision !== 'string' || !/^[a-zA-Z0-9:_-]{1,160}$/.test(input.revision) ||
      !input.patch || Array.isArray(input.patch) || typeof input.patch !== 'object' ||
      !Object.keys(input.patch).length || Object.keys(input.patch).length > 30 ||
      Object.keys(input.patch).some(k => !/^[a-z][a-z0-9_]{0,63}$/.test(k) || ['id','created_at','updated_at'].includes(k))) return null;
  return {table:input.table,destination:input.destination,recordId:input.recordId,
    operationId:input.operationId,revision:input.revision,patch:input.patch};
}
export function confirmedCatalogWrite(proof, input) {
  const expected = input.destination === 'both' ? ['primary','standby'] : [input.destination];
  return !!proof && proof.operationId === input.operationId && proof.status === 'committed' &&
    Array.isArray(proof.verifiedDestinations) && expected.every(x => proof.verifiedDestinations.includes(x));
}
