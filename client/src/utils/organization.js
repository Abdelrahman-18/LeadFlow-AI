export const DEFAULT_ORGANIZATION_ID =
    import.meta.env.VITE_DEFAULT_ORGANIZATION_ID ||
    '28f4d43b-ed80-4f98-bef0-1fe7ca20d10c';

export const ACTIVE_ORG_STORAGE_KEY = 'leadflow_active_org_id';

/**
 * Persist an explicit Admin workspace override in localStorage.
 */
export function setActiveOrganizationId(orgId) {
    if (typeof window === 'undefined') return;
    const clean = String(orgId || '').trim();
    if (clean) {
        localStorage.setItem(ACTIVE_ORG_STORAGE_KEY, clean);
    } else {
        localStorage.removeItem(ACTIVE_ORG_STORAGE_KEY);
    }
}

/**
 * Clear any stored workspace override (e.g. on logout or non-admin session).
 */
export function clearActiveOrganizationId() {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(ACTIVE_ORG_STORAGE_KEY);
}

/**
 * Safely read the active user object from localStorage.
 */
export function getActiveUser() {
    if (typeof window === 'undefined') return null;
    try {
        const raw = localStorage.getItem('user');
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

/**
 * Resolve the active organization ID from localStorage override,
 * an explicit user object, persisted user profile, or the default tenant.
 */
export function getActiveOrganizationId(user = null) {
    if (typeof window !== 'undefined') {
        const overrideOrgId = String(
            localStorage.getItem(ACTIVE_ORG_STORAGE_KEY) || ''
        ).trim();
        if (overrideOrgId) {
            return overrideOrgId;
        }
    }

    const resolvedUser = user || getActiveUser();
    return (
        resolvedUser?.organizationId ||
        resolvedUser?.organization?.id ||
        DEFAULT_ORGANIZATION_ID
    );
}
