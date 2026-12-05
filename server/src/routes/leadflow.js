/**
 * LeadFlow AI — API Routes
 *
 * Core business logic for the Revenue Operations platform.
 */

const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const multer = require('multer');

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const n8nService = require('../../services/n8nService');
const { authMiddleware, requireRoles } = require('../middleware/authMiddleware');
const {
    ALLOWED_INSTAGRAM_API_HOSTS,
    verifyAndRegisterTelegram,
    verifyAndRegisterMessenger,
    verifyAndRegisterWhatsApp,
    verifyInstagram,
} = require('../services/channelVerifier');
const { extractTextFromFile } = require('../services/documentParser');

// ============================================================================
// AUTH & RBAC MIDDLEWARE
// ============================================================================
router.use(authMiddleware);

const requireSuperAdmin = requireRoles('SUPER_ADMIN');
const requireOwnerOrAbove = requireRoles('SUPER_ADMIN', 'OWNER', 'ADMIN');

// Helper to wrap org-scoped queries
const orgFilter = () => ({ organizationId: req.organizationId });


// Parse optional timeframe filter ('24H', '7D', '30D', 'All Time') into a UTC cutoff Date
function resolveTimeRangeCutoff(rawRange) {
    const normalized = String(rawRange || 'All Time').trim().toUpperCase();
    if (normalized === '24H') return new Date(Date.now() - 24 * 60 * 60 * 1000);
    if (normalized === '7D') return new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    if (normalized === '30D') return new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    return null;
}

// ============================================================================
// DASHBOARD — Main Revenue Operations overview
// ============================================================================
router.get('/dashboard', async (req, res) => {
    try {
        const orgId = req.organizationId;
        const sinceDate = resolveTimeRangeCutoff(req.query.timeRange);

        const convTimeFilter = sinceDate ? { lastMessageAt: { gte: sinceDate } } : {};
        const createdTimeFilter = sinceDate ? { createdAt: { gte: sinceDate } } : {};
        const orderTimeFilter = sinceDate ? { orderDate: { gte: sinceDate } } : {};

        const [
            totalConversations,
            activeConversations,
            totalLeads,
            convertedLeads,
            hotLeads,
            opportunities,
            ordersAgg,
            pendingApprovalsRows,
            unlinkedPendingActions,
            pendingDraftMessages,
            totalActions,
            recentAlerts,
            recentActivity
        ] = await Promise.all([
            prisma.conversation.count({
                where: { organizationId: orgId, ...convTimeFilter }
            }),
            prisma.conversation.count({
                where: { organizationId: orgId, status: 'ACTIVE', ...convTimeFilter }
            }),
            prisma.lead.count({
                where: { organizationId: orgId, ...createdTimeFilter }
            }),
            prisma.lead.count({
                where: { organizationId: orgId, status: 'CONVERTED', ...createdTimeFilter }
            }),
            prisma.lead.count({
                where: { organizationId: orgId, leadScore: { gte: 80 }, ...createdTimeFilter }
            }),
            prisma.revenueOpportunity.findMany({
                where: { organizationId: orgId, ...createdTimeFilter },
                select: { potentialRevenue: true, status: true }
            }),
            prisma.order.aggregate({
                where: {
                    organizationId: orgId,
                    status: { notIn: ['CANCELLED', 'REFUNDED'] },
                    ...orderTimeFilter
                },
                _sum: { totalAmount: true },
                _count: { _all: true }
            }),
            prisma.approval.count({
                where: { organizationId: orgId, status: 'PENDING', ...createdTimeFilter }
            }),
            prisma.aIAction.count({
                where: {
                    organizationId: orgId,
                    status: 'PENDING',
                    approval: { is: null },
                    ...createdTimeFilter
                }
            }),
            prisma.message.count({
                where: {
                    status: 'PENDING_APPROVAL',
                    conversation: { organizationId: orgId },
                    ...createdTimeFilter
                }
            }),
            prisma.aIAction.count({
                where: { organizationId: orgId, ...createdTimeFilter }
            }),
            prisma.aIAction.findMany({
                where: { organizationId: orgId, ...createdTimeFilter },
                orderBy: { createdAt: 'desc' },
                take: 5,
                select: {
                    id: true,
                    actionType: true,
                    riskLevel: true,
                    status: true,
                    title: true,
                    summary: true,
                    createdAt: true
                }
            }),
            prisma.message.findMany({
                where: {
                    conversation: { organizationId: orgId },
                    ...createdTimeFilter
                },
                orderBy: { createdAt: 'desc' },
                take: 10,
                include: {
                    conversation: {
                        include: {
                            customer: { select: { name: true, avatarUrl: true } }
                        }
                    }
                }
            })
        ]);

        const totalOpportunities = opportunities.length;
        const openOpportunities = opportunities.filter((opp) =>
            ['OPEN', 'IN_PROGRESS'].includes(String(opp.status || '').toUpperCase())
        ).length;
        const wonOpportunities = opportunities.filter((opp) =>
            ['WON', 'CLOSED_WON'].includes(String(opp.status || '').toUpperCase())
        ).length;
        const pipelineRevenue = opportunities.reduce(
            (sum, opp) => sum + (Number(opp.potentialRevenue) || 0),
            0
        );
        const winRate = totalOpportunities > 0
            ? Math.round((wonOpportunities / totalOpportunities) * 100)
            : totalLeads > 0
                ? Math.round((convertedLeads / totalLeads) * 100)
                : 0;

        const ordersCount = ordersAgg._count?._all || 0;
        const totalSales = ordersAgg._sum?.totalAmount || 0;
        const averageOrderValue = ordersCount > 0 ? Math.round(totalSales / ordersCount) : 0;
        const pendingApprovals = pendingApprovalsRows + unlinkedPendingActions + pendingDraftMessages;

        res.json({
            metrics: {
                totalConversations,
                activeConversations,
                totalLeads,
                hotLeads,
                totalOpportunities,
                openOpportunities,
                ordersCount,
                totalSales,
                totalRevenue: totalSales,
                averageOrderValue,
                pipelineRevenue,
                potentialRevenue: pipelineRevenue,
                winRate,
                pendingApprovals,
                totalActions,
                inboxCount: activeConversations
            },
            alerts: recentAlerts,
            recentActivity: recentActivity.map((msg) => ({
                id: msg.id,
                customerName: msg.conversation?.customer?.name || 'Unknown',
                avatarUrl: msg.conversation?.customer?.avatarUrl || null,
                message: (msg.content || '').substring(0, 240),
                time: msg.createdAt,
                senderType: msg.sender,
                type: msg.sender,
                conversationId: msg.conversationId
            }))
        });

    } catch (error) {
        console.error('[LeadFlow Dashboard] Error:', error);
        res.status(500).json({ error: 'Failed to fetch dashboard data' });
    }
});

// ============================================================================
// CUSTOMERS
// ============================================================================
router.get('/customers', async (req, res) => {
    try {
        const { page = 1, limit = 20, search, channel } = req.query;
        const where = { organizationId: req.organizationId };

        if (search) {
            where.OR = [
                { name: { contains: search, mode: 'insensitive' } },
                { email: { contains: search, mode: 'insensitive' } },
                { phone: { contains: search, mode: 'insensitive' } }
            ];
        }
        if (channel) where.channel = channel;

        const skip = (parseInt(page) - 1) * parseInt(limit);
        const [items, total] = await Promise.all([
            prisma.customer.findMany({
                where,
                skip,
                take: parseInt(limit),
                orderBy: { lastSeenAt: 'desc' },
                include: {
                    _count: { select: { conversations: true, leads: true, orders: true } },
                    leads: { take: 1, orderBy: { createdAt: 'desc' }, select: { leadScore: true, status: true } }
                }
            }),
            prisma.customer.count({ where })
        ]);

        res.json({ items, total, page: parseInt(page), totalPages: Math.ceil(total / parseInt(limit)) });
    } catch (error) {
        console.error('[LeadFlow Customers] Error:', error);
        res.status(500).json({ error: 'Failed to fetch customers' });
    }
});

router.get('/customers/:id', async (req, res) => {
    try {
        const customer = await prisma.customer.findFirst({
            where: { id: req.params.id, organizationId: req.organizationId },
            include: {
                conversations: {
                    orderBy: { lastMessageAt: 'desc' },
                    include: { _count: { select: { messages: true } } }
                },
                leads: { orderBy: { createdAt: 'desc' } },
                orders: {
                    orderBy: { orderDate: 'desc' },
                    include: { items: { include: { product: true } } }
                }
            }
        });

        if (!customer) return res.status(404).json({ error: 'Customer not found' });
        res.json(customer);
    } catch (error) {
        console.error('[LeadFlow Customer Detail] Error:', error);
        res.status(500).json({ error: 'Failed to fetch customer' });
    }
});

