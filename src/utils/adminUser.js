export const normalizeAdminUserProfile = (user, fallbackEmail = '') => {
  if (!user || typeof user !== 'object') {
    return null;
  }

  const email = user.email || user.username || user.full_name || fallbackEmail || '';
  const username = user.username || user.email || fallbackEmail || '';

  return {
    ...user,
    id: user.id ?? null,
    email,
    username,
    name: user.full_name || user.name || username,
    role: String(user.role || '').trim().toLowerCase(),
    status: user.is_active === false || String(user.status ?? 'active').toLowerCase() !== 'active' ? 'disabled' : 'active',
    company_code: user.company_code || user.companyCode || null
  };
};

export function verifiedAdmin(profile, sessionUser) {
  if (!sessionUser?.id || profile?.auth_user_id !== sessionUser.id || !profile.tenant_id || !profile.company_code || !profile.role?.trim()) return null;
  const admin = normalizeAdminUserProfile(profile,sessionUser.email);
  return admin.status === 'active' ? admin : null;
}

export function matchesAdminStore(admin, company) {
  return Boolean(admin?.tenant_id && admin.company_code && company?.is_active !== false &&
    String(company?.status ?? 'active').toLowerCase() === 'active' &&
    String(company?.id) === String(admin.tenant_id) && company?.company_code === admin.company_code);
}

export const getAdminUserLookupValue = (emailOrUsername) => {
  const value = String(emailOrUsername || '').trim();
  return value || '';
};
