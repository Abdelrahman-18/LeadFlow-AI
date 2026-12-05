import { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import { useAuth } from '../context/AuthContext';
import leadflowService from '../services/leadflowService';
import { getActiveOrganizationId } from '../utils/organization';
import { stripMarkdown } from '../utils/stripMarkdown';
import {
    MessageSquare, DollarSign, Target, CheckSquare,
    Activity, Zap, ArrowRight, Loader2, Calendar, ChevronDown,
    AlertTriangle, AlertCircle, RefreshCw, Bot, UserCheck, Sparkles, CheckCircle
} from 'lucide-react';

// Design-system tokens (fallbacks match the dark palette in index.css)
const SURFACE = 'var(--bg-surface, #1E2025)';
const BORDER = 'var(--border, #34363E)';
const TEXT_PRIMARY = 'var(--text-primary, #F5F6FA)';
const TEXT_SECONDARY = 'var(--text-secondary, #A9ADB8)';
const PRIMARY = 'var(--primary, #805BE7)';
const ACCENT_YELLOW = 'var(--accent-yellow, #E6B84D)';

const TIME_RANGES = ['24H', '7D', '30D', 'All Time'];

// Currency formatter for Egyptian Pounds (EGP)
const formatEGP = (amount) => {
    const num = Number(amount) || 0;
    return `EGP ${num.toLocaleString('en-US', {
        minimumFractionDigits: num % 1 !== 0 ? 2 : 0,
        maximumFractionDigits: 2
    })}`;
};

/**
 * Returns sender role pill metadata and avatar styling for Recent Activity rows.
 */
function getSenderRoleMeta(rawSender) {
    const sender = String(rawSender || 'CUSTOMER').toUpperCase().trim();

    if (sender === 'AI' || sender === 'BOT' || sender === 'AI_ASSISTANT') {
        return {
            key: 'AI',
            label: 'AI Agent',
            pillBg: 'rgba(128, 91, 231, 0.16)',
            pillBorder: '1px solid rgba(128, 91, 231, 0.38)',
            pillColor: '#B89FF8',
            avatarBg: 'rgba(128, 91, 231, 0.18)',
            avatarBorder: '1px solid rgba(128, 91, 231, 0.42)',
            avatarColor: '#A78BFA',
            Icon: Bot,
        };
    }

    if (sender === 'HUMAN' || sender === 'SALES_REP' || sender === 'MANAGER' || sender === 'AGENT') {
        return {
            key: 'HUMAN',
            label: 'Manager',
            pillBg: 'rgba(16, 185, 129, 0.14)',
            pillBorder: '1px solid rgba(16, 185, 129, 0.36)',
            pillColor: '#34D399',
            avatarBg: 'rgba(16, 185, 129, 0.15)',
            avatarBorder: '1px solid rgba(16, 185, 129, 0.38)',
            avatarColor: '#34D399',
            Icon: UserCheck,
        };
    }

    if (sender === 'SYSTEM') {
        return {
            key: 'SYSTEM',
            label: 'System',
            pillBg: 'rgba(148, 163, 184, 0.14)',
            pillBorder: '1px solid rgba(148, 163, 184, 0.3)',
            pillColor: '#CBD5E1',
            avatarBg: 'rgba(148, 163, 184, 0.14)',
            avatarBorder: '1px solid rgba(148, 163, 184, 0.3)',
            avatarColor: '#CBD5E1',
            Icon: Sparkles,
        };
    }

    return {
        key: 'CUSTOMER',
        label: 'Customer',
        pillBg: 'rgba(56, 189, 248, 0.12)',
        pillBorder: '1px solid rgba(56, 189, 248, 0.3)',
        pillColor: '#7DD3FC',
        avatarBg: 'rgba(56, 189, 248, 0.14)',
        avatarBorder: '1px solid rgba(56, 189, 248, 0.32)',
        avatarColor: '#7DD3FC',
        Icon: null,
    };
}

function mapActionToAlertCard(act) {
    const risk = String(act.riskLevel || 'LOW').toUpperCase();
    const isHigh = risk === 'HIGH' || risk === 'CRITICAL';
    const isMedium = risk === 'MEDIUM';
    const rawText = act.summary || act.title || `${act.actionType} (${act.status})`;

    return {
        id: act.id,
        title: act.title ? stripMarkdown(act.title) : null,
        text: stripMarkdown(rawText),
        actionText: act.status === 'PENDING' ? 'Review Approval' : 'View Inbox',
        path: act.status === 'PENDING' ? '/approvals' : '/conversations',
        icon: isHigh ? AlertCircle : isMedium ? AlertTriangle : Zap,
        iconColor: isHigh ? '#EF4444' : isMedium ? ACCENT_YELLOW : '#10B981',
        dotColor: isHigh ? '#EF4444' : isMedium ? ACCENT_YELLOW : '#10B981',
        bgIcon: isHigh
            ? 'rgba(239, 68, 68, 0.14)'
            : isMedium
                ? 'rgba(230, 184, 77, 0.14)'
                : 'rgba(16, 185, 129, 0.14)',
    };
}

function HomePage() {
    const navigate = useNavigate();
    const { user: authUser } = useAuth();
    const orgId = getActiveOrganizationId(authUser);

    const [user, setUser] = useState(null);
    const [metrics, setMetrics] = useState({
        totalConversations: 0,
        ordersCount: 0,
        totalSales: 0,
        averageOrderValue: 0,
        pipelineRevenue: 0,
        winRate: 0,
        pendingApprovals: 0,
    });
    const [recentActivity, setRecentActivity] = useState([]);
    const [liveAlerts, setLiveAlerts] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [timeRange, setTimeRange] = useState('All Time');
    const [isTimeMenuOpen, setIsTimeMenuOpen] = useState(false);

    const dropdownRef = useRef(null);
    const orgConvIdsRef = useRef(new Set());

    // Close custom dropdown when clicking outside
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
                setIsTimeMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    useEffect(() => {
        if (authUser) {
            setUser(authUser);
            return;
        }
        const userData = localStorage.getItem('user');
        if (userData) {
            try {
                setUser(JSON.parse(userData));
            } catch (e) {
                console.error('Error parsing user data:', e);
            }
        }
    }, [authUser]);

    // Fetch org-scoped + timeframe-scoped dashboard metrics, activity, and AI alerts
    const fetchDashboardData = useCallback(async ({ silent = false } = {}) => {
        if (!silent) setLoading(true);
        setError(null);

        try {
            const data = await leadflowService.getDashboard({ timeRange });
            const m = data?.metrics || {};

            setMetrics({
                totalConversations: Number(m.totalConversations) || 0,
                ordersCount: Number(m.ordersCount) || 0,
                totalSales: Number(m.totalSales ?? m.totalRevenue) || 0,
                averageOrderValue: Number(m.averageOrderValue) || 0,
                pipelineRevenue: Number(m.pipelineRevenue ?? m.potentialRevenue) || 0,
                winRate: Number(m.winRate) || 0,
                pendingApprovals: Number(m.pendingApprovals) || 0,
            });

            const activityList = Array.isArray(data?.recentActivity)
                ? data.recentActivity.map((item) => ({
                    ...item,
                    senderType: item.senderType || item.type || 'CUSTOMER',
                }))
                : [];
            setRecentActivity(activityList);

            // Track org conversation IDs for Realtime message filtering
            activityList.forEach((item) => {
                if (item.conversationId) orgConvIdsRef.current.add(item.conversationId);
            });

            if (Array.isArray(data?.alerts)) {
                setLiveAlerts(data.alerts.map(mapActionToAlertCard));
            } else {
                const rawRange = String(timeRange || 'All Time').trim().toUpperCase();
                const sinceIso =
                    rawRange === '24H'
                        ? new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
                        : rawRange === '7D'
                            ? new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
                            : rawRange === '30D'
                                ? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
                                : null;

                let actQuery = supabase
                    .from('ai_actions')
                    .select('id, actionType, riskLevel, status, title, summary, createdAt')
                    .eq('organizationId', orgId)
                    .order('createdAt', { ascending: false })
                    .limit(5);

                if (sinceIso) {
                    actQuery = actQuery.gte('createdAt', sinceIso);
                }

                const { data: actionsData } = await actQuery;
                setLiveAlerts((actionsData || []).map(mapActionToAlertCard));
            }
        } catch (err) {
            console.error('Error fetching dashboard metrics:', err);
            setError(err?.response?.data?.error || err?.message || 'Failed to load live dashboard metrics.');
        } finally {
            if (!silent) setLoading(false);
        }
    }, [orgId, timeRange]);

    useEffect(() => {
        fetchDashboardData();
    }, [fetchDashboardData]);

    // Realtime dashboard updates for org-scoped tables + messages (preserving senderType)
    useEffect(() => {
        if (!orgId) return;

        supabase
            .from('conversations')
            .select('id')
            .eq('organizationId', orgId)
            .then(({ data }) => {
                if (data) {
                    orgConvIdsRef.current = new Set(data.map((c) => c.id));
                }
            });

        const channel = supabase
            .channel(`home-live-${orgId}`)
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'conversations', filter: `organizationId=eq.${orgId}` },
                (payload) => {
                    if (payload.new?.id) orgConvIdsRef.current.add(payload.new.id);
                    fetchDashboardData({ silent: true });
                }
            )
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'leads', filter: `organizationId=eq.${orgId}` },
                () => fetchDashboardData({ silent: true })
            )
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'orders', filter: `organizationId=eq.${orgId}` },
                () => fetchDashboardData({ silent: true })
            )
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'revenue_opportunities', filter: `organizationId=eq.${orgId}` },
                () => fetchDashboardData({ silent: true })
            )
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'ai_actions', filter: `organizationId=eq.${orgId}` },
                () => fetchDashboardData({ silent: true })
            )
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'approvals', filter: `organizationId=eq.${orgId}` },
                () => fetchDashboardData({ silent: true })
            )
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'messages' },
                (payload) => {
                    const convId = payload.new?.conversationId || payload.old?.conversationId;
                    if (!convId || orgConvIdsRef.current.has(convId)) {
                        fetchDashboardData({ silent: true });
                    }
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [orgId, fetchDashboardData]);

    // Interactive 4-card metric grid strictly bound to live org-scoped data
    const metricCards = [
        {
            label: 'Total Conversations',
            value: metrics.totalConversations.toLocaleString(),
            subLabel: `${metrics.ordersCount} ${metrics.ordersCount === 1 ? 'order' : 'orders'} in ${timeRange}`,
            icon: MessageSquare,
            path: '/conversations',
        },
        {
            label: 'Pipeline Revenue',
            value: formatEGP(metrics.pipelineRevenue),
            subLabel: `Sales: ${formatEGP(metrics.totalSales)}`,
            icon: DollarSign,
            path: '/opportunities',
        },
        {
            label: 'Avg. Win Rate',
            value: `${metrics.winRate}%`,
            subLabel: `AOV: ${formatEGP(metrics.averageOrderValue)}`,
            icon: Target,
            path: '/analytics',
        },
        {
            label: 'Pending Approvals',
            value: String(metrics.pendingApprovals),
            trend: metrics.pendingApprovals > 0 ? 'Action needed' : null,
            subLabel: metrics.pendingApprovals === 0 ? 'All caught up' : 'Awaiting review',
            icon: CheckSquare,
            path: '/approvals',
        },
    ];

    return (
        <div className="lf-home-container">
            {/* Header: Greeting + Functional Global Time Context Filter */}
            <div className="lf-header-row">
                <div>
                    <h1 style={{
                        fontSize: '26px', fontWeight: 700, margin: '0 0 6px 0',
                        color: TEXT_PRIMARY
                    }}>
                        Welcome back{user ? `, ${user.displayName || user.name}` : ''}
                    </h1>
                    <p style={{ margin: 0, fontSize: '14px', color: TEXT_SECONDARY }}>
                        Here's your revenue operations overview ({timeRange})
                    </p>
                </div>

                {/* Functional Time Range Dropdown with Button Label */}
                <div className="lf-time-dropdown-container" ref={dropdownRef}>
                    <button
                        type="button"
                        className="lf-time-filter-btn"
                        onClick={() => setIsTimeMenuOpen((prev) => !prev)}
                        aria-haspopup="listbox"
                        aria-expanded={isTimeMenuOpen}
                    >
                        <Calendar size={15} style={{ color: ACCENT_YELLOW }} />
                        <span>{timeRange}</span>
                        <ChevronDown
                            size={14}
                            style={{
                                color: TEXT_SECONDARY,
                                transform: isTimeMenuOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                                transition: 'transform 0.2s ease'
                            }}
                        />
                    </button>

                    {isTimeMenuOpen && (
                        <div className="lf-time-dropdown-menu" role="listbox">
                            {TIME_RANGES.map((range) => (
                                <button
                                    key={range}
                                    type="button"
                                    role="option"
                                    aria-selected={timeRange === range}
                                    className={`lf-time-option ${timeRange === range ? 'active' : ''}`}
                                    onClick={() => {
                                        setTimeRange(range);
                                        setIsTimeMenuOpen(false);
                                    }}
                                >
                                    <span>{range}</span>
                                    {timeRange === range && (
                                        <span className="lf-time-option-dot" />
                                    )}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {loading ? (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '80px', gap: '14px' }}>
                    <Loader2 className="spin" size={34} style={{ color: PRIMARY }} />
                    <span style={{ fontSize: '13px', color: TEXT_SECONDARY }}>Fetching live Supabase metrics...</span>
                </div>
            ) : (
                <>
                    {error && (
                        <div className="lf-error-banner" role="alert">
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <AlertCircle size={18} style={{ color: '#EF4444', flexShrink: 0 }} />
                                <span>
                                    <strong>Database Notice:</strong> {error}
                                </span>
                            </div>
                            <button
                                type="button"
                                onClick={() => fetchDashboardData()}
                                className="lf-retry-btn"
                            >
                                <RefreshCw size={13} />
                                <span>Retry</span>
                            </button>
                        </div>
                    )}

                    {/* Interactive 4-Card Metric Grid */}
                    <div className="lf-metric-grid">
                        {metricCards.map((card) => {
                            const Icon = card.icon;
                            return (
                                <button
                                    key={card.label}
                                    type="button"
                                    className="lf-metric-card"
                                    onClick={() => navigate(card.path)}
                                >
                                    <div className="lf-metric-top">
                                        <div className="lf-metric-icon">
                                            <Icon size={20} style={{ color: ACCENT_YELLOW }} />
                                        </div>
                                        {card.trend ? (
                                            <span className="lf-metric-trend">
                                                <AlertCircle size={12} />
                                                {card.trend}
                                            </span>
                                        ) : (
                                            <ArrowRight size={14} className="lf-metric-arrow" />
                                        )}
                                    </div>
                                    <div className="lf-metric-value">{card.value}</div>
                                    <div className="lf-metric-label">{card.label}</div>
                                    {card.subLabel && (
                                        <div style={{ fontSize: '11px', color: PRIMARY, marginTop: '4px', fontWeight: 500 }}>
                                            {card.subLabel}
                                        </div>
                                    )}
                                </button>
                            );
                        })}
                    </div>

                    {/* Dashboard Panels: Recent Activity + AI Alerts Feed */}
                    <div className="lf-dashboard-panels">
                        {/* Recent Activity */}
                        <div
                            className="lf-panel-card"
                            style={{
                                padding: '22px', borderRadius: '14px',
                                background: SURFACE,
                                border: `1px solid ${BORDER}`
                            }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
                                <Activity size={16} style={{ color: PRIMARY }} />
                                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: TEXT_PRIMARY }}>
                                    Recent Activity
                                </h3>
                            </div>
                            {recentActivity?.length > 0 ? (
                                <div className="lf-activity-list">
                                    {recentActivity.slice(0, 5).map((activity, idx) => {
                                        const roleMeta = getSenderRoleMeta(activity.senderType || activity.type);
                                        const RoleAvatarIcon = roleMeta.Icon;
                                        const cleanPreview = stripMarkdown(activity.message || '');
                                        const showCustomerAvatarImg = roleMeta.key === 'CUSTOMER' && Boolean(activity.avatarUrl);

                                        return (
                                            <div
                                                key={activity.id || idx}
                                                className="lf-activity-row"
                                                onClick={() => navigate('/conversations')}
                                            >
                                                <div
                                                    style={{
                                                        width: '32px',
                                                        height: '32px',
                                                        borderRadius: '9px',
                                                        minWidth: '32px',
                                                        background: showCustomerAvatarImg
                                                            ? `url(${activity.avatarUrl}) center/cover`
                                                            : roleMeta.avatarBg,
                                                        border: roleMeta.avatarBorder,
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        color: roleMeta.avatarColor,
                                                        fontWeight: 700,
                                                        fontSize: '12px',
                                                        marginTop: '1px',
                                                    }}
                                                    title={`${activity.customerName || 'Contact'} (${roleMeta.label})`}
                                                >
                                                    {!showCustomerAvatarImg && (
                                                        RoleAvatarIcon
                                                            ? <RoleAvatarIcon size={15} />
                                                            : (activity.customerName?.charAt(0)?.toUpperCase() || '?')
                                                    )}
                                                </div>

                                                <div style={{ flex: 1, minWidth: 0, maxWidth: '100%', overflow: 'hidden' }}>
                                                    <div style={{
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '7px',
                                                        marginBottom: '3px',
                                                        flexWrap: 'wrap',
                                                        minWidth: 0
                                                    }}>
                                                        <span style={{
                                                            fontSize: '12.5px',
                                                            fontWeight: 600,
                                                            color: TEXT_PRIMARY,
                                                            whiteSpace: 'nowrap',
                                                            overflow: 'hidden',
                                                            textOverflow: 'ellipsis',
                                                            maxWidth: '180px'
                                                        }}>
                                                            {activity.customerName || 'Unknown'}
                                                        </span>
                                                        <span
                                                            className="lf-sender-pill"
                                                            style={{
                                                                background: roleMeta.pillBg,
                                                                border: roleMeta.pillBorder,
                                                                color: roleMeta.pillColor,
                                                            }}
                                                        >
                                                            {roleMeta.label}
                                                        </span>
                                                    </div>
                                                    <div className="lf-activity-preview">
                                                        {cleanPreview}
                                                    </div>
                                                </div>

                                                <span style={{
                                                    fontSize: '10.5px',
                                                    color: TEXT_SECONDARY,
                                                    whiteSpace: 'nowrap',
                                                    flexShrink: 0,
                                                    marginTop: '2px'
                                                }}>
                                                    {activity.time ? new Date(activity.time).toLocaleDateString() : ''}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : (
                                <div style={{ padding: '30px 0', textAlign: 'center', color: TEXT_SECONDARY, fontSize: '13px' }}>
                                    No recent activity in {timeRange}
                                </div>
                            )}
                        </div>

                        {/* AI Insights & Alerts Feed */}
                        <div
                            className="lf-panel-card"
                            style={{
                                padding: '22px', borderRadius: '14px',
                                background: SURFACE,
                                border: `1px solid ${BORDER}`
                            }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <Zap size={16} style={{ color: ACCENT_YELLOW }} />
                                    <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: TEXT_PRIMARY }}>
                                        Alerts
                                    </h3>
                                </div>
                                <span style={{
                                    fontSize: '11px',
                                    fontWeight: 600,
                                    color: PRIMARY,
                                    background: 'rgba(128, 91, 231, 0.12)',
                                    padding: '3px 8px',
                                    borderRadius: '6px'
                                }}>
                                    AI Insights
                                </span>
                            </div>

                            {liveAlerts.length > 0 ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                    {liveAlerts.map((alert) => {
                                        const AlertIcon = alert.icon;
                                        return (
                                            <div key={alert.id} className="lf-alert-card">
                                                <div className="lf-alert-body">
                                                    <div className="lf-alert-icon-wrap" style={{ background: alert.bgIcon }}>
                                                        <span className="lf-alert-dot" style={{ backgroundColor: alert.dotColor }} />
                                                        <AlertIcon size={15} style={{ color: alert.iconColor }} />
                                                    </div>
                                                    <div className="lf-alert-copy">
                                                        {alert.title && alert.title !== alert.text && (
                                                            <div className="lf-alert-title">{alert.title}</div>
                                                        )}
                                                        <p className="lf-alert-text">
                                                            {alert.text}
                                                        </p>
                                                    </div>
                                                </div>
                                                <div className="lf-alert-footer">
                                                    <button
                                                        type="button"
                                                        className="lf-alert-action-btn"
                                                        onClick={() => navigate(alert.path)}
                                                    >
                                                        <span>{alert.actionText}</span>
                                                        <ArrowRight size={13} />
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : (
                                <div style={{
                                    padding: '28px 16px',
                                    borderRadius: '12px',
                                    background: 'rgba(255, 255, 255, 0.02)',
                                    border: `1px solid ${BORDER}`,
                                    textAlign: 'center',
                                    color: TEXT_SECONDARY,
                                    fontSize: '13px',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    gap: '8px'
                                }}>
                                    <CheckCircle size={22} style={{ color: '#10B981', opacity: 0.85 }} />
                                    <span>No escalations or alerts in {timeRange}.</span>
                                </div>
                            )}
                        </div>
                    </div>
                </>
            )}

            <style>{`
                @keyframes lf-spin { to { transform: rotate(360deg); } }
                .spin { animation: lf-spin 1s linear infinite; }

                .lf-home-container {
                    width: 100%;
                    max-width: 1240px;
                    min-width: 0;
                    margin: 0 auto;
                    padding: 8px 12px 24px;
                    box-sizing: border-box;
                }

                /* Header row with time filter */
                .lf-header-row {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    gap: 16px;
                    margin-bottom: 28px;
                    flex-wrap: wrap;
                }
                .lf-time-dropdown-container {
                    position: relative;
                }
                .lf-time-filter-btn {
                    display: inline-flex;
                    align-items: center;
                    gap: 8px;
                    padding: 9px 14px;
                    border-radius: 10px;
                    background: ${SURFACE};
                    border: 1px solid ${BORDER};
                    color: ${TEXT_PRIMARY};
                    font-size: 13px;
                    font-weight: 600;
                    font-family: inherit;
                    cursor: pointer;
                    transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
                }
                .lf-time-filter-btn:hover {
                    border-color: ${PRIMARY};
                    background: var(--bg-hover, #2A2C33);
                }
                .lf-time-dropdown-menu {
                    position: absolute;
                    right: 0;
                    top: calc(100% + 6px);
                    min-width: 150px;
                    background: ${SURFACE};
                    border: 1px solid ${BORDER};
                    border-radius: 10px;
                    padding: 6px;
                    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
                    z-index: 50;
                    display: flex;
                    flex-direction: column;
                    gap: 2px;
                }
                .lf-time-option {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    width: 100%;
                    padding: 8px 10px;
                    border: none;
                    border-radius: 7px;
                    background: transparent;
                    color: ${TEXT_SECONDARY};
                    font-size: 13px;
                    font-weight: 500;
                    font-family: inherit;
                    cursor: pointer;
                    text-align: left;
                    transition: background 0.15s ease, color 0.15s ease;
                }
                .lf-time-option:hover {
                    background: var(--bg-hover, #2A2C33);
                    color: ${TEXT_PRIMARY};
                }
                .lf-time-option.active {
                    background: rgba(128, 91, 231, 0.14);
                    color: ${TEXT_PRIMARY};
                    font-weight: 600;
                }
                .lf-time-option-dot {
                    width: 6px;
                    height: 6px;
                    border-radius: 50%;
                    background: ${ACCENT_YELLOW};
                }

                /* Error Alert Banner */
                .lf-error-banner {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 16px;
                    padding: 12px 18px;
                    border-radius: 12px;
                    background: rgba(239, 68, 68, 0.1);
                    border: 1px solid rgba(239, 68, 68, 0.35);
                    color: #F87171;
                    font-size: 13px;
                    margin-bottom: 22px;
                    flex-wrap: wrap;
                }
                .lf-retry-btn {
                    display: inline-flex;
                    align-items: center;
                    gap: 6px;
                    padding: 6px 14px;
                    border-radius: 8px;
                    background: rgba(239, 68, 68, 0.2);
                    border: 1px solid rgba(239, 68, 68, 0.5);
                    color: #FFFFFF;
                    font-size: 12px;
                    font-weight: 600;
                    cursor: pointer;
                    transition: all 0.15s ease;
                    font-family: inherit;
                    white-space: nowrap;
                }
                .lf-retry-btn:hover {
                    background: #EF4444;
                    color: #FFFFFF;
                }

                /* 4-Card Metric Grid */
                .lf-metric-grid {
                    display: grid;
                    grid-template-columns: repeat(4, minmax(0, 1fr));
                    gap: 16px;
                    margin-bottom: 24px;
                    width: 100%;
                    max-width: 100%;
                    min-width: 0;
                }
                .lf-metric-card {
                    display: flex;
                    flex-direction: column;
                    min-width: 0;
                    box-sizing: border-box;
                    padding: 20px 22px;
                    border-radius: 14px;
                    background: ${SURFACE};
                    border: 1px solid ${BORDER};
                    cursor: pointer;
                    text-align: left;
                    font: inherit;
                    transition: border-color 0.2s ease, transform 0.2s ease;
                    width: 100%;
                }
                .lf-metric-card:hover {
                    border-color: ${PRIMARY};
                    transform: translateY(-2px);
                }
                .lf-metric-card:focus-visible {
                    outline: 2px solid ${PRIMARY};
                    outline-offset: 2px;
                }
                .lf-metric-top {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    margin-bottom: 14px;
                    width: 100%;
                }
                .lf-metric-icon {
                    width: 42px;
                    height: 42px;
                    min-width: 42px;
                    border-radius: 12px;
                    background: rgba(230, 184, 77, 0.12);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }
                .lf-metric-arrow {
                    color: ${TEXT_SECONDARY};
                    transition: color 0.15s ease, transform 0.15s ease;
                }
                .lf-metric-card:hover .lf-metric-arrow {
                    color: ${TEXT_PRIMARY};
                    transform: translateX(2px);
                }
                .lf-metric-trend {
                    display: inline-flex;
                    align-items: center;
                    gap: 4px;
                    font-size: 11px;
                    font-weight: 600;
                    color: ${ACCENT_YELLOW};
                    background: rgba(230, 184, 77, 0.12);
                    padding: 3px 8px;
                    border-radius: 6px;
                }
                .lf-metric-value {
                    font-size: 24px;
                    font-weight: 700;
                    line-height: 1.2;
                    color: ${TEXT_PRIMARY};
                    margin-bottom: 4px;
                    overflow-wrap: anywhere;
                }
                .lf-metric-label {
                    font-size: 13px;
                    color: ${TEXT_SECONDARY};
                }

                /* Panels */
                .lf-dashboard-panels {
                    display: grid;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                    gap: 20px;
                    align-items: start;
                    width: 100%;
                    max-width: 100%;
                    min-width: 0;
                }
                .lf-panel-card {
                    min-width: 0;
                    width: 100%;
                    max-width: 100%;
                    box-sizing: border-box;
                    overflow: hidden;
                }
                .lf-activity-list {
                    display: flex;
                    flex-direction: column;
                    gap: 8px;
                    min-width: 0;
                    width: 100%;
                    max-width: 100%;
                }

                /* Recent Activity Rows & Sender Role Pills */
                .lf-activity-row {
                    display: flex;
                    gap: 11px;
                    align-items: flex-start;
                    padding: 10px 12px;
                    border-radius: 10px;
                    background: transparent;
                    cursor: pointer;
                    min-width: 0;
                    width: 100%;
                    max-width: 100%;
                    box-sizing: border-box;
                    transition: background 0.15s ease;
                }
                .lf-activity-preview {
                    font-size: 12px;
                    color: ${TEXT_SECONDARY};
                    line-height: 1.45;
                    display: -webkit-box;
                    -webkit-line-clamp: 2;
                    -webkit-box-orient: vertical;
                    overflow: hidden;
                    overflow-wrap: anywhere;
                    word-break: break-word;
                    max-width: 100%;
                }
                .lf-activity-row:hover {
                    background: var(--bg-hover, #2A2C33);
                }
                .lf-sender-pill {
                    display: inline-flex;
                    align-items: center;
                    padding: 1px 7px;
                    border-radius: 999px;
                    font-size: 10px;
                    font-weight: 600;
                    letter-spacing: 0.01em;
                    line-height: 1.45;
                    white-space: nowrap;
                }

                /* Vertical Stack Alerts Card Feed */
                .lf-alert-card {
                    display: flex;
                    flex-direction: column;
                    align-items: stretch;
                    gap: 12px;
                    padding: 16px;
                    border-radius: 12px;
                    background: rgba(255, 255, 255, 0.02);
                    border: 1px solid ${BORDER};
                    transition: background-color 0.15s ease, border-color 0.15s ease;
                }
                .lf-alert-card:hover {
                    background: var(--bg-hover, #2A2C33);
                    border-color: rgba(128, 91, 231, 0.4);
                }
                .lf-alert-body {
                    display: flex;
                    align-items: flex-start;
                    gap: 12px;
                    width: 100%;
                    min-width: 0;
                }
                .lf-alert-icon-wrap {
                    width: 32px;
                    height: 32px;
                    min-width: 32px;
                    border-radius: 9px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    position: relative;
                    margin-top: 1px;
                }
                .lf-alert-dot {
                    width: 6px;
                    height: 6px;
                    border-radius: 50%;
                    position: absolute;
                    top: -1px;
                    right: -1px;
                }
                .lf-alert-copy {
                    flex: 1;
                    min-width: 0;
                }
                .lf-alert-title {
                    font-size: 13px;
                    font-weight: 700;
                    color: ${TEXT_PRIMARY};
                    margin: 0 0 4px 0;
                    line-height: 1.35;
                    overflow-wrap: anywhere;
                }
                .lf-alert-text {
                    margin: 0;
                    font-size: 13px;
                    font-weight: 500;
                    color: ${TEXT_PRIMARY};
                    opacity: 0.92;
                    line-height: 1.48;
                    overflow-wrap: anywhere;
                    word-break: break-word;
                }
                .lf-alert-footer {
                    display: flex;
                    align-items: center;
                    justify-content: flex-end;
                    width: 100%;
                }
                .lf-alert-action-btn {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    gap: 6px;
                    padding: 8px 14px;
                    border-radius: 8px;
                    border: 1px solid rgba(128, 91, 231, 0.38);
                    background: rgba(128, 91, 231, 0.14);
                    color: #B89FF8;
                    font-size: 12px;
                    font-weight: 600;
                    white-space: nowrap;
                    cursor: pointer;
                    transition: all 0.15s ease;
                    flex-shrink: 0;
                    font-family: inherit;
                }
                .lf-alert-action-btn:hover {
                    background: ${PRIMARY};
                    color: #FFFFFF;
                    border-color: ${PRIMARY};
                    transform: translateX(1px);
                }

                @media (max-width: 1100px) {
                    .lf-metric-grid {
                        grid-template-columns: repeat(2, minmax(0, 1fr));
                    }
                    .lf-dashboard-panels {
                        grid-template-columns: minmax(0, 1fr);
                    }
                }
                @media (max-width: 768px) {
                    .lf-time-filter-btn {
                        min-height: 40px;
                    }
                    .lf-time-dropdown-item {
                        min-height: 40px;
                    }
                }
                @media (max-width: 640px) {
                    .lf-home-container {
                        padding: 0 0 16px;
                    }
                    .lf-header-row {
                        flex-direction: column;
                        align-items: flex-start;
                    }
                    .lf-time-dropdown-menu {
                        left: 0;
                        right: auto;
                        max-width: calc(100vw - 32px);
                    }
                    .lf-metric-grid {
                        grid-template-columns: minmax(0, 1fr);
                    }
                    .lf-alert-action-btn {
                        width: 100%;
                    }
                }
            `}</style>
        </div>
    );
}

export default HomePage;
