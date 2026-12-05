import React, { useEffect, useState } from 'react';
import logoDark from '../assets/logo-dark.png';
import logoLight from '../assets/logo-light.png';
import logoMarkDark from '../assets/logo-mark-dark.png';
import logoMarkLight from '../assets/logo-mark-light.png';

function readCurrentTheme() {
    if (typeof document !== 'undefined') {
        const attrTheme = document.documentElement.getAttribute('data-theme');
        if (attrTheme === 'light' || attrTheme === 'dark') {
            return attrTheme;
        }
    }
    if (typeof localStorage !== 'undefined') {
        const stored = localStorage.getItem('theme');
        if (stored === 'light' || stored === 'dark') {
            return stored;
        }
    }
    return 'dark';
}

export function useActiveTheme() {
    const [theme, setTheme] = useState(readCurrentTheme);

    useEffect(() => {
        setTheme(readCurrentTheme());
        if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
            return undefined;
        }

        const observer = new MutationObserver(() => {
            setTheme(readCurrentTheme());
        });

        observer.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['data-theme'],
        });

        return () => observer.disconnect();
    }, []);

    return theme;
}

const BrandLogo = ({ variant = 'full', className = '', style = {}, alt = 'LeadFlow' }) => {
    const theme = useActiveTheme();
    const isLight = theme === 'light';

    const src =
        variant === 'mark'
            ? isLight
                ? logoMarkLight
                : logoMarkDark
            : isLight
                ? logoLight
                : logoDark;

    return (
        <img
            src={src}
            alt={alt}
            className={className}
            draggable={false}
            style={{
                display: 'block',
                objectFit: 'contain',
                ...style,
            }}
        />
    );
};

export default BrandLogo;
