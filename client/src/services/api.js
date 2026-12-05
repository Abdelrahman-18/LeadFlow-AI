import axios from 'axios';
import { ACTIVE_ORG_STORAGE_KEY, clearActiveOrganizationId } from '../utils/organization';

/**
 * Validate that a cached token has a 3-segment JWT structure, is not a placeholder,
 * and has not passed its `exp` timestamp.
 */
export function isValidStoredJwt(token) {
    if (!token || typeof token !== 'string' || token === 'demo-token') {
        return false;
    }
    const parts = token.split('.');
    if (parts.length !== 3 || parts.some((p) => !p)) {
        return false;
    }
    try {
        const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
        const payload = JSON.parse(atob(padded));
        if (payload?.exp && payload.exp * 1000 <= Date.now()) {
            return false;
        }
        return true;
    } catch {
        return false;
    }
}

export function clearStoredAuth() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    clearActiveOrganizationId();
}

const api = axios.create({
    baseURL: (import.meta.env.VITE_API_URL || '').trim() || '/api',
    headers: {
        'Content-Type': 'application/json',
    },
});

// Request interceptor — attach valid JWT + active workspace header; purge stale tokens
api.interceptors.request.use(
    (config) => {
        const token = localStorage.getItem('token');
        if (token) {
            if (isValidStoredJwt(token)) {
                config.headers.Authorization = `Bearer ${token}`;
            } else {
                clearStoredAuth();
            }
        }
        const activeOrgOverride = String(
            localStorage.getItem(ACTIVE_ORG_STORAGE_KEY) || ''
        ).trim();
        if (activeOrgOverride) {
            config.headers['x-organization-id'] = activeOrgOverride;
        }
        if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
            if (typeof config.headers?.delete === 'function') {
                config.headers.delete('Content-Type');
            } else if (config.headers) {
                delete config.headers['Content-Type'];
            }
        }
        return config;
    },
    (error) => Promise.reject(error)
);

// Response interceptor — clear stale tokens and trigger clean sign-in redirect on any 401
api.interceptors.response.use(
    (response) => response,
    (error) => {
        const requestUrl = String(error?.config?.url || '');
        const isLoginAttempt = requestUrl.includes('/auth/login');

        if (error.response && error.response.status === 401 && !isLoginAttempt) {
            clearStoredAuth();
            if (typeof window !== 'undefined') {
                window.dispatchEvent(new Event('leadflow:unauthorized'));
                if (window.location.pathname !== '/login') {
                    window.location.replace('/login');
                }
            }
        }
        return Promise.reject(error);
    }
);

export default api;
