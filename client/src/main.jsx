import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './i18n'; // Initialize i18n
import './index.css';
import App from './App';

if (typeof document !== 'undefined') {
    const initialTheme = localStorage.getItem('theme') || 'dark';
    document.documentElement.setAttribute('data-theme', initialTheme);
}

ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
        <BrowserRouter>
            <App />
        </BrowserRouter>
    </React.StrictMode>
);
