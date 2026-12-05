import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../supabaseClient';
import { useAuth } from '../context/AuthContext';
import leadflowService from '../services/leadflowService';
import { getActiveOrganizationId } from '../utils/organization';
import {
    CheckSquare, Loader2, CheckCircle, XCircle, Clock,
    AlertTriangle, MessageSquare, RefreshCw, Send, Edit3, AlertCircle, X
} from 'lucide-react';

const STATUS_STYLES = {
    PENDING: { bg: 'rgba(251,191,36,0.12)', text: '#FBBF24', icon: Clock, label: 'Pending' },
    APPROVED: { bg: 'rgba(52,211,153,0.12)', text: '#34D399', icon: CheckCircle, label: 'Approved' },
    REJECTED: { bg: 'rgba(239,68,68,0.12)', text: '#EF4444', icon: XCircle, label: 'Rejected' },
    CANCELLED: { bg: 'rgba(107,114,128,0.12)', text: '#9CA3AF', icon: XCircle, label: 'Cancelled' },
};

const RISK_STYLES = {
    LOW: { bg: 'rgba(52,211,153,0.12)', text: '#34D399' },
    MEDIUM: { bg: 'rgba(251,191,36,0.12)', text: '#FBBF24' },
    HIGH: { bg: 'rgba(239,68,68,0.12)', text: '#EF4444' },
};

