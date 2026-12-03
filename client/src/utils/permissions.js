export function normalizeRole(role) {
    return String(role || '').trim().toUpperCase();
}

export function isSuperAdmin(role) {
    return normalizeRole(role) === 'SUPER_ADMIN';
}

export function isOwnerOrAbove(role) {
    return ['SUPER_ADMIN', 'OWNER', 'ADMIN'].includes(normalizeRole(role));
}

export function getRoleDisplayLabel(role) {
    switch (normalizeRole(role)) {
        case 'SUPER_ADMIN':
            return 'Super Admin';
        case 'OWNER':
        case 'ADMIN':
            return 'Owner';
        case 'SALES_REP':
            return 'Sales Rep';
        case 'MANAGER':
            return 'Manager';
        case 'VIEWER':
            return 'Viewer';
        default:
            return role ? String(role) : 'User';
    }
}

export function canAccessFeature(role, featureKey) {
    const r = normalizeRole(role);
    if (!r) return false;

    if (featureKey === 'workspaces') {
        return isSuperAdmin(r);
    }

    if (['analytics', 'knowledge', 'integrations', 'settings'].includes(featureKey)) {
        return isOwnerOrAbove(r);
    }

    if (['dashboard', 'conversations', 'opportunities', 'copilots', 'approvals'].includes(featureKey)) {
        return true;
    }

    return isOwnerOrAbove(r);
}