// ============================================================================
// CONVERSATIONS
// ============================================================================
router.get('/conversations', async (req, res) => {
    try {
        const { page = 1, limit = 20, status, channel, assignedTo } = req.query;
        const where = { organizationId: req.organizationId };

        if (status) where.status = status;
        if (channel) where.channel = channel;
        if (assignedTo) where.assignedTo = assignedTo;

        const skip = (parseInt(page) - 1) * parseInt(limit);
        const [items, total] = await Promise.all([
            prisma.conversation.findMany({
                where,
                skip,
                take: parseInt(limit),
                orderBy: { lastMessageAt: 'desc' },
                include: {
                    customer: { select: { id: true, name: true, avatarUrl: true, channel: true } },
                    assignedUser: { select: { id: true, displayName: true } },
                    lead: { select: { leadScore: true, buyingIntent: true, potentialRevenue: true } },
                    messages: {
                        take: 1,
                        orderBy: { createdAt: 'desc' },
                        select: { id: true, content: true, sender: true, createdAt: true }
                    },
                    _count: { select: { messages: true } }
                }
            }),
            prisma.conversation.count({ where })
        ]);

        res.json({ items, total, page: parseInt(page), totalPages: Math.ceil(total / parseInt(limit)) });
    } catch (error) {
        console.error('[LeadFlow Conversations] Error:', error);
        res.status(500).json({ error: 'Failed to fetch conversations' });
    }
});

router.get('/conversations/:id', async (req, res) => {
    try {
        const conversation = await prisma.conversation.findFirst({
            where: { id: req.params.id, organizationId: req.organizationId },
            include: {
                customer: true,
                assignedUser: { select: { id: true, displayName: true, email: true } },
                lead: {
                    include: { revenueOpportunity: true }
                },
                messages: {
                    orderBy: { createdAt: 'asc' },
                    include: { aiAction: true }
                }
            }
        });

        if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
        res.json(conversation);
    } catch (error) {
        console.error('[LeadFlow Conversation Detail] Error:', error);
        res.status(500).json({ error: 'Failed to fetch conversation' });
    }
});

router.put('/conversations/:id/assign', async (req, res) => {
    try {
        const { userId } = req.body;
        const conversation = await prisma.conversation.updateMany({
            where: { id: req.params.id, organizationId: req.organizationId },
            data: { assignedTo: userId || null }
        });

        if (conversation.count === 0) return res.status(404).json({ error: 'Conversation not found' });
        res.json({ message: 'Assigned successfully' });
    } catch (error) {
        console.error('[LeadFlow Assign] Error:', error);
        res.status(500).json({ error: 'Failed to assign conversation' });
    }
});

router.put('/conversations/:id/status', async (req, res) => {
    try {
        const { status } = req.body;
        const validStatuses = ['ACTIVE', 'PENDING', 'RESOLVED', 'ARCHIVED'];
        if (!validStatuses.includes(status)) {
            return res.status(400).json({ error: 'Invalid status' });
        }

        const conversation = await prisma.conversation.updateMany({
            where: { id: req.params.id, organizationId: req.organizationId },
            data: { status }
        });

        if (conversation.count === 0) return res.status(404).json({ error: 'Conversation not found' });
        res.json({ message: `Conversation ${status.toLowerCase()}` });
    } catch (error) {
        console.error('[LeadFlow Status] Error:', error);
        res.status(500).json({ error: 'Failed to update status' });
    }
});

router.patch('/conversations/:id/ai-pause', async (req, res) => {
    try {
        const aiPaused = req.body.aiPaused !== undefined ? req.body.aiPaused : req.body.ai_paused;
        if (typeof aiPaused !== 'boolean') {
            return res.status(400).json({ error: 'aiPaused must be a boolean' });
        }

        const updated = await prisma.conversation.updateMany({
            where: { id: req.params.id, organizationId: req.organizationId },
            data: { aiPaused }
        });

        if (updated.count === 0) return res.status(404).json({ error: 'Conversation not found' });
        res.json({ success: true, id: req.params.id, aiPaused });
    } catch (error) {
        console.error('[LeadFlow AI Pause] Error:', error);
        res.status(500).json({ error: 'Failed to update AI pause state' });
    }
});

// ============================================================================
// LEADS
// ============================================================================
router.get('/leads', async (req, res) => {
    try {
        const { page = 1, limit = 20, status, minScore } = req.query;
        const where = { organizationId: req.organizationId };

        if (status) where.status = status;
        if (minScore) where.leadScore = { gte: parseInt(minScore) };

        const skip = (parseInt(page) - 1) * parseInt(limit);
        const [items, total] = await Promise.all([
            prisma.lead.findMany({
                where,
                skip,
                take: parseInt(limit),
                orderBy: { leadScore: 'desc' },
                include: {
                    customer: { select: { id: true, name: true, avatarUrl: true, email: true } },
                    assignedUser: { select: { id: true, displayName: true } },
                    revenueOpportunity: true
                }
            }),
            prisma.lead.count({ where })
        ]);

        res.json({ items, total, page: parseInt(page), totalPages: Math.ceil(total / parseInt(limit)) });
    } catch (error) {
        console.error('[LeadFlow Leads] Error:', error);
        res.status(500).json({ error: 'Failed to fetch leads' });
    }
});

// ============================================================================
// REVENUE OPPORTUNITIES
// ============================================================================
router.get('/opportunities', async (req, res) => {
    try {
        const { page = 1, limit = 20, status } = req.query;
        const where = { organizationId: req.organizationId };

        if (status) where.status = status;

        const skip = (parseInt(page) - 1) * parseInt(limit);
        const [items, total] = await Promise.all([
            prisma.revenueOpportunity.findMany({
                where,
                skip,
                take: parseInt(limit),
                orderBy: { potentialRevenue: 'desc' },
                include: {
                    lead: {
                        include: {
                            customer: { select: { id: true, name: true, email: true, avatarUrl: true } },
                            assignedUser: { select: { id: true, displayName: true } }
                        }
                    }
                }
            }),
            prisma.revenueOpportunity.count({ where })
        ]);

        const summary = {
            totalPotentialRevenue: (await prisma.revenueOpportunity.aggregate({
                where: { ...where, status: { in: ['OPEN', 'IN_PROGRESS'] } },
                _sum: { potentialRevenue: true }
            }))._sum?.potentialRevenue || 0,
            openCount: await prisma.revenueOpportunity.count({ where: { ...where, status: { in: ['OPEN', 'IN_PROGRESS'] } } })
        };

        res.json({ items, total, page: parseInt(page), totalPages: Math.ceil(total / parseInt(limit)), summary });
    } catch (error) {
        console.error('[LeadFlow Opportunities] Error:', error);
        res.status(500).json({ error: 'Failed to fetch opportunities' });
    }
});

// ============================================================================
// PRODUCTS
// ============================================================================
router.get('/products', async (req, res) => {
    try {
        const { category, search } = req.query;
        const where = { organizationId: req.organizationId, isActive: true };

        if (category) where.category = category;
        if (search) {
            where.OR = [
                { name: { contains: search, mode: 'insensitive' } },
                { description: { contains: search, mode: 'insensitive' } }
            ];
        }

        const items = await prisma.product.findMany({
            where,
            orderBy: { name: 'asc' }
        });

        res.json(items);
    } catch (error) {
        console.error('[LeadFlow Products] Error:', error);
        res.status(500).json({ error: 'Failed to fetch products' });
    }
});

// ============================================================================
// ORDERS
// ============================================================================
router.get('/orders', async (req, res) => {
    try {
        const { page = 1, limit = 20, status } = req.query;
        const where = { organizationId: req.organizationId };

        if (status) where.status = status;

        const skip = (parseInt(page) - 1) * parseInt(limit);
        const [items, total] = await Promise.all([
            prisma.order.findMany({
                where,
                skip,
                take: parseInt(limit),
                orderBy: { orderDate: 'desc' },
                include: {
                    customer: { select: { id: true, name: true } },
                    assignedUser: { select: { id: true, displayName: true } },
                    items: { include: { product: { select: { id: true, name: true, sku: true } } } }
                }
            }),
            prisma.order.count({ where })
        ]);

        res.json({ items, total, page: parseInt(page), totalPages: Math.ceil(total / parseInt(limit)) });
    } catch (error) {
        console.error('[LeadFlow Orders] Error:', error);
        res.status(500).json({ error: 'Failed to fetch orders' });
    }
});

