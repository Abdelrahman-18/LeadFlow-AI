import { useState, useEffect } from 'react';
import leadflowService from '../services/leadflowService';
import AssistantResponsePanel from '../components/AssistantResponsePanel';
import {
    Bot, Loader2, Sparkles, Lightbulb, Target, TrendingUp,
    AlertTriangle, MessageSquare, History, RotateCcw, X, SlidersHorizontal
} from 'lucide-react';

const SUGGESTED_PROMPTS = [
    'How do I prioritize our active leads right now?',
    'How many leads do we have per pipeline stage?',
    'A customer says shipping is too expensive. Give me a short persuasive reply.',
    'Which leads should I follow up with this week?',
    'How can I increase our close rate on qualified leads?',
    'What questions should I ask on my next discovery call?',
];

const QUICK_ACTIONS = [
    { id: 'prioritize', label: 'Prioritize Leads', icon: Target, desc: 'Rank my leads by urgency' },
    { id: 'next-action', label: 'Next Best Action', icon: Lightbulb, desc: 'What to do for each deal' },
    { id: 'talk-track', label: 'Objection Handling', icon: MessageSquare, desc: 'Scripts for common objections' },
    { id: 'forecast', label: 'Pipeline Forecast', icon: TrendingUp, desc: 'Revenue prediction & breakdown' },
    { id: 'coaching', label: 'Deal Coaching', icon: Sparkles, desc: 'Specific deal strategy' },
    { id: 'risk', label: 'Risk Assessment', icon: AlertTriangle, desc: 'Identify deals at risk' },
];

const WELCOME_MESSAGE = {
    id: 'welcome',
    sender: 'ai',
    content: `Welcome to **Sales Co-Pilots**! I'm your AI sales coach powered by the **LeadFlow AI Engine**.

I can help you with:
• **Live pipeline analytics** — "How many leads do we have per stage?"
• **Lead prioritization** — "Which leads need attention this week?"
• **Talk tracks grounded in your Knowledge Base** — "A customer says shipping is expensive. How should I reply?"
• **Deal coaching & risk assessment** — Ask about any open opportunity or bottleneck.

Use **Quick Actions** on the left or ask a question below.`,
    timestamp: new Date().toISOString(),
};

