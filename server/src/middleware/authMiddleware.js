const jwt = require('jsonwebtoken');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const DEFAULT_ORG_ID =
    process.env.DEFAULT_ORGANIZATION_ID || '28f4d43b-ed80-4f98-bef0-1fe7ca20d10c';

/**
 * Verify either an Express-signed JWT (`JWT_SECRET`) or a Supabase Auth JWT (`SUPABASE_JWT_SECRET`).
 */
async function verifyAuthToken(token) {
    if (!token || token === 'demo-token' || token.split('.').length !== 3) {
        const err = new Error('Invalid token');
        err.statusCode = 401;
        throw err;
    }

    const jwtSecret = process.env.JWT_SECRET;
    const supabaseJwtSecret = process.env.SUPABASE_JWT_SECRET;

    if (!jwtSecret && !supabaseJwtSecret) {
        const err = new Error('Server auth misconfiguration: JWT_SECRET is not set');
        err.statusCode = 500;
        throw err;
    }

    // 1. Verify Express-issued JWT
    if (jwtSecret) {
        try {
            const decoded = jwt.verify(token, jwtSecret);
            return {
                id: decoded.id || decoded.sub,
                email: decoded.email,
                role: decoded.role || 'USER',
                displayName: decoded.displayName || decoded.name || decoded.email,
                organizationId: decoded.organizationId || DEFAULT_ORG_ID,
                tokenSource: 'express',
            };
        } catch (expressErr) {
            if (!supabaseJwtSecret) {
                const err = new Error(
                    expressErr.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid token'
                );
                err.statusCode = 401;
                throw err;
            }
        }
    }

    // 2. Fallback: Verify Supabase Auth JWT when SUPABASE_JWT_SECRET is configured
    try {
        const supaDecoded = jwt.verify(token, supabaseJwtSecret);
        const email = supaDecoded.email || null;
        let dbUser = null;

        if (email) {
            dbUser = await prisma.user.findUnique({
                where: { email },
                select: {
                    id: true,
                    email: true,
                    displayName: true,
                    role: true,
                    currentOrganizationId: true,
                },
            });
        }

        const resolvedOrgId =
            dbUser?.currentOrganizationId ||
            supaDecoded.user_metadata?.organizationId ||
            supaDecoded.app_metadata?.organizationId ||
            DEFAULT_ORG_ID;

        return {
            id: dbUser?.id || supaDecoded.sub,
            email: dbUser?.email || email,
            role: dbUser?.role || 'ADMIN',
            displayName:
                dbUser?.displayName ||
                supaDecoded.user_metadata?.full_name ||
                supaDecoded.user_metadata?.name ||
                email,
            organizationId: resolvedOrgId,
            tokenSource: 'supabase',
        };
    } catch (supaErr) {
        const err = new Error(
            supaErr.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid token'
        );
        err.statusCode = 401;
        throw err;
    }
}

/**
 * Express authentication middleware enforcing valid Bearer JWTs and setting `req.organizationId`.
 */
async function authMiddleware(req, res, next) {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'No token provided' });
        }

        const token = authHeader.substring(7).trim();
        const user = await verifyAuthToken(token);

        let resolvedOrgId = user.organizationId || DEFAULT_ORG_ID;
        const requestedOrgId = String(req.headers['x-organization-id'] || '').trim();

        if (requestedOrgId && String(user.role || '').toUpperCase() === 'ADMIN') {
            const targetOrg = await prisma.organization.findFirst({
                where: {
                    OR: [{ id: requestedOrgId }, { slug: requestedOrgId }],
                },
                select: { id: true },
            });

            if (!targetOrg) {
                return res.status(404).json({ error: 'Target organization not found' });
            }

            resolvedOrgId = targetOrg.id;
        }

        req.user = user;
        req.organizationId = resolvedOrgId;
        return next();
    } catch (error) {
        const status = error.statusCode || 401;
        if (status >= 500) {
            console.error('[AuthMiddleware] Configuration error:', error.message);
        }
        return res.status(status).json({ error: error.message || 'Invalid token' });
    }
}

module.exports = {
    authMiddleware,
    verifyAuthToken,
    DEFAULT_ORG_ID,
};
