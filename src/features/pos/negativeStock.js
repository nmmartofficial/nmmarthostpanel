export const canBillNegativeStock = (user) =>
  String(user?.tenant_id) === '1' && user?.company_code === 'NMM001';
