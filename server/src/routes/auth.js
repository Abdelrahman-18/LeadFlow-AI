/**
 * Authentication Routes
 *
 * Concrete implementation of auth endpoints using Prisma + bcrypt + JWT.
 */

const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { PrismaClient } = require('@prisma/client');
const { authMiddleware, DEFAULT_ORG_ID } = require('../middleware/authMiddleware');

const prisma = new PrismaClient();

function resolvePrimaryOrganization(user) {
    const memberships = Array.isArray(user?.memberships) ? user.memberships : [];
    const targetOrgId = user?.currentOrganizationId || DEFAULT_ORG_ID;

    const preferredMembership =
        memberships.find((m) => m.organizationId === targetOrgId) ||
        memberships.find((m) => m.organizationId === DEFAULT_ORG_ID) ||
        memberships[0] ||
        null;

    return preferredMembership?.organization || null;
}

/**
 * POST /api/auth/login
 *
 * Accepts { username, password } or { email, password }.
 * Returns { token, user } signed with JWT_SECRET and bound to the active organizationId.
 */
router.post('/login', async (req, res) => {
    try {
        if (!process.env.JWT_SECRET) {
            console.error('[Auth] Missing JWT_SECRET environment variable');
            return res.status(500).json({
                error: 'Server configuration error',
                message: 'JWT_SECRET is not configured on the server',
            });
        }

        const { username, password, email: bodyEmail } = req.body;
        const email = String(bodyEmail || username || '').trim().toLowerCase();

        if (!email || !password) {
            return res.status(400).json({
                error: 'Validation failed',
                message: 'Email and password are required',
            });
        }

        const user = await prisma.user.findUnique({
            where: { email },
            include: {
                memberships: {
                    include: {
                        organization: true,
                    },
                },
            },
        });

        if (!user) {
            return res.status(401).json({
                error: 'Unauthorized',
                message: 'Invalid credentials',
            });
        }

        if (!user.active) {
            return res.status(401).json({
                error: 'Unauthorized',
                message: 'Account is deactivated',
            });
        }

        const validPassword = await bcrypt.compare(password, user.passwordHash);
        if (!validPassword) {
            return res.status(401).json({
                error: 'Unauthorized',
                message: 'Invalid credentials',
            });
        }

        const primaryOrg = resolvePrimaryOrganization(user);
        const resolvedOrgId = primaryOrg?.id || user.currentOrganizationId || DEFAULT_ORG_ID;

        const token = jwt.sign(
            {
                id: user.id,
                email: user.email,
                role: user.role,
                displayName: user.displayName,
                organizationId: resolvedOrgId,
            },
            process.env.JWT_SECRET,
            { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
        );

        return res.json({
            token,
            user: {
                id: user.id,
                email: user.email,
                name: user.displayName,
                displayName: user.displayName,
                role: user.role,
                organizationId: resolvedOrgId,
                organizationName: primaryOrg?.name || 'LeadFlow Demo Store',
            },
        });
    } catch (error) {
        console.error('[Auth] Login error:', error);
        return res.status(500).json({
            error: 'Internal Server Error',
            message: 'Login failed',
        });
    }
});

/**
 * POST /api/auth/logout
 */
router.post('/logout', (req, res) => {
    res.json({ message: 'Logout successful' });
});

/**
 * GET /api/auth/me
 * Validates the Bearer token and returns the current user + active organizationId.
 */
router.get('/me', authMiddleware, async (req, res) => {
    try {
        const user = await prisma.user.findUnique({
            where: { id: req.user.id },
            include: {
                memberships: {
                    include: { organization: true },
                },
            },
        });

        if (!user) {
            return res.json({
                id: req.user.id,
                email: req.user.email,
                name: req.user.displayName,
                displayName: req.user.displayName,
                role: req.user.role,
                organizationId: req.organizationId,
            });
        }

        const primaryOrg = resolvePrimaryOrganization(user);
        const resolvedOrgId =
            primaryOrg?.id ||
            user.currentOrganizationId ||
            req.user.homeOrganizationId ||
            req.user.organizationId ||
            DEFAULT_ORG_ID;

        return res.json({
            id: user.id,
            email: user.email,
            name: user.displayName,
            displayName: user.displayName,
            role: user.role,
            organizationId: resolvedOrgId,
            organizationName: primaryOrg?.name || null,
        });
    } catch (error) {
        console.error('[Auth] Me error:', error);
        return res.status(500).json({ error: 'Failed to load current user' });
    }
});

module.exports = router;
