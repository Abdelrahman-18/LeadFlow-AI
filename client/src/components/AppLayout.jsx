import React, { useState, useEffect } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { Menu } from 'lucide-react';
import Sidebar from './Sidebar';
import BrandLogo from './BrandLogo';

function MobileDrawerController({ isMobile, isOpen, onClose }) {
    const location = useLocation();
    const prevPathRef = React.useRef(location.pathname);

    useEffect(() => {
        if (prevPathRef.current !== location.pathname) {
            prevPathRef.current = location.pathname;
            if (isMobile && isOpen) {
                onClose();
            }
        }
    }, [location.pathname, isMobile, isOpen, onClose]);

    useEffect(() => {
        if (!isMobile || !isOpen) return undefined;
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') {
                onClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            document.body.style.overflow = prevOverflow;
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [isMobile, isOpen, onClose]);

    return null;
}

/**
 * AppLayout - Main application shell
 * 
 * Manages `isSidebarCollapsed` state so the sidebar can collapse from 240px (w-64)
 * to 64px (w-16) on desktop (or hide completely on mobile) while the main content
 * area smoothly expands to fill the freed space.
 */
const AppLayout = () => {
    const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
        if (typeof window !== 'undefined' && window.innerWidth <= 768) {
            return true;
        }
        return localStorage.getItem('lf_sidebar_collapsed') === 'true';
    });

    const [isMobile, setIsMobile] = useState(() => {
        return typeof window !== 'undefined' ? window.innerWidth <= 768 : false;
    });

    useEffect(() => {
        const handleResize = () => {
            const mobile = window.innerWidth <= 768;
            setIsMobile(mobile);
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    const toggleSidebar = () => {
        setIsSidebarCollapsed(prev => {
            const next = !prev;
            if (!isMobile) {
                localStorage.setItem('lf_sidebar_collapsed', String(next));
            }
            return next;
        });
    };

    const sidebarWidth = isMobile
        ? '0px'
        : isSidebarCollapsed
            ? '64px'
            : '240px';

    return (
        <div className="lf-app-shell">
            <MobileDrawerController
                isMobile={isMobile}
                isOpen={!isSidebarCollapsed}
                onClose={toggleSidebar}
            />

            {/* Sticky Mobile Top Navigation Bar */}
            {isMobile && (
                <header className="lf-mobile-topbar">
                    <button
                        type="button"
                        className="lf-mobile-menu-btn"
                        onClick={toggleSidebar}
                        aria-label={isSidebarCollapsed ? 'Open navigation menu' : 'Close navigation menu'}
                        aria-expanded={!isSidebarCollapsed}
                    >
                        <Menu size={20} />
                    </button>
                    <Link
                        to="/leadflow"
                        className="lf-mobile-brand-link"
                        aria-label="Go to LeadFlow Dashboard"
                    >
                        <BrandLogo variant="full" className="lf-mobile-brand-logo" />
                    </Link>
                </header>
            )}

            {/* Mobile Backdrop when sidebar is expanded on mobile */}
            {isMobile && !isSidebarCollapsed && (
                <div
                    onClick={() => setIsSidebarCollapsed(true)}
                    style={{
                        position: 'fixed',
                        inset: 0,
                        background: 'rgba(0, 0, 0, 0.6)',
                        backdropFilter: 'blur(2px)',
                        zIndex: 1150,
                        transition: 'opacity 250ms ease',
                    }}
                />
            )}

            <Sidebar
                isSidebarCollapsed={isSidebarCollapsed}
                onToggleSidebar={toggleSidebar}
                isMobile={isMobile}
            />

            <main style={{
                flex: '1 1 0%',
                minWidth: 0,
                width: `calc(100% - ${sidebarWidth})`,
                maxWidth: `calc(100% - ${sidebarWidth})`,
                marginInlineStart: sidebarWidth,
                padding: isMobile
                    ? 'calc(56px + env(safe-area-inset-top, 0px) + 12px) max(14px, env(safe-area-inset-right, 0px)) max(20px, env(safe-area-inset-bottom, 0px)) max(14px, env(safe-area-inset-left, 0px))'
                    : '24px',
                boxSizing: 'border-box',
                overflowX: 'clip',
                overflowY: 'auto',
                transition: 'margin-inline-start 250ms cubic-bezier(0.4, 0, 0.2, 1), width 250ms cubic-bezier(0.4, 0, 0.2, 1), max-width 250ms cubic-bezier(0.4, 0, 0.2, 1), padding 250ms ease',
            }}>
                <Outlet />
            </main>
        </div>
    );
};

export default AppLayout;
