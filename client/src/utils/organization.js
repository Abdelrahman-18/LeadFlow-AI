export const DEFAULT_ORGANIZATION_ID =
    import.meta.env.VITE_DEFAULT_ORGANIZATION_ID ||
    '28f4d43b-ed80-4f98-bef0-1fe7ca20d10c';

/**
 * Safely read the active user object from localStorage.
 */
export function getActiveUser() {
    try {
        const raw = localStorage.getItem('user');
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

/**
 * Resolve the active organization ID from an explicit user object,
 * persisted user profile, or the default development organization.
 */
export function getActiveOrganizationId(user = null) {
    const resolvedUser = user || getActiveUser();
    return (
        resolvedUser?.organizationId ||
        resolvedUser?.organization?.id ||
        DEFAULT_ORGANIZATION_ID
    );
}
