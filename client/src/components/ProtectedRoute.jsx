import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import authService from '../services/authService';
import { isValidStoredJwt } from '../services/api';

const ProtectedRoute = ({ allowedRoles = [] }) => {
    const { isAuthenticated, user: contextUser } = useAuth();
    const token = localStorage.getItem('token');
    const user = contextUser || authService.getCurrentUser();

    if (!isAuthenticated || !user || !isValidStoredJwt(token)) {
        return <Navigate to="/login" replace />;
    }

    if (allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
        const redirectPath = user.role === 'MANAGER' || user.role === 'ADMIN'
            ? '/leadflow'
            : '/collector/tasks';
        return <Navigate to={redirectPath} replace />;
    }

    return <Outlet />;
};

export default ProtectedRoute;