// ============================================================================
// KNOWLEDGE BASE (OWNER / ADMIN / SUPER_ADMIN only)
// ============================================================================
router.get('/knowledge', requireOwnerOrAbove, async (req, res) => {
    try {
        const { category, search } = req.query;
        const where = { organizationId: req.organizationId, isActive: true };

        if (category) where.category = category;
        if (search) {
            where.OR = [
                { title: { contains: search, mode: 'insensitive' } },
                { content: { contains: search, mode: 'insensitive' } }
            ];
        }

        const items = await prisma.knowledgeItem.findMany({
            where,
            orderBy: { title: 'asc' }
        });

        res.json(items);
    } catch (error) {
        console.error('[LeadFlow Knowledge] Error:', error);
        res.status(500).json({ error: 'Failed to fetch knowledge base' });
    }
});

const KB_MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const ALLOWED_KNOWLEDGE_CATEGORIES = [
    'FAQ',
    'PRODUCT',
    'PRICE',
    'POLICY',
    'SHIPPING',
    'RETURN',
    'BUSINESS_INFO',
    'OTHER',
];

const kbUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: KB_MAX_UPLOAD_BYTES, files: 1 },
});

function handleKbFileUpload(req, res, next) {
    kbUpload.single('file')(req, res, (err) => {
        if (!err) return next();
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(413).json({ error: 'File exceeds the 4 MB limit' });
        }
        return res.status(400).json({ error: err.message || 'Invalid file upload' });
    });
}

function normalizeKnowledgeCategory(rawCategory) {
    const trimmed = String(rawCategory || '').trim().toUpperCase();
    if (!trimmed) return 'OTHER';
    if (trimmed === 'GENERAL') return 'BUSINESS_INFO';
    return ALLOWED_KNOWLEDGE_CATEGORIES.includes(trimmed) ? trimmed : null;
}

function parseKnowledgeTags(rawTags, formatTag) {
    let parsed = [];
    if (Array.isArray(rawTags)) {
        parsed = rawTags;
    } else if (typeof rawTags === 'string' && rawTags.trim()) {
        try {
            const maybeArr = JSON.parse(rawTags);
            parsed = Array.isArray(maybeArr) ? maybeArr : rawTags.split(',');
        } catch {
            parsed = rawTags.split(',');
        }
    }
    const cleaned = parsed.map((t) => String(t || '').trim()).filter(Boolean);
    if (formatTag) cleaned.push(formatTag);
    return [...new Set(cleaned)];
}

router.post('/knowledge', requireOwnerOrAbove, async (req, res) => {
    try {
        const { title, content, category, tags } = req.body;
        if (!title || !content || !category) {
            return res.status(400).json({ error: 'Title, content, and category are required' });
        }

        const item = await prisma.knowledgeItem.create({
            data: {
                organizationId: req.organizationId,
                title,
                content,
                category,
                tags: tags || []
            }
        });

        const indexing = await n8nService.ingestKnowledge({
            action: 'upsert',
            organizationId: req.organizationId,
            documentId: item.id,
            title: item.title,
            category: String(item.category),
            content: item.content
        });

        res.status(201).json({ ...item, indexing });
    } catch (error) {
        console.error('[LeadFlow Knowledge Create] Error:', error);
        res.status(error.statusCode || 500).json({
            error: error.message || 'Failed to create knowledge item',
            ...(error.details && { details: error.details })
        });
    }
});

router.post('/knowledge/upload', requireOwnerOrAbove, handleKbFileUpload, async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No file uploaded. Attach a document in the "file" field.' });
        }

        const extracted = await extractTextFromFile({
            buffer: req.file.buffer,
            originalname: req.file.originalname,
            mimetype: req.file.mimetype,
        });

        if (!extracted.ok) {
            return res.status(400).json({ error: extracted.error });
        }

        const finalTitle = String(req.body?.title || '').trim() || extracted.title;
        const previewOnly = String(req.body?.previewOnly || '').trim().toLowerCase() === 'true';

        if (previewOnly) {
            return res.status(200).json({
                previewOnly: true,
                title: finalTitle,
                content: extracted.content,
                format: extracted.format,
                truncated: extracted.truncated,
                warning: extracted.warning,
                stats: extracted.stats,
            });
        }

        const category = normalizeKnowledgeCategory(req.body?.category ?? req.body?.type);
        if (!category) {
            return res.status(400).json({
                error: `Invalid category. Allowed: ${ALLOWED_KNOWLEDGE_CATEGORIES.join(', ')}`,
            });
        }

        const mergedTags = parseKnowledgeTags(req.body?.tags, `upload:${extracted.format}`);

        const item = await prisma.knowledgeItem.create({
            data: {
                organizationId: req.organizationId,
                title: finalTitle,
                content: extracted.content,
                category,
                tags: mergedTags,
            },
        });

        let indexing;
        try {
            const wf4Res = await n8nService.ingestKnowledge({
                action: 'upsert',
                organizationId: req.organizationId,
                documentId: item.id,
                title: item.title,
                category: String(item.category),
                content: item.content,
            });
            indexing = { ...(wf4Res || {}), synced: true };
        } catch (wf4Err) {
            console.warn('[LeadFlow Knowledge Upload] WF4 sync failed after DB save:', wf4Err.message);
            indexing = {
                synced: false,
                error: wf4Err.message || 'WF4 vector indexing failed',
            };
        }

        return res.status(201).json({
            ...item,
            extraction: {
                format: extracted.format,
                truncated: extracted.truncated,
                warning: extracted.warning,
                stats: extracted.stats,
            },
            indexing,
        });
    } catch (error) {
        console.error('[LeadFlow Knowledge Upload] Error:', error);
        return res.status(error.statusCode || 500).json({
            error: error.message || 'Failed to upload knowledge document',
        });
    }
});

router.put('/knowledge/:id', requireOwnerOrAbove, async (req, res) => {
    try {
        const { title, content, category, tags, isActive } = req.body;
        const result = await prisma.knowledgeItem.updateMany({
            where: { id: req.params.id, organizationId: req.organizationId },
            data: { title, content, category, tags, isActive }
        });

        if (result.count === 0) return res.status(404).json({ error: 'Knowledge item not found' });

        const item = await prisma.knowledgeItem.findFirst({
            where: { id: req.params.id, organizationId: req.organizationId }
        });

        const indexing = await n8nService.ingestKnowledge({
            action: item.isActive === false ? 'delete' : 'upsert',
            organizationId: req.organizationId,
            documentId: item.id,
            title: item.title,
            category: String(item.category),
            content: item.content
        });

        res.json({ success: true, message: 'Updated successfully', item, indexing });
    } catch (error) {
        console.error('[LeadFlow Knowledge Update] Error:', error);
        res.status(error.statusCode || 500).json({
            error: error.message || 'Failed to update knowledge item',
            ...(error.details && { details: error.details })
        });
    }
});

router.delete('/knowledge/:id', requireOwnerOrAbove, async (req, res) => {
    try {
        const item = await prisma.knowledgeItem.deleteMany({
            where: { id: req.params.id, organizationId: req.organizationId }
        });

        if (item.count === 0) return res.status(404).json({ error: 'Knowledge item not found' });

        const indexing = await n8nService.ingestKnowledge({
            action: 'delete',
            organizationId: req.organizationId,
            documentId: req.params.id
        });

        res.json({ success: true, message: 'Deleted successfully', indexing });
    } catch (error) {
        console.error('[LeadFlow Knowledge Delete] Error:', error);
        res.status(error.statusCode || 500).json({
            error: error.message || 'Failed to delete knowledge item',
            ...(error.details && { details: error.details })
        });
    }
});

// ============================================================================
// AI ACTIONS
// ============================================================================
router.get('/ai-actions', async (req, res) => {
    try {
        const { page = 1, limit = 20, status, riskLevel } = req.query;
        const where = { organizationId: req.organizationId };

        if (status) where.status = status;
        if (riskLevel) where.riskLevel = riskLevel;

        const skip = (parseInt(page) - 1) * parseInt(limit);
        const [items, total] = await Promise.all([
            prisma.aIAction.findMany({
                where,
                skip,
                take: parseInt(limit),
                orderBy: { createdAt: 'desc' },
                include: {
                    conversation: {
                        include: { customer: { select: { id: true, name: true } } }
                    },
                    approval: true
                }
            }),
            prisma.aIAction.count({ where })
        ]);

        res.json({ items, total, page: parseInt(page), totalPages: Math.ceil(total / parseInt(limit)) });
    } catch (error) {
        console.error('[LeadFlow AI Actions] Error:', error);
        res.status(500).json({ error: 'Failed to fetch AI actions' });
    }
});

