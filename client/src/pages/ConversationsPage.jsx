import { useState, useEffect, useRef, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { supabase } from '../supabaseClient';
import { useAuth } from '../context/AuthContext';
import leadflowService from '../services/leadflowService';
import { getActiveOrganizationId } from '../utils/organization';
import { stripMarkdown } from '../utils/stripMarkdown';
import {
    MessageSquare, Search, User, Loader2, Send, Inbox,
    Sparkles, ChevronLeft, ChevronRight, PanelLeftOpen,
    Bot, UserCheck, PauseCircle, PlayCircle, CheckCircle, Edit3, AlertCircle, X
} from 'lucide-react';

const STATUS_COLORS = {
    ACTIVE: { bg: 'rgba(128, 91, 231, 0.12)', text: '#9B7DF0', label: 'Active' },
    PENDING: { bg: 'rgba(251, 191, 36, 0.12)', text: '#FBBF24', label: 'Pending' },
    RESOLVED: { bg: 'rgba(52, 211, 153, 0.12)', text: '#34D399', label: 'Resolved' },
    ARCHIVED: { bg: 'rgba(107, 114, 128, 0.12)', text: '#9CA3AF', label: 'Archived' },
};

const STATUS_OPTIONS = ['ALL', 'ACTIVE', 'PENDING', 'RESOLVED', 'ARCHIVED'];

/**
 * Normalizes any message record so `sender` maps to:
 * - 'customer' (Inbound — Left Side)
 * - 'ai_assistant' (Outbound AI — Right Side)
 * - 'sales_rep' (Outbound Human / Sales Rep — Right Side)
 */
function normalizeMessage(msg) {
    const rawSender = String(msg.sender || '').toUpperCase().trim();
    const rawStatus = String(msg.status || 'SENT').toUpperCase().trim();

    let normalizedSender = 'customer';
    if (rawSender === 'AI' || rawSender === 'BOT' || rawSender === 'AI_ASSISTANT' || rawSender === 'SYSTEM') {
        normalizedSender = 'ai_assistant';
    } else if (rawSender === 'HUMAN' || rawSender === 'SALES_REP' || rawSender === 'AGENT') {
        normalizedSender = 'sales_rep';
    }

    return {
        ...msg,
        sender: normalizedSender,
        status: rawStatus,
    };
}

function mergeNormalizedMessages(existingList, incomingRow) {
    const incoming = normalizeMessage(incomingRow);
    const base = Array.isArray(existingList) ? existingList : [];

    // Drop any optimistic placeholder once the real server row arrives
    const withoutOptimisticDup = base.filter((m) => {
        if (!String(m.id || '').startsWith('optimistic-')) return true;
        return !(m.sender === incoming.sender && m.content === incoming.content);
    });

    const existingIdx = withoutOptimisticDup.findIndex((m) => m.id === incoming.id);
    if (existingIdx !== -1) {
        const updated = [...withoutOptimisticDup];
        updated[existingIdx] = incoming;
        return updated;
    }

    return [...withoutOptimisticDup, incoming].sort(
        (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
    );
}

function ConversationsPage() {
    const { user } = useAuth();
    const orgId = getActiveOrganizationId(user);

    const [conversations, setConversations] = useState([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState('ALL');
    const [selectedConversation, setSelectedConversation] = useState(null);
    const [messages, setMessages] = useState([]);
    const [loadingMessages, setLoadingMessages] = useState(false);
    const [sendingMessage, setSendingMessage] = useState(false);
    const [togglingAiPause, setTogglingAiPause] = useState(false);
    const [approvingMessageId, setApprovingMessageId] = useState(null);
    const [editingDraftId, setEditingDraftId] = useState(null);
    const [draftEditContent, setDraftEditContent] = useState('');
    const [newMessage, setNewMessage] = useState('');
    const [actionError, setActionError] = useState(null);

    // Chat List Collapse Toggle state
    const [isChatListCollapsed, setIsChatListCollapsed] = useState(false);
    const [isMobileView, setIsMobileView] = useState(() => (typeof window !== 'undefined' ? window.innerWidth <= 768 : false));
    const isMobileViewRef = useRef(isMobileView);
    const [mobileShowThread, setMobileShowThread] = useState(false);

    useEffect(() => {
        isMobileViewRef.current = isMobileView;
    }, [isMobileView]);

    useEffect(() => {
        const handleResize = () => {
            const mobile = window.innerWidth <= 768;
            isMobileViewRef.current = mobile;
            setIsMobileView(mobile);
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    const messagesEndRef = useRef(null);
    const messageInputRef = useRef(null);
    const selectedConvIdRef = useRef(null);

    useEffect(() => {
        selectedConvIdRef.current = selectedConversation?.id || null;
    }, [selectedConversation?.id]);

    const openConversation = useCallback(async (conv, { silent = false } = {}) => {
        if (!conv) return;
        setSelectedConversation(conv);
        setEditingDraftId(null);
        setDraftEditContent('');
        if (!silent) setLoadingMessages(true);

        try {
            const { data: msgData, error } = await supabase
                .from('messages')
                .select('*')
                .eq('conversationId', conv.id)
                .order('createdAt', { ascending: true });

            if (error) throw error;

            setMessages((msgData || []).map(normalizeMessage));
        } catch (error) {
            console.error('Error fetching messages from Supabase, trying Express:', error);
            try {
                const detail = await leadflowService.getConversation(conv.id);
                setMessages((detail?.messages || []).map(normalizeMessage));
            } catch (apiErr) {
                console.error('Failed to fetch conversation messages:', apiErr);
                setActionError(apiErr?.response?.data?.error || apiErr?.message || 'Failed to load messages.');
            }
        } finally {
            if (!silent) setLoadingMessages(false);
        }
    }, []);

    const fetchConversations = useCallback(async ({ silent = false } = {}) => {
        try {
            if (!silent) setLoading(true);

            let query = supabase
                .from('conversations')
                .select('*')
                .eq('organizationId', orgId)
                .order('lastMessageAt', { ascending: false });

            if (statusFilter !== 'ALL') {
                query = query.eq('status', statusFilter);
            }

            const { data: convData, error: convError } = await query;
            if (convError) throw convError;

            const customerIds = [...new Set((convData || []).map((c) => c.customerId).filter(Boolean))];
            const convIds = (convData || []).map((c) => c.id);

            const [custRes, leadsRes, msgsRes] = await Promise.all([
                customerIds.length > 0 ? supabase.from('customers').select('*').in('id', customerIds) : { data: [] },
                convIds.length > 0 ? supabase.from('leads').select('*').in('conversationId', convIds) : { data: [] },
                convIds.length > 0
                    ? supabase
                        .from('messages')
                        .select('id, conversationId, content, sender, createdAt')
                        .in('conversationId', convIds)
                        .order('createdAt', { ascending: false })
                    : { data: [] },
            ]);

            const customerMap = (custRes.data || []).reduce((acc, c) => ({ ...acc, [c.id]: c }), {});
            const leadMap = (leadsRes.data || []).reduce((acc, l) => ({ ...acc, [l.conversationId]: l }), {});
            const msgCountMap = {};
            const lastMessageMap = {};
            (msgsRes.data || []).forEach((m) => {
                msgCountMap[m.conversationId] = (msgCountMap[m.conversationId] || 0) + 1;
                if (!lastMessageMap[m.conversationId]) {
                    lastMessageMap[m.conversationId] = m;
                }
            });

            const combined = (convData || []).map((conv) => ({
                ...conv,
                customer: customerMap[conv.customerId] || { name: 'Customer' },
                lead: leadMap[conv.id] || null,
                lastMessage: lastMessageMap[conv.id] || null,
                _count: { messages: msgCountMap[conv.id] || 0 },
            }));

            const qLower = searchQuery.toLowerCase();
            const filtered = searchQuery
                ? combined.filter(
                    (c) =>
                        (c.customer?.name || '').toLowerCase().includes(qLower) ||
                        (c.channel || '').toLowerCase().includes(qLower) ||
                        stripMarkdown(c.lastMessage?.content || '').toLowerCase().includes(qLower)
                )
                : combined;

            setConversations(filtered);

            const currentSelectedId = selectedConvIdRef.current;
            if (currentSelectedId) {
                const updatedMatch = combined.find((c) => c.id === currentSelectedId);
                if (updatedMatch) {
                    setSelectedConversation((prev) => (prev?.id === updatedMatch.id ? { ...prev, ...updatedMatch } : prev));
                }
            } else if (!isMobileViewRef.current && filtered.length > 0) {
                openConversation(filtered[0]);
            }
        } catch (error) {
            console.error('Error fetching conversations:', error);
            setActionError(error?.message || 'Failed to load conversations.');
        } finally {
            if (!silent) setLoading(false);
        }
    }, [orgId, statusFilter, searchQuery, openConversation]);

    useEffect(() => {
        fetchConversations();
    }, [statusFilter, orgId]);

    // Realtime subscription for org conversations
    useEffect(() => {
        if (!orgId) return;

        const convChannel = supabase
            .channel(`conversations-org-${orgId}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'conversations',
                    filter: `organizationId=eq.${orgId}`,
                },
                (payload) => {
                    if (payload.eventType === 'UPDATE' && payload.new?.id === selectedConvIdRef.current) {
                        setSelectedConversation((prev) =>
                            prev && prev.id === payload.new.id ? { ...prev, ...payload.new } : prev
                        );
                    }
                    fetchConversations({ silent: true });
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(convChannel);
        };
    }, [orgId, fetchConversations]);

    // Realtime subscription for messages inside the active conversation (deduplicated by ID)
    const activeConvId = selectedConversation?.id;
    useEffect(() => {
        if (!activeConvId) return;

        const msgChannel = supabase
            .channel(`messages-conv-${activeConvId}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'messages',
                    filter: `conversationId=eq.${activeConvId}`,
                },
                (payload) => {
                    if (payload.eventType === 'DELETE') {
                        const deletedId = payload.old?.id;
                        if (deletedId) {
                            setMessages((prev) => prev.filter((m) => m.id !== deletedId));
                        }
                        return;
                    }
                    if (payload.new) {
                        setMessages((prev) => mergeNormalizedMessages(prev, payload.new));
                        if (payload.eventType === 'INSERT') {
                            setConversations((prev) =>
                                prev.map((c) =>
                                    c.id === activeConvId
                                        ? {
                                            ...c,
                                            lastMessage: payload.new,
                                            lastMessageAt: payload.new.createdAt || c.lastMessageAt,
                                        }
                                        : c
                                )
                            );
                        }
                    }
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(msgChannel);
        };
    }, [activeConvId]);

    const handleSearch = (e) => {
        e.preventDefault();
        fetchConversations();
    };

    const handleStatusChange = async (id, newStatus) => {
        setActionError(null);
        try {
            await leadflowService.updateConversationStatus(id, newStatus);
            setSelectedConversation((prev) => (prev?.id === id ? { ...prev, status: newStatus } : prev));
            setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, status: newStatus } : c)));
        } catch (error) {
            console.error('Error updating conversation status:', error);
            setActionError(error?.response?.data?.error || error?.message || 'Failed to update status.');
        }
    };

    const handleToggleAiPause = async () => {
        if (!selectedConversation || togglingAiPause) return;
        const nextPaused = !Boolean(selectedConversation.aiPaused);
        setTogglingAiPause(true);
        setActionError(null);

        try {
            const res = await leadflowService.toggleAiPause(selectedConversation.id, nextPaused);
            const resolvedPaused = res?.aiPaused !== undefined ? Boolean(res.aiPaused) : nextPaused;
            setSelectedConversation((prev) => (prev ? { ...prev, aiPaused: resolvedPaused } : prev));
            setConversations((prev) =>
                prev.map((c) => (c.id === selectedConversation.id ? { ...c, aiPaused: resolvedPaused } : c))
            );
        } catch (error) {
            console.error('Error toggling AI pause:', error);
            setActionError(error?.response?.data?.error || error?.message || 'Failed to toggle AI pause.');
        } finally {
            setTogglingAiPause(false);
        }
    };

    const handleSendMessage = async () => {
        if (!selectedConversation || !newMessage.trim() || sendingMessage) return;
        const messageText = newMessage.trim();
        const targetConvId = selectedConversation.id;
        setNewMessage('');
        setSendingMessage(true);
        setActionError(null);

        const optimisticId = `optimistic-${Date.now()}`;
        const optimisticMsg = normalizeMessage({
            id: optimisticId,
            conversationId: targetConvId,
            sender: 'HUMAN',
            status: 'SENT',
            content: messageText,
            createdAt: new Date().toISOString(),
        });

        setMessages((prev) => [...prev, optimisticMsg]);

        try {
            await leadflowService.sendMessage(targetConvId, messageText, { pauseAi: true });

            // Re-sync messages from Supabase and strip temporary optimistic placeholder to guarantee zero duplicates
            const { data: freshMsgs } = await supabase
                .from('messages')
                .select('*')
                .eq('conversationId', targetConvId)
                .order('createdAt', { ascending: true });

            if (freshMsgs) {
                setMessages(freshMsgs.map(normalizeMessage));
            } else {
                setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
            }

            setSelectedConversation((prev) =>
                prev?.id === targetConvId ? { ...prev, aiPaused: true, lastMessageAt: new Date().toISOString() } : prev
            );
            fetchConversations({ silent: true });
        } catch (error) {
            console.error('Error dispatching outbound message:', error);
            setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
            setNewMessage(messageText);
            setActionError(
                error?.response?.data?.error || error?.message || 'Failed to send reply via Express/WF3.'
            );
        } finally {
            setSendingMessage(false);
        }
    };

    const handleApproveDraft = async (messageId, editedContent = undefined) => {
        if (!messageId || approvingMessageId) return;
        setApprovingMessageId(messageId);
        setActionError(null);

        try {
            await leadflowService.approveDraftMessage(messageId, {
                ...(editedContent !== undefined ? { content: editedContent } : {}),
            });
            setEditingDraftId(null);
            setDraftEditContent('');

            if (selectedConversation?.id) {
                const { data: freshMsgs } = await supabase
                    .from('messages')
                    .select('*')
                    .eq('conversationId', selectedConversation.id)
                    .order('createdAt', { ascending: true });
                if (freshMsgs) {
                    setMessages(freshMsgs.map(normalizeMessage));
                }
            }
            fetchConversations({ silent: true });
        } catch (error) {
            console.error('Error approving draft message:', error);
            setActionError(
                error?.response?.data?.error || error?.message || 'Failed to approve and send draft via WF3.'
            );
        } finally {
            setApprovingMessageId(null);
        }
    };

    const handleSendKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSendMessage();
        }
    };

    // Auto-scroll to bottom when messages change
    useEffect(() => {
        if (messagesEndRef.current) {
            messagesEndRef.current.scrollTop = messagesEndRef.current.scrollHeight;
        }
    }, [messages]);

    const getTimeAgo = (dateStr) => {
        if (!dateStr) return '';
        const diff = Date.now() - new Date(dateStr).getTime();
        const mins = Math.max(1, Math.floor(diff / 60000));
        if (mins < 60) return `${mins}m ago`;
        const hrs = Math.floor(mins / 60);
        if (hrs < 24) return `${hrs}h ago`;
        const days = Math.floor(hrs / 24);
        return `${days}d ago`;
    };

    return (
        <div className="lf-conv-shell" style={{ display: 'flex', height: isMobileView ? 'calc(100dvh - 88px)' : 'calc(100dvh - 48px)', gap: 0, overflow: 'hidden', position: 'relative' }}>
            {/* Middle Column: Collapsible Conversation List */}
            <div
                style={{
                    width: isMobileView ? (mobileShowThread ? '0px' : '100%') : (isChatListCollapsed ? '0px' : '360px'),
                    minWidth: isMobileView ? 0 : (isChatListCollapsed ? '0px' : '360px'),
                    opacity: isMobileView ? (mobileShowThread ? 0 : 1) : (isChatListCollapsed ? 0 : 1),
                    overflow: 'hidden',
                    borderRight: isMobileView || isChatListCollapsed ? 'none' : '1px solid var(--border, #34363E)',
                    display: isMobileView && mobileShowThread ? 'none' : 'flex',
                    flexDirection: 'column',
                    background: 'var(--bg-surface, #1E2025)',
                    transition: 'width 250ms cubic-bezier(0.4, 0, 0.2, 1), min-width 250ms cubic-bezier(0.4, 0, 0.2, 1), opacity 200ms ease',
                    pointerEvents: (isMobileView ? mobileShowThread : isChatListCollapsed) ? 'none' : 'auto',
                }}
                aria-hidden={isMobileView ? mobileShowThread : isChatListCollapsed}
            >
                {/* Conversation List Header with Collapse Toggle */}
                <div style={{ padding: isMobileView ? '14px 14px 12px' : '20px 18px 16px', borderBottom: '1px solid var(--border, #34363E)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
                        <div style={{
                            width: '32px', height: '32px', borderRadius: '8px', minWidth: '32px',
                            background: 'var(--brand-gradient, #805BE7)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center'
                        }}>
                            <MessageSquare size={16} color="#fff" />
                        </div>
                        <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--text-primary, #F5F6FA)', whiteSpace: 'nowrap' }}>
                            Conversations
                        </h2>
                        <span style={{
                            fontSize: '12px', padding: '2px 8px',
                            borderRadius: '10px', background: 'rgba(128, 91, 231, 0.14)',
                            color: '#9B7DF0', fontWeight: 600
                        }}>
                            {conversations.length}
                        </span>

                        {!isMobileView && (
                        <button
                            type="button"
                            onClick={() => setIsChatListCollapsed(true)}
                            title="Collapse conversation list"
                            aria-label="Collapse conversation list"
                            style={{
                                marginLeft: 'auto',
                                width: '32px',
                                height: '32px',
                                borderRadius: '8px',
                                border: '1px solid var(--border, #34363E)',
                                background: 'rgba(255, 255, 255, 0.03)',
                                color: 'var(--text-secondary, #A9ADB8)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                flexShrink: 0,
                            }}
                        >
                            <ChevronLeft size={17} />
                        </button>
                        )}
                    </div>

                    {/* Search */}
                    <form onSubmit={handleSearch} style={{ position: 'relative', marginBottom: '12px' }}>
                        <Search size={15} style={{
                            position: 'absolute', left: '12px', top: '50%',
                            transform: 'translateY(-50%)', color: 'var(--text-secondary, #A9ADB8)'
                        }} />
                        <input
                            type="text"
                            placeholder="Search conversations..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            style={{
                                width: '100%', padding: '9px 12px 9px 36px',
                                borderRadius: '8px', border: '1px solid var(--border, #34363E)',
                                background: 'var(--bg-page, #111214)',
                                color: 'var(--text-primary, #F5F6FA)', fontSize: '13px',
                                outline: 'none', boxSizing: 'border-box'
                            }}
                        />
                    </form>

                    {/* Status Filter Pills */}
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        {STATUS_OPTIONS.map((status) => (
                            <button
                                key={status}
                                type="button"
                                onClick={() => setStatusFilter(status)}
                                style={{
                                    padding: '5px 11px', borderRadius: '14px', border: 'none',
                                    fontSize: '11px', fontWeight: 600, cursor: 'pointer',
                                    background: statusFilter === status
                                        ? 'var(--brand-gradient, #805BE7)'
                                        : 'rgba(255, 255, 255, 0.05)',
                                    color: statusFilter === status ? '#fff' : 'var(--text-secondary, #A9ADB8)',
                                    transition: 'all 0.2s'
                                }}
                            >
                                {status === 'ALL' ? 'All' : STATUS_COLORS[status]?.label || status}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Conversation Items */}
                <div style={{ flex: 1, overflowY: 'auto' }}>
                    {loading ? (
                        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
                            <Loader2 className="spin" size={24} style={{ color: '#805BE7' }} />
                        </div>
                    ) : conversations.length === 0 ? (
                        <div style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--text-secondary, #A9ADB8)' }}>
                            <Inbox size={40} style={{ marginBottom: '12px', opacity: 0.3 }} />
                            <div style={{ fontSize: '14px', fontWeight: 600, marginBottom: '4px', color: 'var(--text-primary, #F5F6FA)' }}>
                                No conversations
                            </div>
                            <div style={{ fontSize: '12px' }}>
                                {statusFilter !== 'ALL' ? 'Try a different status filter' : 'New customer chats from Telegram or Messenger will appear here live.'}
                            </div>
                        </div>
                    ) : (
                        conversations.map((conv) => (
                            <button
                                key={conv.id}
                                type="button"
                                onClick={() => {
                                    openConversation(conv);
                                    if (isMobileView) setMobileShowThread(true);
                                }}
                                style={{
                                    width: '100%', padding: '14px 18px', border: 'none',
                                    borderBottom: '1px solid rgba(52, 54, 62, 0.6)',
                                    borderLeft: selectedConversation?.id === conv.id
                                        ? '3px solid #E6B84D'
                                        : '3px solid transparent',
                                    background: selectedConversation?.id === conv.id
                                        ? 'rgba(128, 91, 231, 0.12)'
                                        : 'transparent',
                                    cursor: 'pointer', textAlign: 'left',
                                    transition: 'background 0.15s',
                                    display: 'flex', gap: '12px', alignItems: 'flex-start'
                                }}
                            >
                                <div style={{
                                    width: '40px', height: '40px', borderRadius: '10px', minWidth: '40px',
                                    background: conv.customer?.avatarUrl
                                        ? `url(${conv.customer.avatarUrl}) center/cover`
                                        : 'rgba(230, 184, 77, 0.16)',
                                    border: '1px solid rgba(230, 184, 77, 0.35)',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    color: '#E6B84D', fontWeight: 700, fontSize: '15px'
                                }}>
                                    {!conv.customer?.avatarUrl && (conv.customer?.name?.charAt(0) || '?')}
                                </div>

                                <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '3px' }}>
                                        <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary, #F5F6FA)' }}>
                                            {conv.customer?.name || 'Unknown'}
                                        </span>
                                        <span style={{ fontSize: '11px', color: 'var(--text-secondary, #A9ADB8)' }}>
                                            {getTimeAgo(conv.lastMessageAt || conv.createdAt)}
                                        </span>
                                    </div>
                                    <div style={{ fontSize: '12px', color: 'var(--text-secondary, #A9ADB8)', marginBottom: '6px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                        {conv.lastMessage?.content
                                            ? stripMarkdown(conv.lastMessage.content)
                                            : `${conv.channel || 'TELEGRAM'} · ${conv._count?.messages || 0} messages`}
                                    </div>
                                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                                        <span style={{
                                            fontSize: '10px', padding: '2px 7px', borderRadius: '8px',
                                            background: 'rgba(255, 255, 255, 0.05)',
                                            color: 'var(--text-secondary, #A9ADB8)',
                                            fontWeight: 600
                                        }}>
                                            {conv.channel || 'TELEGRAM'}
                                        </span>
                                        <span style={{
                                            fontSize: '10px', padding: '2px 7px', borderRadius: '8px',
                                            background: STATUS_COLORS[conv.status]?.bg || 'rgba(107,114,128,0.12)',
                                            color: STATUS_COLORS[conv.status]?.text || '#9CA3AF',
                                            fontWeight: 600
                                        }}>
                                            {STATUS_COLORS[conv.status]?.label || conv.status}
                                        </span>
                                        {conv.aiPaused && (
                                            <span style={{
                                                fontSize: '10px', padding: '2px 7px', borderRadius: '8px',
                                                background: 'rgba(251, 191, 36, 0.14)',
                                                color: '#FBBF24',
                                                fontWeight: 600
                                            }}>
                                                AI Paused
                                            </span>
                                        )}
                                        {conv.lead?.leadScore != null && (
                                            <span style={{
                                                fontSize: '10px', padding: '2px 7px', borderRadius: '8px',
                                                background: conv.lead.leadScore >= 80 ? 'rgba(52, 211, 153, 0.12)' : 'rgba(251, 191, 36, 0.12)',
                                                color: conv.lead.leadScore >= 80 ? '#34D399' : '#FBBF24',
                                                fontWeight: 600
                                            }}>
                                                Score: {conv.lead.leadScore}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </button>
                        ))
                    )}
                </div>
            </div>

            {/* Active Chat Window */}
            <div style={{
                flex: 1,
                minWidth: 0,
                display: isMobileView && !mobileShowThread ? 'none' : 'flex',
                flexDirection: 'column',
                background: 'var(--bg-page, #111214)',
                alignItems: 'center',
                justifyContent: selectedConversation ? 'flex-start' : 'center',
            }}>
                {!selectedConversation ? (
                    <div style={{ textAlign: 'center', color: 'var(--text-secondary, #A9ADB8)', padding: '24px' }}>
                        {isChatListCollapsed && (
                            <button
                                type="button"
                                onClick={() => setIsChatListCollapsed(false)}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '8px',
                                    padding: '8px 14px', borderRadius: '8px', marginBottom: '20px',
                                    border: '1px solid var(--border, #34363E)',
                                    background: 'var(--bg-surface, #1E2025)',
                                    color: 'var(--text-primary, #F5F6FA)',
                                    fontSize: '12px', fontWeight: 600, cursor: 'pointer'
                                }}
                            >
                                <PanelLeftOpen size={15} style={{ color: '#E6B84D' }} />
                                <span>Show Conversations</span>
                            </button>
                        )}
                        <div>
                            <MessageSquare size={56} style={{ marginBottom: '16px', opacity: 0.2 }} />
                            <div style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-primary, #F5F6FA)', marginBottom: '6px' }}>
                                Select a conversation
                            </div>
                            <div style={{ fontSize: '13px' }}>
                                Choose a conversation from the list to view live messages
                            </div>
                        </div>
                    </div>
                ) : loadingMessages ? (
                    <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
                        <Loader2 className="spin" size={28} style={{ color: '#805BE7' }} />
                    </div>
                ) : (
                    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column' }}>
                        {/* Active Chat Header */}
                        <div style={{
                            padding: isMobileView ? '12px 14px' : '14px 24px',
                            borderBottom: '1px solid var(--border, #34363E)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: isMobileView ? '10px' : '14px',
                            flexWrap: 'wrap',
                            background: 'var(--bg-surface, #1E2025)'
                        }}>
                            {isMobileView ? (
                                <button
                                    type="button"
                                    onClick={() => setMobileShowThread(false)}
                                    aria-label="Back to conversations"
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                        padding: '8px 12px',
                                        minHeight: '44px',
                                        borderRadius: '8px',
                                        border: '1px solid var(--border, #34363E)',
                                        background: 'rgba(128, 91, 231, 0.14)',
                                        color: 'var(--text-primary, #F5F6FA)',
                                        fontSize: '13px',
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                        flexShrink: 0,
                                    }}
                                >
                                    <span aria-hidden="true">&larr;</span>
                                    <span>Back</span>
                                </button>
                            ) : isChatListCollapsed && (
                                <button
                                    type="button"
                                    onClick={() => setIsChatListCollapsed(false)}
                                    title="Show conversations list"
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                        padding: '7px 12px',
                                        borderRadius: '8px',
                                        border: '1px solid var(--border, #34363E)',
                                        background: 'rgba(128, 91, 231, 0.12)',
                                        color: 'var(--text-primary, #F5F6FA)',
                                        fontSize: '12px',
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                        flexShrink: 0,
                                    }}
                                >
                                    <ChevronRight size={16} style={{ color: '#E6B84D' }} />
                                    <span>Conversations</span>
                                </button>
                            )}

                            <div style={{
                                width: '42px', height: '42px', borderRadius: '11px', minWidth: '42px',
                                background: selectedConversation.customer?.avatarUrl
                                    ? `url(${selectedConversation.customer.avatarUrl}) center/cover`
                                    : 'rgba(230, 184, 77, 0.16)',
                                border: '1px solid rgba(230, 184, 77, 0.35)',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                color: '#E6B84D', fontWeight: 700, fontSize: '16px'
                            }}>
                                {!selectedConversation.customer?.avatarUrl && (selectedConversation.customer?.name?.charAt(0) || '?')}
                            </div>

                            <div style={{ flex: 1, minWidth: '160px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-primary, #F5F6FA)' }}>
                                        {selectedConversation.customer?.name || 'Unknown'}
                                    </span>
                                    <span style={{
                                        fontSize: '10px', padding: '2px 7px', borderRadius: '6px',
                                        background: 'rgba(230, 184, 77, 0.12)', color: '#E6B84D', fontWeight: 600
                                    }}>
                                        Customer
                                    </span>
                                </div>
                                <div style={{ fontSize: '12px', color: 'var(--text-secondary, #A9ADB8)' }}>
                                    {selectedConversation.channel || 'TELEGRAM'} · {messages.length} messages
                                </div>
                            </div>

                            {/* AI Pause / Resume Toggle + Status Controls */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                <button
                                    type="button"
                                    onClick={handleToggleAiPause}
                                    disabled={togglingAiPause}
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                        padding: '6px 12px',
                                        borderRadius: '8px',
                                        border: selectedConversation.aiPaused
                                            ? '1px solid rgba(251, 191, 36, 0.45)'
                                            : '1px solid rgba(52, 211, 153, 0.4)',
                                        background: selectedConversation.aiPaused
                                            ? 'rgba(251, 191, 36, 0.14)'
                                            : 'rgba(52, 211, 153, 0.12)',
                                        color: selectedConversation.aiPaused ? '#FBBF24' : '#34D399',
                                        fontSize: '11px',
                                        fontWeight: 600,
                                        cursor: togglingAiPause ? 'not-allowed' : 'pointer',
                                    }}
                                >
                                    {togglingAiPause ? (
                                        <Loader2 className="spin" size={13} />
                                    ) : selectedConversation.aiPaused ? (
                                        <PlayCircle size={13} />
                                    ) : (
                                        <PauseCircle size={13} />
                                    )}
                                    <span>{selectedConversation.aiPaused ? 'AI Paused · Resume AI' : 'AI Active · Pause AI'}</span>
                                </button>

                                {['ACTIVE', 'RESOLVED', 'ARCHIVED'].filter((s) => s !== selectedConversation.status).map((s) => (
                                    <button
                                        key={s}
                                        type="button"
                                        onClick={() => handleStatusChange(selectedConversation.id, s)}
                                        style={{
                                            padding: '6px 12px', borderRadius: '8px',
                                            border: '1px solid var(--border, #34363E)',
                                            background: 'transparent', color: STATUS_COLORS[s]?.text,
                                            fontSize: '11px', fontWeight: 600, cursor: 'pointer'
                                        }}
                                    >
                                        {STATUS_COLORS[s]?.label || s}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {actionError && (
                            <div style={{
                                padding: '10px 24px',
                                background: 'rgba(239, 68, 68, 0.12)',
                                borderBottom: '1px solid rgba(239, 68, 68, 0.35)',
                                color: '#FCA5A5',
                                fontSize: '12px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '10px',
                            }}>
                                <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <AlertCircle size={14} /> {actionError}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setActionError(null)}
                                    style={{ background: 'transparent', border: 'none', color: '#FCA5A5', cursor: 'pointer' }}
                                >
                                    <X size={14} />
                                </button>
                            </div>
                        )}

                        {/* Chat Messages Stream */}
                        <div
                            ref={messagesEndRef}
                            style={{
                                flex: 1,
                                overflowY: 'auto',
                                padding: '24px 28px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '14px',
                            }}
                        >
                            {messages.length > 0 ? (
                                messages.map((rawMsg, idx) => {
                                    const message = normalizeMessage(rawMsg);
                                    const isCustomer = message.sender === 'customer';
                                    const isSalesRep = message.sender === 'sales_rep';
                                    const isAIAssistant = message.sender === 'ai_assistant';
                                    const isOutbound = isSalesRep || isAIAssistant;
                                    const isPendingApproval = message.status === 'PENDING_APPROVAL';
                                    const isEditingDraft = editingDraftId === message.id;

                                    const customerName = selectedConversation.customer?.name || 'Customer';

                                    const bubbleBg = isPendingApproval
                                        ? 'rgba(251, 191, 36, 0.08)'
                                        : isSalesRep
                                            ? 'linear-gradient(135deg, #805BE7 0%, #6842D2 100%)'
                                            : isAIAssistant
                                                ? '#242038'
                                                : 'var(--bg-surface, #1E2025)';

                                    const bubbleBorder = isPendingApproval
                                        ? '1px solid rgba(251, 191, 36, 0.5)'
                                        : isSalesRep
                                            ? '1px solid rgba(155, 125, 240, 0.45)'
                                            : isAIAssistant
                                                ? '1px solid rgba(128, 91, 231, 0.45)'
                                                : '1px solid var(--border, #34363E)';

                                    return (
                                        <div
                                            key={message.id || idx}
                                            className={isOutbound ? 'flex-row-reverse' : 'flex-row'}
                                            style={{
                                                display: 'flex',
                                                flexDirection: isOutbound ? 'row-reverse' : 'row',
                                                alignItems: 'flex-end',
                                                gap: '10px',
                                                width: '100%',
                                            }}
                                        >
                                            {/* Sender Avatar Badge */}
                                            <div
                                                style={{
                                                    width: '32px',
                                                    height: '32px',
                                                    minWidth: '32px',
                                                    borderRadius: '9px',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    fontSize: '12px',
                                                    fontWeight: 700,
                                                    background: isSalesRep
                                                        ? '#805BE7'
                                                        : isAIAssistant
                                                            ? 'rgba(128, 91, 231, 0.18)'
                                                            : 'rgba(230, 184, 77, 0.15)',
                                                    border: isSalesRep
                                                        ? '1px solid rgba(255, 255, 255, 0.25)'
                                                        : isAIAssistant
                                                            ? '1px solid rgba(128, 91, 231, 0.45)'
                                                            : '1px solid rgba(230, 184, 77, 0.35)',
                                                    color: isSalesRep ? '#FFFFFF' : '#E6B84D',
                                                }}
                                                title={
                                                    isSalesRep
                                                        ? 'You (Sales Rep)'
                                                        : isAIAssistant
                                                            ? 'AI Assistant'
                                                            : customerName
                                                }
                                            >
                                                {isSalesRep ? (
                                                    <UserCheck size={15} />
                                                ) : isAIAssistant ? (
                                                    <Bot size={16} />
                                                ) : (
                                                    customerName.charAt(0)
                                                )}
                                            </div>

                                            {/* Message Bubble */}
                                            <div
                                                style={{
                                                    maxWidth: isMobileView ? '86%' : '72%', overflowWrap: 'anywhere', wordBreak: 'break-word',
                                                    padding: '12px 16px',
                                                    borderRadius: isOutbound ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                                                    background: bubbleBg,
                                                    border: bubbleBorder,
                                                    color: isSalesRep && !isPendingApproval ? '#FFFFFF' : 'var(--text-primary, #F5F6FA)',
                                                    fontSize: '13px',
                                                    lineHeight: 1.55,
                                                    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.18)',
                                                }}
                                            >
                                                <div
                                                    style={{
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'space-between',
                                                        gap: '12px',
                                                        marginBottom: '5px',
                                                        fontSize: '11px',
                                                        fontWeight: 600,
                                                        color: isSalesRep && !isPendingApproval
                                                            ? 'rgba(255, 255, 255, 0.9)'
                                                            : isAIAssistant
                                                                ? '#A78BFA'
                                                                : '#E6B84D',
                                                    }}
                                                >
                                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                                        {isSalesRep && (
                                                            <>
                                                                <User size={11} />
                                                                <span>You (Sales Rep)</span>
                                                            </>
                                                        )}
                                                        {isAIAssistant && (
                                                            <>
                                                                <Sparkles size={11} style={{ color: '#E6B84D' }} />
                                                                <span>AI Assistant</span>
                                                            </>
                                                        )}
                                                        {isCustomer && <span>{customerName}</span>}

                                                        {isPendingApproval && (
                                                            <span style={{
                                                                fontSize: '10px',
                                                                padding: '2px 7px',
                                                                borderRadius: '6px',
                                                                background: 'rgba(251, 191, 36, 0.2)',
                                                                color: '#FBBF24',
                                                                fontWeight: 700,
                                                            }}>
                                                                Pending Approval
                                                            </span>
                                                        )}
                                                    </span>

                                                    {message.createdAt && (
                                                        <span style={{
                                                            fontSize: '10px',
                                                            fontWeight: 500,
                                                            color: isSalesRep && !isPendingApproval
                                                                ? 'rgba(255, 255, 255, 0.7)'
                                                                : 'var(--text-secondary, #A9ADB8)'
                                                        }}>
                                                            {new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                        </span>
                                                    )}
                                                </div>

                                                {isEditingDraft ? (
                                                    <div style={{ marginTop: '6px' }}>
                                                        <textarea
                                                            value={draftEditContent}
                                                            onChange={(e) => setDraftEditContent(e.target.value)}
                                                            rows={3}
                                                            style={{
                                                                width: '100%',
                                                                minWidth: 0,
                                                                padding: '8px 10px',
                                                                borderRadius: '8px',
                                                                border: '1px solid rgba(251, 191, 36, 0.4)',
                                                                background: 'var(--bg-page, #111214)',
                                                                color: 'var(--text-primary, #F5F6FA)',
                                                                fontSize: '13px',
                                                                fontFamily: 'inherit',
                                                                boxSizing: 'border-box',
                                                            }}
                                                        />
                                                        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '8px' }}>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setEditingDraftId(null);
                                                                    setDraftEditContent('');
                                                                }}
                                                                style={{
                                                                    padding: '5px 10px',
                                                                    borderRadius: '7px',
                                                                    border: '1px solid var(--border, #34363E)',
                                                                    background: 'transparent',
                                                                    color: 'var(--text-secondary, #A9ADB8)',
                                                                    fontSize: '11px',
                                                                    cursor: 'pointer',
                                                                }}
                                                            >
                                                                Cancel
                                                            </button>
                                                            <button
                                                                type="button"
                                                                disabled={!draftEditContent.trim() || approvingMessageId === message.id}
                                                                onClick={() => handleApproveDraft(message.id, draftEditContent.trim())}
                                                                style={{
                                                                    display: 'inline-flex',
                                                                    alignItems: 'center',
                                                                    gap: '5px',
                                                                    padding: '5px 12px',
                                                                    borderRadius: '7px',
                                                                    border: 'none',
                                                                    background: 'linear-gradient(135deg, #10B981, #34D399)',
                                                                    color: '#fff',
                                                                    fontSize: '11px',
                                                                    fontWeight: 600,
                                                                    cursor: approvingMessageId === message.id ? 'not-allowed' : 'pointer',
                                                                }}
                                                            >
                                                                {approvingMessageId === message.id ? (
                                                                    <Loader2 className="spin" size={12} />
                                                                ) : (
                                                                    <CheckCircle size={12} />
                                                                )}
                                                                <span>Save & Send</span>
                                                            </button>
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <div className="lf-chat-markdown">
                                                        <ReactMarkdown
                                                            remarkPlugins={[remarkGfm]}
                                                            components={{
                                                                p: ({ ...props }) => <p style={{ margin: '0 0 6px 0' }} {...props} />,
                                                                ul: ({ ...props }) => <ul style={{ margin: '4px 0', paddingLeft: '18px' }} {...props} />,
                                                                ol: ({ ...props }) => <ol style={{ margin: '4px 0', paddingLeft: '18px' }} {...props} />,
                                                                li: ({ ...props }) => <li style={{ margin: '2px 0' }} {...props} />,
                                                                strong: ({ ...props }) => (
                                                                    <strong
                                                                        style={{
                                                                            fontWeight: 700,
                                                                            color: isSalesRep && !isPendingApproval ? '#FFFFFF' : '#E6B84D',
                                                                        }}
                                                                        {...props}
                                                                    />
                                                                ),
                                                                code: ({ ...props }) => (
                                                                    <code
                                                                        style={{
                                                                            background: 'rgba(0, 0, 0, 0.25)',
                                                                            padding: '1px 5px',
                                                                            borderRadius: '4px',
                                                                            fontSize: '0.9em',
                                                                        }}
                                                                        {...props}
                                                                    />
                                                                ),
                                                            }}
                                                        >
                                                            {String(message.content || '')}
                                                        </ReactMarkdown>
                                                    </div>
                                                )}

                                                {isPendingApproval && !isEditingDraft && (
                                                    <div style={{ display: 'flex', gap: '8px', marginTop: '10px', justifyContent: 'flex-end' }}>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setEditingDraftId(message.id);
                                                                setDraftEditContent(message.content || '');
                                                            }}
                                                            disabled={approvingMessageId === message.id}
                                                            style={{
                                                                display: 'inline-flex',
                                                                alignItems: 'center',
                                                                gap: '5px',
                                                                padding: '5px 10px',
                                                                borderRadius: '7px',
                                                                border: '1px solid rgba(251, 191, 36, 0.45)',
                                                                background: 'transparent',
                                                                color: '#FBBF24',
                                                                fontSize: '11px',
                                                                fontWeight: 600,
                                                                cursor: 'pointer',
                                                            }}
                                                        >
                                                            <Edit3 size={12} />
                                                            <span>Edit & Approve</span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleApproveDraft(message.id)}
                                                            disabled={approvingMessageId === message.id}
                                                            style={{
                                                                display: 'inline-flex',
                                                                alignItems: 'center',
                                                                gap: '5px',
                                                                padding: '5px 12px',
                                                                borderRadius: '7px',
                                                                border: 'none',
                                                                background: 'linear-gradient(135deg, #10B981, #34D399)',
                                                                color: '#fff',
                                                                fontSize: '11px',
                                                                fontWeight: 600,
                                                                cursor: approvingMessageId === message.id ? 'not-allowed' : 'pointer',
                                                            }}
                                                        >
                                                            {approvingMessageId === message.id ? (
                                                                <Loader2 className="spin" size={12} />
                                                            ) : (
                                                                <CheckCircle size={12} />
                                                            )}
                                                            <span>Approve & Send</span>
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })
                            ) : (
                                <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-secondary, #A9ADB8)' }}>
                                    No messages yet. Send a message below to reply as Sales Rep.
                                </div>
                            )}
                        </div>

                        {/* Message Input */}
                        <div style={{
                            borderTop: '1px solid var(--border, #34363E)',
                            padding: isMobileView ? '10px 12px max(10px, env(safe-area-inset-bottom, 0px))' : '12px 24px',
                            background: 'var(--bg-surface, #1E2025)'
                        }}>
                            <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
                                <textarea
                                    ref={messageInputRef}
                                    placeholder={`Reply to ${selectedConversation.customer?.name || 'customer'} as Sales Rep...`}
                                    value={newMessage}
                                    onChange={(e) => setNewMessage(e.target.value)}
                                    onKeyDown={handleSendKeyDown}
                                    rows={1}
                                    style={{
                                        flex: 1, minWidth: 0, padding: '10px 14px', borderRadius: '10px',
                                        border: '1px solid var(--border, #34363E)',
                                        background: 'var(--bg-page, #111214)',
                                        color: 'var(--text-primary, #F5F6FA)',
                                        fontSize: '13px', fontFamily: 'inherit',
                                        resize: 'none', outline: 'none', boxSizing: 'border-box',
                                        lineHeight: 1.4, maxHeight: '80px'
                                    }}
                                />
                                <button
                                    type="button"
                                    onClick={handleSendMessage}
                                    disabled={sendingMessage || !newMessage.trim()}
                                    style={{
                                        padding: isMobileView ? '10px 14px' : '10px 20px', borderRadius: '10px', border: 'none',
                                        background: sendingMessage || !newMessage.trim()
                                            ? 'rgba(128, 91, 231, 0.5)'
                                            : 'var(--brand-gradient, #805BE7)',
                                        color: '#fff', fontSize: '13px', fontWeight: 600,
                                        cursor: sendingMessage || !newMessage.trim() ? 'not-allowed' : 'pointer',
                                        display: 'flex', alignItems: 'center', gap: '6px',
                                        whiteSpace: 'nowrap', height: '44px', minHeight: '44px', flexShrink: 0
                                    }}
                                >
                                    {sendingMessage ? (
                                        <Loader2 className="spin" size={16} />
                                    ) : (
                                        <>
                                            <Send size={14} /> Send
                                        </>
                                    )}
                                </button>
                            </div>
                            <div style={{ marginTop: '6px', fontSize: '10px', color: 'var(--text-secondary, #A9ADB8)', textAlign: 'center' }}>
                                Replies dispatch live via LeadFlow Outbound Engine · Real-time updates synced via Supabase
                            </div>
                        </div>
                    </div>
                )}
            </div>

            <style>{`
                @keyframes lf-spin { to { transform: rotate(360deg); } }
                .spin { animation: lf-spin 1s linear infinite; }
                .flex-row-reverse { flex-direction: row-reverse; }
                .flex-row { flex-direction: row; }
                .lf-chat-markdown > p:last-child { margin-bottom: 0 !important; }
            `}</style>
        </div>
    );
}

export default ConversationsPage;
