import api, { isValidStoredJwt, clearStoredAuth } from './api';

const login = async (username, password, twoFactorToken = null) => {
    const response = await api.post('/auth/login', { username, password, twoFactorToken });

    if (response.data.requires2FA) {
        return response.data;
    }

    if (response.data.token) {
        localStorage.setItem('token', response.data.token);
        localStorage.setItem('user', JSON.stringify(response.data.user));
    }
    return response.data;
};

const getMe = async () => {
    const response = await api.get('/auth/me');
    if (response.data) {
        localStorage.setItem('user', JSON.stringify(response.data));
    }
    return response.data;
};

const logout = () => {
    clearStoredAuth();
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('leadflow:unauthorized'));
        window.location.href = '/login';
    }
};

const getCurrentUser = () => {
    const token = localStorage.getItem('token');
    if (!isValidStoredJwt(token)) {
        clearStoredAuth();
        return null;
    }

    const userStr = localStorage.getItem('user');
    if (!userStr) return null;

    try {
        return JSON.parse(userStr);
    } catch {
        clearStoredAuth();
        return null;
    }
};

const updateCurrentUser = (updatedUser) => {
    localStorage.setItem('user', JSON.stringify(updatedUser));
};

const updateProfile = async (profileData) => {
    const response = await api.put('/auth/profile', profileData);
    if (response.data.user) {
        updateCurrentUser(response.data.user);
    }
    return response.data;
};

const uploadProfilePicture = async (file) => {
    const formData = new FormData();
    formData.append('profilePicture', file);

    const response = await api.post('/auth/profile-picture', formData, {
        headers: {
            'Content-Type': 'multipart/form-data',
        },
    });

    const currentUser = getCurrentUser();
    if (currentUser && response.data.profilePictureUrl) {
        currentUser.profilePictureUrl = response.data.profilePictureUrl;
        updateCurrentUser(currentUser);
    }

    return response.data;
};

const changePassword = async (currentPassword, newPassword) => {
    const response = await api.put('/auth/change-password', {
        currentPassword,
        newPassword,
    });
    return response.data;
};

const enable2FA = async () => {
    const response = await api.post('/auth/enable-2fa');
    return response.data;
};

const verify2FA = async (token) => {
    const response = await api.post('/auth/verify-2fa', { token });
    const currentUser = getCurrentUser();
    if (currentUser) {
        currentUser.twoFactorEnabled = true;
        updateCurrentUser(currentUser);
    }
    return response.data;
};

const disable2FA = async (password) => {
    const response = await api.post('/auth/disable-2fa', { password });
    const currentUser = getCurrentUser();
    if (currentUser) {
        currentUser.twoFactorEnabled = false;
        updateCurrentUser(currentUser);
    }
    return response.data;
};

export default {
    login,
    getMe,
    logout,
    getCurrentUser,
    updateProfile,
    uploadProfilePicture,
    changePassword,
    enable2FA,
    verify2FA,
    disable2FA,
};
