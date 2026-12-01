import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../supabaseClient';
import { useAuth } from '../context/AuthContext';
import leadflowService from '../services/leadflowService';
import { getActiveOrganizationId } from '../utils/organization';
import {
    Puzzle, MessageSquare, Globe, Mail, Database,
    Bot, Send, ExternalLink, Loader2, AlertCircle
} from 'lucide-react';

const BASE_INTEGRATIONS = [
    {
        id: 'n8nAiEngine',
        name: 'n8n AI Engine (WF1–WF5)',
        description: 'Automated inbound qualification, follow-ups, outbound dispatch, pgvector knowledge ingestion, and owner AI assistant.',
        icon: Bot,
        color: '#805BE7',
        bgGradient: 'var(--brand-gradient)',
        connected: true,
        category: 'ai',
        docsUrl: '/docs',
    },
    {
        id: 'telegram',
        name: 'Telegram Bot',
        description: 'Receive inbound Telegram customer messages via WF1 and dispatch live human/AI replies via WF3.',
        icon: Send,
        color: '#229ED9',
        bgGradient: 'linear-gradient(135deg, #2AABEE, #229ED9)',
        connected: true,
        category: 'messaging',
        docsUrl: '/docs',
    },
    {
        id: 'messenger',
        name: 'Facebook Messenger',
        description: 'Connect your Facebook Page to receive and respond to Messenger customers through WF1 and WF3.',
        icon: MessageSquare,
        color: '#1877F2',
        bgGradient: 'linear-gradient(135deg, #1877F2, #0D65D9)',
        connected: false,
        category: 'messaging',
        docsUrl: '/docs',
    },
    {
        id: 'instagram',
        name: 'Instagram Direct',
        description: 'Manage Instagram Direct messages and comments from within LeadFlow.',
        icon: Globe,
        color: '#E4405F',
        bgGradient: 'linear-gradient(135deg, #E4405F, #C13584)',
        connected: false,
        category: 'messaging',
        docsUrl: '/docs',
    },
    {
        id: 'email',
        name: 'Email Integration',
        description: 'Sync email conversations and track customer interactions via email.',
        icon: Mail,
        color: '#EA4335',
        bgGradient: 'linear-gradient(135deg, #EA4335, #C5221F)',
        connected: false,
        category: 'messaging',
        docsUrl: '/docs',
    },
    {
        id: 'erp',
        name: 'ERP Integration',
        description: 'Connect your ERP system to sync orders, inventory, and customer data.',
        icon: Database,
        color: '#F59E0B',
        bgGradient: 'linear-gradient(135deg, #F59E0B, #D97706)',
        connected: false,
        category: 'business',
        docsUrl: '/docs',
    },
];

const CATEGORIES = [
    { id: 'all', label: 'All Integrations' },
    { id: 'messaging', label: 'Messaging' },
    { id: 'ai', label: 'AI & Analytics' },
    { id: 'business', label: 'Business Tools' },
];

