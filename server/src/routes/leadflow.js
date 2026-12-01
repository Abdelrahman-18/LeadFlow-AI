/**
 * LeadFlow AI — API Routes
 *
 * Core business logic for the Revenue Operations platform.
 */

const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const n8nService = require('../../services/n8nService');

// ============================================================================
// AUTH MIDDLEWARE
// ============================================================================
const authCheck = (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'No token provided' });
        }
        const token = authHeader.substring(7);
        req.user = jwt.verify(token, process.env.JWT_SECRET);
        req.organizationId =
            req.user.organizationId ||
            process.env.DEFAULT_ORGANIZATION_ID ||
            '28f4d43b-ed80-4f98-bef0-1fe7ca20d10c';
        next();
    } catch (error) {
        return res.status(401).json({ error: 'Invalid token' });
    }
};

router.use(authCheck);

// Helper to wrap org-scoped queries
const orgFilter = () => ({ organizationId: req.organizationId });


// ============================================================================
// DASHBOARD — Main Revenue Operations overview
// ============================================================================
router.get('/dashboard', async (req, res) => {
    try {
        const orgId = req.organizationId;

        const [
            totalConversations,
            activeConversations,
            totalLeads,
            hotLeads,
            totalOpportunities,
            openOpportunities,
            totalRevenue,
            potentialRevenue,
            pendingApprovals,
            totalActions,
            recentActivity,
            inboxCount
        ] = await Promise.all([
            prisma.conversation.count({ where: { organizationId: orgId } }),
            prisma.conversation.count({ where: { organizationId: orgId, status: 'ACTIVE' } }),
            prisma.lead.count({ where: { organizationId: orgId } }),
            prisma.lead.count({ where: { organizationId: orgId, leadScore: { gte: 80 } } }),
            prisma.revenueOpportunity.count({ where: { organizationId: orgId } }),
            prisma.revenueOpportunity.count({ where: { organizationId: orgId, status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
            prisma.order.aggregate({ where: { organizationId: orgId }, _sum: { totalAmount: true } }),
            prisma.revenueOpportunity.aggregate({ where: { organizationId: orgId, status: { in: ['OPEN', 'IN_PROGRESS'] } }, _sum: { potentialRevenue: true } }),
            prisma.approval.count({ where: { organizationId: orgId, status: 'PENDING' } }),
            prisma.aIAction.count({ where: { organizationId: orgId } }),
            prisma.message.findMany({
                where: { conversation: { organizationId: orgId } },
                orderBy: { createdAt: 'desc' },
                take: 10,
                include: {
                    conversation: {
                        include: {
                            customer: { select: { name: true, avatarUrl: true } }
                        }
                    }
                }
            }),
            prisma.conversation.count({ where: { organizationId: orgId, status: 'ACTIVE' } })
        ]);

        res.json({
            metrics: {
                totalConversations,
                activeConversations,
                totalLeads,
                hotLeads,
                totalOpportunities,
                openOpportunities,
                totalRevenue: totalRevenue._sum?.totalAmount || 0,
                potentialRevenue: potentialRevenue._sum?.potentialRevenue || 0,
                pendingApprovals,
                totalActions,
                inboxCount
            },
            recentActivity: recentActivity.map(msg => ({
                id: msg.id,
                customerName: msg.conversation?.customer?.name || 'Unknown',
                avatarUrl: msg.conversation?.customer?.avatarUrl,
                message: msg.content.substring(0, 120),
                time: msg.createdAt,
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
// KNOWLEDGE BASE
// ============================================================================
router.get('/knowledge', async (req, res) => {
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

router.post('/knowledge', async (req, res) => {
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

router.put('/knowledge/:id', async (req, res) => {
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

router.delete('/knowledge/:id', async (req, res) => {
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
        const where = { organizationId: req.organizationId };

        if (status) where.status = status;

        const skip = (parseInt(page) - 1) * parseInt(limit);
        const [items, total] = await Promise.all([
            prisma.approval.findMany({
                where,
                skip,
                take: parseInt(limit),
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
            prisma.approval.count({ where })
        ]);

        res.json({ items, total, page: parseInt(page), totalPages: Math.ceil(total / parseInt(limit)) });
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

        // Get the approval
        const approval = await prisma.approval.findFirst({
            where: { id: req.params.id, organizationId: req.organizationId },
            include: { aiAction: true }
        });

        if (!approval) return res.status(404).json({ error: 'Approval not found' });
        if (approval.status !== 'PENDING') return res.status(400).json({ error: 'Approval already resolved' });

        let dispatchResult = null;
        if (status === 'APPROVED') {
            const conversationId = approval.aiAction?.conversationId;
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

        // Update approval
        await prisma.approval.update({
            where: { id: req.params.id },
            data: {
                status,
                approvedBy: req.user.id,
                reason: reason || null,
                resolvedAt: new Date()
            }
        });

        // Update the associated AI action
        await prisma.aIAction.update({
            where: { id: approval.aiActionId },
            data: {
                status: status === 'APPROVED' ? 'APPROVED' : 'REJECTED',
                requiresApproval: false
            }
        });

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

// ============================================================================
// SETTINGS — Organization settings
// ============================================================================
router.get('/settings', async (req, res) => {
    try {
        const org = await prisma.organization.findUnique({
            where: { id: req.organizationId },
            include: { subscription: true }
        });

        if (!org) return res.status(404).json({ error: 'Organization not found' });

        res.json({
            name: org.name,
            slug: org.slug,
            logo: org.logo,
            settings: org.settings,
            subscription: org.subscription ? {
                plan: org.subscription.plan,
                status: org.subscription.status
            } : null
        });
    } catch (error) {
        console.error('[LeadFlow Settings] Error:', error);
        res.status(500).json({ error: 'Failed to fetch settings' });
    }
});

router.put('/settings', async (req, res) => {
    try {
        const { settings } = req.body;
        const org = await prisma.organization.update({
            where: { id: req.organizationId },
            data: { settings: settings || {} }
        });

        res.json({ message: 'Settings updated', settings: org.settings });
    } catch (error) {
        console.error('[LeadFlow Settings Update] Error:', error);
        res.status(500).json({ error: 'Failed to update settings' });
    }
});

// ============================================================================
// AI ANALYTICS — Natural language analytics & strategy via n8n WF5
// ============================================================================
router.post('/analytics/ask', async (req, res) => {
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