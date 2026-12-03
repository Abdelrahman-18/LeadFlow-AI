import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import authService from '../services/authService';
import { isValidStoredJwt } from '../services/api';
import { normalizeRole } from '../utils/permissions';

const ProtectedRoute = ({ allowedRoles = [] }) => {
    const { isAuthenticated, user: contextUser } = useAuth();
    const token = localStorage.getItem('token');
    const user = contextUser || authService.getCurrentUser();

    if (!isAuthenticated || !user || !isValidStoredJwt(token)) {
        return <Navigate to="/login" replace />;
    }

    if (allowedRoles.length > 0) {
        const normalizedAllowed = allowedRoles.map((r) => normalizeRole(r));
        const userRole = normalizeRole(user.role);
        if (!normalizedAllowed.includes(userRole)) {
            return <Navigate to="/" replace />;
        }
    }

    return <Outlet />;
};

export default ProtectedRoute;