function IntegrationsPage() {
    const { user } = useAuth();
    const orgId = getActiveOrganizationId(user);

    const [categoryFilter, setCategoryFilter] = useState('all');
    const [connecting, setConnecting] = useState(null);
    const [integrations, setIntegrations] = useState(BASE_INTEGRATIONS);
    const [orgSettings, setOrgSettings] = useState({});
    const [errorBanner, setErrorBanner] = useState(null);

    const loadIntegrationState = useCallback(async () => {
        try {
            const [settingsData, convRes, orgRes] = await Promise.all([
                leadflowService.getSettings().catch(() => null),
                supabase
                    .from('conversations')
                    .select('channel')
                    .eq('organizationId', orgId),
                supabase
                    .from('organizations')
                    .select('id, settings, messengerPageId, autonomyMode')
                    .eq('id', orgId)
                    .single(),
            ]);

            const resolvedSettings =
                settingsData?.settings || orgRes?.data?.settings || {};
            setOrgSettings(resolvedSettings);

            const activeChannels = new Set(
                (convRes?.data || []).map((c) => String(c.channel || '').toUpperCase())
            );
            const hasMessengerPage = Boolean(orgRes?.data?.messengerPageId);
            const savedFlags = resolvedSettings?.integrations || {};

            setIntegrations(
                BASE_INTEGRATIONS.map((item) => {
                    let connected = item.connected;
                    if (savedFlags[item.id] !== undefined) {
                        connected = Boolean(savedFlags[item.id]);
                    } else if (item.id === 'telegram') {
                        connected = activeChannels.has('TELEGRAM') || item.connected;
                    } else if (item.id === 'messenger') {
                        connected = hasMessengerPage || activeChannels.has('MESSENGER');
                    } else if (item.id === 'instagram') {
                        connected = activeChannels.has('INSTAGRAM');
                    } else if (item.id === 'n8nAiEngine') {
                        connected = true;
                    }
                    return { ...item, connected };
                })
            );
        } catch (err) {
            console.warn('Failed to load integration status:', err);
        }
    }, [orgId]);

    useEffect(() => {
        loadIntegrationState();
    }, [loadIntegrationState]);

    const handleConnect = async (id) => {
        setConnecting(id);
        setErrorBanner(null);

        const target = integrations.find((i) => i.id === id);
        const newConnectedState = !target?.connected;

        const updatedIntegrations = {
            ...(orgSettings?.integrations || {}),
            [id]: newConnectedState,
        };
        const updatedSettings = {
            ...(orgSettings || {}),
            integrations: updatedIntegrations,
        };

        try {
            await leadflowService.updateSettings(updatedSettings);
            setOrgSettings(updatedSettings);
            setIntegrations((prev) =>
                prev.map((i) => (i.id === id ? { ...i, connected: newConnectedState } : i))
            );
        } catch (error) {
            console.error('Error updating integration settings via Express:', error);
            setErrorBanner(
                error?.response?.data?.error ||
                error?.message ||
                'Failed to update integration state via Express backend.'
            );
        } finally {
            setConnecting(null);
        }
    };

    const filtered = categoryFilter === 'all'
        ? integrations
        : integrations.filter((i) => i.category === categoryFilter);

    return (
        <div style={{ padding: '24px 32px', maxWidth: '1100px', margin: '0 auto' }}>
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
                <div style={{
                    width: '32px', height: '32px', borderRadius: '8px',
                    background: 'var(--brand-gradient)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}>
                    <Puzzle size={16} color="#fff" />
                </div>
                <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 700, color: 'var(--text-primary, #F5F6FA)' }}>
                    Integrations
                </h1>
                <span style={{
                    fontSize: '11px', padding: '3px 8px', borderRadius: '6px',
                    background: 'rgba(52,211,153,0.12)', color: '#34D399', fontWeight: 600
                }}>
                    WF1–WF5 Connected
                </span>
            </div>
            <p style={{ margin: '6px 0 24px 0', fontSize: '13px', color: 'var(--text-muted, #888)' }}>
                Manage your n8n AI orchestration engine, messaging channels, and external integrations
            </p>

            {errorBanner && (
                <div style={{
                    marginBottom: '18px', padding: '12px 16px', borderRadius: '10px',
                    background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.35)',
                    color: '#FCA5A5', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '8px'
                }}>
                    <AlertCircle size={15} /> {errorBanner}
                </div>
            )}

            {/* Category Filters */}
            <div style={{ display: 'flex', gap: '6px', marginBottom: '24px', flexWrap: 'wrap' }}>
                {CATEGORIES.map((cat) => (
                    <button
                        key={cat.id}
                        onClick={() => setCategoryFilter(cat.id)}
                        style={{
                            padding: '7px 18px', borderRadius: '16px', border: 'none',
                            fontSize: '13px', fontWeight: 600, cursor: 'pointer',
                            background: categoryFilter === cat.id
                                ? 'var(--brand-gradient)'
                                : 'rgba(255,255,255,0.06)',
                            color: categoryFilter === cat.id ? '#fff' : 'var(--text-muted, #888)',
                            transition: 'all 0.2s'
                        }}
                    >
                        {cat.label}
                    </button>
                ))}
            </div>

            {/* Integration Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '16px' }}>
                {filtered.map((integration) => {
                    const Icon = integration.icon;
                    return (
                        <div
                            key={integration.id}
                            style={{
                                padding: '24px', borderRadius: '14px',
                                background: 'var(--bg-surface, #1E2025)',
                                border: integration.connected
                                    ? '1px solid rgba(128, 91, 231,0.3)'
                                    : '1px solid var(--border-subtle, #2a2a2a)',
                                transition: 'all 0.25s',
                                position: 'relative', overflow: 'hidden'
                            }}
                        >
                            {integration.connected && (
                                <div style={{
                                    position: 'absolute', top: '16px', right: '16px',
                                    display: 'flex', alignItems: 'center', gap: '6px'
                                }}>
                                    <span style={{
                                        width: '8px', height: '8px', borderRadius: '50%',
                                        background: '#34D399', boxShadow: '0 0 8px rgba(52,211,153,0.6)'
                                    }} />
                                    <span style={{ fontSize: '11px', color: '#34D399', fontWeight: 600 }}>Active</span>
                                </div>
                            )}

                            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '14px' }}>
                                <div style={{
                                    width: '44px', height: '44px', borderRadius: '12px',
                                    background: integration.bgGradient || 'var(--brand-gradient)',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    boxShadow: '0 4px 14px rgba(0,0,0,0.3)'
                                }}>
                                    <Icon size={22} color="#fff" />
                                </div>
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--text-primary, #F5F6FA)' }}>
                                        {integration.name}
                                    </h3>
                                    <span style={{ fontSize: '11px', color: 'var(--text-muted, #888)', textTransform: 'capitalize' }}>
                                        {integration.category}
                                    </span>
                                </div>
                            </div>

                            <p style={{
                                margin: '0 0 20px 0', fontSize: '12px', color: 'var(--text-muted, #888)',
                                lineHeight: 1.6, minHeight: '38px'
                            }}>
                                {integration.description}
                            </p>

                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '14px', borderTop: '1px solid var(--border-subtle, #222)' }}>
                                <a
                                    href={integration.docsUrl}
                                    style={{
                                        fontSize: '12px', color: '#9B7DF0', textDecoration: 'none',
                                        display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 500
                                    }}
                                >
                                    Documentation <ExternalLink size={12} />
                                </a>

                                <button
                                    onClick={() => handleConnect(integration.id)}
                                    disabled={connecting === integration.id}
                                    style={{
                                        padding: '7px 18px', borderRadius: '8px', border: 'none',
                                        fontSize: '12px', fontWeight: 600, cursor: connecting === integration.id ? 'not-allowed' : 'pointer',
                                        background: integration.connected
                                            ? 'rgba(239,68,68,0.1)'
                                            : 'var(--brand-gradient)',
                                        color: integration.connected ? '#EF4444' : '#fff',
                                        display: 'flex', alignItems: 'center', gap: '6px',
                                        transition: 'all 0.2s'
                                    }}
                                >
                                    {connecting === integration.id ? (
                                        <>
                                            <Loader2 className="spin" size={14} />
                                            Updating...
                                        </>
                                    ) : integration.connected ? (
                                        'Disconnect'
                                    ) : (
                                        'Connect'
                                    )}
                                </button>
                            </div>
                        </div>
                    );
                })}
            </div>

            <style>{`
                @keyframes lf-spin { to { transform: rotate(360deg); } }
                .spin { animation: lf-spin 1s linear infinite; }
            `}</style>
        </div>
    );
}

export default IntegrationsPage;