function createCopilotSessionId() {
    return `copilot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function CopilotsPage() {
    const [sessionId, setSessionId] = useState(createCopilotSessionId);
    const [messages, setMessages] = useState([WELCOME_MESSAGE]);
    const [input, setInput] = useState('');
    const [loading, setLoading] = useState(false);
    const [showHistory, setShowHistory] = useState(false);
    const [history, setHistory] = useState([]);
    const [activeQuickAction, setActiveQuickAction] = useState(null);
    const [isCompactView, setIsCompactView] = useState(() => (typeof window !== 'undefined' ? window.innerWidth <= 900 : false));
    const [mobileToolsOpen, setMobileToolsOpen] = useState(false);

    useEffect(() => {
        const handleResize = () => {
            const compact = window.innerWidth <= 900;
            setIsCompactView(compact);
            if (!compact) setMobileToolsOpen(false);
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    useEffect(() => {
        const saved = localStorage.getItem('copilot_history');
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                if (Array.isArray(parsed)) setHistory(parsed);
            } catch {
                // Ignore corrupted history cache
            }
        }
    }, []);

    const saveToHistory = (question, result) => {
        const entry = {
            id: Date.now().toString(),
            question,
            answer: result?.reply || result?.text || '',
            result,
            timestamp: new Date().toISOString(),
        };
        const newHistory = [entry, ...history.slice(0, 49)];
        setHistory(newHistory);
        localStorage.setItem('copilot_history', JSON.stringify(newHistory));
    };

    const handleNewChat = () => {
        setSessionId(createCopilotSessionId());
        setMessages([{ ...WELCOME_MESSAGE, timestamp: new Date().toISOString() }]);
        setActiveQuickAction(null);
    };

    const handleSend = async (customInput) => {
        const question = (customInput || input).trim();
        if (!question || loading) return;

        const userMessage = {
            id: `user-${Date.now()}`,
            sender: 'user',
            content: question,
            timestamp: new Date().toISOString(),
        };

        setMessages((prev) => [...prev, userMessage]);
        if (!customInput) setInput('');
        setLoading(true);

        try {
            const result = await leadflowService.askCopilot(question, {
                sessionId,
                context: activeQuickAction ? { activeQuickAction } : undefined,
            });

            const aiText = result?.reply || result?.text || 'No response received.';
            const aiMessage = {
                id: `ai-${Date.now()}`,
                sender: 'ai',
                content: aiText,
                reply: aiText,
                mode: result?.mode || 'strategy',
                sql_executed: result?.sql_executed || null,
                chart: result?.chart || null,
                recommended_actions: Array.isArray(result?.recommended_actions)
                    ? result.recommended_actions
                    : [],
                source: result?.source || 'n8n-wf5',
                timestamp: new Date().toISOString(),
            };

            setMessages((prev) => [...prev, aiMessage]);
            saveToHistory(question, aiMessage);
            setActiveQuickAction(null);
        } catch (error) {
            console.error('Copilot query error:', error);
            const errMsg =
                error?.response?.data?.error ||
                error?.message ||
                'I encountered an error connecting to the LeadFlow AI Engine. Please try again.';
            setMessages((prev) => [
                ...prev,
                {
                    id: `ai-err-${Date.now()}`,
                    sender: 'ai',
                    content: `⚠️ ${errMsg}`,
                    reply: `⚠️ ${errMsg}`,
                    timestamp: new Date().toISOString(),
                },
            ]);
        } finally {
            setLoading(false);
        }
    };

    const handleQuickAction = (actionId) => {
        const action = QUICK_ACTIONS.find((a) => a.id === actionId);
        if (!action) return;

        setActiveQuickAction(actionId);
        const prompts = {
            prioritize: 'Rank my current leads by lead score, stage, and potential revenue. Give me a prioritized action list.',
            'next-action': 'For our active leads and conversations, what is the single next best action we should take right now?',
            'talk-track': 'Give me practical talk tracks grounded in our knowledge base for handling shipping fee and pricing objections.',
            forecast: 'Show our current pipeline breakdown by stage and revenue potential.',
            coaching: 'Analyze our open high-score leads and suggest specific closing tactics.',
            risk: 'Identify any conversations or leads at risk of stalling or needing human follow-up.',
        };
        handleSend(prompts[actionId]);
    };

    const loadHistoryItem = (item) => {
        setMessages([
            {
                id: `hist-u-${Date.now()}`,
                sender: 'user',
                content: item.question,
                timestamp: item.timestamp,
            },
            {
                id: `hist-a-${Date.now()}`,
                sender: 'ai',
                content: item.answer,
                reply: item.answer,
                ...(item.result || {}),
                timestamp: item.timestamp,
            },
        ]);
        setShowHistory(false);
    };

    return (
        <div style={{
            display: 'flex',
            height: isCompactView ? 'calc(100dvh - 88px)' : 'calc(100dvh - 48px)',
            gap: 0,
            position: 'relative',
            overflow: 'hidden',
        }}>
            {isCompactView && mobileToolsOpen && (
                <div
                    onClick={() => setMobileToolsOpen(false)}
                    style={{
                        position: 'fixed',
                        inset: 0,
                        zIndex: 1240,
                        background: 'rgba(0, 0, 0, 0.6)',
                        backdropFilter: 'blur(3px)',
                    }}
                />
            )}

            {/* Left Panel - Tools & Context */}
            <div style={isCompactView ? {
                display: mobileToolsOpen ? 'flex' : 'none',
                position: 'fixed',
                top: 0,
                left: 0,
                bottom: 0,
                width: 'min(320px, 86vw)',
                zIndex: 1250,
                paddingTop: 'env(safe-area-inset-top, 0px)',
                paddingBottom: 'env(safe-area-inset-bottom, 0px)',
                boxShadow: '8px 0 32px rgba(0, 0, 0, 0.5)',
                borderRight: '1px solid var(--border-subtle, #2a2a2a)',
                flexDirection: 'column',
                background: 'var(--bg-surface, #1E2025)',
                overflowY: 'auto',
            } : {
                width: '320px', minWidth: '320px',
                borderRight: '1px solid var(--border-subtle, #2a2a2a)',
                display: 'flex', flexDirection: 'column',
                background: 'var(--bg-surface, #1E2025)'
            }}>
                <div style={{
                    padding: '20px 20px 16px',
                    borderBottom: '1px solid var(--border-subtle, #2a2a2a)',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px'
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Sparkles size={16} color="#805BE7" />
                        <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: 'var(--text-primary, #F5F6FA)' }}>
                            Sales Toolkit
                        </h2>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <button
                            onClick={() => setShowHistory(!showHistory)}
                            style={{
                                padding: '6px 10px', minHeight: '34px', borderRadius: '6px', border: '1px solid var(--border-subtle, #333)',
                                background: showHistory ? 'rgba(128, 91, 231,0.15)' : 'transparent',
                                color: showHistory ? '#805BE7' : 'var(--text-muted, #888)',
                                fontSize: '11px', fontWeight: 600, cursor: 'pointer',
                                display: 'flex', alignItems: 'center', gap: '4px'
                            }}
                        >
                            <History size={12} />
                            History ({history.length})
                        </button>
                        {isCompactView && (
                            <button
                                type="button"
                                onClick={() => setMobileToolsOpen(false)}
                                aria-label="Close toolkit"
                                style={{
                                    width: '36px', height: '36px', borderRadius: '8px',
                                    border: '1px solid var(--border-subtle, #333)',
                                    background: 'transparent', color: 'var(--text-muted, #888)',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                                }}
                            >
                                <X size={16} />
                            </button>
                        )}
                    </div>
                </div>

                {/* Quick Actions Grid */}
                <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border-subtle, #2a2a2a)' }}>
                    <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted, #888)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                        {showHistory ? 'Recent Conversations' : 'Quick Actions'}
                    </span>

                    {!showHistory ? (
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '12px' }}>
                            {QUICK_ACTIONS.map((action) => {
                                const Icon = action.icon;
                                const isActive = activeQuickAction === action.id;
                                return (
                                    <button
                                        key={action.id}
                                        onClick={() => { handleQuickAction(action.id); if (isCompactView) setMobileToolsOpen(false); }}
                                        style={{
                                            padding: '12px', borderRadius: '10px',
                                            border: isActive ? '1px solid #805BE7' : '1px solid var(--border-subtle, #333)',
                                            background: isActive ? 'rgba(128, 91, 231,0.12)' : 'rgba(255,255,255,0.03)',
                                            color: isActive ? '#C084FC' : 'var(--text-secondary, #BBB)',
                                            cursor: 'pointer', textAlign: 'left',
                                            display: 'flex', flexDirection: 'column', gap: '6px',
                                            transition: 'all 0.2s'
                                        }}
                                    >
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                            <Icon size={16} style={{ color: isActive ? '#C084FC' : 'var(--text-muted, #888)' }} />
                                            <span style={{ fontSize: '12px', fontWeight: 600 }}>{action.label}</span>
                                        </div>
                                        <span style={{ fontSize: '10px', color: 'var(--text-muted, #666)' }}>{action.desc}</span>
                                    </button>
                                );
                            })}
                        </div>
                    ) : (
                        <div style={{ maxHeight: '300px', overflowY: 'auto' }}>
                            {history.length === 0 ? (
                                <div style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted, #666)' }}>
                                    <History size={32} style={{ marginBottom: '10px', opacity: 0.3 }} />
                                    <div style={{ fontSize: '13px' }}>No chat history yet</div>
                                    <div style={{ fontSize: '11px', marginTop: '4px' }}>Your conversations will appear here</div>
                                </div>
                            ) : (
                                history.map((item) => (
                                    <button
                                        key={item.id}
                                        onClick={() => { loadHistoryItem(item); if (isCompactView) setMobileToolsOpen(false); }}
                                        style={{
                                            width: '100%', padding: '12px', border: 'none',
                                            borderBottom: '1px solid var(--border-subtle, #222)',
                                            background: 'transparent', cursor: 'pointer', textAlign: 'left',
                                            display: 'flex', flexDirection: 'column', gap: '4px',
                                        }}
                                    >
                                        <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-primary, #F5F6FA)' }}>
                                            {item.question.substring(0, 60)}{item.question.length > 60 ? '...' : ''}
                                        </span>
                                        <span style={{ fontSize: '10px', color: 'var(--text-muted, #666)' }}>
                                            {new Date(item.timestamp).toLocaleDateString()} · {item.question.length} chars
                                        </span>
                                    </button>
                                ))
                            )}
                        </div>
                    )}
                </div>

                {/* Suggested Prompts */}
                <div style={{ padding: '16px 20px', overflowY: 'auto' }}>
                    <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary, #F5F6FA)' }}>
                        Suggested Questions
                    </span>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '12px' }}>
                        {SUGGESTED_PROMPTS.map((prompt, idx) => (
                            <button
                                key={idx}
                                onClick={() => { handleSend(prompt); if (isCompactView) setMobileToolsOpen(false); }}
                                style={{
                                    padding: '10px 12px', borderRadius: '8px',
                                    border: '1px solid var(--border-subtle, #333)',
                                    background: 'rgba(255,255,255,0.03)', color: 'var(--text-secondary, #BBB)',
                                    cursor: 'pointer', textAlign: 'left', fontSize: '11px',
                                    transition: 'all 0.2s'
                                }}
                            >
                                {prompt}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* Right Panel - Chat Interface */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: 'var(--bg-page, #111214)', minWidth: 0 }}>
                {/* Chat Header */}
                <div style={{
                    padding: isCompactView ? '12px 14px' : '16px 24px', borderBottom: '1px solid var(--border-subtle, #2a2a2a)',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px',
                    background: 'var(--bg-surface, #1E2025)'
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                        {isCompactView && (
                            <button
                                type="button"
                                onClick={() => setMobileToolsOpen(true)}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                                    padding: '8px 12px', minHeight: '40px', borderRadius: '8px',
                                    border: '1px solid rgba(128, 91, 231, 0.35)',
                                    background: 'rgba(128, 91, 231, 0.12)',
                                    color: 'var(--text-primary, #F5F6FA)', fontSize: '12px', fontWeight: 600,
                                    cursor: 'pointer', flexShrink: 0,
                                }}
                            >
                                <SlidersHorizontal size={14} style={{ color: '#9B7DF0' }} />
                                <span>Toolkit</span>
                            </button>
                        )}
                        <div style={{
                            width: '36px', height: '36px', borderRadius: '10px', flexShrink: 0,
                            background: 'linear-gradient(135deg, #9B7DF0, #805BE7)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center'
                        }}>
                            <Bot size={18} color="#fff" />
                        </div>
                        <div>
                            <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-primary, #F5F6FA)' }}>
                                Sales Co-Pilot
                            </div>
                            <div style={{ fontSize: '11px', color: 'var(--text-muted, #888)' }}>
                                Powered by LeadFlow AI Engine (WF5) · Live Analytics & Strategy
                            </div>
                        </div>
                    </div>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <span style={{
                            fontSize: '10px', padding: '4px 8px', borderRadius: '6px',
                            background: 'rgba(52,211,153,0.12)', color: '#34D399', fontWeight: 600
                        }}>
                            WF5 Live
                        </span>
                        <button
                            type="button"
                            onClick={handleNewChat}
                            disabled={loading}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                padding: '5px 10px',
                                borderRadius: '7px',
                                border: '1px solid var(--border-subtle, #333)',
                                background: 'transparent',
                                color: 'var(--text-secondary, #A9ADB8)',
                                fontSize: '11px',
                                fontWeight: 600,
                                cursor: 'pointer',
                            }}
                        >
                            <RotateCcw size={12} /> New Chat
                        </button>
                    </div>
                </div>

                {/* Messages */}
                <div style={{ flex: 1, overflowY: 'auto', padding: isCompactView ? '14px' : '24px', maxWidth: '860px', margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
                    {messages.map((msg) => (
                        <div key={msg.id} style={{
                            display: 'flex', justifyContent: msg.sender === 'ai' ? 'flex-start' : 'flex-end',
                            marginBottom: '20px', animation: 'fadeIn 0.3s ease'
                        }}>
                            <div style={{
                                maxWidth: isCompactView ? '94%' : '88%', padding: isCompactView ? '12px 14px' : '16px 20px', borderRadius: '16px',
                                minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word',
                                background: msg.sender === 'ai'
                                    ? 'var(--bg-surface, #1E2025)'
                                    : 'var(--brand-gradient)',
                                border: msg.sender === 'ai' ? '1px solid var(--border-subtle, #2a2a2a)' : 'none',
                                color: msg.sender === 'ai' ? 'var(--text-primary, #F5F6FA)' : '#fff',
                                fontSize: '14px', lineHeight: 1.6,
                                boxShadow: msg.sender === 'user' ? '0 4px 20px rgba(128, 91, 231,0.3)' : 'none',
                                width: msg.sender === 'ai' && (msg.chart || msg.sql_executed) ? '100%' : 'auto',
                                boxSizing: 'border-box',
                            }}>
                                {msg.sender === 'ai' ? (
                                    <>
                                        <div style={{
                                            display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px',
                                            paddingBottom: '8px', borderBottom: '1px solid var(--border-subtle, #2a2a2a)'
                                        }}>
                                            <Bot size={14} color="#9B7DF0" />
                                            <span style={{ fontSize: '11px', fontWeight: 600, color: '#9B7DF0' }}>
                                                Sales Co-Pilot
                                            </span>
                                            {msg.mode && (
                                                <span style={{
                                                    fontSize: '9px', padding: '1px 6px', borderRadius: '4px',
                                                    background: 'rgba(230, 184, 77, 0.14)', color: '#E6B84D', fontWeight: 600,
                                                    textTransform: 'uppercase',
                                                }}>
                                                    {msg.mode}
                                                </span>
                                            )}
                                            {msg.source && (
                                                <span style={{
                                                    fontSize: '9px', padding: '1px 6px', borderRadius: '4px',
                                                    background: 'rgba(128, 91, 231,0.15)', color: '#C084FC', fontWeight: 600
                                                }}>
                                                    {msg.source}
                                                </span>
                                            )}
                                        </div>
                                        <AssistantResponsePanel
                                            response={msg}
                                            onActionClick={(actionText) => handleSend(actionText)}
                                        />
                                    </>
                                ) : (
                                    <div>{msg.content}</div>
                                )}
                            </div>
                        </div>
                    ))}
                    {loading && (
                        <div style={{
                            display: 'flex', justifyContent: 'flex-start', marginBottom: '20px', opacity: 0.75
                        }}>
                            <div style={{
                                maxWidth: '85%', padding: '16px 20px', borderRadius: '16px',
                                background: 'var(--bg-surface, #1E2025)',
                                border: '1px solid var(--border-subtle, #2a2a2a)',
                                color: 'var(--text-primary, #F5F6FA)', fontSize: '14px'
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
                                    <Bot size={14} color="#9B7DF0" />
                                    <span style={{ fontSize: '11px', fontWeight: 600, color: '#9B7DF0' }}>Sales Co-Pilot</span>
                                </div>
                                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                    <Loader2 className="spin" size={16} color="#805BE7" />
                                    <span style={{ color: 'var(--text-muted, #888)' }}>Querying LeadFlow AI Assistant (WF5)...</span>
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* Input Area */}
                <div style={{
                    padding: isCompactView ? '10px 12px max(10px, env(safe-area-inset-bottom, 0px))' : '16px 24px', borderTop: '1px solid var(--border-subtle, #2a2a2a)',
                    background: 'var(--bg-surface, #1E2025)'
                }}>
                    <div style={{ display: 'flex', gap: '8px', maxWidth: '860px', margin: '0 auto', alignItems: 'center' }}>
                        <div style={{ flex: 1, minWidth: 0, position: 'relative' }}>
                            <form onSubmit={(e) => { e.preventDefault(); handleSend(); }}>
                                <input
                                    type="text"
                                    value={input}
                                    onChange={(e) => setInput(e.target.value)}
                                    placeholder="Ask about deals, leads, strategy, SQL analytics..."
                                    disabled={loading}
                                    style={{
                                        width: '100%', padding: '12px 14px', borderRadius: '12px',
                                        border: '1px solid var(--border-subtle, #333)',
                                        background: 'var(--bg-input, #262626)', color: 'var(--text-primary, #F5F6FA)',
                                        fontSize: '14px', outline: 'none', boxSizing: 'border-box'
                                    }}
                                />
                            </form>
                        </div>
                        <button
                            type="submit"
                            onClick={() => handleSend()}
                            disabled={loading || !input.trim()}
                            style={{
                                padding: isCompactView ? '10px 14px' : '12px 24px', borderRadius: '12px', border: 'none',
                                background: loading || !input.trim()
                                    ? 'rgba(128, 91, 231,0.4)'
                                    : 'var(--brand-gradient)',
                                color: '#fff', fontSize: '14px', fontWeight: 600, cursor: loading ? 'not-allowed' : 'pointer',
                                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                                minWidth: isCompactView ? '44px' : '100px', minHeight: '44px', flexShrink: 0, transition: 'opacity 0.2s'
                            }}
                        >
                            {loading ? <Loader2 className="spin" size={18} /> : <Sparkles size={18} />}
                            <span>Send</span>
                        </button>
                    </div>
                </div>

                <style>{`
                    @keyframes fadeIn {
                        from { opacity: 0; transform: translateY(10px); }
                        to { opacity: 1; transform: translateY(0); }
                    }
                    @keyframes lf-spin { to { transform: rotate(360deg); } }
                    .spin { animation: lf-spin 1s linear infinite; }
                `}</style>
            </div>
        </div>
    );
}

export default CopilotsPage;
