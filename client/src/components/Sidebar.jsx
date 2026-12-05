import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import LanguageSwitcher from './LanguageSwitcher';
import BrandLogo from './BrandLogo';
import leadflowService from '../services/leadflowService';
import { getActiveOrganizationId, setActiveOrganizationId } from '../utils/organization';
import {
    isSuperAdmin,
    canAccessFeature,
    getRoleDisplayLabel,
} from '../utils/permissions';
import {
    LayoutDashboard, MessageSquare, TrendingUp, Brain,
    BookOpen, CheckSquare, Puzzle, Settings,
    LogOut, Sun, Moon, Search,
    ChevronLeft, Menu, Bot, Building2, ChevronsUpDown, Check,
    Plus, X, CheckCircle2, AlertCircle, Loader2, ArrowRight
} from 'lucide-react';
import './Sidebar.css';

const INITIAL_ONBOARD_FORM = {
    name: '',
    businessType: 'ECOMMERCE',
    ownerName: '',
    ownerEmail: '',
    ownerPassword: '',
    salesName: '',
    salesEmail: '',
    salesPassword: '',
};

const ONBOARD_BUSINESS_TYPES = [
    { value: 'ECOMMERCE', label: 'E-Commerce Store' },
    { value: 'CLINIC', label: 'Medical / Dental Clinic' },
    { value: 'REAL_ESTATE', label: 'Real Estate & Property' },
    { value: 'GENERAL', label: 'General Business' },
];