// ============================================================================
// APPROVALS
// ============================================================================
router.get('/approvals', async (req, res) => {
    try {
        const { page = 1, limit = 20, status } = req.query;
        const orgId = req.organizationId;
        const where = { organizationId: orgId };

        if (status) where.status = status;

        const actionStatusFilter =
            !status
                ? { OR: [{ requiresApproval: true }, { status: 'PENDING' }] }
                : status === 'PENDING'
                    ? { status: 'PENDING' }
                    : status === 'APPROVED'
                        ? { status: 'APPROVED', requiresApproval: true }
                        : status === 'REJECTED'
                            ? { status: 'REJECTED' }
                            : { id: '__none__' };

        const [approvalRows, unlinkedActions] = await Promise.all([
            prisma.approval.findMany({
                where,
                orderBy: { createdAt: 'desc' },
                include: {
                    aiAction: {
                        include: {
                            conversation: {
                                include: { customer: { select: { id: true, name: true } } }
                            }
                        }
                    },
                    approver: { select: { id: true, displayName: true } }
                }
            }),
            prisma.aIAction.findMany({
                where: {
                    organizationId: orgId,
                    approval: { is: null },
                    ...actionStatusFilter
                },
                orderBy: { createdAt: 'desc' },
                include: {
                    conversation: {
                        include: { customer: { select: { id: true, name: true } } }
                    }
                }
            })
        ]);

        const mappedStandaloneActions = unlinkedActions.map((act) => ({
            id: act.id,
            organizationId: act.organizationId,
            aiActionId: act.id,
            status: act.status === 'EXECUTED' ? 'APPROVED' : act.status === 'FAILED' ? 'REJECTED' : act.status,
            reason: act.summary || act.title || null,
            createdAt: act.createdAt,
            resolvedAt: act.executedAt || null,
            approver: null,
            aiAction: {
                ...act,
                description: act.summary || act.title || act.actionType
            }
        }));

        const merged = [...approvalRows, ...mappedStandaloneActions].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );

        const pageNum = parseInt(page);
        const limitNum = parseInt(limit);
        const skip = (pageNum - 1) * limitNum;
        const pagedItems = merged.slice(skip, skip + limitNum);

        res.json({
            items: pagedItems,
            total: merged.length,
            page: pageNum,
            totalPages: Math.ceil(merged.length / limitNum)
        });
    } catch (error) {
        console.error('[LeadFlow Approvals] Error:', error);
        res.status(500).json({ error: 'Failed to fetch approvals' });
    }
});

router.post('/messages/:id/approve', async (req, res) => {
    try {
        const msg = await prisma.message.findFirst({
            where: {
                id: req.params.id,
                conversation: { organizationId: req.organizationId }
            },
            select: { id: true, conversationId: true, status: true }
        });

        if (!msg) return res.status(404).json({ error: 'Draft message not found' });

        const result = await n8nService.dispatchOutbound({
            action: 'approve_draft',
            organizationId: req.organizationId,
            conversationId: msg.conversationId,
            messageId: msg.id,
            content: req.body.content,
            isFollowup: Boolean(req.body.is_followup)
        });

        res.json(result);
    } catch (error) {
        console.error('[LeadFlow Approve Draft] Error:', error);
        res.status(error.statusCode || 502).json({
            success: false,
            error: error.message || 'Failed to approve and dispatch draft message',
            details: error.details || null
        });
    }
});

router.put('/approvals/:id', async (req, res) => {
    try {
        const { status, reason, content, message_id: bodyMessageId, is_followup: isFollowup } = req.body;

        if (!['APPROVED', 'REJECTED', 'CANCELLED'].includes(status)) {
            return res.status(400).json({ error: 'Invalid status. Use APPROVED, REJECTED, or CANCELLED' });
        }

        // Look up either an explicit Approval row or a standalone pending AIAction row
        let approval = await prisma.approval.findFirst({
            where: { id: req.params.id, organizationId: req.organizationId },
            include: { aiAction: true }
        });
        let standaloneAction = null;

        if (!approval) {
            standaloneAction = await prisma.aIAction.findFirst({
                where: { id: req.params.id, organizationId: req.organizationId },
                include: { approval: true }
            });
            if (standaloneAction?.approval) {
                approval = { ...standaloneAction.approval, aiAction: standaloneAction };
                standaloneAction = null;
            }
        }

        if (!approval && !standaloneAction) {
            return res.status(404).json({ error: 'Approval not found' });
        }

        const currentStatus = approval ? approval.status : standaloneAction.status;
        if (currentStatus !== 'PENDING') {
            return res.status(400).json({ error: 'Approval already resolved' });
        }

        const targetAction = approval ? approval.aiAction : standaloneAction;
        let dispatchResult = null;

        if (status === 'APPROVED') {
            const conversationId = targetAction?.conversationId;
            let messageId = bodyMessageId;

            if (!messageId && conversationId) {
                const pendingMsg = await prisma.message.findFirst({
                    where: { conversationId, status: 'PENDING_APPROVAL' },
                    orderBy: { createdAt: 'desc' },
                    select: { id: true }
                });
                messageId = pendingMsg?.id || null;
            }

            if (messageId && conversationId) {
                dispatchResult = await n8nService.dispatchOutbound({
                    action: 'approve_draft',
                    organizationId: req.organizationId,
                    conversationId,
                    messageId,
                    content,
                    isFollowup: Boolean(isFollowup)
                });
            }
        }

        const existingDbUser = req.user?.id
            ? await prisma.user.findUnique({ where: { id: req.user.id }, select: { id: true } })
            : null;
        const safeApproverId = existingDbUser?.id || null;

        if (approval) {
            await prisma.approval.update({
                where: { id: approval.id },
                data: {
                    status,
                    approvedBy: safeApproverId,
                    reason: reason || approval.reason || null,
                    resolvedAt: new Date()
                }
            });
        } else if (standaloneAction) {
            await prisma.approval.create({
                data: {
                    organizationId: req.organizationId,
                    aiActionId: standaloneAction.id,
                    approvedBy: safeApproverId,
                    status,
                    reason: reason || standaloneAction.summary || standaloneAction.title || null,
                    resolvedAt: new Date()
                }
            });
        }

        if (targetAction?.id) {
            await prisma.aIAction.update({
                where: { id: targetAction.id },
                data: {
                    status: status === 'APPROVED' ? 'APPROVED' : 'REJECTED',
                    requiresApproval: false,
                    isRead: true
                }
            });
        }

        res.json({
            success: true,
            message: `Approval ${status.toLowerCase()} successfully`,
            ...(dispatchResult ? { dispatch: dispatchResult } : {})
        });
    } catch (error) {
        console.error('[LeadFlow Approve] Error:', error);
        res.status(error.statusCode || 500).json({
            success: false,
            error: error.message || 'Failed to process approval',
            details: error.details || null
        });
    }
});

// ============================================================================
// TEAM — Tenant-scoped team management (GET for members, POST/DELETE OWNER+)
// ============================================================================
const ALLOWED_TEAM_CREATE_ROLES = ['OWNER', 'SALES_REP'];
const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

router.get('/team', async (req, res) => {
    try {
        const members = await prisma.organizationMember.findMany({
            where: { organizationId: req.organizationId },
            include: {
                user: {
                    select: {
                        id: true,
                        displayName: true,
                        email: true,
                        role: true,
                        active: true,
                        createdAt: true,
                    },
                },
            },
            orderBy: { createdAt: 'asc' },
        });

        const isCallerSuperAdmin =
            String(req.user?.role || '').trim().toUpperCase() === 'SUPER_ADMIN';

        const visibleMembers = isCallerSuperAdmin
            ? members
            : members.filter(
                  (m) => String(m.user?.role || '').trim().toUpperCase() !== 'SUPER_ADMIN'
              );

        return res.json(
            visibleMembers.map((m) => ({
                id: m.user.id,
                name: m.user.displayName,
                displayName: m.user.displayName,
                email: m.user.email,
                role: m.user.role,
                orgRole: m.role,
                active: m.user.active,
                createdAt: m.user.createdAt,
            }))
        );
    } catch (error) {
        console.error('[LeadFlow Team] Error:', error);
        return res.status(500).json({ error: 'Failed to fetch team' });
    }
});

