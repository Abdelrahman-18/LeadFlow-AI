import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import LanguageSwitcher from './LanguageSwitcher';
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
    ChevronLeft, Menu, Bot, Building2, ChevronsUpDown, Check
} from 'lucide-react';
import './Sidebar.css';

const Sidebar = ({ isSidebarCollapsed: controlledCollapsed, onToggleSidebar, isMobile = false }) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const location = useLocation();
    const { user, logout } = useAuth();
    const [searchQuery, setSearchQuery] = useState('');
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const [organizations, setOrganizations] = useState([]);
    const [isOrgMenuOpen, setIsOrgMenuOpen] = useState(false);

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

    useEffect(() => {
        if (!user || !canSwitchWorkspaces) {
            setOrganizations([]);
            return;
        }
        let cancelled = false;
        leadflowService
            .getOrganizations()
            .then((data) => {
                if (cancelled) return;
                const list = Array.isArray(data?.organizations)
                    ? data.organizations
                    : Array.isArray(data?.items)
                    ? data.items
                    : [];
                setOrganizations(list);
            })
            .catch(() => {
                if (!cancelled) setOrganizations([]);
            });

        return () => {
            cancelled = true;
        };
    }, [user?.id, canSwitchWorkspaces]);

    const activeOrgId = getActiveOrganizationId(user);
    const activeOrg =
        organizations.find((o) => o.id === activeOrgId) || organizations[0] || null;

    const handleSelectWorkspace = (orgId) => {
        setIsOrgMenuOpen(false);
        if (!orgId || orgId === activeOrgId) return;
        setActiveOrganizationId(orgId);
        window.location.reload();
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

    return (
        <aside
            className={`sidebar ${isSidebarCollapsed ? 'collapsed w-16' : 'w-64'}`}
            aria-label="Sidebar Navigation"
        >
            {/* Header — LeadFlow AI Brand + Collapse Toggle */}
            <div className="sidebar-header">
                {!isSidebarCollapsed && (
                    <>
                        <div className="sidebar-logo">
                            <div style={{
                                width: '34px',
                                height: '34px',
                                borderRadius: '10px',
                                background: 'var(--brand-gradient)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: '13px',
                                fontWeight: '800',
                                color: '#fff',
                                letterSpacing: '0.5px'
                            }}>
                                LF
                            </div>
                        </div>
                        <div className="sidebar-branding">
                            <div className="brand-name" style={{ fontSize: '15px', fontWeight: '700' }}>LeadFlow</div>
                            <div className="product-name" style={{ fontSize: '10px', color: 'var(--text-muted)', letterSpacing: '0.5px' }}>Revenue Ops</div>
                        </div>
                    </>
                )}

                <button
                    type="button"
                    className="sidebar-collapse-btn"
                    onClick={handleToggleCollapse}
                    title={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                    aria-label={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                >
                    {isSidebarCollapsed ? <Menu size={18} /> : <ChevronLeft size={18} />}
                </button>
            </div>

            {/* Super Admin Workspace Switcher (never rendered for OWNER or SALES_REP) */}
            {!isSidebarCollapsed && canSwitchWorkspaces && organizations.length > 1 && activeOrg && (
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
                                <div className="workspace-name">{activeOrg.name}</div>
                                <span className="workspace-pill">
                                    {activeOrg.businessType || 'GENERAL'}
                                </span>
                            </div>
                        </div>
                        <ChevronsUpDown size={14} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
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
                                    const selected = org.id === activeOrg.id;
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
        </aside>
    );
};

export default Sidebar;