const Sidebar = ({ isSidebarCollapsed: controlledCollapsed, onToggleSidebar, isMobile = false }) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const location = useLocation();
    const { user, logout } = useAuth();
    const [searchQuery, setSearchQuery] = useState('');
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const [organizations, setOrganizations] = useState([]);
    const [isOrgMenuOpen, setIsOrgMenuOpen] = useState(false);
    const [isOnboardModalOpen, setIsOnboardModalOpen] = useState(false);
    const [onboardForm, setOnboardForm] = useState(INITIAL_ONBOARD_FORM);
    const [onboardLoading, setOnboardLoading] = useState(false);
    const [onboardError, setOnboardError] = useState(null);
    const [onboardResult, setOnboardResult] = useState(null);

    // Support both controlled prop from AppLayout and standalone internal state
    const [internalCollapsed, setInternalCollapsed] = useState(false);
    const isSidebarCollapsed = controlledCollapsed !== undefined ? controlledCollapsed : internalCollapsed;

    const handleToggleCollapse = () => {
        if (onToggleSidebar) {
            onToggleSidebar();
        } else {
            setInternalCollapsed(prev => !prev);
        }
    };

    const [theme, setTheme] = useState(() => {
        return localStorage.getItem('theme') || 'dark';
    });

    const userData = {
        name: user?.displayName || user?.name || 'Demo User',
        role: getRoleDisplayLabel(user?.role)
    };

    useEffect(() => {
        document.documentElement.setAttribute('data-theme', theme);
        localStorage.setItem('theme', theme);
    }, [theme]);

    useEffect(() => {
        const handleKeyDown = (e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
                e.preventDefault();
                if (isSidebarCollapsed && onToggleSidebar) {
                    onToggleSidebar();
                }
                setIsSearchOpen(true);
                setTimeout(() => {
                    document.getElementById('sidebar-search')?.focus();
                }, 50);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isSidebarCollapsed, onToggleSidebar]);

    const canSwitchWorkspaces = isSuperAdmin(user?.role);

    const fetchOrganizations = useCallback(async () => {
        if (!user || !canSwitchWorkspaces) {
            setOrganizations([]);
            return [];
        }
        const data = await leadflowService.getOrganizations();
        const list = Array.isArray(data?.organizations)
            ? data.organizations
            : Array.isArray(data?.items)
            ? data.items
            : [];
        setOrganizations(list);
        return list;
    }, [user, canSwitchWorkspaces]);

    useEffect(() => {
        let cancelled = false;
        fetchOrganizations().catch(() => {
            if (!cancelled) setOrganizations([]);
        });

        return () => {
            cancelled = true;
        };
    }, [fetchOrganizations]);

    useEffect(() => {
        if (!isOnboardModalOpen) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape' && !onboardLoading) {
                setIsOnboardModalOpen(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOnboardModalOpen, onboardLoading]);

    const activeOrgId = getActiveOrganizationId(user);
    const activeOrg =
        organizations.find((o) => o.id === activeOrgId) || organizations[0] || null;

    const handleSelectWorkspace = (orgId) => {
        setIsOrgMenuOpen(false);
        if (!orgId || orgId === activeOrgId) return;
        setActiveOrganizationId(orgId);
        window.location.reload();
    };

    const handleOpenOnboardModal = () => {
        setIsOrgMenuOpen(false);
        setOnboardForm(INITIAL_ONBOARD_FORM);
        setOnboardError(null);
        setOnboardResult(null);
        setIsOnboardModalOpen(true);
    };

    const handleOnboardSubmit = async (e) => {
        e.preventDefault();
        setOnboardError(null);

        if (!onboardForm.name.trim()) {
            setOnboardError('Business name is required.');
            return;
        }
        if (onboardForm.ownerPassword.length < 8 || onboardForm.salesPassword.length < 8) {
            setOnboardError('Both Owner and Sales Rep passwords must be at least 8 characters.');
            return;
        }

        setOnboardLoading(true);
        try {
            const created = await leadflowService.createOrganization({
                name: onboardForm.name.trim(),
                businessType: onboardForm.businessType,
                owner: {
                    name: onboardForm.ownerName.trim(),
                    email: onboardForm.ownerEmail.trim(),
                    password: onboardForm.ownerPassword,
                },
                salesRep: {
                    name: onboardForm.salesName.trim(),
                    email: onboardForm.salesEmail.trim(),
                    password: onboardForm.salesPassword,
                },
            });
            setOnboardResult(created);
            await fetchOrganizations().catch(() => {});
        } catch (err) {
            setOnboardError(
                err?.response?.data?.error ||
                    err?.message ||
                    'Failed to onboard business workspace.'
            );
        } finally {
            setOnboardLoading(false);
        }
    };

    const toggleTheme = () => {
        setTheme(prev => prev === 'dark' ? 'light' : 'dark');
    };

    const handleLogout = () => {
        logout();
        navigate('/login');
    };

    const isActive = (path) => {
        return location.pathname === path || location.pathname.startsWith(path + '/');
    };

    const navItems = [
        { id: 'dashboard', label: 'Dashboard', path: '/leadflow', icon: LayoutDashboard, keywords: ['home', 'dashboard', 'overview'], section: 'Main' },
        { id: 'conversations', label: 'Conversations', path: '/conversations', icon: MessageSquare, keywords: ['inbox', 'messages', 'chat', 'conversations'], section: 'Main' },
        { id: 'opportunities', label: 'Revenue Opportunities', path: '/opportunities', icon: TrendingUp, keywords: ['revenue', 'opportunities', 'leads', 'pipeline'], section: 'Revenue' },
        { id: 'analytics', label: 'AI Analytics', path: '/analytics', icon: Brain, keywords: ['analytics', 'ai', 'insights', 'questions'], section: 'Revenue' },
        { id: 'copilots', label: 'Sales Co-Pilots', path: '/copilots', icon: Bot, keywords: ['copilots', 'coaching', 'sales', 'ai', 'strategy'], section: 'Revenue' },
        { id: 'knowledge', label: 'Knowledge Base', path: '/knowledge', icon: BookOpen, keywords: ['knowledge', 'faq', 'docs', 'information'], section: 'Operations' },
        { id: 'approvals', label: 'Approvals', path: '/approvals', icon: CheckSquare, keywords: ['approvals', 'review', 'pending'], section: 'Operations' },
        { id: 'integrations', label: 'Integrations', path: '/integrations', icon: Puzzle, keywords: ['integrations', 'messenger', 'channels'], section: 'Operations' },
        { id: 'settings', label: 'Settings', path: '/settings', icon: Settings, keywords: ['settings', 'preferences', 'config'], section: 'Operations' },
    ];

    const visibleNavItems = navItems.filter((item) =>
        canAccessFeature(user?.role, item.id)
    );

    const mainItems = visibleNavItems.filter((item) => item.section === 'Main');
    const revenueItems = visibleNavItems.filter((item) => item.section === 'Revenue');
    const operationsItems = visibleNavItems.filter((item) => item.section === 'Operations');

    const filteredItems = searchQuery.length > 0
        ? visibleNavItems.filter(item => {
            const searchLower = searchQuery.toLowerCase();
            const labelMatch = item.label.toLowerCase().includes(searchLower);
            const keywordMatch = item.keywords.some(kw => kw.includes(searchLower));
            return labelMatch || keywordMatch;
        })
        : [];

    const handleNavigation = (path) => {
        navigate(path);
        setSearchQuery('');
        setIsSearchOpen(false);
        if (isMobile && !isSidebarCollapsed && onToggleSidebar) {
            onToggleSidebar();
        }
    };

    const handleBrandClick = () => {
        setSearchQuery('');
        setIsSearchOpen(false);
        if (isMobile && !isSidebarCollapsed && onToggleSidebar) {
            onToggleSidebar();
        }
    };

    return (
        <aside
            className={`sidebar ${isSidebarCollapsed ? 'collapsed' : ''}`}
            aria-label="Sidebar Navigation"
        >
            {/* Header — Clickable Theme-Aware Brand Logo + Separate Collapse Toggle */}
            <div className="sidebar-header">
                <Link
                    to="/leadflow"
                    className="sidebar-brand-link"
                    aria-label="Go to LeadFlow Dashboard"
                    title="Go to LeadFlow Dashboard"
                    onClick={handleBrandClick}
                >
                    <BrandLogo
                        variant={isSidebarCollapsed ? 'mark' : 'full'}
                        className={isSidebarCollapsed ? 'sidebar-brand-mark' : 'sidebar-brand-logo'}
                    />
                </Link>

                <button
                    type="button"
                    className="sidebar-collapse-btn"
                    onClick={handleToggleCollapse}
                    title={isSidebarCollapsed ? 'Expand sidebar' : (isMobile ? 'Close navigation menu' : 'Collapse sidebar')}
                    aria-label={isSidebarCollapsed ? 'Expand sidebar' : (isMobile ? 'Close navigation menu' : 'Collapse sidebar')}
                >
                    {isSidebarCollapsed ? <Menu size={18} /> : (isMobile ? <X size={20} /> : <ChevronLeft size={18} />)}
                </button>
            </div>

            {/* Super Admin Workspace Switcher & Onboarding (never rendered for OWNER or SALES_REP) */}
            {!isSidebarCollapsed && canSwitchWorkspaces && (
                <div className="sidebar-workspace-container">
                    <button
                        type="button"
                        className="workspace-switcher-btn"
                        onClick={() => setIsOrgMenuOpen((prev) => !prev)}
                        title="Switch Active Organization"
                    >
                        <div className="workspace-switcher-meta">
                            <Building2 size={14} className="workspace-icon" />
                            <div className="workspace-text-group">
                                <div className="workspace-name">
                                    {activeOrg?.name || 'Select Workspace'}
                                </div>
                                <span className="workspace-pill">
                                    {activeOrg?.businessType || 'PLATFORM'}
                                </span>
                            </div>
                        </div>
                        <ChevronsUpDown size={14} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
                    </button>

                    <button
                        type="button"
                        className="workspace-new-btn"
                        onClick={handleOpenOnboardModal}
                    >
                        <Plus size={13} /> New Business
                    </button>

                    {isOrgMenuOpen && (
                        <>
                            <div
                                className="workspace-backdrop"
                                onClick={() => setIsOrgMenuOpen(false)}
                            />
                            <div className="workspace-dropdown" role="listbox" aria-label="Workspaces">
                                <div className="workspace-dropdown-header">Switch Workspace</div>
                                {organizations.map((org) => {
                                    const selected = org.id === activeOrg?.id;
                                    return (
                                        <button
                                            key={org.id}
                                            type="button"
                                            className={`workspace-option ${selected ? 'selected' : ''}`}
                                            onClick={() => handleSelectWorkspace(org.id)}
                                        >
                                            <div className="workspace-option-info">
                                                <div className="workspace-option-name">{org.name}</div>
                                                <span className="workspace-pill">
                                                    {org.businessType || 'GENERAL'}
                                                </span>
                                            </div>
                                            {selected && <Check size={14} style={{ color: '#34D399', flexShrink: 0 }} />}
                                        </button>
                                    );
                                })}
                                <div className="workspace-dropdown-divider" />
                                <button
                                    type="button"
                                    className="workspace-option"
                                    onClick={handleOpenOnboardModal}
                                    style={{ color: '#B79FF8', fontWeight: 600 }}
                                >
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}>
                                        <Plus size={13} /> Onboard New Business
                                    </div>
                                </button>
                            </div>
                        </>
                    )}
                </div>
            )}

            {/* Search (hidden when collapsed) */}
            {!isSidebarCollapsed && (
                <div className="sidebar-search-container">
                    <div className="sidebar-search-wrapper">
                        <Search className="search-icon" size={16} />
                        <input
                            id="sidebar-search"
                            type="text"
                            className="sidebar-search-input"
                            placeholder="Search... (Ctrl+K)"
                            value={searchQuery}
                            onChange={(e) => {
                                setSearchQuery(e.target.value);
                                setIsSearchOpen(e.target.value.length > 0);
                            }}
                            onFocus={() => searchQuery.length > 0 && setIsSearchOpen(true)}
                        />
                    </div>
                    {isSearchOpen && filteredItems.length > 0 && (
                        <div className="search-dropdown">
                            {filteredItems.map(item => (
                                <button
                                    key={item.id}
                                    className="search-result-item"
                                    onClick={() => handleNavigation(item.path)}
                                >
                                    <item.icon size={16} />
                                    <span>{item.label}</span>
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* Navigation */}
            <nav className="sidebar-nav">
                {mainItems.length > 0 && (
                    <div className="nav-section">
                        {!isSidebarCollapsed && <div className="section-label">Main</div>}
                        {mainItems.map(item => (
                            <button
                                key={item.id}
                                className={`nav-item ${isActive(item.path) ? 'active' : ''}`}
                                onClick={() => handleNavigation(item.path)}
                                title={item.label}
                            >
                                <item.icon size={18} className="nav-icon" />
                                {!isSidebarCollapsed && <span className="nav-label">{item.label}</span>}
                            </button>
                        ))}
                    </div>
                )}

                {revenueItems.length > 0 && (
                    <div className="nav-section">
                        {!isSidebarCollapsed && <div className="section-label">Revenue</div>}
                        {revenueItems.map(item => (
                            <button
                                key={item.id}
                                className={`nav-item ${isActive(item.path) ? 'active' : ''}`}
                                onClick={() => handleNavigation(item.path)}
                                title={item.label}
                            >
                                <item.icon size={18} className="nav-icon" />
                                {!isSidebarCollapsed && <span className="nav-label">{item.label}</span>}
                            </button>
                        ))}
                    </div>
                )}

                {operationsItems.length > 0 && (
                    <div className="nav-section">
                        {!isSidebarCollapsed && <div className="section-label">Operations</div>}
                        {operationsItems.map(item => (
                            <button
                                key={item.id}
                                className={`nav-item ${isActive(item.path) ? 'active' : ''}`}
                                onClick={() => handleNavigation(item.path)}
                                title={item.label}
                            >
                                <item.icon size={18} className="nav-icon" />
                                {!isSidebarCollapsed && <span className="nav-label">{item.label}</span>}
                            </button>
                        ))}
                    </div>
                )}
            </nav>

            {/* Footer */}
            <div className="sidebar-footer">
                {!isSidebarCollapsed && (
                    <div className="footer-links" style={{ padding: '8px 12px', borderBottom: 'none' }}>
                        <LanguageSwitcher />
                    </div>
                )}
                <div className="user-plate">
                    <div className="user-info">
                        <div
                            className="user-avatar"
                            title={userData.name}
                            style={{
                                background: 'var(--brand-gradient)',
                                border: 'none',
                                color: '#fff',
                                fontWeight: '700'
                            }}
                        >
                            {userData.name.charAt(0).toUpperCase()}
                        </div>
                        {!isSidebarCollapsed && (
                            <div className="user-details">
                                <div className="user-name">{userData.name}</div>
                                <div className="user-role" style={{ color: 'var(--text-muted)', fontSize: '11px' }}>{userData.role}</div>
                            </div>
                        )}
                    </div>
                    <div className="control-cluster">
                        <button className="control-btn" onClick={toggleTheme} title="Toggle theme">
                            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
                        </button>
                        {!isSidebarCollapsed && (
                            <button className="control-btn" onClick={handleLogout} title="Logout">
                                <LogOut size={16} />
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {isOnboardModalOpen &&
                createPortal(
                    <div
                        style={{
                            position: 'fixed',
                            inset: 0,
                            zIndex: 1300,
                            background: 'rgba(0, 0, 0, 0.72)',
                            backdropFilter: 'blur(4px)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            padding: '16px',
                        }}
                        onClick={() => {
                            if (!onboardLoading) setIsOnboardModalOpen(false);
                        }}
                    >
                        <div
                            className="lf-modal-panel"
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby="onboard-business-title"
                            onClick={(e) => e.stopPropagation()}
                            style={{
                                width: '100%',
                                maxWidth: '580px',
                                maxHeight: '90dvh',
                                overflowY: 'auto',
                                borderRadius: '16px',
                                background: 'var(--bg-surface, #1E2025)',
                                border: '1px solid var(--border-subtle, #2f323a)',
                                boxShadow: '0 24px 60px rgba(0, 0, 0, 0.55)',
                                padding: '20px',
                                color: 'var(--text-primary, #F5F6FA)',
                            }}
                        >
                            <div
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    marginBottom: '18px',
                                    paddingBottom: '14px',
                                    borderBottom: '1px solid var(--border-subtle, #2a2d35)',
                                }}
                            >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <div
                                        style={{
                                            width: '34px',
                                            height: '34px',
                                            borderRadius: '10px',
                                            background: 'rgba(128, 91, 231, 0.16)',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            color: '#B79FF8',
                                        }}
                                    >
                                        <Building2 size={18} />
                                    </div>
                                    <div>
                                        <h2
                                            id="onboard-business-title"
                                            style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}
                                        >
                                            Onboard New Business
                                        </h2>
                                        <div style={{ fontSize: '12px', color: 'var(--text-muted, #888)' }}>
                                            Provision an isolated tenant with Owner & Sales Rep accounts
                                        </div>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    disabled={onboardLoading}
                                    onClick={() => setIsOnboardModalOpen(false)}
                                    style={{
                                        background: 'transparent',
                                        border: '1px solid var(--border-subtle, #333)',
                                        borderRadius: '8px',
                                        width: '40px',
                                        height: '40px',
                                        minWidth: '40px',
                                        minHeight: '40px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        flexShrink: 0,
                                        color: 'var(--text-muted, #999)',
                                        cursor: onboardLoading ? 'not-allowed' : 'pointer',
                                    }}
                                    aria-label="Close modal"
                                >
                                    <X size={18} />
                                </button>
                            </div>

                            {onboardError && (
                                <div
                                    style={{
                                        marginBottom: '14px',
                                        padding: '10px 12px',
                                        borderRadius: '8px',
                                        background: 'rgba(239, 68, 68, 0.12)',
                                        border: '1px solid rgba(239, 68, 68, 0.35)',
                                        color: '#FCA5A5',
                                        fontSize: '12px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '8px',
                                    }}
                                >
                                    <AlertCircle size={15} /> {onboardError}
                                </div>
                            )}

                            {onboardResult ? (
                                <div>
                                    <div
                                        style={{
                                            padding: '16px',
                                            borderRadius: '12px',
                                            background: 'rgba(52, 211, 153, 0.1)',
                                            border: '1px solid rgba(52, 211, 153, 0.3)',
                                            marginBottom: '16px',
                                        }}
                                    >
                                        <div
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '8px',
                                                color: '#34D399',
                                                fontSize: '14px',
                                                fontWeight: 700,
                                                marginBottom: '8px',
                                            }}
                                        >
                                            <CheckCircle2 size={18} /> Business Workspace Provisioned!
                                        </div>
                                        <div style={{ fontSize: '13px', color: 'var(--text-primary, #F5F6FA)' }}>
                                            <strong>{onboardResult.organization?.name}</strong>{' '}
                                            <span className="workspace-pill" style={{ marginLeft: '6px' }}>
                                                {onboardResult.organization?.businessType}
                                            </span>
                                        </div>
                                        <div style={{ fontSize: '12px', color: 'var(--text-muted, #888)', marginTop: '4px' }}>
                                            Slug: <code>{onboardResult.organization?.slug}</code>
                                        </div>
                                    </div>

                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(210px, 100%), 1fr))', gap: '10px', marginBottom: '18px' }}>
                                        <div
                                            style={{
                                                padding: '12px',
                                                borderRadius: '10px',
                                                background: 'var(--bg-input, #262626)',
                                                border: '1px solid var(--border-subtle, #333)',
                                            }}
                                        >
                                            <div style={{ fontSize: '11px', fontWeight: 700, color: '#34D399', marginBottom: '4px' }}>
                                                BUSINESS OWNER
                                            </div>
                                            <div style={{ fontSize: '13px', fontWeight: 600 }}>
                                                {onboardResult.accounts?.owner?.name}
                                            </div>
                                            <div style={{ fontSize: '12px', color: 'var(--text-muted, #888)' }}>
                                                {onboardResult.accounts?.owner?.email}
                                            </div>
                                        </div>
                                        <div
                                            style={{
                                                padding: '12px',
                                                borderRadius: '10px',
                                                background: 'var(--bg-input, #262626)',
                                                border: '1px solid var(--border-subtle, #333)',
                                            }}
                                        >
                                            <div style={{ fontSize: '11px', fontWeight: 700, color: '#38BDF8', marginBottom: '4px' }}>
                                                SALES WORKER
                                            </div>
                                            <div style={{ fontSize: '13px', fontWeight: 600 }}>
                                                {onboardResult.accounts?.salesRep?.name}
                                            </div>
                                            <div style={{ fontSize: '12px', color: 'var(--text-muted, #888)' }}>
                                                {onboardResult.accounts?.salesRep?.email}
                                            </div>
                                        </div>
                                    </div>

                                    <div style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: '10px' }}>
                                        <button
                                            type="button"
                                            onClick={() => setIsOnboardModalOpen(false)}
                                            style={{
                                                padding: '9px 16px',
                                                minHeight: '42px',
                                                borderRadius: '8px',
                                                border: '1px solid var(--border-subtle, #333)',
                                                background: 'transparent',
                                                color: 'var(--text-primary, #F5F6FA)',
                                                fontSize: '13px',
                                                fontWeight: 600,
                                                cursor: 'pointer',
                                            }}
                                        >
                                            Done
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleSelectWorkspace(onboardResult.organization?.id)}
                                            style={{
                                                padding: '9px 18px',
                                                minHeight: '42px',
                                                borderRadius: '8px',
                                                border: 'none',
                                                background: 'var(--brand-gradient)',
                                                color: '#fff',
                                                fontSize: '13px',
                                                fontWeight: 600,
                                                cursor: 'pointer',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '6px',
                                            }}
                                        >
                                            Switch to Workspace <ArrowRight size={14} />
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <form onSubmit={handleOnboardSubmit}>
                                    <div style={{ marginBottom: '16px' }}>
                                        <div style={{ fontSize: '12px', fontWeight: 700, color: '#B79FF8', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                                            1. Business Details
                                        </div>
                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(210px, 100%), 1fr))', gap: '10px' }}>
                                            <div>
                                                <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted, #888)', marginBottom: '4px', fontWeight: 600 }}>
                                                    Business Name
                                                </label>
                                                <input
                                                    type="text"
                                                    required
                                                    value={onboardForm.name}
                                                    onChange={(e) => setOnboardForm((p) => ({ ...p, name: e.target.value }))}
                                                    placeholder="e.g. Zenith Real Estate"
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
                                                <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted, #888)', marginBottom: '4px', fontWeight: 600 }}>
                                                    Business Vertical
                                                </label>
                                                <select
                                                    value={onboardForm.businessType}
                                                    onChange={(e) => setOnboardForm((p) => ({ ...p, businessType: e.target.value }))}
                                                    style={{
                                                        width: '100%', padding: '9px 12px', borderRadius: '8px',
                                                        border: '1px solid var(--border-subtle, #333)',
                                                        background: 'var(--bg-input, #262626)',
                                                        color: 'var(--text-primary, #F5F6FA)', fontSize: '13px',
                                                        outline: 'none', boxSizing: 'border-box',
                                                    }}
                                                >
                                                    {ONBOARD_BUSINESS_TYPES.map((bt) => (
                                                        <option key={bt.value} value={bt.value}>
                                                            {bt.label}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                        </div>
                                    </div>

                                    <div style={{ marginBottom: '16px', padding: '12px', borderRadius: '10px', background: 'rgba(52, 211, 153, 0.05)', border: '1px solid rgba(52, 211, 153, 0.2)' }}>
                                        <div style={{ fontSize: '12px', fontWeight: 700, color: '#34D399', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                                            2. Business Owner (OWNER)
                                        </div>
                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(210px, 100%), 1fr))', gap: '10px' }}>
                                            <div>
                                                <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted, #888)', marginBottom: '4px', fontWeight: 600 }}>
                                                    Owner Name
                                                </label>
                                                <input
                                                    type="text"
                                                    required
                                                    value={onboardForm.ownerName}
                                                    onChange={(e) => setOnboardForm((p) => ({ ...p, ownerName: e.target.value }))}
                                                    placeholder="e.g. TarekMansour"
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
                                                <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted, #888)', marginBottom: '4px', fontWeight: 600 }}>
                                                    Owner Email
                                                </label>
                                                <input
                                                    type="email"
                                                    required
                                                    value={onboardForm.ownerEmail}
                                                    onChange={(e) => setOnboardForm((p) => ({ ...p, ownerEmail: e.target.value }))}
                                                    placeholder="owner@business.com"
                                                    style={{
                                                        width: '100%', padding: '9px 12px', borderRadius: '8px',
                                                        border: '1px solid var(--border-subtle, #333)',
                                                        background: 'var(--bg-input, #262626)',
                                                        color: 'var(--text-primary, #F5F6FA)', fontSize: '13px',
                                                        outline: 'none', boxSizing: 'border-box',
                                                    }}
                                                />
                                            </div>
                                        </div>
                                        <div style={{ marginTop: '10px' }}>
                                            <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted, #888)', marginBottom: '4px', fontWeight: 600 }}>
                                                Owner Initial Password
                                            </label>
                                            <input
                                                type="password"
                                                required
                                                minLength={8}
                                                value={onboardForm.ownerPassword}
                                                onChange={(e) => setOnboardForm((p) => ({ ...p, ownerPassword: e.target.value }))}
                                                placeholder="Minimum 8 characters"
                                                style={{
                                                    width: '100%', padding: '9px 12px', borderRadius: '8px',
                                                    border: '1px solid var(--border-subtle, #333)',
                                                    background: 'var(--bg-input, #262626)',
                                                    color: 'var(--text-primary, #F5F6FA)', fontSize: '13px',
                                                    outline: 'none', boxSizing: 'border-box',
                                                }}
                                            />
                                        </div>
                                    </div>

                                    <div style={{ marginBottom: '18px', padding: '12px', borderRadius: '10px', background: 'rgba(56, 189, 248, 0.05)', border: '1px solid rgba(56, 189, 248, 0.2)' }}>
                                        <div style={{ fontSize: '12px', fontWeight: 700, color: '#38BDF8', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                                            3. Sales Worker (SALES_REP)
                                        </div>
                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(210px, 100%), 1fr))', gap: '10px' }}>
                                            <div>
                                                <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted, #888)', marginBottom: '4px', fontWeight: 600 }}>
                                                    Sales Rep Name
                                                </label>
                                                <input
                                                    type="text"
                                                    required
                                                    value={onboardForm.salesName}
                                                    onChange={(e) => setOnboardForm((p) => ({ ...p, salesName: e.target.value }))}
                                                    placeholder="e.g. Nour Adel"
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
                                                <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted, #888)', marginBottom: '4px', fontWeight: 600 }}>
                                                    Sales Rep Email
                                                </label>
                                                <input
                                                    type="email"
                                                    required
                                                    value={onboardForm.salesEmail}
                                                    onChange={(e) => setOnboardForm((p) => ({ ...p, salesEmail: e.target.value }))}
                                                    placeholder="sales@business.com"
                                                    style={{
                                                        width: '100%', padding: '9px 12px', borderRadius: '8px',
                                                        border: '1px solid var(--border-subtle, #333)',
                                                        background: 'var(--bg-input, #262626)',
                                                        color: 'var(--text-primary, #F5F6FA)', fontSize: '13px',
                                                        outline: 'none', boxSizing: 'border-box',
                                                    }}
                                                />
                                            </div>
                                        </div>
                                        <div style={{ marginTop: '10px' }}>
                                            <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted, #888)', marginBottom: '4px', fontWeight: 600 }}>
                                                Sales Rep Initial Password
                                            </label>
                                            <input
                                                type="password"
                                                required
                                                minLength={8}
                                                value={onboardForm.salesPassword}
                                                onChange={(e) => setOnboardForm((p) => ({ ...p, salesPassword: e.target.value }))}
                                                placeholder="Minimum 8 characters"
                                                style={{
                                                    width: '100%', padding: '9px 12px', borderRadius: '8px',
                                                    border: '1px solid var(--border-subtle, #333)',
                                                    background: 'var(--bg-input, #262626)',
                                                    color: 'var(--text-primary, #F5F6FA)', fontSize: '13px',
                                                    outline: 'none', boxSizing: 'border-box',
                                                }}
                                            />
                                        </div>
                                    </div>

                                    <div style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: '10px' }}>
                                        <button
                                            type="button"
                                            disabled={onboardLoading}
                                            onClick={() => setIsOnboardModalOpen(false)}
                                            style={{
                                                padding: '9px 16px',
                                                minHeight: '42px',
                                                borderRadius: '8px',
                                                border: '1px solid var(--border-subtle, #333)',
                                                background: 'transparent',
                                                color: 'var(--text-primary, #F5F6FA)',
                                                fontSize: '13px',
                                                fontWeight: 600,
                                                cursor: onboardLoading ? 'not-allowed' : 'pointer',
                                            }}
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            type="submit"
                                            disabled={onboardLoading}
                                            style={{
                                                padding: '9px 18px',
                                                minHeight: '42px',
                                                borderRadius: '8px',
                                                border: 'none',
                                                background: onboardLoading ? 'rgba(128, 91, 231, 0.35)' : 'var(--brand-gradient)',
                                                color: '#fff',
                                                fontSize: '13px',
                                                fontWeight: 600,
                                                cursor: onboardLoading ? 'not-allowed' : 'pointer',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '6px',
                                            }}
                                        >
                                            {onboardLoading ? <Loader2 className="spin" size={14} /> : <Plus size={14} />}
                                            {onboardLoading ? 'Provisioning...' : 'Create Business & Accounts'}
                                        </button>
                                    </div>
                                </form>
                            )}
                        </div>
                    </div>,
                    document.body
                )}
        </aside>
    );
};

export default Sidebar;
