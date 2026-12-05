import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import { useAuth } from '../context/AuthContext';
import leadflowService from '../services/leadflowService';
import { getActiveOrganizationId } from '../utils/organization';
import { isSuperAdmin, getRoleDisplayLabel } from '../utils/permissions';
import {
    User, Mail, Globe, Moon, Sun, Bell, Shield, Key,
    ArrowLeft, Save, CheckCircle, Bot, Wrench, AlertCircle, Loader2,
    Users, UserPlus, Trash2, X
} from 'lucide-react';

const BUSINESS_TYPES = [
    { value: 'ECOMMERCE', label: 'E-Commerce & Retail Store' },
    { value: 'CLINIC', label: 'Medical / Dental Clinic' },
    { value: 'REAL_ESTATE', label: 'Real Estate & Property' },
    { value: 'GENERAL', label: 'General Business' },
];

const AVAILABLE_TOOLS = [
    {
        id: 'search_kb',
        label: 'Knowledge Base RAG Search',
        description: 'Search pgvector store documents for pricing, policies, and FAQs.',
    },
    {
        id: 'lookup_products',
        label: 'Catalog & Pricing Lookup',
        description: 'Query live product/pricing records matching the customer inquiry.',
    },
    {
        id: 'create_order_draft',
        label: 'E-Commerce Order Draft Capture',
        description: 'Create pending order drafts & revenue opportunities after customer confirmation.',
    },
    {
        id: 'check_available_slots',
        label: 'Clinic/Service Slot Availability',
        description: 'Inspect open appointment times while excluding already-booked slots.',
    },
    {
        id: 'book_appointment',
        label: 'Appointment Booking',
        description: 'Confirm clinic bookings once name, phone, service, and slot are collected.',
    },
];

const SectionCard = ({ icon: Icon, title, subtitle, action, children }) => (
    <div style={{
        padding: '20px', borderRadius: '14px', marginBottom: '16px', minWidth: 0,
        background: 'var(--bg-surface, #1E2025)',
        border: '1px solid var(--border-subtle, #2a2a2a)'
    }}>
        <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px',
            marginBottom: '20px', paddingBottom: '14px',
            borderBottom: '1px solid var(--border-subtle, #222)', flexWrap: 'wrap'
        }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                    width: '32px', height: '32px', borderRadius: '8px',
                    background: 'rgba(128, 91, 231,0.12)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}>
                    <Icon size={16} style={{ color: '#9B7DF0' }} />
                </div>
                <div>
                    <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: 'var(--text-primary, #F5F6FA)' }}>
                        {title}
                    </h3>
                    {subtitle && (
                        <div style={{ fontSize: '12px', color: 'var(--text-muted, #888)', marginTop: '2px' }}>
                            {subtitle}
                        </div>
                    )}
                </div>
            </div>
            {action}
        </div>
        {children}
    </div>
);

const FormInput = ({ label, value, onChange, placeholder, type = 'text', icon: Icon }) => (
    <div style={{ marginBottom: '14px' }}>
        <label style={{
            display: 'flex', alignItems: 'center', gap: '6px',
            fontSize: '12px', fontWeight: 600, color: 'var(--text-muted, #888)',
            marginBottom: '6px'
        }}>
            {Icon && <Icon size={14} />}
            {label}
        </label>
        <input
            type={type}
            value={value}
            onChange={onChange}
            placeholder={placeholder}
            style={{
                width: '100%', padding: '10px 14px', borderRadius: '10px',
                border: '1px solid var(--border-subtle, #333)',
                background: 'var(--bg-input, #262626)',
                color: 'var(--text-primary, #F5F6FA)', fontSize: '13px',
                outline: 'none', boxSizing: 'border-box', transition: 'border-color 0.2s'
            }}
            onFocus={(e) => { e.currentTarget.style.borderColor = '#805BE7'; }}
            onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--border-subtle, #333)'; }}
        />
    </div>
);