router.post('/team', requireOwnerOrAbove, async (req, res) => {
    try {
        const { name, displayName, email, password, role } = req.body || {};

        const trimmedName = String(name ?? displayName ?? '').trim();
        const normalizedEmail = String(email || '').trim().toLowerCase();
        const rawPassword = String(password || '');
        const normalizedRole = String(role || '').trim().toUpperCase();

        if (!trimmedName) {
            return res.status(400).json({ error: 'Name is required' });
        }
        if (!EMAIL_FORMAT_REGEX.test(normalizedEmail)) {
            return res.status(400).json({ error: 'A valid email address is required' });
        }
        if (rawPassword.length < 8) {
            return res.status(400).json({ error: 'Password must be at least 8 characters' });
        }
        if (!ALLOWED_TEAM_CREATE_ROLES.includes(normalizedRole)) {
            return res.status(400).json({ error: 'Role must be OWNER or SALES_REP' });
        }

        const existingUser = await prisma.user.findUnique({
            where: { email: normalizedEmail },
            select: { id: true },
        });
        if (existingUser) {
            return res.status(409).json({ error: 'An account with this email already exists' });
        }

        const passwordHash = await bcrypt.hash(rawPassword, 10);

        const createdUser = await prisma.$transaction(async (tx) => {
            const user = await tx.user.create({
                data: {
                    email: normalizedEmail,
                    displayName: trimmedName,
                    passwordHash,
                    role: normalizedRole,
                    active: true,
                    currentOrganizationId: req.organizationId,
                },
                select: {
                    id: true,
                    email: true,
                    displayName: true,
                    role: true,
                    active: true,
                    currentOrganizationId: true,
                    createdAt: true,
                },
            });

            await tx.organizationMember.create({
                data: {
                    organizationId: req.organizationId,
                    userId: user.id,
                    role: normalizedRole,
                },
            });

            return user;
        });

        return res.status(201).json({
            id: createdUser.id,
            name: createdUser.displayName,
            displayName: createdUser.displayName,
            email: createdUser.email,
            role: createdUser.role,
            orgRole: normalizedRole,
            organizationId: req.organizationId,
            active: createdUser.active,
            createdAt: createdUser.createdAt,
        });
    } catch (error) {
        if (error?.code === 'P2002') {
            return res.status(409).json({ error: 'An account with this email already exists' });
        }
        console.error('[LeadFlow Team Create] Error:', error);
        return res.status(500).json({ error: 'Failed to create team member' });
    }
});

async function clearUserReferences(tx, userId, organizationId = null) {
    const scope = organizationId ? { organizationId } : {};
    await tx.conversation.updateMany({
        where: { ...scope, assignedTo: userId },
        data: { assignedTo: null },
    });
    await tx.lead.updateMany({
        where: { ...scope, assignedTo: userId },
        data: { assignedTo: null },
    });
    await tx.order.updateMany({
        where: { ...scope, assignedTo: userId },
        data: { assignedTo: null },
    });
    await tx.approval.updateMany({
        where: { ...scope, approvedBy: userId },
        data: { approvedBy: null },
    });
    await tx.approval.updateMany({
        where: { ...scope, requestedBy: userId },
        data: { requestedBy: null },
    });
    await tx.chatHistory.updateMany({
        where: { ...scope, userId },
        data: { userId: null },
    });
}

router.delete('/team/:id', requireOwnerOrAbove, async (req, res) => {
    try {
        const targetUserId = String(req.params.id || '').trim();
        if (!targetUserId) {
            return res.status(400).json({ error: 'User ID is required' });
        }

        if (targetUserId === req.user.id) {
            return res.status(400).json({ error: 'You cannot remove your own account' });
        }

        const membership = await prisma.organizationMember.findUnique({
            where: {
                organizationId_userId: {
                    organizationId: req.organizationId,
                    userId: targetUserId,
                },
            },
            include: {
                user: {
                    select: {
                        id: true,
                        email: true,
                        role: true,
                        currentOrganizationId: true,
                    },
                },
            },
        });

        if (!membership) {
            return res.status(404).json({ error: 'Team member not found in this organization' });
        }

        if (String(membership.user?.role || '').trim().toUpperCase() === 'SUPER_ADMIN') {
            return res.status(403).json({ error: 'Cannot remove a platform Super Admin' });
        }

        await prisma.$transaction(async (tx) => {
            await clearUserReferences(tx, targetUserId, req.organizationId);

            await tx.organizationMember.delete({
                where: {
                    organizationId_userId: {
                        organizationId: req.organizationId,
                        userId: targetUserId,
                    },
                },
            });

            const remainingMemberships = await tx.organizationMember.findMany({
                where: { userId: targetUserId },
                orderBy: { createdAt: 'asc' },
                select: { organizationId: true },
            });

            if (remainingMemberships.length === 0) {
                await clearUserReferences(tx, targetUserId);
                await tx.user.delete({
                    where: { id: targetUserId },
                });
            } else if (membership.user?.currentOrganizationId === req.organizationId) {
                await tx.user.update({
                    where: { id: targetUserId },
                    data: { currentOrganizationId: remainingMemberships[0].organizationId },
                });
            }
        });

        return res.json({ success: true, deletedUserId: targetUserId });
    } catch (error) {
        console.error('[LeadFlow Team Delete] Error:', error);
        return res.status(500).json({ error: 'Failed to remove team member' });
    }
});

const ALLOWED_ORGANIZATION_TOOLS = [
    'search_kb',
    'lookup_products',
    'create_order_draft',
    'check_available_slots',
    'book_appointment',
];

const CHANNEL_NON_SECRET_FIELDS = [
    'metaVerifyToken',
    'facebookPageId',
    'whatsappPhoneNumberId',
    'whatsappBusinessAccountId',
    'whatsappFollowupTemplate',
    'instagramAccountId',
    'instagramApiHost',
];

const CHANNEL_SECRET_FIELDS = [
    'telegramBotToken',
    'facebookPageAccessToken',
    'whatsappAccessToken',
    'instagramAccessToken',
];

function formatOrganizationSettingsResponse(org) {
    const webhookBase = String(
        process.env.N8N_WEBHOOK_BASE_URL || 'http://localhost:5678/webhook'
    ).replace(/\/+$/, '');

    return {
        organizationId: org.id,
        name: org.name,
        slug: org.slug,
        logo: org.logo,
        settings: org.settings,
        subscription: org.subscription
            ? {
                  plan: org.subscription.plan,
                  status: org.subscription.status,
              }
            : null,
        businessType: org.businessType || 'ECOMMERCE',
        systemPrompt: org.systemPrompt || '',
        escalationRules: org.escalationRules || '',
        enabledTools: Array.isArray(org.enabledTools) ? org.enabledTools : ['search_kb'],
        autonomyMode: org.autonomyMode || 'approval',
        metaVerifyToken: org.metaVerifyToken || null,
        facebookPageId: org.facebookPageId || org.messengerPageId || null,
        whatsappPhoneNumberId: org.whatsappPhoneNumberId || null,
        whatsappBusinessAccountId: org.whatsappBusinessAccountId || null,
        whatsappFollowupTemplate: org.whatsappFollowupTemplate || null,
        instagramAccountId: org.instagramAccountId || null,
        instagramApiHost: org.instagramApiHost || 'graph.facebook.com',
        hasTelegramBotToken: Boolean(org.telegramBotToken),
        hasFacebookPageAccessToken: Boolean(
            org.facebookPageAccessToken || org.messengerPageToken
        ),
        hasWhatsappAccessToken: Boolean(org.whatsappAccessToken),
        hasInstagramAccessToken: Boolean(org.instagramAccessToken),
        channelVerification:
            org.settings &&
            typeof org.settings === 'object' &&
            org.settings.channelVerification &&
            typeof org.settings.channelVerification === 'object'
                ? org.settings.channelVerification
                : {},
        webhookUrls: {
            telegram: `${webhookBase}/inbound-telegram`,
            messenger: `${webhookBase}/inbound-messenger`,
            whatsapp: `${webhookBase}/inbound-whatsapp`,
            instagram: `${webhookBase}/inbound-instagram`,
        },
    };
}

// ============================================================================
// ORGANIZATIONS — SUPER_ADMIN workspace switcher & atomic onboarding
// ============================================================================
const ALLOWED_BUSINESS_TYPES = ['ECOMMERCE', 'CLINIC', 'REAL_ESTATE', 'GENERAL'];

function buildVerticalAgentDefaults(businessType, orgName) {
    const safeName = orgName || 'this business';
    switch (businessType) {
        case 'ECOMMERCE':
            return {
                enabledTools: ['search_kb', 'lookup_products', 'create_order_draft'],
                systemPrompt: `You are the AI Sales & Support Specialist for ${safeName}. Reply politely in the customer's language (English or Egyptian Arabic), look up real catalog prices with lookup_products, and confirm size, quantity, phone, and shipping address before calling create_order_draft.`,
                escalationRules:
                    'Escalate immediately on refund disputes, damaged items, payment issues, or explicit requests for a human manager.',
            };
        case 'CLINIC':
            return {
                enabledTools: ['search_kb', 'check_available_slots', 'book_appointment'],
                systemPrompt: `You are the Patient & Appointment Coordinator for ${safeName}. Help patients understand services using search_kb, inspect open slots with check_available_slots, and collect full name, phone number, service, and preferred slot before calling book_appointment.`,
                escalationRules:
                    'Escalate immediately for medical emergencies, severe pain, post-procedure complications, or requests for a doctor/manager.',
            };
        case 'REAL_ESTATE':
            return {
                enabledTools: ['search_kb', 'check_available_slots', 'book_appointment'],
                systemPrompt: `You are the Property Advisory Assistant for ${safeName}. Answer unit/project inquiries accurately from search_kb, check viewing availability with check_available_slots, and confirm client name, phone, property interest, and time before booking a viewing.`,
                escalationRules:
                    'Escalate immediately for contract/legal negotiations, custom payment terms, complaints, or senior broker requests.',
            };
        case 'GENERAL':
        default:
            return {
                enabledTools: ['search_kb', 'check_available_slots', 'book_appointment'],
                systemPrompt: `You are the AI Customer & Booking Concierge for ${safeName}. Answer questions accurately from search_kb, check availability when scheduling is requested, and capture full contact details clearly before confirming any booking.`,
                escalationRules:
                    'Escalate immediately on billing disputes, urgent complaints, custom enterprise pricing, or requests to speak with a manager.',
            };
    }
}

