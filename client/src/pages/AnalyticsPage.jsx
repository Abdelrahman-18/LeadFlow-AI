import { useState, useRef } from 'react';
import leadflowService from '../services/leadflowService';
import AssistantResponsePanel from '../components/AssistantResponsePanel';
import {
    Brain, Send, Loader2, Lightbulb, MessageSquare,
    TrendingUp, Users, ShoppingBag, BarChart3, RotateCcw
} from 'lucide-react';

const EXAMPLE_QUESTIONS = [
    { icon: Users, text: 'How many leads do we have per pipeline stage?' },
    { icon: TrendingUp, text: 'What is our total pipeline value and revenue overview?' },
    { icon: ShoppingBag, text: 'Which products or offers convert best?' },
    { icon: BarChart3, text: 'A customer says shipping is too expensive. How should we reply?' },
];

function createSessionId() {
    return `analytics-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function AnalyticsPage() {
    const [sessionId, setSessionId] = useState(createSessionId);
    const [question, setQuestion] = useState('');
    const [response, setResponse] = useState(null);
    const [loading, setLoading] = useState(false);
    const [history, setHistory] = useState([]);
    const inputRef = useRef(null);

    const handleNewSession = () => {
        setSessionId(createSessionId());
        setResponse(null);
        setHistory([]);
    };

    const handleAsk = async (q) => {
        const query = (q || question).trim();
        if (!query || loading) return;

        setLoading(true);
        setQuestion('');

        const pendingEntry = { question: query, answer: null, timestamp: Date.now() };
        setHistory((prev) => [...prev, pendingEntry]);

        try {
            const result = await leadflowService.askAnalytics(query, { sessionId });
            const normalized = {
                success: result?.success !== false,
                mode: result?.mode || 'analytics',
                reply: result?.reply || result?.text || 'No response received.',
                text: result?.text || result?.reply || 'No response received.',
                sql_executed: result?.sql_executed || null,
                chart: result?.chart || null,
                recommended_actions: Array.isArray(result?.recommended_actions)
                    ? result.recommended_actions
                    : [],
                source: result?.source || 'n8n-wf5',
            };

            pendingEntry.answer = normalized;
            setResponse(normalized);
        } catch (error) {
            console.error('Analytics assistant error:', error);
            const errMsg =
                error?.response?.data?.error ||
                error?.message ||
                'Sorry, I encountered an error querying the analytics engine. Please try again.';
            const errorResult = {
                success: false,
                mode: 'error',
                reply: `⚠️ ${errMsg}`,
                text: `⚠️ ${errMsg}`,
                sql_executed: null,
                chart: null,
                recommended_actions: [],
            };
            pendingEntry.answer = errorResult;
            setResponse(errorResult);
        } finally {
            setLoading(false);
            setHistory((prev) => [...prev]);
        }
    };

    const handleKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleAsk();
        }
    };

    return (
        <div className="lf-page-container" style={{ maxWidth: '940px', margin: '0 auto' }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '22px', gap: '16px', flexWrap: 'wrap' }}>
                <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
                        <div style={{
                            width: '32px', height: '32px', borderRadius: '8px',
                            background: 'var(--brand-gradient)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center'
                        }}>
                            <Brain size={16} color="#fff" />
                        </div>
                        <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 700, color: 'var(--text-primary, #F5F6FA)' }}>
                            AI Analytics & Strategy
                        </h1>
                    </div>
                    <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted, #888)' }}>
                        Ask natural language questions powered by LeadFlow Owner AI Assistant (WF5)
                    </p>
                </div>

                <button
                    type="button"
                    onClick={handleNewSession}
                    disabled={loading}
                    style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '8px 14px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-subtle, #333)',
                        background: 'transparent',
                        color: 'var(--text-secondary, #A9ADB8)',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: loading ? 'not-allowed' : 'pointer',
                    }}
                >
                    <RotateCcw size={13} />
                    <span>New Session</span>
                </button>
            </div>

            {/* Input Area */}
            <div
                style={{
                    borderRadius: '16px', border: '2px solid var(--border-subtle, #333)',
                    background: 'var(--bg-surface, #1E2025)', padding: '6px',
                    transition: 'border-color 0.2s', marginBottom: '24px'
                }}
                onFocusCapture={(e) => { e.currentTarget.style.borderColor = '#805BE7'; }}
                onBlurCapture={(e) => { e.currentTarget.style.borderColor = 'var(--border-subtle, #333)'; }}
            >
                <textarea
                    ref={inputRef}
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="Ask anything about your leads, revenue, strategy, or SQL analytics..."
                    rows={2}
                    style={{
                        width: '100%', padding: '12px 16px', border: 'none',
                        background: 'transparent', color: 'var(--text-primary, #F5F6FA)',
                        fontSize: '14px', resize: 'none', outline: 'none',
                        fontFamily: 'inherit', lineHeight: 1.5, boxSizing: 'border-box'
                    }}
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', padding: '6px 12px 6px 14px' }}>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted, #666)', minWidth: 0, overflowWrap: 'anywhere', flex: '1 1 180px' }}>
                        Session: {sessionId} · Press Enter to ask
                    </div>
                    <button
                        onClick={() => handleAsk()}
                        disabled={!question.trim() || loading}
                        style={{
                            padding: '8px 20px', minHeight: '42px', borderRadius: '10px', border: 'none', flexShrink: 0,
                            background: !question.trim() || loading
                                ? 'rgba(128, 91, 231,0.3)' : 'var(--brand-gradient)',
                            color: '#fff', fontSize: '13px', fontWeight: 600,
                            cursor: !question.trim() || loading ? 'not-allowed' : 'pointer',
                            display: 'flex', alignItems: 'center', gap: '8px',
                            transition: 'all 0.2s'
                        }}
                    >
                        {loading ? (
                            <><Loader2 className="spin" size={16} /> Analyzing...</>
                        ) : (
                            <><Send size={16} /> Ask AI</>
                        )}
                    </button>
                </div>
            </div>

            {/* Example Questions */}
            <div style={{ marginBottom: '28px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '12px' }}>
                    <Lightbulb size={14} style={{ color: '#FBBF24' }} />
                    <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted, #888)' }}>
                        Try asking:
                    </span>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {EXAMPLE_QUESTIONS.map((item, idx) => {
                        const Icon = item.icon;
                        return (
                            <button
                                key={idx}
                                onClick={() => { setQuestion(item.text); inputRef.current?.focus(); }}
                                style={{
                                    display: 'flex', alignItems: 'center', gap: '6px',
                                    padding: '8px 14px', minHeight: '40px', borderRadius: '10px',
                                    border: '1px solid var(--border-subtle, #333)',
                                    background: 'var(--bg-surface, #1E2025)',
                                    color: 'var(--text-muted, #888)',
                                    fontSize: '12px', cursor: 'pointer', textAlign: 'left',
                                    transition: 'all 0.2s'
                                }}
                            >
                                <Icon size={14} style={{ flexShrink: 0 }} />
                                <span>{item.text}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Structured WF5 Response */}
            {response && (
                <div style={{
                    borderRadius: '16px', padding: '18px', minWidth: 0, overflowWrap: 'anywhere',
                    background: 'var(--bg-surface, #1E2025)',
                    border: '1px solid var(--border-subtle, #2a2a2a)'
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                        {response.mode && (
                            <span style={{
                                fontSize: '10px',
                                padding: '3px 9px',
                                borderRadius: '6px',
                                background: 'rgba(128, 91, 231, 0.16)',
                                color: '#C084FC',
                                fontWeight: 700,
                                textTransform: 'uppercase',
                                letterSpacing: '0.4px',
                            }}>
                                Mode: {response.mode}
                            </span>
                        )}
                        {response.source && (
                            <span style={{ fontSize: '11px', color: 'var(--text-muted, #666)' }}>
                                Source: {response.source}
                            </span>
                        )}
                    </div>

                    <AssistantResponsePanel
                        response={response}
                        onActionClick={(actionText) => handleAsk(actionText)}
                    />
                </div>
            )}

            {/* History */}
            {history.length > 1 && (
                <div style={{ marginTop: '32px' }}>
                    <h3 style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary, #F5F6FA)', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <MessageSquare size={16} />
                        Session History
                    </h3>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {history.slice(0, -1).reverse().map((entry, idx) => (
                            <div
                                key={idx}
                                onClick={() => entry.answer && setResponse(entry.answer)}
                                style={{
                                    padding: '12px 16px', borderRadius: '10px',
                                    background: 'var(--bg-surface, #1E2025)',
                                    border: '1px solid var(--border-subtle, #2a2a2a)',
                                    fontSize: '13px',
                                    cursor: entry.answer ? 'pointer' : 'default',
                                }}
                            >
                                <div style={{ color: '#9B7DF0', fontWeight: 600, marginBottom: '4px' }}>
                                    Q: {entry.question}
                                </div>
                                <div style={{ color: 'var(--text-muted, #888)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {(entry.answer?.reply || entry.answer?.text || 'Loading...').substring(0, 120)}
                                </div>
                            </div>
                        ))}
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

export default AnalyticsPage;
