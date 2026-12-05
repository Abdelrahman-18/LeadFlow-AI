import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import leadflowService from '../services/leadflowService';
import { getActiveOrganizationId } from '../utils/organization';
import {
    Puzzle, MessageSquare, Globe, Mail, Database,
    Bot, Send, ExternalLink, Loader2, AlertCircle, AlertTriangle,
    CheckCircle, PhoneCall, X, Copy, Check, KeyRound, Settings2, RefreshCw
} from 'lucide-react';

const CONFIGURABLE_CHANNEL_IDS = new Set(['telegram', 'messenger', 'whatsapp', 'instagram']);

const BASE_INTEGRATIONS = [
    {
        id: 'n8nAiEngine',
        name: 'n8n AI Engine (WF1–WF5)',
        description: 'Automated inbound qualification, follow-ups, outbound dispatch, pgvector knowledge ingestion, and owner AI assistant.',
        icon: Bot,
        color: '#805BE7',
        bgGradient: 'var(--brand-gradient)',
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
        category: 'messaging',
        docsUrl: '/docs',
    },
    {
        id: 'messenger',
        name: 'Facebook Messenger',
        description: 'Connect your Facebook Page to receive and respond to Messenger customers through WF1–WF3 (Graph API v26.0).',
        icon: MessageSquare,
        color: '#1877F2',
        bgGradient: 'linear-gradient(135deg, #1877F2, #0D65D9)',
        category: 'messaging',
        docsUrl: '/docs',
    },
    {
        id: 'whatsapp',
        name: 'WhatsApp Cloud API',
        description: 'Connect your Meta WhatsApp Business phone number ID to handle inbound chats, template follow-ups, and live replies.',
        icon: PhoneCall,
        color: '#25D366',
        bgGradient: 'linear-gradient(135deg, #25D366, #128C7E)',
        category: 'messaging',
        docsUrl: '/docs',
    },
    {
        id: 'instagram',
        name: 'Instagram DMs',
        description: 'Manage Instagram Direct messages via Facebook Login or Instagram Login API host through WF1–WF3.',
        icon: Globe,
        color: '#E4405F',
        bgGradient: 'linear-gradient(135deg, #E4405F, #C13584)',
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

const inputStyle = {
    width: '100%',
    padding: '10px 12px',
    borderRadius: '10px',
    border: '1px solid var(--border-subtle, #34363E)',
    background: 'var(--bg-input, #141518)',
    color: 'var(--text-primary, #F5F6FA)',
    fontSize: '13px',
    outline: 'none',
    boxSizing: 'border-box',
};

const labelStyle = {
    display: 'block',
    fontSize: '12px',
    fontWeight: 600,
    color: 'var(--text-secondary, #A9ADB8)',
    marginBottom: '6px',
};

function computeChannelConnected(id, settingsData) {
    if (!settingsData) return id === 'n8nAiEngine';
    if (id === 'n8nAiEngine') return true;
    if (id === 'telegram') return Boolean(settingsData.hasTelegramBotToken);
    if (id === 'messenger') {
        return Boolean(settingsData.facebookPageId && settingsData.hasFacebookPageAccessToken);
    }
    if (id === 'whatsapp') {
        return Boolean(settingsData.whatsappPhoneNumberId && settingsData.hasWhatsappAccessToken);
    }
    if (id === 'instagram') {
        return Boolean(
            settingsData.instagramAccountId &&
                (settingsData.hasInstagramAccessToken || settingsData.hasFacebookPageAccessToken)
        );
    }
    const savedFlags = settingsData?.settings?.integrations || {};
    return Boolean(savedFlags[id]);
}

function getChannelVerificationEntry(id, settingsData) {
    return (
        settingsData?.channelVerification?.[id] ||
        settingsData?.settings?.channelVerification?.[id] ||
        null
    );
}

function getChannelStatusInfo(id, settingsData) {
    const hasCreds = computeChannelConnected(id, settingsData);
    if (!CONFIGURABLE_CHANNEL_IDS.has(id)) {
        return hasCreds
            ? { label: 'Connected', tone: 'green', accountLabel: null, warning: null, lastError: null }
            : { label: 'Not Configured', tone: 'muted', accountLabel: null, warning: null, lastError: null };
    }

    if (!hasCreds) {
        return { label: 'Not Configured', tone: 'muted', accountLabel: null, warning: null, lastError: null };
    }

    const ver = getChannelVerificationEntry(id, settingsData);
    if (ver?.verified === true && ver?.webhookRegistered !== false) {
        return {
            label: 'Verified & Live',
            tone: 'green',
            accountLabel: ver.accountLabel || null,
            warning: ver.warning || null,
            lastError: null,
        };
    }
    if (ver?.verified === true && ver?.webhookRegistered === false) {
        return {
            label: 'Verified (Webhook Action Needed)',
            tone: 'amber',
            accountLabel: ver.accountLabel || null,
            warning: ver.warning || null,
            lastError: null,
        };
    }

    return {
        label: 'Saved (Unverified)',
        tone: 'slate',
        accountLabel: ver?.accountLabel || null,
        warning: null,
        lastError: ver?.verified === false ? ver.lastError || null : null,
    };
}

const STATUS_BADGE_STYLES = {
    green: {
        border: 'rgba(52, 211, 153, 0.35)',
        bg: 'rgba(52, 211, 153, 0.12)',
        dot: '#34D399',
        text: '#34D399',
    },
    amber: {
        border: 'rgba(245, 158, 11, 0.35)',
        bg: 'rgba(245, 158, 11, 0.12)',
        dot: '#F59E0B',
        text: '#FBBF24',
    },
    slate: {
        border: 'rgba(148, 163, 184, 0.3)',
        bg: 'rgba(148, 163, 184, 0.12)',
        dot: '#94A3B8',
        text: '#CBD5E1',
    },
    muted: {
        border: 'var(--border-subtle, #34363E)',
        bg: 'rgba(169, 173, 184, 0.1)',
        dot: '#717684',
        text: 'var(--text-muted, #A9ADB8)',
    },
};

function IntegrationsPage() {
    const { user } = useAuth();
    const activeOrgId = getActiveOrganizationId(user);

    const [categoryFilter, setCategoryFilter] = useState('all');
    const [loading, setLoading] = useState(true);
    const [updatingId, setUpdatingId] = useState(null);
    const [settingsData, setSettingsData] = useState({});
    const [errorBanner, setErrorBanner] = useState(null);
    const [successBanner, setSuccessBanner] = useState(null);

    // Channel configuration modal state
    const [activeChannelId, setActiveChannelId] = useState(null);
    const [savingModal, setSavingModal] = useState(false);
    const [verifyingModal, setVerifyingModal] = useState(false);
    const [modalError, setModalError] = useState(null);
    const [modalWarning, setModalWarning] = useState(null);
    const [modalSuccess, setModalSuccess] = useState(null);
    const [copiedKey, setCopiedKey] = useState(null);
    const [formState, setFormState] = useState({
        metaVerifyToken: '',
        telegramBotToken: '',
        facebookPageId: '',
        facebookPageAccessToken: '',
        whatsappPhoneNumberId: '',
        whatsappBusinessAccountId: '',
        whatsappAccessToken: '',
        whatsappFollowupTemplate: '',
        instagramAccountId: '',
        instagramAccessToken: '',
        instagramApiHost: 'graph.facebook.com',
    });

    const loadIntegrationState = useCallback(async () => {
        setLoading(true);
        try {
            const data = await leadflowService.getSettings();
            if (data) {
                setSettingsData(data);
            }
        } catch (err) {
            console.warn('Failed to load integration settings:', err);
            setErrorBanner(
                err?.response?.data?.error ||
                    err?.message ||
                    'Could not load channel configuration from server.'
            );
        } finally {
            setLoading(false);
        }
    }, [activeOrgId]);

    useEffect(() => {
        loadIntegrationState();
    }, [loadIntegrationState]);

    useEffect(() => {
        if (!activeChannelId) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape' && !savingModal && !verifyingModal) {
                setActiveChannelId(null);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [activeChannelId, savingModal, verifyingModal]);

    const applyVerificationFeedback = (channelId, result) => {
        if (!result) {
            setModalSuccess('Channel credentials saved.');
            return;
        }
        if (result.ok) {
            const label = result.accountLabel ? ` (${result.accountLabel})` : '';
            const webhookSuffix =
                result.webhookRegistered === true
                    ? ' Webhook registered automatically.'
                    : result.webhookRegistered === false
                    ? ' Credentials valid, webhook registration needs attention.'
                    : '';
            setModalSuccess(`Verified${label}.${webhookSuffix}`);
            setModalWarning(result.warning || null);
            setModalError(null);
        } else {
            setModalSuccess(null);
            setModalWarning(null);
            setModalError(result.error || 'Channel verification failed.');
        }
    };

    const openChannelModal = (channelId) => {
        const existingVer = getChannelVerificationEntry(channelId, settingsData);
        setModalError(existingVer?.verified === false ? existingVer.lastError || null : null);
        setModalWarning(existingVer?.verified === true ? existingVer.warning || null : null);
        setModalSuccess(
            existingVer?.verified === true
                ? `Verified${existingVer.accountLabel ? ` (${existingVer.accountLabel})` : ''}${
                      existingVer.webhookRegistered === true ? ' · Webhook registered' : ''
                  }`
                : null
        );
        setCopiedKey(null);
        setFormState({
            metaVerifyToken: settingsData.metaVerifyToken || 'leadflow_meta_verify_token',
            telegramBotToken: '',
            facebookPageId: settingsData.facebookPageId || '',
            facebookPageAccessToken: '',
            whatsappPhoneNumberId: settingsData.whatsappPhoneNumberId || '',
            whatsappBusinessAccountId: settingsData.whatsappBusinessAccountId || '',
            whatsappAccessToken: '',
            whatsappFollowupTemplate: settingsData.whatsappFollowupTemplate || '',
            instagramAccountId: settingsData.instagramAccountId || '',
            instagramAccessToken: '',
            instagramApiHost: settingsData.instagramApiHost || 'graph.facebook.com',
        });
        setActiveChannelId(channelId);
    };

    const handleCopy = async (key, text) => {
        if (!text) return;
        try {
            await navigator.clipboard.writeText(text);
            setCopiedKey(key);
            setTimeout(() => setCopiedKey(null), 2000);
        } catch (err) {
            console.warn('Clipboard copy failed:', err);
        }
    };

    const handleVerifyChannel = async () => {
        if (!activeChannelId || savingModal || verifyingModal) return;

        setVerifyingModal(true);
        setModalError(null);
        setModalWarning(null);
        setModalSuccess(null);
        setSuccessBanner(null);

        try {
            const res = await leadflowService.verifyChannel(activeChannelId);
            if (res?.settings) {
                setSettingsData(res.settings);
            }
            applyVerificationFeedback(activeChannelId, res);
            if (res?.ok) {
                const target = BASE_INTEGRATIONS.find((i) => i.id === activeChannelId);
                setSuccessBanner(
                    `${target?.name || 'Channel'} verified${
                        res.accountLabel ? ` (${res.accountLabel})` : ''
                    }.`
                );
                setTimeout(() => setSuccessBanner(null), 4500);
            }
        } catch (err) {
            setModalError(
                err?.response?.data?.error ||
                    err?.response?.data?.message ||
                    err?.message ||
                    'Failed to verify saved channel credentials.'
            );
        } finally {
            setVerifyingModal(false);
        }
    };

    const handleSaveChannel = async (e) => {
        e.preventDefault();
        if (!activeChannelId || savingModal || verifyingModal) return;

        if (activeChannelId === 'telegram' && !formState.telegramBotToken.trim()) {
            if (settingsData.hasTelegramBotToken) {
                await handleVerifyChannel();
                return;
            }
            setModalError('Please enter your Telegram Bot Token to verify.');
            return;
        }

        setSavingModal(true);
        setModalError(null);
        setModalWarning(null);
        setModalSuccess(null);
        setSuccessBanner(null);

        const payload = {};

        if (activeChannelId === 'telegram') {
            payload.telegramBotToken = formState.telegramBotToken.trim();
        } else if (activeChannelId === 'messenger') {
            if (formState.metaVerifyToken.trim()) {
                payload.metaVerifyToken = formState.metaVerifyToken.trim();
            }
            payload.facebookPageId = formState.facebookPageId.trim();
            if (formState.facebookPageAccessToken.trim()) {
                payload.facebookPageAccessToken = formState.facebookPageAccessToken.trim();
            }
        } else if (activeChannelId === 'whatsapp') {
            if (formState.metaVerifyToken.trim()) {
                payload.metaVerifyToken = formState.metaVerifyToken.trim();
            }
            payload.whatsappPhoneNumberId = formState.whatsappPhoneNumberId.trim();
            payload.whatsappBusinessAccountId = formState.whatsappBusinessAccountId.trim();
            payload.whatsappFollowupTemplate = formState.whatsappFollowupTemplate.trim();
            if (formState.whatsappAccessToken.trim()) {
                payload.whatsappAccessToken = formState.whatsappAccessToken.trim();
            }
        } else if (activeChannelId === 'instagram') {
            if (formState.metaVerifyToken.trim()) {
                payload.metaVerifyToken = formState.metaVerifyToken.trim();
            }
            payload.instagramAccountId = formState.instagramAccountId.trim();
            payload.instagramApiHost = formState.instagramApiHost || 'graph.facebook.com';
            if (formState.instagramAccessToken.trim()) {
                payload.instagramAccessToken = formState.instagramAccessToken.trim();
            }
        }

        try {
            const updated = await leadflowService.updateChannelSettings(payload);
            setSettingsData(updated);
            setFormState((prev) => ({
                ...prev,
                telegramBotToken: '',
                facebookPageAccessToken: '',
                whatsappAccessToken: '',
                instagramAccessToken: '',
            }));
            const channelVerResult = updated?.verification?.[activeChannelId];
            applyVerificationFeedback(activeChannelId, channelVerResult);

            const target = BASE_INTEGRATIONS.find((i) => i.id === activeChannelId);
            setSuccessBanner(
                `${target?.name || 'Channel'} verified and saved${
                    channelVerResult?.accountLabel ? ` (${channelVerResult.accountLabel})` : ''
                }.`
            );
            setTimeout(() => setSuccessBanner(null), 4500);
        } catch (err) {
            const apiErr = err?.response?.data;
            const channelDetail = apiErr?.details?.[activeChannelId];
            setModalError(
                channelDetail ||
                    apiErr?.message ||
                    apiErr?.error ||
                    err?.message ||
                    'Failed to verify and save channel configuration.'
            );
        } finally {
            setSavingModal(false);
        }
    };

    const handleToggleGeneric = async (id) => {
        setUpdatingId(id);
        setErrorBanner(null);
        setSuccessBanner(null);

        const currentFlags = settingsData?.settings?.integrations || {};
        const nextConnected = !currentFlags[id];
        const nextSettings = {
            ...(settingsData?.settings || {}),
            integrations: {
                ...currentFlags,
                [id]: nextConnected,
            },
        };

        try {
            const updated = await leadflowService.updateSettings({ settings: nextSettings });
            setSettingsData(updated);
        } catch (err) {
            setErrorBanner(
                err?.response?.data?.error ||
                    err?.message ||
                    'Failed to update integration status.'
            );
        } finally {
            setUpdatingId(null);
        }
    };

    const integrations = BASE_INTEGRATIONS.map((item) => {
        const statusInfo = getChannelStatusInfo(item.id, settingsData);
        return {
            ...item,
            connected: computeChannelConnected(item.id, settingsData),
            statusInfo,
        };
    });

    const filtered =
        categoryFilter === 'all'
            ? integrations
            : integrations.filter((i) => i.category === categoryFilter);

    const activeChannelMeta = activeChannelId
        ? BASE_INTEGRATIONS.find((i) => i.id === activeChannelId)
        : null;
    const activeWebhookUrl = activeChannelId
        ? settingsData?.webhookUrls?.[activeChannelId] || ''
        : '';
    const activeHasSavedCredentials = activeChannelId
        ? computeChannelConnected(activeChannelId, settingsData)
        : false;

    return (
        <div className="lf-page-container" style={{ maxWidth: '1120px', margin: '0 auto' }}>
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '6px' }}>
                <div style={{
                    width: '32px', height: '32px', borderRadius: '8px',
                    background: 'var(--brand-gradient)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}>
                    <Puzzle size={16} color="#fff" />
                </div>
                <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 700, color: 'var(--text-primary, #F5F6FA)' }}>
                    Integrations & Channels
                </h1>
                {settingsData?.name && (
                    <span style={{
                        fontSize: '11px', padding: '3px 9px', borderRadius: '6px',
                        background: 'rgba(128, 91, 231, 0.14)', color: '#B79FF8', fontWeight: 600
                    }}>
                        {settingsData.name}
                    </span>
                )}
                <span style={{
                    fontSize: '11px', padding: '3px 8px', borderRadius: '6px',
                    background: 'rgba(52,211,153,0.12)', color: '#34D399', fontWeight: 600
                }}>
                    WF1–WF5 Ready
                </span>
            </div>
            <p style={{ margin: '6px 0 24px 0', fontSize: '13px', color: 'var(--text-muted, #A9ADB8)' }}>
                Configure Telegram, Facebook Messenger, WhatsApp Cloud API, and Instagram DMs for this workspace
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

            {successBanner && (
                <div style={{
                    marginBottom: '18px', padding: '12px 16px', borderRadius: '10px',
                    background: 'rgba(52, 211, 153, 0.12)', border: '1px solid rgba(52, 211, 153, 0.35)',
                    color: '#6EE7B7', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '8px'
                }}>
                    <CheckCircle size={15} /> {successBanner}
                </div>
            )}

            {/* Category Filters */}
            <div style={{ display: 'flex', gap: '6px', marginBottom: '24px', flexWrap: 'wrap' }}>
                {CATEGORIES.map((cat) => (
                    <button
                        key={cat.id}
                        type="button"
                        onClick={() => setCategoryFilter(cat.id)}
                        style={{
                            padding: '7px 18px', borderRadius: '16px', border: 'none',
                            fontSize: '13px', fontWeight: 600, cursor: 'pointer',
                            background: categoryFilter === cat.id
                                ? 'var(--brand-gradient)'
                                : 'rgba(255,255,255,0.06)',
                            color: categoryFilter === cat.id ? '#fff' : 'var(--text-muted, #A9ADB8)',
                            transition: 'all 0.2s'
                        }}
                    >
                        {cat.label}
                    </button>
                ))}
            </div>

            {/* Integration Cards */}
            {loading ? (
                <div style={{ padding: '48px 0', display: 'flex', justifyContent: 'center', color: 'var(--text-muted, #A9ADB8)', gap: '10px', alignItems: 'center' }}>
                    <Loader2 className="spin" size={18} /> Loading workspace channels...
                </div>
            ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(280px, 100%), 1fr))', gap: '16px' }}>
                    {filtered.map((integration) => {
                        const Icon = integration.icon;
                        const isChannel = CONFIGURABLE_CHANNEL_IDS.has(integration.id);
                        const statusInfo = integration.statusInfo;
                        const badgeTheme = STATUS_BADGE_STYLES[statusInfo.tone] || STATUS_BADGE_STYLES.muted;
                        return (
                            <div
                                key={integration.id}
                                style={{
                                    padding: '20px', borderRadius: '14px', minWidth: 0,
                                    background: 'var(--bg-surface, #1E2025)',
                                    border: `1px solid ${badgeTheme.border}`,
                                    transition: 'all 0.25s',
                                    position: 'relative', overflow: 'hidden',
                                    display: 'flex', flexDirection: 'column', justifyContent: 'space-between'
                                }}
                            >
                                <div>
                                    <div style={{
                                        display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
                                        gap: '10px', marginBottom: '14px'
                                    }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                                            <div style={{
                                                width: '44px', height: '44px', borderRadius: '12px', flexShrink: 0,
                                                background: integration.bgGradient || 'var(--brand-gradient)',
                                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                boxShadow: '0 4px 14px rgba(0,0,0,0.3)'
                                            }}>
                                                <Icon size={22} color="#fff" />
                                            </div>
                                            <div style={{ minWidth: 0 }}>
                                                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--text-primary, #F5F6FA)' }}>
                                                    {integration.name}
                                                </h3>
                                                {statusInfo.accountLabel ? (
                                                    <div style={{
                                                        fontSize: '11px', color: badgeTheme.text, fontWeight: 600,
                                                        whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: '2px'
                                                    }}>
                                                        {statusInfo.accountLabel}
                                                    </div>
                                                ) : (
                                                    <span style={{ fontSize: '11px', color: 'var(--text-muted, #A9ADB8)', textTransform: 'capitalize' }}>
                                                        {integration.category}
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        <div style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                                            padding: '4px 9px', borderRadius: '999px', flexShrink: 0,
                                            background: badgeTheme.bg,
                                        }}>
                                            <span style={{
                                                width: '7px', height: '7px', borderRadius: '50%',
                                                background: badgeTheme.dot,
                                                boxShadow: statusInfo.tone === 'green' ? '0 0 8px rgba(52,211,153,0.6)' : 'none'
                                            }} />
                                            <span style={{
                                                fontSize: '11px',
                                                color: badgeTheme.text,
                                                fontWeight: 600
                                            }}>
                                                {statusInfo.label}
                                            </span>
                                        </div>
                                    </div>

                                    <p style={{
                                        margin: '0 0 18px 0', fontSize: '12px', color: 'var(--text-muted, #A9ADB8)',
                                        lineHeight: 1.6, minHeight: '38px'
                                    }}>
                                        {integration.description}
                                    </p>
                                </div>

                                <div style={{
                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px',
                                    paddingTop: '14px', borderTop: '1px solid var(--border-subtle, #2A2C33)'
                                }}>
                                    <a
                                        href={integration.docsUrl}
                                        style={{
                                            fontSize: '12px', color: '#9B7DF0', textDecoration: 'none',
                                            display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 500
                                        }}
                                    >
                                        Documentation <ExternalLink size={12} />
                                    </a>

                                    {isChannel ? (
                                        <button
                                            type="button"
                                            onClick={() => openChannelModal(integration.id)}
                                            style={{
                                                padding: '8px 16px', minHeight: '40px', borderRadius: '8px',
                                                border: integration.connected ? '1px solid rgba(128,91,231,0.4)' : 'none',
                                                fontSize: '12px', fontWeight: 600, cursor: 'pointer',
                                                background: integration.connected
                                                    ? 'rgba(128, 91, 231, 0.14)'
                                                    : 'var(--brand-gradient)',
                                                color: integration.connected ? '#D8CCFF' : '#fff',
                                                display: 'flex', alignItems: 'center', gap: '6px'
                                            }}
                                        >
                                            <Settings2 size={13} /> Configure
                                        </button>
                                    ) : integration.id === 'n8nAiEngine' ? (
                                        <span style={{ fontSize: '12px', color: '#34D399', fontWeight: 600 }}>
                                            Active Core
                                        </span>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={() => handleToggleGeneric(integration.id)}
                                            disabled={updatingId === integration.id}
                                            style={{
                                                padding: '8px 18px', minHeight: '40px', borderRadius: '8px', border: 'none',
                                                fontSize: '12px', fontWeight: 600,
                                                cursor: updatingId === integration.id ? 'not-allowed' : 'pointer',
                                                background: integration.connected
                                                    ? 'rgba(239,68,68,0.1)'
                                                    : 'var(--brand-gradient)',
                                                color: integration.connected ? '#EF4444' : '#fff',
                                                display: 'flex', alignItems: 'center', gap: '6px'
                                            }}
                                        >
                                            {updatingId === integration.id ? (
                                                <>
                                                    <Loader2 className="spin" size={14} /> Updating...
                                                </>
                                            ) : integration.connected ? 'Disconnect' : 'Connect'}
                                        </button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Channel Configuration Modal */}
            {activeChannelId && activeChannelMeta && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label={`Configure ${activeChannelMeta.name}`}
                    onClick={() => !savingModal && !verifyingModal && setActiveChannelId(null)}
                    style={{
                        position: 'fixed', inset: 0, zIndex: 1300,
                        background: 'rgba(0, 0, 0, 0.72)', backdropFilter: 'blur(4px)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '12px'
                    }}
                >
                    <div
                        className="lf-modal-panel"
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            width: '100%', maxWidth: '540px', maxHeight: '90dvh', overflowY: 'auto',
                            background: 'var(--bg-surface, #1E2025)',
                            border: '1px solid var(--border-subtle, #34363E)',
                            borderRadius: '16px', padding: '20px',
                            boxShadow: '0 24px 60px rgba(0, 0, 0, 0.55)'
                        }}
                    >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '18px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                <div style={{
                                    width: '38px', height: '38px', borderRadius: '10px',
                                    background: activeChannelMeta.bgGradient,
                                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                                }}>
                                    <activeChannelMeta.icon size={19} color="#fff" />
                                </div>
                                <div>
                                    <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-primary, #F5F6FA)' }}>
                                        Configure {activeChannelMeta.name}
                                    </h2>
                                    <div style={{ fontSize: '12px', color: 'var(--text-muted, #A9ADB8)' }}>
                                        Tokens are write-only and verified live before saving.
                                    </div>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => !savingModal && !verifyingModal && setActiveChannelId(null)}
                                aria-label="Close modal"
                                style={{
                                    background: 'transparent', border: '1px solid var(--border-subtle, #34363E)',
                                    borderRadius: '8px', color: 'var(--text-muted, #A9ADB8)',
                                    width: '40px', height: '40px', minWidth: '40px', minHeight: '40px', cursor: 'pointer',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                                }}
                            >
                                <X size={16} />
                            </button>
                        </div>

                        {modalError && (
                            <div style={{
                                marginBottom: '14px', padding: '10px 12px', borderRadius: '8px',
                                background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.35)',
                                color: '#FCA5A5', fontSize: '12px', display: 'flex', alignItems: 'flex-start', gap: '8px',
                                lineHeight: 1.45
                            }}>
                                <AlertCircle size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
                                <span>{modalError}</span>
                            </div>
                        )}

                        {modalSuccess && (
                            <div style={{
                                marginBottom: modalWarning ? '10px' : '14px', padding: '10px 12px', borderRadius: '8px',
                                background: 'rgba(52, 211, 153, 0.12)', border: '1px solid rgba(52, 211, 153, 0.35)',
                                color: '#6EE7B7', fontSize: '12px', display: 'flex', alignItems: 'flex-start', gap: '8px',
                                lineHeight: 1.45
                            }}>
                                <CheckCircle size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
                                <span>{modalSuccess}</span>
                            </div>
                        )}

                        {modalWarning && (
                            <div style={{
                                marginBottom: '14px', padding: '10px 12px', borderRadius: '8px',
                                background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.35)',
                                color: '#FDE68A', fontSize: '12px', display: 'flex', alignItems: 'flex-start', gap: '8px',
                                lineHeight: 1.45
                            }}>
                                <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
                                <span>{modalWarning}</span>
                            </div>
                        )}

                        <form onSubmit={handleSaveChannel} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                            {/* Copyable Webhook Callback URL */}
                            <div>
                                <label style={labelStyle}>Webhook Callback URL</label>
                                <div style={{ display: 'flex', gap: '8px' }}>
                                    <input
                                        type="text"
                                        readOnly
                                        value={activeWebhookUrl}
                                        style={{ ...inputStyle, color: '#B79FF8', fontFamily: 'monospace', fontSize: '12px' }}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => handleCopy('webhookUrl', activeWebhookUrl)}
                                        style={{
                                            padding: '0 12px', borderRadius: '10px', flexShrink: 0,
                                            border: '1px solid var(--border-subtle, #34363E)',
                                            background: 'var(--bg-hover-surface, #2A2C33)',
                                            color: copiedKey === 'webhookUrl' ? '#34D399' : 'var(--text-primary, #F5F6FA)',
                                            fontSize: '12px', fontWeight: 600, cursor: 'pointer',
                                            display: 'flex', alignItems: 'center', gap: '5px'
                                        }}
                                    >
                                        {copiedKey === 'webhookUrl' ? <Check size={14} /> : <Copy size={14} />}
                                        {copiedKey === 'webhookUrl' ? 'Copied' : 'Copy'}
                                    </button>
                                </div>
                            </div>

                            {/* Meta Verify Token (Messenger, WhatsApp, Instagram) */}
                            {['messenger', 'whatsapp', 'instagram'].includes(activeChannelId) && (
                                <div>
                                    <label style={labelStyle}>Meta Webhook Verify Token</label>
                                    <div style={{ display: 'flex', gap: '8px' }}>
                                        <input
                                            type="text"
                                            value={formState.metaVerifyToken}
                                            onChange={(e) => setFormState((p) => ({ ...p, metaVerifyToken: e.target.value }))}
                                            placeholder="leadflow_meta_verify_token"
                                            style={inputStyle}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => handleCopy('verifyToken', formState.metaVerifyToken)}
                                            style={{
                                                padding: '0 12px', borderRadius: '10px', flexShrink: 0,
                                                border: '1px solid var(--border-subtle, #34363E)',
                                                background: 'var(--bg-hover-surface, #2A2C33)',
                                                color: copiedKey === 'verifyToken' ? '#34D399' : 'var(--text-primary, #F5F6FA)',
                                                fontSize: '12px', fontWeight: 600, cursor: 'pointer',
                                                display: 'flex', alignItems: 'center', gap: '5px'
                                            }}
                                        >
                                            {copiedKey === 'verifyToken' ? <Check size={14} /> : <Copy size={14} />}
                                            {copiedKey === 'verifyToken' ? 'Copied' : 'Copy'}
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* Telegram Fields */}
                            {activeChannelId === 'telegram' && (
                                <div>
                                    <label style={labelStyle}>Telegram Bot Token</label>
                                    <input
                                        type="password"
                                        autoComplete="new-password"
                                        value={formState.telegramBotToken}
                                        onChange={(e) => setFormState((p) => ({ ...p, telegramBotToken: e.target.value }))}
                                        placeholder={
                                            settingsData.hasTelegramBotToken
                                                ? 'Saved — leave blank to keep current'
                                                : 'Paste BotFather token (123456:ABC...)'
                                        }
                                        style={inputStyle}
                                    />
                                </div>
                            )}

                            {/* Messenger Fields */}
                            {activeChannelId === 'messenger' && (
                                <>
                                    <div>
                                        <label style={labelStyle}>Facebook Page ID</label>
                                        <input
                                            type="text"
                                            value={formState.facebookPageId}
                                            onChange={(e) => setFormState((p) => ({ ...p, facebookPageId: e.target.value }))}
                                            placeholder="e.g. 104829301928374"
                                            style={inputStyle}
                                        />
                                    </div>
                                    <div>
                                        <label style={labelStyle}>Facebook Page Access Token</label>
                                        <input
                                            type="password"
                                            autoComplete="new-password"
                                            value={formState.facebookPageAccessToken}
                                            onChange={(e) => setFormState((p) => ({ ...p, facebookPageAccessToken: e.target.value }))}
                                            placeholder={
                                                settingsData.hasFacebookPageAccessToken
                                                    ? 'Saved — leave blank to keep current'
                                                    : 'Paste Page Access Token (EAAG...)'
                                            }
                                            style={inputStyle}
                                        />
                                    </div>
                                </>
                            )}

                            {/* WhatsApp Cloud API Fields */}
                            {activeChannelId === 'whatsapp' && (
                                <>
                                    <div>
                                        <label style={labelStyle}>WhatsApp Phone Number ID</label>
                                        <input
                                            type="text"
                                            value={formState.whatsappPhoneNumberId}
                                            onChange={(e) => setFormState((p) => ({ ...p, whatsappPhoneNumberId: e.target.value }))}
                                            placeholder="e.g. 389102938475610"
                                            style={inputStyle}
                                        />
                                    </div>
                                    <div>
                                        <label style={labelStyle}>WhatsApp Business Account ID (WABA)</label>
                                        <input
                                            type="text"
                                            value={formState.whatsappBusinessAccountId}
                                            onChange={(e) => setFormState((p) => ({ ...p, whatsappBusinessAccountId: e.target.value }))}
                                            placeholder="Optional WABA ID"
                                            style={inputStyle}
                                        />
                                    </div>
                                    <div>
                                        <label style={labelStyle}>WhatsApp System User Access Token</label>
                                        <input
                                            type="password"
                                            autoComplete="new-password"
                                            value={formState.whatsappAccessToken}
                                            onChange={(e) => setFormState((p) => ({ ...p, whatsappAccessToken: e.target.value }))}
                                            placeholder={
                                                settingsData.hasWhatsappAccessToken
                                                    ? 'Saved — leave blank to keep current'
                                                    : 'Paste permanent Graph API token'
                                            }
                                            style={inputStyle}
                                        />
                                    </div>
                                    <div>
                                        <label style={labelStyle}>WhatsApp 24h+ Follow-Up Template Name</label>
                                        <input
                                            type="text"
                                            value={formState.whatsappFollowupTemplate}
                                            onChange={(e) => setFormState((p) => ({ ...p, whatsappFollowupTemplate: e.target.value }))}
                                            placeholder="Optional approved template (e.g. followup_reengage_en)"
                                            style={inputStyle}
                                        />
                                    </div>
                                </>
                            )}

                            {/* Instagram DMs Fields */}
                            {activeChannelId === 'instagram' && (
                                <>
                                    <div>
                                        <label style={labelStyle}>Instagram Account ID</label>
                                        <input
                                            type="text"
                                            value={formState.instagramAccountId}
                                            onChange={(e) => setFormState((p) => ({ ...p, instagramAccountId: e.target.value }))}
                                            placeholder="e.g. 17841405793187218"
                                            style={inputStyle}
                                        />
                                    </div>
                                    <div>
                                        <label style={labelStyle}>Instagram API Host</label>
                                        <select
                                            value={formState.instagramApiHost}
                                            onChange={(e) => setFormState((p) => ({ ...p, instagramApiHost: e.target.value }))}
                                            style={inputStyle}
                                        >
                                            <option value="graph.facebook.com">graph.facebook.com (Facebook Login / Page-linked IG)</option>
                                            <option value="graph.instagram.com">graph.instagram.com (Instagram Business Login)</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label style={labelStyle}>Instagram Access Token</label>
                                        <input
                                            type="password"
                                            autoComplete="new-password"
                                            value={formState.instagramAccessToken}
                                            onChange={(e) => setFormState((p) => ({ ...p, instagramAccessToken: e.target.value }))}
                                            placeholder={
                                                settingsData.hasInstagramAccessToken
                                                    ? 'Saved — leave blank to keep current'
                                                    : 'Paste Instagram/Page Access Token'
                                            }
                                            style={inputStyle}
                                        />
                                    </div>
                                </>
                            )}

                            <div style={{
                                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                gap: '10px', flexWrap: 'wrap',
                                marginTop: '8px', paddingTop: '14px', borderTop: '1px solid var(--border-subtle, #2A2C33)'
                            }}>
                                <button
                                    type="button"
                                    disabled={!activeHasSavedCredentials || savingModal || verifyingModal}
                                    onClick={handleVerifyChannel}
                                    title={
                                        activeHasSavedCredentials
                                            ? 'Verify saved credentials and re-sync webhook subscription'
                                            : 'Save credentials first before testing'
                                    }
                                    style={{
                                        padding: '9px 14px', borderRadius: '8px',
                                        border: '1px solid rgba(128, 91, 231, 0.4)',
                                        background: 'rgba(128, 91, 231, 0.12)',
                                        color: activeHasSavedCredentials ? '#D8CCFF' : 'var(--text-muted, #6B7280)',
                                        fontSize: '12px', fontWeight: 600,
                                        cursor: !activeHasSavedCredentials || savingModal || verifyingModal ? 'not-allowed' : 'pointer',
                                        opacity: !activeHasSavedCredentials ? 0.5 : 1,
                                        display: 'flex', alignItems: 'center', gap: '6px'
                                    }}
                                >
                                    {verifyingModal ? <Loader2 className="spin" size={14} /> : <RefreshCw size={14} />}
                                    {verifyingModal ? 'Syncing...' : 'Test & Sync Webhook'}
                                </button>

                                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                                    <button
                                        type="button"
                                        disabled={savingModal || verifyingModal}
                                        onClick={() => setActiveChannelId(null)}
                                        style={{
                                            padding: '9px 16px', minHeight: '42px', borderRadius: '8px',
                                            border: '1px solid var(--border-subtle, #34363E)',
                                            background: 'transparent', color: 'var(--text-secondary, #A9ADB8)',
                                            fontSize: '13px', fontWeight: 600,
                                            cursor: savingModal || verifyingModal ? 'not-allowed' : 'pointer'
                                        }}
                                    >
                                        {modalSuccess ? 'Close' : 'Cancel'}
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={savingModal || verifyingModal}
                                        style={{
                                            padding: '9px 20px', minHeight: '42px', borderRadius: '8px', border: 'none',
                                            background: 'var(--brand-gradient)', color: '#fff',
                                            fontSize: '13px', fontWeight: 600,
                                            cursor: savingModal || verifyingModal ? 'not-allowed' : 'pointer',
                                            display: 'flex', alignItems: 'center', gap: '6px'
                                        }}
                                    >
                                        {savingModal ? <Loader2 className="spin" size={14} /> : <KeyRound size={14} />}
                                        {savingModal
                                            ? activeChannelId === 'telegram'
                                                ? 'Verifying with Telegram...'
                                                : 'Verifying with Meta...'
                                            : 'Verify & Save'}
                                    </button>
                                </div>
                            </div>
                        </form>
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

export default IntegrationsPage;