function SettingsPage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const activeOrgId = getActiveOrganizationId(user);

    const [settings, setSettings] = useState({
        displayName: '',
        email: '',
        language: 'en',
        theme: 'dark',
        notifications: true,
        twoFactor: false,
    });

    const [agentConfig, setAgentConfig] = useState({
        organizationName: '',
        businessType: 'ECOMMERCE',
        systemPrompt: '',
        escalationRules: '',
        enabledTools: ['search_kb'],
    });
    const [loadingAgent, setLoadingAgent] = useState(true);
    const [savingAgent, setSavingAgent] = useState(false);
    const [agentSuccess, setAgentSuccess] = useState(false);
    const [agentError, setAgentError] = useState(null);

    const [teamMembers, setTeamMembers] = useState([]);
    const [loadingTeam, setLoadingTeam] = useState(true);
    const [teamError, setTeamError] = useState(null);
    const [teamFeedback, setTeamFeedback] = useState(null);
    const [showAddMemberForm, setShowAddMemberForm] = useState(false);
    const [addingMember, setAddingMember] = useState(false);
    const [deletingMemberId, setDeletingMemberId] = useState(null);
    const [newMember, setNewMember] = useState({
        name: '',
        email: '',
        password: '',
        role: 'SALES_REP',
    });

    const [saving, setSaving] = useState(false);
    const [savedSuccess, setSavedSuccess] = useState(false);

    // Fetch user profile from Supabase users table
    useEffect(() => {
        const theme = localStorage.getItem('theme') || 'dark';
        const language = localStorage.getItem('language') || 'en';

        const loadProfile = async () => {
            try {
                const { data: userData } = await supabase
                    .from('users')
                    .select('*')
                    .limit(1)
                    .single();

                if (userData) {
                    setSettings(prev => ({
                        ...prev,
                        displayName: userData.displayName || '',
                        email: userData.email || '',
                        theme,
                        language
                    }));
                } else {
                    const userStr = localStorage.getItem('user');
                    if (userStr) {
                        const parsed = JSON.parse(userStr);
                        setSettings(prev => ({
                            ...prev,
                            displayName: parsed.displayName || parsed.name || '',
                            email: parsed.email || '',
                            theme,
                            language
                        }));
                    }
                }
            } catch (err) {
                console.warn('Failed to load user profile from Supabase:', err);
            }
        };

        loadProfile();
    }, []);

    // Fetch workspace AI Agent & Action Gateway configuration from Express
    useEffect(() => {
        let cancelled = false;
        setLoadingAgent(true);
        setAgentError(null);

        leadflowService
            .getSettings()
            .then((data) => {
                if (cancelled || !data) return;
                setAgentConfig({
                    organizationName: data.name || '',
                    businessType: data.businessType || 'ECOMMERCE',
                    systemPrompt: data.systemPrompt || '',
                    escalationRules: data.escalationRules || '',
                    enabledTools: Array.isArray(data.enabledTools) ? data.enabledTools : ['search_kb'],
                });
            })
            .catch((err) => {
                if (!cancelled) {
                    setAgentError(
                        err?.response?.data?.error ||
                            err?.message ||
                            'Failed to load AI Agent configuration.'
                    );
                }
            })
            .finally(() => {
                if (!cancelled) setLoadingAgent(false);
            });

        return () => {
            cancelled = true;
        };
    }, [activeOrgId]);

    const loadTeam = useCallback(async () => {
        setLoadingTeam(true);
        setTeamError(null);
        try {
            const list = await leadflowService.getTeam();
            setTeamMembers(Array.isArray(list) ? list : []);
        } catch (err) {
            setTeamError(
                err?.response?.data?.error ||
                    err?.message ||
                    'Failed to load workspace team members.'
            );
            setTeamMembers([]);
        } finally {
            setLoadingTeam(false);
        }
    }, [activeOrgId]);

    useEffect(() => {
        loadTeam();
    }, [loadTeam]);

    const handleAddTeamMember = async (e) => {
        e.preventDefault();
        setTeamError(null);
        setTeamFeedback(null);

        const trimmedName = newMember.name.trim();
        const trimmedEmail = newMember.email.trim();
        if (!trimmedName) {
            setTeamError('Full name is required.');
            return;
        }
        if (!trimmedEmail) {
            setTeamError('Email address is required.');
            return;
        }
        if (newMember.password.length < 8) {
            setTeamError('Temporary password must be at least 8 characters.');
            return;
        }

        setAddingMember(true);
        try {
            const created = await leadflowService.createTeamMember({
                name: trimmedName,
                email: trimmedEmail,
                password: newMember.password,
                role: newMember.role,
            });
            setNewMember({ name: '', email: '', password: '', role: 'SALES_REP' });
            setShowAddMemberForm(false);
            setTeamFeedback(
                `Added ${created.name || created.displayName} (${getRoleDisplayLabel(created.role)}) to this workspace.`
            );
            await loadTeam();
        } catch (err) {
            setTeamError(
                err?.response?.data?.error ||
                    err?.message ||
                    'Failed to create team member.'
            );
        } finally {
            setAddingMember(false);
        }
    };

    const handleDeleteTeamMember = async (member) => {
        if (!member?.id || member.id === user?.id || isSuperAdmin(member.role)) {
            return;
        }
        const label = member.name || member.displayName || member.email;
        if (!window.confirm(`Remove ${label} (${member.email}) from this business?`)) {
            return;
        }

        setTeamError(null);
        setTeamFeedback(null);
        setDeletingMemberId(member.id);
        try {
            await leadflowService.deleteTeamMember(member.id);
            setTeamFeedback(`Removed ${label} from this workspace.`);
            await loadTeam();
        } catch (err) {
            setTeamError(
                err?.response?.data?.error ||
                    err?.message ||
                    'Failed to remove team member.'
            );
        } finally {
            setDeletingMemberId(null);
        }
    };

    const applyTheme = (theme) => {
        document.documentElement.setAttribute('data-theme', theme);
        localStorage.setItem('theme', theme);
    };

    const handleThemeToggle = () => {
        const newTheme = settings.theme === 'dark' ? 'light' : 'dark';
        setSettings(prev => ({ ...prev, theme: newTheme }));
        applyTheme(newTheme);
    };

    const handleToggleTool = (toolId) => {
        setAgentConfig((prev) => {
            const exists = prev.enabledTools.includes(toolId);
            const nextTools = exists
                ? prev.enabledTools.filter((t) => t !== toolId)
                : [...prev.enabledTools, toolId];
            return { ...prev, enabledTools: nextTools };
        });
    };

    const handleSaveAgentConfig = async () => {
        setSavingAgent(true);
        setAgentSuccess(false);
        setAgentError(null);

        try {
            const updated = await leadflowService.updateSettings({
                businessType: agentConfig.businessType,
                systemPrompt: agentConfig.systemPrompt,
                escalationRules: agentConfig.escalationRules,
                enabledTools: agentConfig.enabledTools,
            });
            setAgentConfig((prev) => ({
                ...prev,
                businessType: updated.businessType || prev.businessType,
                systemPrompt: updated.systemPrompt ?? prev.systemPrompt,
                escalationRules: updated.escalationRules ?? prev.escalationRules,
                enabledTools: Array.isArray(updated.enabledTools)
                    ? updated.enabledTools
                    : prev.enabledTools,
            }));
            setAgentSuccess(true);
            setTimeout(() => setAgentSuccess(false), 3500);
        } catch (err) {
            setAgentError(
                err?.response?.data?.error ||
                    err?.message ||
                    'Failed to save AI Agent configuration.'
            );
        } finally {
            setSavingAgent(false);
        }
    };

    const handleSave = async () => {
        setSaving(true);
        setSavedSuccess(false);

        try {
            localStorage.setItem('language', settings.language);
            applyTheme(settings.theme);

            const { error } = await supabase
                .from('users')
                .update({
                    displayName: settings.displayName,
                    email: settings.email,
                    updatedAt: new Date().toISOString()
                })
                .eq('email', settings.email);

            if (error) {
                console.warn('Supabase profile update warning:', error);
            }

            const userStr = localStorage.getItem('user');
            if (userStr) {
                try {
                    const parsed = JSON.parse(userStr);
                    localStorage.setItem('user', JSON.stringify({
                        ...parsed,
                        displayName: settings.displayName,
                        name: settings.displayName,
                        email: settings.email
                    }));
                } catch {}
            }

            setSavedSuccess(true);
            setTimeout(() => setSavedSuccess(false), 3000);
        } catch (err) {
            console.error('Error saving settings:', err);
        } finally {
            setSaving(false);
        }
    };

    const Toggle = ({ checked, onChange, label, description }) => (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0' }}>
            <div>
                <div style={{ fontWeight: 600, color: 'var(--text-primary, #F5F6FA)', marginBottom: '2px', fontSize: '13px' }}>
                    {label}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted, #888)' }}>
                    {description}
                </div>
            </div>
            <label style={{ position: 'relative', display: 'inline-block', width: '44px', height: '24px', cursor: 'pointer' }}>
                <input type="checkbox" checked={checked} onChange={onChange}
                    style={{ opacity: 0, width: 0, height: 0 }} />
                <span style={{
                    position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0,
                    backgroundColor: checked ? '#805BE7' : '#333',
                    transition: '0.3s', borderRadius: '24px'
                }}>
                    <span style={{
                        position: 'absolute', height: '18px', width: '18px',
                        left: checked ? '23px' : '3px', bottom: '3px',
                        backgroundColor: 'white', transition: '0.3s', borderRadius: '50%'
                    }} />
                </span>
            </label>
        </div>
    );

    return (
        <div className="lf-page-container" style={{ maxWidth: '840px', margin: '0 auto' }}>
            {/* Header */}
            <div style={{ marginBottom: '24px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '6px' }}>
                    <button type="button" onClick={() => navigate(-1)} style={{
                        width: '40px', height: '40px', minWidth: '40px', minHeight: '40px', borderRadius: '8px', border: '1px solid var(--border-subtle, #333)',
                        background: 'transparent', color: 'var(--text-muted, #888)', cursor: 'pointer', flexShrink: 0,
                        display: 'flex', alignItems: 'center', justifyContent: 'center'
                    }}>
                        <ArrowLeft size={16} />
                    </button>
                    <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 700, color: 'var(--text-primary, #F5F6FA)' }}>
                                Settings
                            </h1>
                            {agentConfig.organizationName && (
                                <span style={{
                                    fontSize: '11px', padding: '3px 8px', borderRadius: '6px',
                                    background: 'rgba(128,91,231,0.14)', color: '#B79FF8', fontWeight: 600
                                }}>
                                    {agentConfig.organizationName}
                                </span>
                            )}
                            <span style={{
                                fontSize: '11px', padding: '3px 8px', borderRadius: '6px',
                                background: 'rgba(52,211,153,0.12)', color: '#34D399', fontWeight: 600
                            }}>
                                Database Linked
                            </span>
                        </div>
                        <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: 'var(--text-muted, #888)' }}>
                            Configure your workspace AI Agent persona, Action Gateway tools, and account preferences
                        </p>
                    </div>
                </div>
            </div>

            {/* AI Agent & Action Gateway Section */}
            <SectionCard
                icon={Bot}
                title="AI Agent & Action Gateway"
                subtitle="Controls live WF1 persona, escalation triggers, and permitted backend tools for this workspace"
            >
                {loadingAgent ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-muted, #888)', fontSize: '13px', padding: '12px 0' }}>
                        <Loader2 className="spin" size={16} /> Loading workspace agent settings...
                    </div>
                ) : (
                    <>
                        {agentError && (
                            <div style={{
                                marginBottom: '14px', padding: '10px 12px', borderRadius: '8px',
                                background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.35)',
                                color: '#FCA5A5', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '8px'
                            }}>
                                <AlertCircle size={14} /> {agentError}
                            </div>
                        )}

                        <div style={{ marginBottom: '14px' }}>
                            <label style={{
                                display: 'block', fontSize: '12px', fontWeight: 600,
                                color: 'var(--text-muted, #888)', marginBottom: '6px'
                            }}>
                                Business Vertical
                            </label>
                            <select
                                value={agentConfig.businessType}
                                onChange={(e) => setAgentConfig((p) => ({ ...p, businessType: e.target.value }))}
                                style={{
                                    width: '100%', padding: '10px 14px', borderRadius: '10px',
                                    border: '1px solid var(--border-subtle, #333)',
                                    background: 'var(--bg-input, #262626)',
                                    color: 'var(--text-primary, #F5F6FA)', fontSize: '13px', outline: 'none'
                                }}
                            >
                                {BUSINESS_TYPES.map((bt) => (
                                    <option key={bt.value} value={bt.value}>
                                        {bt.label} ({bt.value})
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div style={{ marginBottom: '14px' }}>
                            <label style={{
                                display: 'block', fontSize: '12px', fontWeight: 600,
                                color: 'var(--text-muted, #888)', marginBottom: '6px'
                            }}>
                                System Prompt & Tone
                            </label>
                            <textarea
                                rows={4}
                                value={agentConfig.systemPrompt}
                                onChange={(e) => setAgentConfig((p) => ({ ...p, systemPrompt: e.target.value }))}
                                placeholder="Describe the assistant's role, language rules (e.g. English & Egyptian Arabic), pricing guidelines, and which details to collect before running an action."
                                style={{
                                    width: '100%', padding: '10px 14px', borderRadius: '10px',
                                    border: '1px solid var(--border-subtle, #333)',
                                    background: 'var(--bg-input, #262626)',
                                    color: 'var(--text-primary, #F5F6FA)', fontSize: '13px',
                                    lineHeight: 1.5, outline: 'none', boxSizing: 'border-box', resize: 'vertical'
                                }}
                            />
                        </div>

                        <div style={{ marginBottom: '18px' }}>
                            <label style={{
                                display: 'block', fontSize: '12px', fontWeight: 600,
                                color: 'var(--text-muted, #888)', marginBottom: '6px'
                            }}>
                                Escalation Rules (when WF1 must pause AI & raise HIGH-risk alert)
                            </label>
                            <textarea
                                rows={3}
                                value={agentConfig.escalationRules}
                                onChange={(e) => setAgentConfig((p) => ({ ...p, escalationRules: e.target.value }))}
                                placeholder="e.g. Escalate immediately on refund disputes, damaged items, medical emergencies, or when the customer asks for a manager."
                                style={{
                                    width: '100%', padding: '10px 14px', borderRadius: '10px',
                                    border: '1px solid var(--border-subtle, #333)',
                                    background: 'var(--bg-input, #262626)',
                                    color: 'var(--text-primary, #F5F6FA)', fontSize: '13px',
                                    lineHeight: 1.5, outline: 'none', boxSizing: 'border-box', resize: 'vertical'
                                }}
                            />
                        </div>

                        <div style={{ marginBottom: '18px' }}>
                            <label style={{
                                display: 'flex', alignItems: 'center', gap: '6px',
                                fontSize: '12px', fontWeight: 600, color: 'var(--text-muted, #888)', marginBottom: '10px'
                            }}>
                                <Wrench size={14} /> Enabled Action Tools
                            </label>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(250px, 100%), 1fr))', gap: '10px' }}>
                                {AVAILABLE_TOOLS.map((tool) => {
                                    const checked = agentConfig.enabledTools.includes(tool.id);
                                    return (
                                        <label
                                            key={tool.id}
                                            style={{
                                                display: 'flex', alignItems: 'flex-start', gap: '10px',
                                                padding: '12px', borderRadius: '10px', cursor: 'pointer',
                                                background: checked ? 'rgba(128, 91, 231, 0.12)' : 'var(--bg-input, #262626)',
                                                border: checked
                                                    ? '1px solid rgba(128, 91, 231, 0.45)'
                                                    : '1px solid var(--border-subtle, #333)',
                                                transition: 'all 0.2s'
                                            }}
                                        >
                                            <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={() => handleToggleTool(tool.id)}
                                                style={{ marginTop: '2px', accentColor: '#805BE7', cursor: 'pointer' }}
                                            />
                                            <div>
                                                <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary, #F5F6FA)' }}>
                                                    {tool.label}
                                                </div>
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted, #888)', marginTop: '2px', lineHeight: 1.4 }}>
                                                    <code>{tool.id}</code> — {tool.description}
                                                </div>
                                            </div>
                                        </label>
                                    );
                                })}
                            </div>
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                            {agentSuccess && (
                                <span style={{ fontSize: '13px', color: '#34D399', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600 }}>
                                    <CheckCircle size={15} /> Agent Configuration Saved!
                                </span>
                            )}
                            <button
                                type="button"
                                onClick={handleSaveAgentConfig}
                                disabled={savingAgent}
                                style={{
                                    padding: '10px 22px', minHeight: '42px', borderRadius: '10px', border: 'none',
                                    background: savingAgent ? 'rgba(128, 91, 231,0.35)' : 'var(--brand-gradient)',
                                    color: '#fff', fontSize: '13px', fontWeight: 600,
                                    cursor: savingAgent ? 'not-allowed' : 'pointer',
                                    display: 'flex', alignItems: 'center', gap: '8px'
                                }}
                            >
                                {savingAgent ? <Loader2 className="spin" size={15} /> : <Save size={15} />}
                                {savingAgent ? 'Saving...' : 'Save Agent Configuration'}
                            </button>
                        </div>
                    </>
                )}
            </SectionCard>

            {/* Team Members Section */}
            <SectionCard
                icon={Users}
                title="Team Members"
                subtitle="Manage Owner and Sales Rep accounts strictly scoped to this workspace"
                action={
                    <button
                        type="button"
                        onClick={() => {
                            setTeamError(null);
                            setTeamFeedback(null);
                            setShowAddMemberForm((prev) => !prev);
                        }}
                        style={{
                            padding: '8px 14px', minHeight: '40px',
                            borderRadius: '8px',
                            border: showAddMemberForm ? '1px solid var(--border-subtle, #333)' : 'none',
                            background: showAddMemberForm ? 'transparent' : 'var(--brand-gradient)',
                            color: showAddMemberForm ? 'var(--text-primary, #F5F6FA)' : '#fff',
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                        }}
                    >
                        {showAddMemberForm ? <X size={14} /> : <UserPlus size={14} />}
                        {showAddMemberForm ? 'Cancel' : 'Add Team Member'}
                    </button>
                }
            >
                {teamError && (
                    <div style={{
                        marginBottom: '14px', padding: '10px 12px', borderRadius: '8px',
                        background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.35)',
                        color: '#FCA5A5', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '8px'
                    }}>
                        <AlertCircle size={14} /> {teamError}
                    </div>
                )}

                {teamFeedback && (
                    <div style={{
                        marginBottom: '14px', padding: '10px 12px', borderRadius: '8px',
                        background: 'rgba(52, 211, 153, 0.12)', border: '1px solid rgba(52, 211, 153, 0.35)',
                        color: '#34D399', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '8px'
                    }}>
                        <CheckCircle size={14} /> {teamFeedback}
                    </div>
                )}

                {showAddMemberForm && (
                    <form
                        onSubmit={handleAddTeamMember}
                        style={{
                            marginBottom: '18px',
                            padding: '16px',
                            borderRadius: '12px',
                            background: 'rgba(128, 91, 231, 0.06)',
                            border: '1px solid rgba(128, 91, 231, 0.28)',
                        }}
                    >
                        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary, #F5F6FA)', marginBottom: '12px' }}>
                            Create New Team Account
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: '12px' }}>
                            <div>
                                <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-muted, #888)', marginBottom: '5px' }}>
                                    Full Name
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={newMember.name}
                                    onChange={(e) => setNewMember((p) => ({ ...p, name: e.target.value }))}
                                    placeholder="e.g. Salma Hassan"
                                    style={{
                                        width: '100%', padding: '9px 12px', borderRadius: '8px',
                                        border: '1px solid var(--border-subtle, #333)',
                                        background: 'var(--bg-input, #262626)',
                                        color: 'var(--text-primary, #F5F6FA)', fontSize: '13px',
                                        outline: 'none', boxSizing: 'border-box',
                                    }}
                                />
                            </div>
                            <div>
                                <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-muted, #888)', marginBottom: '5px' }}>
                                    Work Email
                                </label>
                                <input
                                    type="email"
                                    required
                                    value={newMember.email}
                                    onChange={(e) => setNewMember((p) => ({ ...p, email: e.target.value }))}
                                    placeholder="salma@business.com"
                                    style={{
                                        width: '100%', padding: '9px 12px', borderRadius: '8px',
                                        border: '1px solid var(--border-subtle, #333)',
                                        background: 'var(--bg-input, #262626)',
                                        color: 'var(--text-primary, #F5F6FA)', fontSize: '13px',
                                        outline: 'none', boxSizing: 'border-box',
                                    }}
                                />
                            </div>
                            <div>
                                <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-muted, #888)', marginBottom: '5px' }}>
                                    Temporary Password
                                </label>
                                <input
                                    type="password"
                                    required
                                    minLength={8}
                                    value={newMember.password}
                                    onChange={(e) => setNewMember((p) => ({ ...p, password: e.target.value }))}
                                    placeholder="Min. 8 characters"
                                    style={{
                                        width: '100%', padding: '9px 12px', borderRadius: '8px',
                                        border: '1px solid var(--border-subtle, #333)',
                                        background: 'var(--bg-input, #262626)',
                                        color: 'var(--text-primary, #F5F6FA)', fontSize: '13px',
                                        outline: 'none', boxSizing: 'border-box',
                                    }}
                                />
                            </div>
                            <div>
                                <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-muted, #888)', marginBottom: '5px' }}>
                                    Role
                                </label>
                                <select
                                    value={newMember.role}
                                    onChange={(e) => setNewMember((p) => ({ ...p, role: e.target.value }))}
                                    style={{
                                        width: '100%', padding: '9px 12px', borderRadius: '8px',
                                        border: '1px solid var(--border-subtle, #333)',
                                        background: 'var(--bg-input, #262626)',
                                        color: 'var(--text-primary, #F5F6FA)', fontSize: '13px',
                                        outline: 'none', boxSizing: 'border-box',
                                    }}
                                >
                                    <option value="SALES_REP">Sales Rep</option>
                                    <option value="OWNER">Owner</option>
                                </select>
                            </div>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '14px' }}>
                            <button
                                type="submit"
                                disabled={addingMember}
                                style={{
                                    padding: '9px 18px', minHeight: '42px', borderRadius: '8px', border: 'none',
                                    background: addingMember ? 'rgba(128, 91, 231, 0.35)' : 'var(--brand-gradient)',
                                    color: '#fff', fontSize: '13px', fontWeight: 600,
                                    cursor: addingMember ? 'not-allowed' : 'pointer',
                                    display: 'flex', alignItems: 'center', gap: '6px',
                                }}
                            >
                                {addingMember ? <Loader2 className="spin" size={14} /> : <UserPlus size={14} />}
                                {addingMember ? 'Creating Account...' : 'Create Team Account'}
                            </button>
                        </div>
                    </form>
                )}

                {loadingTeam ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-muted, #888)', fontSize: '13px', padding: '12px 0' }}>
                        <Loader2 className="spin" size={16} /> Loading workspace team...
                    </div>
                ) : teamMembers.length === 0 ? (
                    <div style={{ fontSize: '13px', color: 'var(--text-muted, #888)', padding: '8px 0' }}>
                        No team members found in this workspace yet.
                    </div>
                ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {teamMembers.map((member) => {
                            const roleUpper = String(member.role || '').trim().toUpperCase();
                            const isSelf = member.id === user?.id;
                            const protectedAdmin = isSuperAdmin(roleUpper);
                            const canRemove = !isSelf && !protectedAdmin;
                            const isDeleting = deletingMemberId === member.id;

                            const roleColors =
                                roleUpper === 'SUPER_ADMIN'
                                    ? { bg: 'rgba(128, 91, 231, 0.18)', text: '#B79FF8' }
                                    : roleUpper === 'OWNER' || roleUpper === 'ADMIN'
                                    ? { bg: 'rgba(52, 211, 153, 0.14)', text: '#34D399' }
                                    : { bg: 'rgba(56, 189, 248, 0.14)', text: '#38BDF8' };

                            return (
                                <div
                                    key={member.id}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: '12px',
                                        padding: '12px 14px',
                                        borderRadius: '10px',
                                        background: 'var(--bg-input, #262626)',
                                        border: '1px solid var(--border-subtle, #333)',
                                        flexWrap: 'wrap',
                                    }}
                                >
                                    <div style={{ minWidth: 0 }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                            <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary, #F5F6FA)' }}>
                                                {member.name || member.displayName || 'Unnamed User'}
                                            </span>
                                            <span
                                                style={{
                                                    fontSize: '11px',
                                                    fontWeight: 600,
                                                    padding: '2px 8px',
                                                    borderRadius: '6px',
                                                    background: roleColors.bg,
                                                    color: roleColors.text,
                                                }}
                                            >
                                                {getRoleDisplayLabel(member.role)}
                                            </span>
                                            {isSelf && (
                                                <span style={{ fontSize: '11px', color: 'var(--text-muted, #888)' }}>
                                                    (You)
                                                </span>
                                            )}
                                        </div>
                                        <div style={{ fontSize: '12px', color: 'var(--text-muted, #888)', marginTop: '3px' }}>
                                            {member.email}
                                        </div>
                                    </div>

                                    {canRemove && (
                                        <button
                                            type="button"
                                            disabled={isDeleting}
                                            onClick={() => handleDeleteTeamMember(member)}
                                            style={{
                                                padding: '7px 12px',
                                                borderRadius: '8px',
                                                border: '1px solid rgba(239, 68, 68, 0.35)',
                                                background: 'rgba(239, 68, 68, 0.08)',
                                                color: '#FCA5A5',
                                                fontSize: '12px',
                                                fontWeight: 600,
                                                cursor: isDeleting ? 'not-allowed' : 'pointer',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '5px',
                                                opacity: isDeleting ? 0.6 : 1,
                                            }}
                                        >
                                            {isDeleting ? <Loader2 className="spin" size={13} /> : <Trash2 size={13} />}
                                            {isDeleting ? 'Removing...' : 'Remove'}
                                        </button>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </SectionCard>

            {/* Profile Section */}
            <SectionCard icon={User} title="Profile Information">
                <FormInput icon={User} label="Display Name" value={settings.displayName}
                    onChange={(e) => setSettings(p => ({ ...p, displayName: e.target.value }))}
                    placeholder="Your display name" />
                <FormInput icon={Mail} label="Email" type="email" value={settings.email}
                    onChange={(e) => setSettings(p => ({ ...p, email: e.target.value }))}
                    placeholder="your@email.com" />
            </SectionCard>

            {/* Appearance */}
            <SectionCard icon={settings.theme === 'dark' ? Moon : Sun} title="Appearance">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                    <div>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary, #F5F6FA)', marginBottom: '2px', fontSize: '13px' }}>
                            Theme
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--text-muted, #888)' }}>
                            Choose your preferred color scheme
                        </div>
                    </div>
                    <button type="button" onClick={handleThemeToggle} style={{
                        padding: '8px 16px', borderRadius: '8px',
                        border: '1px solid var(--border-subtle, #333)',
                        background: 'var(--bg-input, #262626)',
                        color: 'var(--text-primary, #F5F6FA)', fontSize: '12px',
                        fontWeight: 600, cursor: 'pointer',
                        display: 'flex', alignItems: 'center', gap: '6px'
                    }}>
                        {settings.theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
                        {settings.theme === 'dark' ? 'Light' : 'Dark'}
                    </button>
                </div>

                <div style={{ marginBottom: '4px' }}>
                    <label style={{
                        display: 'flex', alignItems: 'center', gap: '6px',
                        fontSize: '12px', fontWeight: 600, color: 'var(--text-muted, #888)', marginBottom: '6px'
                    }}>
                        <Globe size={14} /> Language
                    </label>
                    <select value={settings.language}
                        onChange={(e) => setSettings(p => ({ ...p, language: e.target.value }))}
                        style={{
                            width: '100%', padding: '10px 14px', borderRadius: '10px',
                            border: '1px solid var(--border-subtle, #333)',
                            background: 'var(--bg-input, #262626)',
                            color: 'var(--text-primary, #F5F6FA)', fontSize: '13px', outline: 'none'
                        }}>
                        <option value="en">English</option>
                        <option value="ar">العربية (Arabic)</option>
                        <option value="fr">Français (French)</option>
                        <option value="de">Deutsch (German)</option>
                        <option value="sw">Kiswahili (Swahili)</option>
                    </select>
                </div>
            </SectionCard>

            {/* Notifications */}
            <SectionCard icon={Bell} title="Notifications">
                <Toggle
                    label="Push Notifications"
                    description="Receive notifications about important updates"
                    checked={settings.notifications}
                    onChange={(e) => setSettings(p => ({ ...p, notifications: e.target.checked }))}
                />
            </SectionCard>

            {/* Security */}
            <SectionCard icon={Shield} title="Security">
                <Toggle
                    label="Two-Factor Authentication"
                    description="Add an extra layer of security to your account"
                    checked={settings.twoFactor}
                    onChange={(e) => setSettings(p => ({ ...p, twoFactor: e.target.checked }))}
                />
                <button type="button" style={{
                    marginTop: '16px', padding: '10px 16px', borderRadius: '8px',
                    border: '1px solid var(--border-subtle, #333)',
                    background: 'transparent', color: 'var(--text-primary, #F5F6FA)',
                    fontSize: '12px', fontWeight: 600, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: '6px'
                }}>
                    <Key size={14} /> Change Password
                </button>
            </SectionCard>

            {/* Save Profile Settings Button */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '12px', marginTop: '8px' }}>
                {savedSuccess && (
                    <span style={{ fontSize: '13px', color: '#34D399', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600 }}>
                        <CheckCircle size={16} /> Saved to Database!
                    </span>
                )}
                <button type="button" onClick={handleSave} disabled={saving} style={{
                    padding: '12px 28px', borderRadius: '10px', border: 'none',
                    background: saving ? 'rgba(128, 91, 231,0.3)' : 'var(--brand-gradient)',
                    color: '#fff', fontSize: '14px', fontWeight: 600,
                    cursor: saving ? 'not-allowed' : 'pointer',
                    display: 'flex', alignItems: 'center', gap: '8px',
                    transition: 'all 0.2s'
                }}>
                    <Save size={16} /> {saving ? 'Saving...' : 'Save Settings'}
                </button>
            </div>

            <style>{`
                @keyframes lf-spin { to { transform: rotate(360deg); } }
                .spin { animation: lf-spin 1s linear infinite; }
            `}</style>
        </div>
    );
}

export default SettingsPage;