function validateOnboardingAccount(rawAccount, label) {
    if (!rawAccount || typeof rawAccount !== 'object') {
        return { error: `${label} details are required` };
    }
    const name = String(rawAccount.name ?? rawAccount.displayName ?? '').trim();
    const email = String(rawAccount.email || '').trim().toLowerCase();
    const password = String(rawAccount.password || '');
    const requestedRole = String(rawAccount.role || '').trim().toUpperCase();

    if (requestedRole === 'SUPER_ADMIN') {
        return { error: 'Cannot assign SUPER_ADMIN role during onboarding' };
    }
    if (!name) {
        return { error: `${label} name is required` };
    }
    if (!EMAIL_FORMAT_REGEX.test(email)) {
        return { error: `A valid ${label} email address is required` };
    }
    if (password.length < 8) {
        return { error: `${label} password must be at least 8 characters` };
    }

    return { name, email, password };
}

function slugifyOrganizationName(rawValue) {
    const cleaned = String(rawValue || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return cleaned || 'org';
}

router.get('/organizations', requireSuperAdmin, async (req, res) => {
    try {
        const organizations = await prisma.organization.findMany({
            select: {
                id: true,
                name: true,
                slug: true,
                businessType: true,
            },
            orderBy: { createdAt: 'asc' },
        });

        return res.json({
            organizations,
            items: organizations,
            activeOrganizationId: req.organizationId,
        });
    } catch (error) {
        console.error('[LeadFlow Organizations] Error:', error);
        return res.status(500).json({ error: 'Failed to fetch organizations' });
    }
});

router.post('/organizations', requireSuperAdmin, async (req, res) => {
    try {
        const { name, slug, businessType, owner, salesRep } = req.body || {};

        const orgName = String(name || '').trim();
        if (!orgName) {
            return res.status(400).json({ error: 'Business name is required' });
        }

        const normalizedType = String(businessType || 'GENERAL').trim().toUpperCase();
        if (!ALLOWED_BUSINESS_TYPES.includes(normalizedType)) {
            return res.status(400).json({
                error: `Invalid businessType. Allowed values: ${ALLOWED_BUSINESS_TYPES.join(', ')}`,
            });
        }

        const validatedOwner = validateOnboardingAccount(owner, 'Owner');
        if (validatedOwner.error) {
            return res.status(400).json({ error: validatedOwner.error });
        }

        const validatedSales = validateOnboardingAccount(salesRep, 'Sales Rep');
        if (validatedSales.error) {
            return res.status(400).json({ error: validatedSales.error });
        }

        if (validatedOwner.email === validatedSales.email) {
            return res.status(400).json({
                error: 'Owner and Sales Rep must use different email addresses',
            });
        }

        const existingEmails = await prisma.user.findMany({
            where: { email: { in: [validatedOwner.email, validatedSales.email] } },
            select: { email: true },
        });
        if (existingEmails.length > 0) {
            return res.status(409).json({
                error: `Email already in use: ${existingEmails.map((u) => u.email).join(', ')}`,
            });
        }

        const hasCustomSlug = typeof slug === 'string' && slug.trim().length > 0;
        const baseSlug = slugifyOrganizationName(hasCustomSlug ? slug : orgName);
        let finalSlug = baseSlug;

        if (hasCustomSlug) {
            const slugMatch = await prisma.organization.findUnique({
                where: { slug: finalSlug },
                select: { id: true },
            });
            if (slugMatch) {
                return res.status(409).json({ error: 'Organization slug already exists' });
            }
        } else {
            for (let attempt = 0; attempt < 5; attempt++) {
                const slugMatch = await prisma.organization.findUnique({
                    where: { slug: finalSlug },
                    select: { id: true },
                });
                if (!slugMatch) break;
                finalSlug = `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`;
            }
        }

        const verticalDefaults = buildVerticalAgentDefaults(normalizedType, orgName);
        const [ownerPasswordHash, salesPasswordHash] = await Promise.all([
            bcrypt.hash(validatedOwner.password, 10),
            bcrypt.hash(validatedSales.password, 10),
        ]);

        const created = await prisma.$transaction(async (tx) => {
            const organization = await tx.organization.create({
                data: {
                    name: orgName,
                    slug: finalSlug,
                    businessType: normalizedType,
                    systemPrompt: verticalDefaults.systemPrompt,
                    escalationRules: verticalDefaults.escalationRules,
                    enabledTools: verticalDefaults.enabledTools,
                    autonomyMode: 'autopilot',
                    metaVerifyToken: 'leadflow_meta_verify_token',
                    instagramApiHost: 'graph.facebook.com',
                },
                select: {
                    id: true,
                    name: true,
                    slug: true,
                    businessType: true,
                    enabledTools: true,
                },
            });

            const ownerUser = await tx.user.create({
                data: {
                    email: validatedOwner.email,
                    displayName: validatedOwner.name,
                    passwordHash: ownerPasswordHash,
                    role: 'OWNER',
                    active: true,
                    currentOrganizationId: organization.id,
                },
                select: {
                    id: true,
                    email: true,
                    displayName: true,
                    role: true,
                },
            });

            await tx.organizationMember.create({
                data: {
                    organizationId: organization.id,
                    userId: ownerUser.id,
                    role: 'OWNER',
                },
            });

            const salesUser = await tx.user.create({
                data: {
                    email: validatedSales.email,
                    displayName: validatedSales.name,
                    passwordHash: salesPasswordHash,
                    role: 'SALES_REP',
                    active: true,
                    currentOrganizationId: organization.id,
                },
                select: {
                    id: true,
                    email: true,
                    displayName: true,
                    role: true,
                },
            });

            await tx.organizationMember.create({
                data: {
                    organizationId: organization.id,
                    userId: salesUser.id,
                    role: 'SALES_REP',
                },
            });

            return { organization, ownerUser, salesUser };
        });

        return res.status(201).json({
            organization: created.organization,
            accounts: {
                owner: {
                    id: created.ownerUser.id,
                    name: created.ownerUser.displayName,
                    displayName: created.ownerUser.displayName,
                    email: created.ownerUser.email,
                    role: created.ownerUser.role,
                },
                salesRep: {
                    id: created.salesUser.id,
                    name: created.salesUser.displayName,
                    displayName: created.salesUser.displayName,
                    email: created.salesUser.email,
                    role: created.salesUser.role,
                },
            },
        });
    } catch (error) {
        if (error?.code === 'P2002') {
            return res.status(409).json({
                error: 'Duplicate organization slug or user email',
            });
        }
        console.error('[LeadFlow Organization Create] Error:', error);
        return res.status(500).json({ error: 'Failed to onboard organization' });
    }
});

// ============================================================================
// SETTINGS — Organization, AI Agent & Omnichannel settings (OWNER+ only)
// ============================================================================
router.get('/settings', requireOwnerOrAbove, async (req, res) => {
    try {
        const org = await prisma.organization.findUnique({
            where: { id: req.organizationId },
            include: { subscription: true }
        });

        if (!org) return res.status(404).json({ error: 'Organization not found' });

        res.json(formatOrganizationSettingsResponse(org));
    } catch (error) {
        console.error('[LeadFlow Settings] Error:', error);
        res.status(500).json({ error: 'Failed to fetch settings' });
    }
});

router.put('/settings', requireOwnerOrAbove, async (req, res) => {
    try {
        const {
            settings,
            businessType,
            systemPrompt,
            escalationRules,
            enabledTools,
            autonomyMode,
        } = req.body || {};

        const updateData = {};

        if (settings !== undefined) {
            updateData.settings = settings && typeof settings === 'object' ? settings : {};
        }
        if (businessType !== undefined) {
            const cleanType = String(businessType || '').trim().toUpperCase();
            if (!cleanType) {
                return res.status(400).json({ error: 'businessType cannot be empty' });
            }
            updateData.businessType = cleanType;
        }
        if (systemPrompt !== undefined) {
            updateData.systemPrompt = systemPrompt === null ? null : String(systemPrompt).trim();
        }
        if (escalationRules !== undefined) {
            updateData.escalationRules =
                escalationRules === null ? null : String(escalationRules).trim();
        }
        if (autonomyMode !== undefined) {
            const cleanMode = String(autonomyMode || '').trim().toLowerCase();
            if (!['autopilot', 'approval'].includes(cleanMode)) {
                return res
                    .status(400)
                    .json({ error: 'autonomyMode must be either "autopilot" or "approval"' });
            }
            updateData.autonomyMode = cleanMode;
        }
        if (enabledTools !== undefined) {
            if (!Array.isArray(enabledTools)) {
                return res.status(400).json({ error: 'enabledTools must be an array' });
            }
            const cleanedTools = [
                ...new Set(enabledTools.map((t) => String(t || '').trim().toLowerCase()).filter(Boolean)),
            ];
            const invalidTools = cleanedTools.filter(
                (t) => !ALLOWED_ORGANIZATION_TOOLS.includes(t)
            );
            if (invalidTools.length > 0) {
                return res.status(400).json({
                    error: `Unsupported tools in enabledTools: ${invalidTools.join(', ')}`,
                    allowedTools: ALLOWED_ORGANIZATION_TOOLS,
                });
            }
            updateData.enabledTools = cleanedTools;
        }

        const org = await prisma.organization.update({
            where: { id: req.organizationId },
            data: updateData,
            include: { subscription: true },
        });

        res.json({
            message: 'Settings updated',
            ...formatOrganizationSettingsResponse(org),
        });
    } catch (error) {
        console.error('[LeadFlow Settings Update] Error:', error);
        res.status(500).json({ error: 'Failed to update settings' });
    }
});

const ALLOWED_VERIFY_CHANNELS = ['telegram', 'messenger', 'whatsapp', 'instagram'];

function asPlainObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? { ...value } : {};
}

