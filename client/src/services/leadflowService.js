import api from './api';
import { supabase } from '../supabaseClient';
import { getActiveOrganizationId } from '../utils/organization';

const leadflowService = {
    // Dashboard (Read-only with org-scoped Supabase fallback)
    getDashboard: async () => {
        try {
            return await api.get('/leadflow/dashboard').then(r => r.data);
        } catch (e) {
            const orgId = getActiveOrganizationId();
            const [convRes, oppRes, appRes] = await Promise.all([
                supabase
                    .from('conversations')
                    .select('*', { count: 'exact', head: true })
                    .eq('organizationId', orgId),
                supabase
                    .from('revenue_opportunities')
                    .select('potentialRevenue, status')
                    .eq('organizationId', orgId),
                supabase
                    .from('approvals')
                    .select('*', { count: 'exact', head: true })
                    .eq('organizationId', orgId)
                    .eq('status', 'PENDING'),
            ]);
            const opportunities = oppRes.data || [];
            const potentialRevenue = opportunities.reduce((s, o) => s + (Number(o.potentialRevenue) || 0), 0);
            const wonCount = opportunities.filter(o => ['WON', 'CLOSED_WON'].includes((o.status || '').toUpperCase())).length;
            const winRate = opportunities.length ? Math.round((wonCount / opportunities.length) * 100) : 0;

            return {
                metrics: {
                    totalConversations: convRes.count ?? 0,
                    potentialRevenue,
                    winRate,
                    pendingApprovals: appRes.count ?? 0,
                },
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

    // Team (Read-only)
    getTeam: async () => {
        try {
            return await api.get('/leadflow/team').then(r => r.data);
        } catch (e) {
            const { data } = await supabase.from('users').select('id, displayName, email, role');
            return data || [];
        }
    },

    // Settings (Reads allow Supabase fallback; writes go strictly through Express)
    getSettings: async () => {
        try {
            return await api.get('/leadflow/settings').then(r => r.data);
        } catch (e) {
            const orgId = getActiveOrganizationId();
            const { data } = await supabase
                .from('organizations')
                .select('settings')
                .eq('id', orgId)
                .single();
            return data?.settings || {};
        }
    },

    updateSettings: (settings) =>
        api.put('/leadflow/settings', { settings }).then(r => r.data),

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
