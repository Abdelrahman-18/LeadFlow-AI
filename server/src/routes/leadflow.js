/**
 * LeadFlow AI — API Routes
 *
 * Core business logic for the Revenue Operations platform.
 */

const express = require('express');
const router = express.Router();

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const n8nService = require('../../services/n8nService');
const { authMiddleware, requireRoles } = require('../middleware/authMiddleware');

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
// TEAM — List users in organization
// ============================================================================
router.get('/team', async (req, res) => {
    try {
        const members = await prisma.organizationMember.findMany({
            where: { organizationId: req.organizationId },
            include: {
                user: {
                    select: { id: true, displayName: true, email: true, role: true, active: true }
                }
            },
            orderBy: { createdAt: 'asc' }
        });

        res.json(members.map(m => ({
            id: m.user.id,
            displayName: m.user.displayName,
            email: m.user.email,
            role: m.user.role,
            orgRole: m.role,
            active: m.user.active
        })));
    } catch (error) {
        console.error('[LeadFlow Team] Error:', error);
        res.status(500).json({ error: 'Failed to fetch team' });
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
        webhookUrls: {
            telegram: `${webhookBase}/inbound-telegram`,
            messenger: `${webhookBase}/inbound-messenger`,
            whatsapp: `${webhookBase}/inbound-whatsapp`,
            instagram: `${webhookBase}/inbound-instagram`,
        },
    };
}

// ============================================================================
// ORGANIZATIONS — SUPER_ADMIN workspace switcher list only
// ============================================================================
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

router.put('/settings/channels', requireOwnerOrAbove, async (req, res) => {
    try {
        const body = req.body || {};
        const updateData = {};

        for (const field of CHANNEL_NON_SECRET_FIELDS) {
            if (Object.prototype.hasOwnProperty.call(body, field)) {
                const rawVal = body[field];
                const trimmed = rawVal === null || rawVal === undefined ? '' : String(rawVal).trim();
                if (field === 'instagramApiHost') {
                    updateData[field] = trimmed || 'graph.facebook.com';
                } else if (field === 'metaVerifyToken') {
                    if (trimmed) updateData[field] = trimmed;
                } else {
                    updateData[field] = trimmed || null;
                }
            }
        }

        for (const secretField of CHANNEL_SECRET_FIELDS) {
            if (Object.prototype.hasOwnProperty.call(body, secretField)) {
                const rawSecret = body[secretField];
                if (typeof rawSecret === 'string' && rawSecret.trim().length > 0) {
                    updateData[secretField] = rawSecret.trim();
                }
            }
        }

        const org = await prisma.organization.update({
            where: { id: req.organizationId },
            data: updateData,
            include: { subscription: true },
        });

        return res.json({
            message: 'Channel credentials updated',
            ...formatOrganizationSettingsResponse(org),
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