function buildChannelVerificationEntry(result, prevEntry = null) {
    const verifiedAt = new Date().toISOString();
    if (result?.ok) {
        return {
            verified: true,
            accountLabel: result.accountLabel || null,
            webhookRegistered: result.webhookRegistered ?? null,
            warning: result.warning || null,
            lastError: null,
            verifiedAt,
        };
    }
    return {
        verified: false,
        accountLabel: prevEntry?.accountLabel || null,
        webhookRegistered: false,
        warning: null,
        lastError: result?.error || 'Verification failed',
        verifiedAt,
    };
}

function resolveMergedChannelCredentials(existingOrg, updateData = {}) {
    const has = (key) => Object.prototype.hasOwnProperty.call(updateData, key);
    const instagramApiHost = has('instagramApiHost')
        ? updateData.instagramApiHost
        : existingOrg.instagramApiHost || 'graph.facebook.com';

    const facebookPageAccessToken = has('facebookPageAccessToken')
        ? updateData.facebookPageAccessToken
        : existingOrg.facebookPageAccessToken || existingOrg.messengerPageToken || null;

    const instagramAccessToken = has('instagramAccessToken')
        ? updateData.instagramAccessToken
        : existingOrg.instagramAccessToken ||
          (instagramApiHost === 'graph.facebook.com' ? facebookPageAccessToken : null);

    return {
        telegramBotToken: has('telegramBotToken')
            ? updateData.telegramBotToken
            : existingOrg.telegramBotToken || null,
        facebookPageId: has('facebookPageId')
            ? updateData.facebookPageId
            : existingOrg.facebookPageId || existingOrg.messengerPageId || null,
        facebookPageAccessToken,
        whatsappPhoneNumberId: has('whatsappPhoneNumberId')
            ? updateData.whatsappPhoneNumberId
            : existingOrg.whatsappPhoneNumberId || null,
        whatsappBusinessAccountId: has('whatsappBusinessAccountId')
            ? updateData.whatsappBusinessAccountId
            : existingOrg.whatsappBusinessAccountId || null,
        whatsappAccessToken: has('whatsappAccessToken')
            ? updateData.whatsappAccessToken
            : existingOrg.whatsappAccessToken || null,
        instagramAccountId: has('instagramAccountId')
            ? updateData.instagramAccountId
            : existingOrg.instagramAccountId || null,
        instagramApiHost,
        instagramAccessToken,
    };
}

async function runChannelVerification(channel, creds, organizationId) {
    switch (channel) {
        case 'telegram':
            return verifyAndRegisterTelegram({
                token: creds.telegramBotToken,
                organizationId,
                webhookBaseUrl: process.env.N8N_WEBHOOK_BASE_URL || '',
            });
        case 'messenger':
            return verifyAndRegisterMessenger({
                pageId: creds.facebookPageId,
                token: creds.facebookPageAccessToken,
            });
        case 'whatsapp':
            return verifyAndRegisterWhatsApp({
                phoneNumberId: creds.whatsappPhoneNumberId,
                wabaId: creds.whatsappBusinessAccountId,
                token: creds.whatsappAccessToken,
            });
        case 'instagram':
            return verifyInstagram({
                accountId: creds.instagramAccountId,
                token: creds.instagramAccessToken,
                apiHost: creds.instagramApiHost || 'graph.facebook.com',
            });
        default:
            return { ok: false, error: 'Unsupported channel' };
    }
}

router.put('/settings/channels', requireOwnerOrAbove, async (req, res) => {
    try {
        const body = req.body || {};
        const hasBody = (key) => Object.prototype.hasOwnProperty.call(body, key);
        const existingOrg = await prisma.organization.findUnique({
            where: { id: req.organizationId },
            include: { subscription: true },
        });
        if (!existingOrg) {
            return res.status(404).json({ error: 'Organization not found' });
        }

        const updateData = {};

        for (const field of CHANNEL_NON_SECRET_FIELDS) {
            if (hasBody(field)) {
                const rawVal = body[field];
                const trimmed = rawVal === null || rawVal === undefined ? '' : String(rawVal).trim();
                if (field === 'instagramApiHost') {
                    const resolvedHost = (trimmed || 'graph.facebook.com').toLowerCase();
                    if (!ALLOWED_INSTAGRAM_API_HOSTS.includes(resolvedHost)) {
                        return res.status(400).json({
                            error: 'Channel verification failed',
                            details: { instagram: 'Unsupported Instagram API host' },
                            message: 'Unsupported Instagram API host',
                        });
                    }
                    updateData[field] = resolvedHost;
                } else if (field === 'metaVerifyToken') {
                    if (trimmed) updateData[field] = trimmed;
                } else {
                    updateData[field] = trimmed || null;
                }
            }
        }

        for (const secretField of CHANNEL_SECRET_FIELDS) {
            if (hasBody(secretField)) {
                const rawSecret = body[secretField];
                if (typeof rawSecret === 'string' && rawSecret.trim().length > 0) {
                    updateData[secretField] = rawSecret.trim();
                }
            }
        }

        const creds = resolveMergedChannelCredentials(existingOrg, updateData);
        const existingSettings = asPlainObject(existingOrg.settings);
        const nextVerificationMap = asPlainObject(existingSettings.channelVerification);
        const channelsToVerify = [];

        if (updateData.telegramBotToken) {
            channelsToVerify.push('telegram');
        }

        const messengerTouched =
            hasBody('facebookPageId') || Boolean(updateData.facebookPageAccessToken);
        if (messengerTouched) {
            if (creds.facebookPageId || updateData.facebookPageAccessToken) {
                channelsToVerify.push('messenger');
            } else if (hasBody('facebookPageId') && !updateData.facebookPageId) {
                delete nextVerificationMap.messenger;
            }
        }

        const whatsappTouched =
            hasBody('whatsappPhoneNumberId') ||
            hasBody('whatsappBusinessAccountId') ||
            hasBody('whatsappFollowupTemplate') ||
            Boolean(updateData.whatsappAccessToken);
        if (whatsappTouched) {
            if (creds.whatsappPhoneNumberId || updateData.whatsappAccessToken) {
                channelsToVerify.push('whatsapp');
            } else if (hasBody('whatsappPhoneNumberId') && !updateData.whatsappPhoneNumberId) {
                delete nextVerificationMap.whatsapp;
            }
        }

        const instagramTouched =
            hasBody('instagramAccountId') ||
            hasBody('instagramApiHost') ||
            Boolean(updateData.instagramAccessToken);
        if (instagramTouched) {
            if (creds.instagramAccountId || updateData.instagramAccessToken) {
                channelsToVerify.push('instagram');
            } else if (hasBody('instagramAccountId') && !updateData.instagramAccountId) {
                delete nextVerificationMap.instagram;
            }
        }

        const verificationResults = {};
        const failedDetails = {};

        await Promise.all(
            channelsToVerify.map(async (channel) => {
                const result = await runChannelVerification(channel, creds, req.organizationId);
                verificationResults[channel] = result;
                if (!result.ok) {
                    failedDetails[channel] = result.error || 'Channel verification failed';
                }
            })
        );

        if (Object.keys(failedDetails).length > 0) {
            return res.status(400).json({
                error: 'Channel verification failed',
                details: failedDetails,
                message: Object.values(failedDetails)[0],
            });
        }

        if (channelsToVerify.length > 0) {
            for (const channel of channelsToVerify) {
                nextVerificationMap[channel] = buildChannelVerificationEntry(
                    verificationResults[channel],
                    nextVerificationMap[channel]
                );
            }
            updateData.settings = {
                ...existingSettings,
                channelVerification: nextVerificationMap,
            };
        } else if (
            Object.keys(nextVerificationMap).length !==
            Object.keys(asPlainObject(existingSettings.channelVerification)).length
        ) {
            updateData.settings = {
                ...existingSettings,
                channelVerification: nextVerificationMap,
            };
        }

        const org = await prisma.organization.update({
            where: { id: req.organizationId },
            data: updateData,
            include: { subscription: true },
        });

        return res.json({
            message:
                channelsToVerify.length > 0
                    ? 'Channel credentials verified and updated'
                    : 'Channel credentials updated',
            ...formatOrganizationSettingsResponse(org),
            verification: verificationResults,
        });
    } catch (error) {
        if (error?.code === 'P2002') {
            return res.status(409).json({
                error: 'That channel asset ID is already linked to another organization',
            });
        }
        console.error('[LeadFlow Channel Settings Update] Error:', error);
        return res.status(500).json({ error: 'Failed to update channel settings' });
    }
});

