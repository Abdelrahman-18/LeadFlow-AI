import React, { createContext, useContext, useState, useEffect } from 'react';
import authService from '../services/authService';
import { isValidStoredJwt, clearStoredAuth } from '../services/api';
import { clearActiveOrganizationId } from '../utils/organization';
import { isSuperAdmin } from '../utils/permissions';

function readInitialAuthState() {
    const token = localStorage.getItem('token');
    if (!isValidStoredJwt(token)) {
        clearStoredAuth();
        return { isAuthenticated: false, user: null };
    }

    const savedUser = localStorage.getItem('user');
    if (!savedUser) {
        clearStoredAuth();
        return { isAuthenticated: false, user: null };
    }

    try {
        const parsedUser = JSON.parse(savedUser);
        if (!isSuperAdmin(parsedUser?.role)) {
            clearActiveOrganizationId();
        }
        return { isAuthenticated: true, user: parsedUser };
    } catch {
        clearStoredAuth();
        return { isAuthenticated: false, user: null };
    }
}

const AuthContext = createContext({
    isAuthenticated: false,
    user: null,
    login: async () => {},
    logout: () => {},
});

export const AuthProvider = ({ children }) => {
    const initial = readInitialAuthState();
    const [isAuthenticated, setIsAuthenticated] = useState(initial.isAuthenticated);
    const [user, setUser] = useState(initial.user);

    // Sync state when api.js detects a 401 Invalid/Expired token
    useEffect(() => {
        const handleUnauthorized = () => {
            clearStoredAuth();
            setUser(null);
            setIsAuthenticated(false);
        };

        window.addEventListener('leadflow:unauthorized', handleUnauthorized);
        return () => window.removeEventListener('leadflow:unauthorized', handleUnauthorized);
    }, []);

    // Verify cached JWT with backend on mount to sync active organizationId or purge stale secret tokens
    useEffect(() => {
        const token = localStorage.getItem('token');
        if (!isValidStoredJwt(token)) return;

        let cancelled = false;
        authService
            .getMe()
            .then((freshUser) => {
                if (!cancelled && freshUser) {
                    if (!isSuperAdmin(freshUser.role)) {
                        clearActiveOrganizationId();
                    }
                    setUser(freshUser);
                    setIsAuthenticated(true);
                }
            })
            .catch((err) => {
                if (!cancelled && err?.response?.status === 401) {
                    clearStoredAuth();
                    setUser(null);
                    setIsAuthenticated(false);
                }
            });

        return () => {
            cancelled = true;
        };
    }, []);

    const login = async (username, password, twoFactorToken = null) => {
        const data = await authService.login(username, password, twoFactorToken);
        if (data.token && data.user) {
            if (!isSuperAdmin(data.user.role)) {
                clearActiveOrganizationId();
            }
            setUser(data.user);
            setIsAuthenticated(true);
        }
        return data;
    };

    const logout = () => {
        clearStoredAuth();
        setUser(null);
        setIsAuthenticated(false);
    };

    return (
        <AuthContext.Provider value={{ isAuthenticated, user, setIsAuthenticated, setUser, login, logout }}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => useContext(AuthContext);

export default AuthContext;
