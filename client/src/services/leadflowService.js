import api from './api';
import { supabase } from '../supabaseClient';
import { getActiveOrganizationId } from '../utils/organization';

const leadflowService = {
    // Dashboard (Read-only with org-scoped & timeframe-scoped Supabase fallback)
    getDashboard: async (params = {}) => {
        try {
            return await api.get('/leadflow/dashboard', { params }).then(r => r.data);
        } catch (e) {
            const orgId = getActiveOrganizationId();
            const rawRange = String(params?.timeRange || 'All Time').trim().toUpperCase();
            const sinceIso =
                rawRange === '24H'
                    ? new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
                    : rawRange === '7D'
                        ? new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
                        : rawRange === '30D'
                            ? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
                            : null;

            let convQuery = supabase
                .from('conversations')
                .select('id, customerId, status, lastMessageAt')
                .eq('organizationId', orgId);
            let leadsQuery = supabase
                .from('leads')
                .select('id, status')
                .eq('organizationId', orgId);
            let oppQuery = supabase
                .from('revenue_opportunities')
                .select('potentialRevenue, status')
                .eq('organizationId', orgId);
            let ordQuery = supabase
                .from('orders')
                .select('totalAmount, status')
                .eq('organizationId', orgId)
                .not('status', 'in', '("CANCELLED","REFUNDED")');
            let appQuery = supabase
                .from('approvals')
                .select('id, aiActionId, status')
                .eq('organizationId', orgId);
            let actQuery = supabase
                .from('ai_actions')
                .select('id, actionType, riskLevel, status, title, summary, createdAt')
                .eq('organizationId', orgId)
                .order('createdAt', { ascending: false });

            if (sinceIso) {
                convQuery = convQuery.gte('lastMessageAt', sinceIso);
                leadsQuery = leadsQuery.gte('createdAt', sinceIso);
                oppQuery = oppQuery.gte('createdAt', sinceIso);
                ordQuery = ordQuery.gte('orderDate', sinceIso);
                appQuery = appQuery.gte('createdAt', sinceIso);
                actQuery = actQuery.gte('createdAt', sinceIso);
            }

            const [convRes, allOrgConvsRes, leadsRes, oppRes, ordRes, appRes, actRes] = await Promise.all([
                convQuery,
                supabase.from('conversations').select('id, customerId').eq('organizationId', orgId),
                leadsQuery,
                oppQuery,
                ordQuery,
                appQuery,
                actQuery,
            ]);

            const allOrgConvs = allOrgConvsRes.data || [];
            const allConvIds = allOrgConvs.map(c => c.id);
            const customerIds = [...new Set(allOrgConvs.map(c => c.customerId).filter(Boolean))];

            let recentMsgsQuery = allConvIds.length > 0
                ? supabase
                    .from('messages')
                    .select('id, conversationId, sender, content, status, createdAt')
                    .in('conversationId', allConvIds)
                    .order('createdAt', { ascending: false })
                    .limit(10)
                : null;

            let pendingDraftsQuery = allConvIds.length > 0
                ? supabase
                    .from('messages')
                    .select('id', { count: 'exact', head: true })
                    .in('conversationId', allConvIds)
                    .eq('status', 'PENDING_APPROVAL')
                : null;

            if (sinceIso) {
                if (recentMsgsQuery) recentMsgsQuery = recentMsgsQuery.gte('createdAt', sinceIso);
                if (pendingDraftsQuery) pendingDraftsQuery = pendingDraftsQuery.gte('createdAt', sinceIso);
            }

            const [msgsRes, draftsRes, custRes] = await Promise.all([
                recentMsgsQuery || { data: [] },
                pendingDraftsQuery || { count: 0 },
                customerIds.length > 0
                    ? supabase.from('customers').select('id, name, avatarUrl').in('id', customerIds)
                    : { data: [] },
            ]);

            const customerMap = (custRes.data || []).reduce((acc, c) => ({ ...acc, [c.id]: c }), {});
            const convMap = allOrgConvs.reduce((acc, c) => ({ ...acc, [c.id]: c }), {});

            const opportunities = oppRes.data || [];
            const pipelineRevenue = opportunities.reduce((s, o) => s + (Number(o.potentialRevenue) || 0), 0);
            const wonCount = opportunities.filter(o => ['WON', 'CLOSED_WON'].includes(String(o.status || '').toUpperCase())).length;

            const leads = leadsRes.data || [];
            const convertedLeads = leads.filter(l => String(l.status || '').toUpperCase() === 'CONVERTED').length;
            const winRate = opportunities.length > 0
                ? Math.round((wonCount / opportunities.length) * 100)
                : leads.length > 0
                    ? Math.round((convertedLeads / leads.length) * 100)
                    : 0;

            const orders = ordRes.data || [];
            const ordersCount = orders.length;
            const totalSales = orders.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);
            const averageOrderValue = ordersCount > 0 ? Math.round(totalSales / ordersCount) : 0;

            const approvalRows = appRes.data || [];
            const linkedActionIds = new Set(approvalRows.map(a => a.aiActionId).filter(Boolean));
            const pendingApprovalsRows = approvalRows.filter(a => a.status === 'PENDING').length;

            const aiActions = actRes.data || [];
            const unlinkedPendingActions = aiActions.filter(
                act => act.status === 'PENDING' && !linkedActionIds.has(act.id)
            ).length;
            const pendingDraftMessages = draftsRes.count ?? 0;
            const pendingApprovals = pendingApprovalsRows + unlinkedPendingActions + pendingDraftMessages;

            const recentActivity = (msgsRes.data || []).map(msg => {
                const conv = convMap[msg.conversationId];
                const cust = conv ? customerMap[conv.customerId] : null;
                return {
                    id: msg.id,
                    customerName: cust?.name || 'Unknown',
                    avatarUrl: cust?.avatarUrl || null,
                    message: (msg.content || '').substring(0, 240),
                    time: msg.createdAt,
                    senderType: msg.sender,
                    type: msg.sender,
                    conversationId: msg.conversationId,
                };
            });

            return {
                metrics: {
                    totalConversations: (convRes.data || []).length,
                    ordersCount,
                    totalSales,
                    totalRevenue: totalSales,
                    averageOrderValue,
                    pipelineRevenue,
                    potentialRevenue: pipelineRevenue,
                    winRate,
                    pendingApprovals,
                },
                alerts: aiActions.slice(0, 5),
                recentActivity,
            };
        }
    },

    // Customers (Read-only)
    getCustomers: async (params) => {
        try {
            return await api.get('/leadflow/customers', { params }).then(r => r.data);
        } catch (e) {
            const orgId = getActiveOrganizationId();
            const { data } = await supabase
                .from('customers')
                .select('*')
                .eq('organizationId', orgId)
                .order('name');
            return { items: data || [] };
        }
    },

    getCustomer: async (id) => {
        try {
            return await api.get(`/leadflow/customers/${id}`).then(r => r.data);
        } catch (e) {
            const orgId = getActiveOrganizationId();
            const { data } = await supabase
                .from('customers')
                .select('*')
                .eq('organizationId', orgId)
                .eq('id', id)
                .single();
            return data;
        }
    },

    // Conversations (Reads allow Supabase fallback; writes go strictly through Express)
    getConversations: async (params) => {
        try {
            return await api.get('/leadflow/conversations', { params }).then(r => r.data);
        } catch (e) {
            const orgId = getActiveOrganizationId();
            let query = supabase
                .from('conversations')
                .select('*')
                .eq('organizationId', orgId)
                .order('lastMessageAt', { ascending: false });
            if (params?.status && params.status !== 'ALL') {
                query = query.eq('status', params.status);
            }
            const { data: convData } = await query;
            return { items: convData || [] };
        }
    },

    getConversation: async (id) => {
        try {
            return await api.get(`/leadflow/conversations/${id}`).then(r => r.data);
        } catch (e) {
            const { data: messages } = await supabase
                .from('messages')
                .select('*')
                .eq('conversationId', id)
                .order('createdAt', { ascending: true });
            return { messages: messages || [] };
        }
    },

    assignConversation: (id, userId) =>
        api.put(`/leadflow/conversations/${id}/assign`, { userId }).then(r => r.data),

    updateConversationStatus: (id, status) =>
        api.put(`/leadflow/conversations/${id}/status`, { status }).then(r => r.data),

    toggleAiPause: (conversationId, aiPaused) =>
        api
            .patch(`/leadflow/conversations/${conversationId}/ai-pause`, { aiPaused: Boolean(aiPaused) })
            .then(r => r.data),

    sendMessage: (conversationId, content, options = {}) =>
        api
            .post(`/leadflow/conversations/${conversationId}/send-message`, {
                content,
                pause_ai: options.pauseAi ?? options.pause_ai ?? true,
            })
            .then(r => r.data),

    approveDraftMessage: (messageId, options = {}) =>
        api
            .post(`/leadflow/messages/${messageId}/approve`, {
                ...(options.content !== undefined ? { content: options.content } : {}),
                is_followup: Boolean(options.is_followup ?? options.isFollowup),
            })
            .then(r => r.data),

    generateReply: (conversationId, context) =>
        api
            .post(
                `/leadflow/conversations/${conversationId}/generate-reply`,
                typeof context === 'object' && context !== null ? context : { context }
            )
            .then(r => r.data),

    // Leads / Opportunities (Read-only)
    getLeads: async (params) => {
        try {
            return await api.get('/leadflow/leads', { params }).then(r => r.data);
        } catch (e) {
            const orgId = getActiveOrganizationId();
            const { data } = await supabase
                .from('leads')
                .select('*')
                .eq('organizationId', orgId)
                .order('createdAt', { ascending: false });
            return { items: data || [] };
        }
    },

    getOpportunities: async (params) => {
        try {
            return await api.get('/leadflow/opportunities', { params }).then(r => r.data);
        } catch (e) {
            const orgId = getActiveOrganizationId();
            let query = supabase
                .from('revenue_opportunities')
                .select('*')
                .eq('organizationId', orgId)
                .order('createdAt', { ascending: false });
            if (params?.status && params.status !== 'ALL') {
                query = query.eq('status', params.status);
            }
            const { data: opps } = await query;
            const totalRev = (opps || []).reduce((s, o) => s + (Number(o.potentialRevenue) || 0), 0);
            const openCount = (opps || []).filter(o => ['OPEN', 'IN_PROGRESS'].includes((o.status || '').toUpperCase())).length;
            return {
                items: opps || [],
                summary: { totalPotentialRevenue: totalRev, openCount },
            };
        }
    },

    // Products (Read-only)
    getProducts: async (params) => {
        try {
            return await api.get('/leadflow/products', { params }).then(r => r.data);
        } catch (e) {
            const orgId = getActiveOrganizationId();
            const { data } = await supabase
                .from('products')
                .select('*')
                .eq('organizationId', orgId)
                .order('name');
            return { items: data || [] };
        }
    },

    // Orders (Read-only)
    getOrders: async (params) => {
        try {
            return await api.get('/leadflow/orders', { params }).then(r => r.data);
        } catch (e) {
            const orgId = getActiveOrganizationId();
            const { data } = await supabase
                .from('orders')
                .select('*')
                .eq('organizationId', orgId)
                .order('orderDate', { ascending: false });
            return { items: data || [] };
        }
    },

    // Knowledge Base (Reads allow Supabase fallback; writes go strictly through Express -> WF4)
    getKnowledge: async (params) => {
        try {
            return await api.get('/leadflow/knowledge', { params }).then(r => r.data);
        } catch (e) {
            const orgId = getActiveOrganizationId();
            let query = supabase
                .from('knowledge_items')
                .select('*')
                .eq('organizationId', orgId)
                .order('createdAt', { ascending: false });
            if (params?.category && params.category !== 'ALL') {
                query = query.eq('category', params.category);
            }
            const { data } = await query;
            return data || [];
        }
    },

    createKnowledge: (data) =>
        api.post('/leadflow/knowledge', data).then(r => r.data),

    uploadKnowledgeFile: (formData) =>
        api.post('/leadflow/knowledge/upload', formData).then(r => r.data),

    updateKnowledge: (id, data) =>
        api.put(`/leadflow/knowledge/${id}`, data).then(r => r.data),

    deleteKnowledge: (id) =>
        api.delete(`/leadflow/knowledge/${id}`).then(r => r.data),

    // AI Actions (Read-only)
    getAIActions: async (params) => {
        try {
            return await api.get('/leadflow/ai-actions', { params }).then(r => r.data);
        } catch (e) {
            const orgId = getActiveOrganizationId();
            const { data } = await supabase
                .from('ai_actions')
                .select('*')
                .eq('organizationId', orgId)
                .order('createdAt', { ascending: false });
            return { items: data || [] };
        }
    },

    // Approvals (Reads allow Supabase fallback; writes go strictly through Express -> WF3)
    getApprovals: async (params) => {
        try {
            return await api.get('/leadflow/approvals', { params }).then(r => r.data);
        } catch (e) {
            const orgId = getActiveOrganizationId();
            let query = supabase
                .from('approvals')
                .select('*')
                .eq('organizationId', orgId)
                .order('createdAt', { ascending: false });
            if (params?.status && params.status !== 'ALL') {
                query = query.eq('status', params.status);
            }
            const { data } = await query;
            return { items: data || [] };
        }
    },

    processApproval: (id, status, reason, options = {}) =>
        api.put(`/leadflow/approvals/${id}`, { status, reason, ...options }).then(r => r.data),

    // Team (Tenant-scoped via Express RBAC)
    getTeam: () =>
        api.get('/leadflow/team').then(r => r.data),

    createTeamMember: (payload) =>
        api.post('/leadflow/team', payload).then(r => r.data),

    deleteTeamMember: (userId) =>
        api.delete(`/leadflow/team/${encodeURIComponent(userId)}`).then(r => r.data),

    // Organizations (SUPER_ADMIN Workspace Switcher & Onboarding)
    getOrganizations: () =>
        api.get('/leadflow/organizations').then(r => r.data),

    createOrganization: (payload) =>
        api.post('/leadflow/organizations', payload).then(r => r.data),

    // Settings (Reads allow Supabase fallback; writes go strictly through Express)
    getSettings: async () => {
        try {
            return await api.get('/leadflow/settings').then(r => r.data);
        } catch (e) {
            const orgId = getActiveOrganizationId();
            const { data } = await supabase
                .from('organizations')
                .select(
                    'id, name, slug, settings, businessType, systemPrompt, escalationRules, enabledTools, autonomyMode, metaVerifyToken, facebookPageId, whatsappPhoneNumberId, whatsappBusinessAccountId, whatsappFollowupTemplate, instagramAccountId, instagramApiHost'
                )
                .eq('id', orgId)
                .single();
            return data || {};
        }
    },

    updateSettings: (payload) => {
        const hasStructuredFields =
            payload &&
            typeof payload === 'object' &&
            ['settings', 'businessType', 'systemPrompt', 'escalationRules', 'enabledTools', 'autonomyMode'].some(
                (key) => Object.prototype.hasOwnProperty.call(payload, key)
            );
        const body = hasStructuredFields ? payload : { settings: payload || {} };
        return api.put('/leadflow/settings', body).then(r => r.data);
    },

    updateChannelSettings: (payload) =>
        api.put('/leadflow/settings/channels', payload || {}).then(r => r.data),

    verifyChannel: (channel) =>
        api.post('/leadflow/settings/channels/verify', { channel }).then(r => r.data),

    // Owner AI Assistant (Express -> WF5)
    askAnalytics: (question, options = {}) => {
        const sessionId = options?.sessionId || options?.session_id;
        const focusConversationId = options?.focusConversationId || options?.focus_conversation_id;
        return api
            .post('/leadflow/analytics/ask', {
                query: question,
                question,
                ...(sessionId ? { session_id: sessionId } : {}),
                ...(focusConversationId ? { focus_conversation_id: focusConversationId } : {}),
            })
            .then(r => r.data);
    },

    askCopilot: (question, options = {}) => {
        const sessionId = options?.sessionId || options?.session_id;
        const focusConversationId = options?.focusConversationId || options?.focus_conversation_id;
        const context = options?.context || (options?.activeQuickAction || options?.recentMessages ? options : undefined);
        return api
            .post('/leadflow/copilot/ask', {
                query: question,
                question,
                ...(sessionId ? { session_id: sessionId } : {}),
                ...(focusConversationId ? { focus_conversation_id: focusConversationId } : {}),
                ...(context ? { context } : {}),
            })
            .then(r => r.data);
    },
};

export default leadflowService;