function ApprovalsPage() {
    const { user } = useAuth();
    const orgId = getActiveOrganizationId(user);

    const [approvals, setApprovals] = useState([]);
    const [pendingDrafts, setPendingDrafts] = useState([]);
    const [draftTexts, setDraftTexts] = useState({});
    const [editingDraftId, setEditingDraftId] = useState(null);
    const [approvingDraftId, setApprovingDraftId] = useState(null);

    const [loading, setLoading] = useState(true);
    const [statusFilter, setStatusFilter] = useState('ALL');
    const [processing, setProcessing] = useState(null);
    const [reasonModal, setReasonModal] = useState(null);
    const [rejectReason, setRejectReason] = useState('');
    const [errorBanner, setErrorBanner] = useState(null);

    const orgConvIdsRef = useRef(new Set());

    const fetchPendingDrafts = useCallback(async () => {
        try {
            const { data: orgConvs, error: convErr } = await supabase
                .from('conversations')
                .select('id, channel, customerId')
                .eq('organizationId', orgId);

            if (convErr) throw convErr;

            const convList = orgConvs || [];
            orgConvIdsRef.current = new Set(convList.map((c) => c.id));

            if (convList.length === 0) {
                setPendingDrafts([]);
                return;
            }

            const convIds = convList.map((c) => c.id);
            const customerIds = [...new Set(convList.map((c) => c.customerId).filter(Boolean))];

            const [draftsRes, custRes] = await Promise.all([
                supabase
                    .from('messages')
                    .select('*')
                    .in('conversationId', convIds)
                    .eq('status', 'PENDING_APPROVAL')
                    .order('createdAt', { ascending: false }),
                customerIds.length > 0
                    ? supabase.from('customers').select('id, name').in('id', customerIds)
                    : { data: [] },
            ]);

            if (draftsRes.error) throw draftsRes.error;

            const custMap = (custRes.data || []).reduce((acc, c) => ({ ...acc, [c.id]: c }), {});
            const convMap = convList.reduce((acc, c) => ({ ...acc, [c.id]: c }), {});

            const drafts = (draftsRes.data || []).map((msg) => {
                const conv = convMap[msg.conversationId] || {};
                const customer = custMap[conv.customerId] || { name: 'Customer' };
                return {
                    ...msg,
                    channel: conv.channel || 'TELEGRAM',
                    customerName: customer.name || 'Customer',
                };
            });

            setPendingDrafts(drafts);
            setDraftTexts((prev) => {
                const next = { ...prev };
                drafts.forEach((d) => {
                    if (next[d.id] === undefined) {
                        next[d.id] = d.content || '';
                    }
                });
                return next;
            });
        } catch (err) {
            console.error('Error fetching pending draft messages:', err);
        }
    }, [orgId]);

    const fetchApprovals = useCallback(async ({ silent = false } = {}) => {
        try {
            if (!silent) setLoading(true);

            let query = supabase
                .from('approvals')
                .select('*')
                .eq('organizationId', orgId)
                .order('createdAt', { ascending: false });

            if (statusFilter !== 'ALL') {
                query = query.eq('status', statusFilter);
            }

            const [appRes, orgActionsRes] = await Promise.all([
                query,
                supabase
                    .from('ai_actions')
                    .select('*')
                    .eq('organizationId', orgId)
                    .order('createdAt', { ascending: false }),
            ]);

            if (appRes.error) throw appRes.error;

            const appData = appRes.data || [];
            const allOrgActions = orgActionsRes.data || [];

            // Also grab ALL approval aiActionIds in this org so we know which ai_actions already have an Approval row
            const { data: allApprovalLinks } = await supabase
                .from('approvals')
                .select('aiActionId')
                .eq('organizationId', orgId);
            const linkedActionIds = new Set((allApprovalLinks || []).map((a) => a.aiActionId).filter(Boolean));

            const unlinkedActions = allOrgActions.filter((act) => {
                if (linkedActionIds.has(act.id)) return false;
                const mappedStatus =
                    act.status === 'EXECUTED' ? 'APPROVED' : act.status === 'FAILED' ? 'REJECTED' : act.status;
                const isRelevant = Boolean(act.requiresApproval) || act.status === 'PENDING';
                if (!isRelevant) return false;
                if (statusFilter !== 'ALL' && mappedStatus !== statusFilter) return false;
                return true;
            });

            const actionMap = allOrgActions.reduce((acc, a) => ({ ...acc, [a.id]: a }), {});
            const actionIds = appData.map((a) => a.aiActionId).filter((id) => id && !actionMap[id]);
            let convMap = {};
            let customerMap = {};
            let userMap = {};

            if (actionIds.length > 0) {
                const { data: extraActions } = await supabase.from('ai_actions').select('*').in('id', actionIds);
                (extraActions || []).forEach((a) => {
                    actionMap[a.id] = a;
                });
            }

            const allRelevantConvIds = [
                ...new Set(
                    [...Object.values(actionMap), ...unlinkedActions]
                        .map((a) => a?.conversationId)
                        .filter(Boolean)
                ),
            ];

            if (allRelevantConvIds.length > 0) {
                const { data: convData } = await supabase.from('conversations').select('*').in('id', allRelevantConvIds);
                if (convData) {
                    convMap = convData.reduce((acc, c) => ({ ...acc, [c.id]: c }), {});
                    const customerIds = [...new Set(convData.map((c) => c.customerId).filter(Boolean))];
                    if (customerIds.length > 0) {
                        const { data: custData } = await supabase.from('customers').select('*').in('id', customerIds);
                        if (custData) {
                            customerMap = custData.reduce((acc, c) => ({ ...acc, [c.id]: c }), {});
                        }
                    }
                }
            }

            const approverIds = [...new Set(appData.map((a) => a.approvedBy).filter(Boolean))];
            if (approverIds.length > 0) {
                const { data: userData } = await supabase.from('users').select('id, displayName').in('id', approverIds);
                if (userData) {
                    userMap = userData.reduce((acc, u) => ({ ...acc, [u.id]: u }), {});
                }
            }

            const combinedApprovals = appData.map((app) => {
                const aiAction = actionMap[app.aiActionId] || null;
                const conv = aiAction ? convMap[aiAction.conversationId] : null;
                const customer = conv ? customerMap[conv.customerId] : null;
                const approver = app.approvedBy ? userMap[app.approvedBy] : null;

                return {
                    ...app,
                    approver,
                    aiAction: aiAction
                        ? {
                            ...aiAction,
                            description:
                                app.reason ||
                                aiAction.summary ||
                                aiAction.title ||
                                (typeof aiAction.output === 'string'
                                    ? aiAction.output
                                    : aiAction.output?.reason || aiAction.actionType),
                            conversation: conv
                                ? {
                                    ...conv,
                                    customer: customer || { name: 'Customer' },
                                }
                                : null,
                        }
                        : {
                            actionType: 'Manager Approval',
                            description: app.reason || 'AI action awaiting review',
                            riskLevel: 'MEDIUM',
                            conversation: null,
                        },
                };
            });

            const combinedStandalone = unlinkedActions.map((act) => {
                const conv = act.conversationId ? convMap[act.conversationId] : null;
                const customer = conv ? customerMap[conv.customerId] : null;
                const mappedStatus =
                    act.status === 'EXECUTED' ? 'APPROVED' : act.status === 'FAILED' ? 'REJECTED' : act.status;

                return {
                    id: act.id,
                    organizationId: act.organizationId,
                    aiActionId: act.id,
                    status: mappedStatus,
                    reason: act.summary || act.title || null,
                    createdAt: act.createdAt,
                    resolvedAt: act.executedAt || null,
                    approver: null,
                    aiAction: {
                        ...act,
                        actionType: act.title || act.actionType || 'AI Escalation',
                        description:
                            act.summary ||
                            (typeof act.output === 'string'
                                ? act.output
                                : act.output?.reason || act.title || act.actionType),
                        conversation: conv
                            ? {
                                ...conv,
                                customer: customer || { name: 'Customer' },
                            }
                            : null,
                    },
                };
            });

            const combined = [...combinedApprovals, ...combinedStandalone].sort(
                (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
            );

            setApprovals(combined);
            await fetchPendingDrafts();
        } catch (error) {
            console.error('Error fetching approvals from Supabase:', error);
            try {
                const params = { limit: 50 };
                if (statusFilter !== 'ALL') params.status = statusFilter;
                const data = await leadflowService.getApprovals(params);
                setApprovals(data.items || []);
                await fetchPendingDrafts();
            } catch (err) {
                console.error('Service fallback error:', err);
                setErrorBanner(err?.response?.data?.error || err?.message || 'Failed to load approvals.');
            }
        } finally {
            if (!silent) setLoading(false);
        }
    }, [orgId, statusFilter, fetchPendingDrafts]);

    useEffect(() => {
        fetchApprovals();
    }, [fetchApprovals]);

    // Realtime subscription for ai_actions, approvals, and PENDING_APPROVAL draft messages
    useEffect(() => {
        if (!orgId) return;

        const channel = supabase
            .channel(`approvals-live-${orgId}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'ai_actions',
                    filter: `organizationId=eq.${orgId}`,
                },
                () => {
                    fetchApprovals({ silent: true });
                }
            )
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'approvals',
                    filter: `organizationId=eq.${orgId}`,
                },
                () => {
                    fetchApprovals({ silent: true });
                }
            )
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'messages',
                    filter: 'status=eq.PENDING_APPROVAL',
                },
                () => {
                    fetchPendingDrafts();
                }
            )
            .on(
                'postgres_changes',
                {
                    event: 'UPDATE',
                    schema: 'public',
                    table: 'messages',
                },
                (payload) => {
                    const convId = payload.new?.conversationId || payload.old?.conversationId;
                    if (!convId || orgConvIdsRef.current.has(convId)) {
                        fetchPendingDrafts();
                    }
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [orgId, fetchApprovals, fetchPendingDrafts]);

    const handleApproveDraft = async (draft) => {
        if (!draft || approvingDraftId) return;
        setApprovingDraftId(draft.id);
        setErrorBanner(null);

        try {
            const editedContent = draftTexts[draft.id];
            const hasEdited = editedContent !== undefined && editedContent.trim() !== (draft.content || '').trim();
            const isFollowup = Boolean(draft.metadata?.is_followup || draft.metadata?.isFollowup);

            await leadflowService.approveDraftMessage(draft.id, {
                ...(hasEdited ? { content: editedContent.trim() } : {}),
                is_followup: isFollowup,
            });

            setEditingDraftId(null);
            await fetchPendingDrafts();
        } catch (error) {
            console.error('Error approving outbound draft:', error);
            setErrorBanner(
                error?.response?.data?.error || error?.message || 'Failed to send approved draft via WF3.'
            );
        } finally {
            setApprovingDraftId(null);
        }
    };

    const handleApprove = async (id) => {
        setProcessing(id);
        setErrorBanner(null);
        try {
            await leadflowService.processApproval(id, 'APPROVED');
            await fetchApprovals({ silent: true });
        } catch (error) {
            console.error('Error approving:', error);
            setErrorBanner(error?.response?.data?.error || error?.message || 'Failed to approve action.');
        } finally {
            setProcessing(null);
        }
    };

    const handleReject = (id) => {
        setRejectReason('');
        setReasonModal(id);
    };

    const confirmReject = async () => {
        const id = reasonModal;
        setProcessing(id);
        setReasonModal(null);
        setErrorBanner(null);
        try {
            await leadflowService.processApproval(id, 'REJECTED', rejectReason || 'Rejected by manager');
            await fetchApprovals({ silent: true });
        } catch (error) {
            console.error('Error rejecting:', error);
            setErrorBanner(error?.response?.data?.error || error?.message || 'Failed to reject action.');
        } finally {
            setProcessing(null);
        }
    };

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

    const pendingCount = approvals.filter((a) => a.status === 'PENDING').length + pendingDrafts.length;
    const filters = ['ALL', 'PENDING', 'APPROVED', 'REJECTED'];

    return (
        <div className="lf-page-container" style={{ maxWidth: '1100px', margin: '0 auto' }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '24px' }}>
                <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
                        <div style={{
                            width: '32px', height: '32px', borderRadius: '8px',
                            background: 'var(--brand-gradient)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center'
                        }}>
                            <CheckSquare size={16} color="#fff" />
                        </div>
                        <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 700, color: 'var(--text-primary, #F5F6FA)' }}>
                            Approvals
                        </h1>
                        {pendingCount > 0 && (
                            <span style={{
                                fontSize: '11px', padding: '2px 10px', borderRadius: '12px',
                                background: 'rgba(251,191,36,0.15)', color: '#FBBF24', fontWeight: 700
                            }}>
                                {pendingCount} pending
                            </span>
                        )}
                    </div>
                    <p style={{ margin: '6px 0 0 0', fontSize: '13px', color: 'var(--text-muted, #888)' }}>
                        Review high-risk AI actions and pending outbound drafts synced live via Supabase Realtime
                    </p>
                </div>
                <button
                    onClick={() => fetchApprovals()}
                    style={{
                        padding: '8px 16px', minHeight: '40px', borderRadius: '8px', border: '1px solid var(--border-subtle, #333)',
                        background: 'transparent', color: 'var(--text-muted, #888)', fontSize: '12px',
                        fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px'
                    }}
                >
                    <RefreshCw size={14} /> Refresh
                </button>
            </div>

            {errorBanner && (
                <div style={{
                    marginBottom: '18px',
                    padding: '12px 16px',
                    borderRadius: '10px',
                    background: 'rgba(239, 68, 68, 0.12)',
                    border: '1px solid rgba(239, 68, 68, 0.35)',
                    color: '#FCA5A5',
                    fontSize: '13px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <AlertCircle size={15} /> {errorBanner}
                    </span>
                    <button
                        type="button"
                        onClick={() => setErrorBanner(null)}
                        style={{ background: 'transparent', border: 'none', color: '#FCA5A5', cursor: 'pointer' }}
                    >
                        <X size={15} />
                    </button>
                </div>
            )}

            {/* Pending Outbound Drafts (WF2 / WF3 Queue) */}
            {pendingDrafts.length > 0 && (
                <div style={{ marginBottom: '28px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                        <Send size={15} style={{ color: '#FBBF24' }} />
                        <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--text-primary, #F5F6FA)' }}>
                            Pending Outbound Drafts ({pendingDrafts.length})
                        </h2>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        {pendingDrafts.map((draft) => {
                            const isEditing = editingDraftId === draft.id;
                            const isSending = approvingDraftId === draft.id;
                            const currentText = draftTexts[draft.id] ?? draft.content ?? '';

                            return (
                                <div
                                    key={draft.id}
                                    style={{
                                        padding: '18px 20px',
                                        borderRadius: '12px',
                                        background: 'var(--bg-surface, #1E2025)',
                                        border: '1px solid rgba(251, 191, 36, 0.3)',
                                    }}
                                >
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            <span style={{
                                                padding: '3px 9px', borderRadius: '8px', fontSize: '11px', fontWeight: 600,
                                                background: 'rgba(251, 191, 36, 0.14)', color: '#FBBF24'
                                            }}>
                                                Outbound Draft
                                            </span>
                                            <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary, #F5F6FA)' }}>
                                                {draft.customerName}
                                            </span>
                                            <span style={{
                                                fontSize: '10px', padding: '2px 7px', borderRadius: '6px',
                                                background: 'rgba(128, 91, 231, 0.14)', color: '#9B7DF0', fontWeight: 600
                                            }}>
                                                {draft.channel}
                                            </span>
                                        </div>
                                        <span style={{ fontSize: '11px', color: 'var(--text-muted, #888)' }}>
                                            {getTimeAgo(draft.createdAt)}
                                        </span>
                                    </div>

                                    {isEditing ? (
                                        <textarea
                                            value={currentText}
                                            onChange={(e) => setDraftTexts((prev) => ({ ...prev, [draft.id]: e.target.value }))}
                                            rows={3}
                                            style={{
                                                width: '100%', padding: '10px 12px', borderRadius: '8px',
                                                border: '1px solid rgba(251, 191, 36, 0.45)',
                                                background: 'var(--bg-page, #111214)', color: 'var(--text-primary, #F5F6FA)',
                                                fontSize: '13px', fontFamily: 'inherit', boxSizing: 'border-box', marginBottom: '10px'
                                            }}
                                        />
                                    ) : (
                                        <div style={{
                                            padding: '10px 12px', borderRadius: '8px',
                                            background: 'rgba(255,255,255,0.03)',
                                            color: 'var(--text-primary, #F5F6FA)',
                                            fontSize: '13px', lineHeight: 1.5, marginBottom: '12px',
                                            whiteSpace: 'pre-wrap'
                                        }}>
                                            {currentText}
                                        </div>
                                    )}

                                    <div style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: '8px' }}>
                                        <button
                                            type="button"
                                            onClick={() => setEditingDraftId(isEditing ? null : draft.id)}
                                            disabled={isSending}
                                            style={{
                                                padding: '8px 14px', minHeight: '40px', borderRadius: '8px',
                                                border: '1px solid var(--border-subtle, #333)',
                                                background: 'transparent', color: 'var(--text-primary, #F5F6FA)',
                                                fontSize: '12px', fontWeight: 600, cursor: 'pointer',
                                                display: 'inline-flex', alignItems: 'center', gap: '6px'
                                            }}
                                        >
                                            <Edit3 size={13} />
                                            {isEditing ? 'Done Editing' : 'Edit Draft'}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleApproveDraft(draft)}
                                            disabled={isSending || !currentText.trim()}
                                            style={{
                                                padding: '8px 18px', minHeight: '40px', borderRadius: '8px', border: 'none',
                                                background: isSending ? 'rgba(52,211,153,0.3)' : 'linear-gradient(135deg, #10B981, #34D399)',
                                                color: '#fff', fontSize: '12px', fontWeight: 600,
                                                cursor: isSending ? 'not-allowed' : 'pointer',
                                                display: 'inline-flex', alignItems: 'center', gap: '6px'
                                            }}
                                        >
                                            {isSending ? <Loader2 className="spin" size={14} /> : <CheckCircle size={14} />}
                                            Approve & Send via {draft.channel}
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Status Filters */}
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '20px' }}>
                {filters.map((status) => (
                    <button
                        key={status}
                        onClick={() => setStatusFilter(status)}
                        style={{
                            padding: '8px 16px', minHeight: '38px', borderRadius: '16px', border: 'none',
                            fontSize: '12px', fontWeight: 600, cursor: 'pointer',
                            background: statusFilter === status
                                ? 'var(--brand-gradient)'
                                : 'rgba(255,255,255,0.06)',
                            color: statusFilter === status ? '#fff' : 'var(--text-muted, #888)',
                            transition: 'all 0.2s'
                        }}
                    >
                        {status === 'ALL' ? 'All' : STATUS_STYLES[status]?.label || status}
                    </button>
                ))}
            </div>

            {/* Approval List */}
            {loading ? (
                <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
                    <Loader2 className="spin" size={28} style={{ color: '#805BE7' }} />
                </div>
            ) : approvals.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--text-muted, #555)' }}>
                    <CheckSquare size={56} style={{ marginBottom: '16px', opacity: 0.2 }} />
                    <div style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-primary, #F5F6FA)', marginBottom: '6px' }}>
                        {statusFilter === 'PENDING' ? 'No pending approval actions' : 'No approvals found'}
                    </div>
                    <div style={{ fontSize: '13px' }}>
                        {statusFilter === 'PENDING' ? 'All caught up! High-risk AI actions needing review will appear here.' : 'Try a different filter.'}
                    </div>
                </div>
            ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {approvals.map((approval) => {
                        const StatusIcon = STATUS_STYLES[approval.status]?.icon || Clock;
                        return (
                            <div key={approval.id} style={{
                                padding: '20px', borderRadius: '12px',
                                background: 'var(--bg-surface, #1E2025)',
                                border: approval.status === 'PENDING'
                                    ? '1px solid rgba(251,191,36,0.2)'
                                    : '1px solid var(--border-subtle, #2a2a2a)',
                                transition: 'all 0.2s'
                            }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
                                    <div style={{ flex: '1 1 240px', minWidth: 0 }}>
                                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                                            <span style={{
                                                display: 'flex', alignItems: 'center', gap: '4px',
                                                padding: '3px 10px', borderRadius: '10px', fontSize: '11px',
                                                fontWeight: 600,
                                                background: STATUS_STYLES[approval.status]?.bg || 'rgba(107,114,128,0.12)',
                                                color: STATUS_STYLES[approval.status]?.text || '#9CA3AF'
                                            }}>
                                                <StatusIcon size={12} />
                                                {STATUS_STYLES[approval.status]?.label || approval.status}
                                            </span>
                                            {approval.aiAction?.riskLevel && (
                                                <span style={{
                                                    padding: '3px 8px', borderRadius: '8px', fontSize: '10px',
                                                    fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px',
                                                    background: RISK_STYLES[approval.aiAction.riskLevel]?.bg || 'rgba(107,114,128,0.12)',
                                                    color: RISK_STYLES[approval.aiAction.riskLevel]?.text || '#9CA3AF'
                                                }}>
                                                    <AlertTriangle size={10} />
                                                    {approval.aiAction.riskLevel} Risk
                                                </span>
                                            )}
                                            <span style={{ fontSize: '11px', color: 'var(--text-muted, #666)', marginLeft: 'auto' }}>
                                                {getTimeAgo(approval.createdAt)}
                                            </span>
                                        </div>

                                        <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary, #F5F6FA)', marginBottom: '4px' }}>
                                            {approval.aiAction?.actionType || 'AI Action'}
                                        </div>

                                        <div style={{ fontSize: '12px', color: 'var(--text-muted, #888)', lineHeight: 1.5, marginBottom: '8px' }}>
                                            {approval.aiAction?.description || approval.aiAction?.actionType || 'AI-generated action requiring approval'}
                                        </div>

                                        {approval.aiAction?.conversation && (
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-muted, #888)' }}>
                                                <MessageSquare size={12} />
                                                <span>Customer: <strong style={{ color: 'var(--text-primary, #F5F6FA)' }}>{approval.aiAction.conversation.customer?.name || 'Unknown'}</strong></span>
                                            </div>
                                        )}

                                        {approval.status !== 'PENDING' && (
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginTop: '8px', fontSize: '12px', color: 'var(--text-muted, #888)' }}>
                                                {approval.approver && (
                                                    <span>By: <strong style={{ color: 'var(--text-primary, #F5F6FA)' }}>{approval.approver.displayName}</strong></span>
                                                )}
                                                {approval.resolvedAt && (
                                                    <span>{new Date(approval.resolvedAt).toLocaleDateString()}</span>
                                                )}
                                                {approval.reason && (
                                                    <span>Reason: {approval.reason}</span>
                                                )}
                                            </div>
                                        )}
                                    </div>

                                    {approval.status === 'PENDING' && (
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                                            <button
                                                onClick={() => handleReject(approval.id)}
                                                disabled={processing === approval.id}
                                                style={{
                                                    padding: '8px 16px', minHeight: '40px', borderRadius: '8px', border: '1px solid rgba(239,68,68,0.3)',
                                                    background: 'transparent', color: '#EF4444', fontSize: '12px',
                                                    fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap'
                                                }}
                                            >
                                                Reject
                                            </button>
                                            <button
                                                onClick={() => handleApprove(approval.id)}
                                                disabled={processing === approval.id}
                                                style={{
                                                    padding: '8px 20px', minHeight: '40px', borderRadius: '8px', border: 'none',
                                                    background: processing === approval.id
                                                        ? 'rgba(52,211,153,0.3)' : 'linear-gradient(135deg, #10B981, #34D399)',
                                                    color: '#fff', fontSize: '12px', fontWeight: 600,
                                                    cursor: processing === approval.id ? 'not-allowed' : 'pointer',
                                                    display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap'
                                                }}
                                            >
                                                {processing === approval.id ? <Loader2 className="spin" size={14} /> : <CheckCircle size={14} />}
                                                Approve
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Reject Reason Modal */}
            {reasonModal && (
                <div style={{
                    position: 'fixed', inset: 0, zIndex: 1300, padding: '12px',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)'
                }} onClick={() => setReasonModal(null)}>
                    <div className="lf-modal-panel" style={{
                        width: '100%', maxWidth: '420px', maxHeight: '90dvh', overflowY: 'auto',
                        padding: '20px', borderRadius: '16px',
                        background: 'var(--bg-surface, #1E2025)',
                        border: '1px solid var(--border-subtle, #333)'
                    }} onClick={(e) => e.stopPropagation()}>
                        <h3 style={{ margin: '0 0 16px 0', fontSize: '16px', fontWeight: 700, color: 'var(--text-primary, #F5F6FA)' }}>
                            Reason for Rejection
                        </h3>
                        <textarea
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            placeholder="Explain why this action is being rejected..."
                            rows={4}
                            style={{
                                width: '100%', padding: '10px 14px', borderRadius: '8px',
                                border: '1px solid var(--border-subtle, #333)',
                                background: 'var(--bg-input, #262626)',
                                color: 'var(--text-primary, #F5F6FA)',
                                fontSize: '13px', outline: 'none', resize: 'vertical',
                                boxSizing: 'border-box', fontFamily: 'inherit'
                            }}
                        />
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'flex-end', marginTop: '16px' }}>
                            <button onClick={() => setReasonModal(null)}
                                style={{
                                    padding: '8px 16px', minHeight: '40px', borderRadius: '8px',
                                    border: '1px solid var(--border-subtle, #333)',
                                    background: 'transparent', color: 'var(--text-muted, #888)',
                                    fontSize: '12px', fontWeight: 600, cursor: 'pointer'
                                }}>
                                Cancel
                            </button>
                            <button onClick={confirmReject}
                                style={{
                                    padding: '8px 20px', minHeight: '40px', borderRadius: '8px', border: 'none',
                                    background: '#EF4444', color: '#fff',
                                    fontSize: '12px', fontWeight: 600, cursor: 'pointer'
                                }}>
                                Reject
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <style>{`
                @keyframes lf-spin { to { transform: rotate(360deg); } }
                .spin { animation: lf-spin 1s linear infinite; }
            `}</style>
        </div>
    );
}

export default ApprovalsPage;