router.post('/settings/channels/verify', requireOwnerOrAbove, async (req, res) => {
    try {
        const channel = String(req.body?.channel || '').trim().toLowerCase();
        if (!ALLOWED_VERIFY_CHANNELS.includes(channel)) {
            return res.status(400).json({
                ok: false,
                error: `Unsupported channel. Allowed: ${ALLOWED_VERIFY_CHANNELS.join(', ')}`,
            });
        }

        const org = await prisma.organization.findUnique({
            where: { id: req.organizationId },
            include: { subscription: true },
        });
        if (!org) {
            return res.status(404).json({ ok: false, error: 'Organization not found' });
        }

        const creds = resolveMergedChannelCredentials(org, {});
        const missingCredentialErrors = {
            telegram: !creds.telegramBotToken ? 'No Telegram bot token is saved for this workspace' : null,
            messenger:
                !creds.facebookPageId || !creds.facebookPageAccessToken
                    ? 'Both Facebook Page ID and Page Access Token must be saved before verifying'
                    : null,
            whatsapp:
                !creds.whatsappPhoneNumberId || !creds.whatsappAccessToken
                    ? 'Both WhatsApp Phone Number ID and Access Token must be saved before verifying'
                    : null,
            instagram:
                !creds.instagramAccountId || !creds.instagramAccessToken
                    ? 'Both Instagram Account ID and Access Token must be saved before verifying'
                    : null,
        };

        if (missingCredentialErrors[channel]) {
            return res.status(400).json({
                ok: false,
                channel,
                error: missingCredentialErrors[channel],
            });
        }

        const result = await runChannelVerification(channel, creds, req.organizationId);
        const existingSettings = asPlainObject(org.settings);
        const existingVerification = asPlainObject(existingSettings.channelVerification);
        existingVerification[channel] = buildChannelVerificationEntry(
            result,
            existingVerification[channel]
        );

        const updatedOrg = await prisma.organization.update({
            where: { id: req.organizationId },
            data: {
                settings: {
                    ...existingSettings,
                    channelVerification: existingVerification,
                },
            },
            include: { subscription: true },
        });

        return res.json({
            ok: Boolean(result.ok),
            channel,
            accountLabel: result.accountLabel || null,
            webhookRegistered: result.webhookRegistered ?? null,
            warning: result.warning || null,
            error: result.ok ? null : result.error || 'Verification failed',
            settings: formatOrganizationSettingsResponse(updatedOrg),
        });
    } catch (error) {
        console.error('[LeadFlow Channel Verify] Error:', error);
        return res.status(500).json({
            ok: false,
            error: 'Failed to verify channel credentials',
        });
    }
});

// ============================================================================
// AI ANALYTICS — Natural language analytics & strategy via n8n WF5 (OWNER+ only)
// ============================================================================
router.post('/analytics/ask', requireOwnerOrAbove, async (req, res) => {
    try {
        const query = String(req.body.query ?? req.body.question ?? '').trim();
        if (!query) {
            return res.status(400).json({ error: 'Question is required' });
        }

        const sessionId = String(
            req.body.session_id || req.body.sessionId || `analytics-${req.user?.id || 'owner'}`
        );
        const focusConversationId =
            req.body.focus_conversation_id || req.body.focusConversationId || undefined;

        const result = await n8nService.askOwnerAssistant({
            organizationId: req.organizationId,
            sessionId,
            query,
            focusConversationId
        });

        res.json({
            ...result,
            text: result.reply,
            source: 'n8n-wf5'
        });
    } catch (error) {
        console.error('[LeadFlow Analytics] Error:', error);
        res.status(error.statusCode || 502).json({
            success: false,
            error: error.message || 'Failed to query analytics assistant',
            details: error.details || null
        });
    }
});

// ============================================================================
// CONVERSATIONS — Send Outbound Message via n8n WF3 (no duplicate DB insert)
// ============================================================================
router.post('/conversations/:id/send-message', async (req, res) => {
    try {
        const conversationId = req.params.id;
        const content = String(req.body.content ?? req.body.message ?? '').trim();

        if (!content) {
            return res.status(400).json({ error: 'Message content is required' });
        }

        const conversation = await prisma.conversation.findFirst({
            where: { id: conversationId, organizationId: req.organizationId },
            select: { id: true }
        });

        if (!conversation) return res.status(404).json({ error: 'Conversation not found' });

        // WF3 inserts the HUMAN/SENT message, updates conversation timestamps/aiPaused, and delivers via Telegram/Messenger
        const result = await n8nService.dispatchOutbound({
            action: 'manual_reply',
            organizationId: req.organizationId,
            conversationId,
            content,
            pauseAi: req.body.pause_ai !== undefined ? Boolean(req.body.pause_ai) : true
        });

        res.json(result);
    } catch (error) {
        console.error('[LeadFlow Send Message] Error:', error);
        res.status(error.statusCode || 502).json({
            success: false,
            error: error.message || 'Failed to dispatch outbound message',
            details: error.details || null
        });
    }
});

// Generate a reply suggestion for a focused conversation via n8n WF5
router.post('/conversations/:id/generate-reply', async (req, res) => {
    try {
        const conversationId = req.params.id;
        const conversation = await prisma.conversation.findFirst({
            where: { id: conversationId, organizationId: req.organizationId },
            select: { id: true }
        });

        if (!conversation) return res.status(404).json({ error: 'Conversation not found' });

        const extraContext = String(req.body.context || '').trim();
        const query = extraContext
            ? `Draft a concise, ready-to-send customer reply for this focused conversation. Extra context: ${extraContext}`
            : 'Draft a concise, ready-to-send customer reply for this focused conversation.';

        const result = await n8nService.askOwnerAssistant({
            organizationId: req.organizationId,
            sessionId: `reply-${conversationId}`,
            query,
            focusConversationId: conversationId
        });

        res.json({
            ...result,
            text: result.reply,
            source: 'n8n-wf5'
        });
    } catch (error) {
        console.error('[LeadFlow Generate Reply] Error:', error);
        res.status(error.statusCode || 502).json({
            success: false,
            error: error.message || 'Failed to generate reply suggestion',
            details: error.details || null
        });
    }
});

// ============================================================================
// SALES CO-PILOTS — Deal coaching & strategy via n8n WF5
// ============================================================================
router.post('/copilot/ask', async (req, res) => {
    try {
        const query = String(req.body.query ?? req.body.question ?? '').trim();
        if (!query) {
            return res.status(400).json({ error: 'Question is required' });
        }

        const sessionId = String(
            req.body.session_id || req.body.sessionId || `copilot-${req.user?.id || 'owner'}`
        );
        const focusConversationId =
            req.body.focus_conversation_id ||
            req.body.focusConversationId ||
            req.body.context?.conversationId ||
            undefined;

        const result = await n8nService.askOwnerAssistant({
            organizationId: req.organizationId,
            sessionId,
            query,
            focusConversationId
        });

        res.json({
            ...result,
            text: result.reply,
            source: 'n8n-wf5'
        });
    } catch (error) {
        console.error('[LeadFlow Copilot] Error:', error);
        res.status(error.statusCode || 502).json({
            success: false,
            error: error.message || 'Failed to query sales co-pilot',
            details: error.details || null
        });
    }
});

module.exports = router;