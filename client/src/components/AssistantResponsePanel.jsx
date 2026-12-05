import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
    ResponsiveContainer,
    BarChart,
    Bar,
    LineChart,
    Line,
    PieChart,
    Pie,
    Cell,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    Legend,
} from 'recharts';
import { BarChart3, ChevronDown, ChevronRight, Code2, Sparkles } from 'lucide-react';

const CHART_COLORS = ['#805BE7', '#34D399', '#E6B84D', '#38BDF8', '#F472B6', '#FB923C'];

function normalizeChartConfig(chart) {
    if (!chart || !Array.isArray(chart.data) || chart.data.length === 0) {
        return null;
    }

    const firstRow = chart.data[0];
    if (!firstRow || typeof firstRow !== 'object') {
        return null;
    }

    const keys = Object.keys(firstRow);
    if (keys.length === 0) return null;

    const xKey =
        chart.xKey && Object.prototype.hasOwnProperty.call(firstRow, chart.xKey)
            ? chart.xKey
            : keys.find((k) => typeof firstRow[k] === 'string') || keys[0];

    const yKey =
        chart.yKey && Object.prototype.hasOwnProperty.call(firstRow, chart.yKey)
            ? chart.yKey
            : keys.find((k) => k !== xKey && Number.isFinite(Number(firstRow[k]))) ||
              keys.find((k) => k !== xKey) ||
              keys[0];

    const normalizedData = chart.data.map((row) => {
        const numericVal = Number(row?.[yKey]);
        return {
            ...row,
            [xKey]: row?.[xKey] !== undefined && row?.[xKey] !== null ? String(row[xKey]) : '',
            [yKey]: Number.isFinite(numericVal) ? numericVal : 0,
        };
    });

    return {
        type: String(chart.type || 'bar').toLowerCase(),
        title: chart.title || 'Analytics Visualization',
        xKey,
        yKey,
        keys,
        data: normalizedData,
        rawData: chart.data,
    };
}

function ChartVisualization({ chart }) {
    const config = normalizeChartConfig(chart);
    if (!config) return null;

    const { type, title, xKey, yKey, keys, data, rawData } = config;

    return (
        <div
            style={{
                marginTop: '14px',
                padding: '16px',
                borderRadius: '12px',
                background: 'rgba(17, 18, 20, 0.55)',
                border: '1px solid var(--border, #34363E)',
            }}
        >
            <div
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '13px',
                    fontWeight: 600,
                    color: 'var(--text-primary, #F5F6FA)',
                    marginBottom: '12px',
                }}
            >
                <BarChart3 size={15} style={{ color: '#9B7DF0' }} />
                <span>{title}</span>
            </div>

            {type === 'kpi' ? (
                <div
                    style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                        gap: '10px',
                    }}
                >
                    {rawData.map((row, idx) => (
                        <div
                            key={idx}
                            style={{
                                padding: '12px 14px',
                                borderRadius: '10px',
                                background: 'rgba(128, 91, 231, 0.08)',
                                border: '1px solid rgba(128, 91, 231, 0.22)',
                            }}
                        >
                            <div style={{ fontSize: '11px', color: 'var(--text-secondary, #A9ADB8)', marginBottom: '4px' }}>
                                {String(row?.[xKey] ?? `Metric ${idx + 1}`)}
                            </div>
                            <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-primary, #F5F6FA)' }}>
                                {typeof row?.[yKey] === 'number'
                                    ? row[yKey].toLocaleString()
                                    : String(row?.[yKey] ?? '—')}
                            </div>
                        </div>
                    ))}
                </div>
            ) : type === 'table' ? (
                <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                        <thead>
                            <tr style={{ borderBottom: '1px solid var(--border, #34363E)' }}>
                                {keys.map((col) => (
                                    <th
                                        key={col}
                                        style={{
                                            textAlign: 'left',
                                            padding: '8px 10px',
                                            color: 'var(--text-secondary, #A9ADB8)',
                                            fontWeight: 600,
                                        }}
                                    >
                                        {col}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {rawData.map((row, rIdx) => (
                                <tr key={rIdx} style={{ borderBottom: '1px solid rgba(52, 54, 62, 0.45)' }}>
                                    {keys.map((col) => (
                                        <td
                                            key={col}
                                            style={{
                                                padding: '8px 10px',
                                                color: 'var(--text-primary, #F5F6FA)',
                                            }}
                                        >
                                            {row?.[col] !== undefined && row?.[col] !== null ? String(row[col]) : '—'}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : (
                <div style={{ width: '100%', height: 250 }}>
                    <ResponsiveContainer width="100%" height="100%">
                        {type === 'pie' ? (
                            <PieChart>
                                <Pie
                                    data={data}
                                    dataKey={yKey}
                                    nameKey={xKey}
                                    cx="50%"
                                    cy="50%"
                                    outerRadius={82}
                                    label={({ name, value }) => `${name}: ${value}`}
                                >
                                    {data.map((_, idx) => (
                                        <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                                    ))}
                                </Pie>
                                <Tooltip
                                    contentStyle={{
                                        background: '#1E2025',
                                        border: '1px solid #34363E',
                                        borderRadius: '8px',
                                        color: '#F5F6FA',
                                        fontSize: '12px',
                                    }}
                                />
                                <Legend wrapperStyle={{ fontSize: '12px', color: '#A9ADB8' }} />
                            </PieChart>
                        ) : type === 'line' ? (
                            <LineChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                                <XAxis dataKey={xKey} stroke="#A9ADB8" tick={{ fontSize: 11, fill: '#A9ADB8' }} />
                                <YAxis stroke="#A9ADB8" tick={{ fontSize: 11, fill: '#A9ADB8' }} />
                                <Tooltip
                                    contentStyle={{
                                        background: '#1E2025',
                                        border: '1px solid #34363E',
                                        borderRadius: '8px',
                                        color: '#F5F6FA',
                                        fontSize: '12px',
                                    }}
                                />
                                <Line
                                    type="monotone"
                                    dataKey={yKey}
                                    stroke="#805BE7"
                                    strokeWidth={2.5}
                                    dot={{ r: 4, fill: '#E6B84D' }}
                                    activeDot={{ r: 6 }}
                                />
                            </LineChart>
                        ) : (
                            <BarChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                                <XAxis dataKey={xKey} stroke="#A9ADB8" tick={{ fontSize: 11, fill: '#A9ADB8' }} />
                                <YAxis stroke="#A9ADB8" tick={{ fontSize: 11, fill: '#A9ADB8' }} />
                                <Tooltip
                                    contentStyle={{
                                        background: '#1E2025',
                                        border: '1px solid #34363E',
                                        borderRadius: '8px',
                                        color: '#F5F6FA',
                                        fontSize: '12px',
                                    }}
                                />
                                <Bar dataKey={yKey} radius={[6, 6, 0, 0]} fill="#805BE7">
                                    {data.map((_, idx) => (
                                        <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                                    ))}
                                </Bar>
                            </BarChart>
                        )}
                    </ResponsiveContainer>
                </div>
            )}
        </div>
    );
}

/**
 * Renders structured WF5 Owner AI Assistant responses:
 * - Markdown reply text
 * - Dynamic Recharts chart / KPI / table when `chart !== null`
 * - Optional recommended actions list
 * - Collapsible `sql_executed` SQL viewer
 */
function AssistantResponsePanel({ response, onActionClick }) {
    const [showSql, setShowSql] = useState(false);

    if (!response) return null;

    const replyText = response.reply || response.text || response.content || '';
    const recommendedActions = Array.isArray(response.recommended_actions)
        ? response.recommended_actions.filter(Boolean)
        : [];
    const sqlExecuted =
        typeof response.sql_executed === 'string' && response.sql_executed.trim()
            ? response.sql_executed.trim()
            : null;

    return (
        <div>
            {replyText && (
                <div style={{ fontSize: '14px', lineHeight: 1.65, color: 'var(--text-primary, #F5F6FA)' }}>
                    <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={{
                            p: ({ ...props }) => <p style={{ margin: '0.45rem 0' }} {...props} />,
                            ul: ({ ...props }) => <ul style={{ margin: '0.45rem 0', paddingLeft: '1.25rem' }} {...props} />,
                            ol: ({ ...props }) => <ol style={{ margin: '0.45rem 0', paddingLeft: '1.25rem' }} {...props} />,
                            li: ({ ...props }) => <li style={{ margin: '0.2rem 0' }} {...props} />,
                            strong: ({ ...props }) => (
                                <strong style={{ fontWeight: 600, color: '#E6B84D' }} {...props} />
                            ),
                            table: ({ ...props }) => (
                                <div style={{ overflowX: 'auto', margin: '0.6rem 0' }}>
                                    <table
                                        style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}
                                        {...props}
                                    />
                                </div>
                            ),
                            th: ({ ...props }) => (
                                <th
                                    style={{
                                        padding: '8px 10px',
                                        textAlign: 'left',
                                        borderBottom: '1px solid var(--border, #34363E)',
                                        color: 'var(--text-secondary, #A9ADB8)',
                                        fontWeight: 600,
                                    }}
                                    {...props}
                                />
                            ),
                            td: ({ ...props }) => (
                                <td
                                    style={{
                                        padding: '8px 10px',
                                        borderBottom: '1px solid rgba(52, 54, 62, 0.5)',
                                        color: 'var(--text-primary, #F5F6FA)',
                                    }}
                                    {...props}
                                />
                            ),
                            code: ({ inline, ...props }) =>
                                inline ? (
                                    <code
                                        style={{
                                            background: 'rgba(128, 91, 231, 0.14)',
                                            color: '#E6B84D',
                                            padding: '2px 5px',
                                            borderRadius: '4px',
                                            fontSize: '0.88em',
                                        }}
                                        {...props}
                                    />
                                ) : (
                                    <code
                                        style={{
                                            display: 'block',
                                            background: '#111214',
                                            color: '#E2E8F0',
                                            padding: '10px 12px',
                                            borderRadius: '8px',
                                            overflowX: 'auto',
                                            fontSize: '12px',
                                            margin: '8px 0',
                                        }}
                                        {...props}
                                    />
                                ),
                        }}
                    >
                        {replyText}
                    </ReactMarkdown>
                </div>
            )}

            {response.chart && <ChartVisualization chart={response.chart} />}

            {recommendedActions.length > 0 && (
                <div style={{ marginTop: '14px' }}>
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            fontSize: '11px',
                            fontWeight: 600,
                            color: '#E6B84D',
                            marginBottom: '8px',
                        }}
                    >
                        <Sparkles size={13} />
                        <span>Recommended Actions</span>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                        {recommendedActions.map((action, idx) => {
                            const label = typeof action === 'string' ? action : action?.label || action?.title || JSON.stringify(action);
                            return onActionClick ? (
                                <button
                                    key={idx}
                                    type="button"
                                    onClick={() => onActionClick(label)}
                                    style={{
                                        padding: '6px 12px',
                                        borderRadius: '8px',
                                        border: '1px solid rgba(128, 91, 231, 0.35)',
                                        background: 'rgba(128, 91, 231, 0.1)',
                                        color: 'var(--text-primary, #F5F6FA)',
                                        fontSize: '12px',
                                        cursor: 'pointer',
                                        textAlign: 'left',
                                    }}
                                >
                                    {label}
                                </button>
                            ) : (
                                <span
                                    key={idx}
                                    style={{
                                        padding: '6px 12px',
                                        borderRadius: '8px',
                                        border: '1px solid rgba(128, 91, 231, 0.25)',
                                        background: 'rgba(128, 91, 231, 0.08)',
                                        color: 'var(--text-primary, #F5F6FA)',
                                        fontSize: '12px',
                                    }}
                                >
                                    {label}
                                </span>
                            );
                        })}
                    </div>
                </div>
            )}

            {sqlExecuted && (
                <div style={{ marginTop: '12px' }}>
                    <button
                        type="button"
                        onClick={() => setShowSql((prev) => !prev)}
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '5px 10px',
                            borderRadius: '7px',
                            border: '1px solid var(--border, #34363E)',
                            background: 'rgba(255, 255, 255, 0.03)',
                            color: 'var(--text-secondary, #A9ADB8)',
                            fontSize: '11px',
                            fontWeight: 600,
                            cursor: 'pointer',
                        }}
                    >
                        {showSql ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        <Code2 size={13} />
                        <span>{showSql ? 'Hide SQL Executed' : 'View SQL Executed'}</span>
                    </button>

                    {showSql && (
                        <pre
                            style={{
                                marginTop: '8px',
                                marginBottom: 0,
                                padding: '12px',
                                borderRadius: '8px',
                                background: '#111214',
                                border: '1px solid var(--border, #34363E)',
                                color: '#34D399',
                                fontSize: '12px',
                                overflowX: 'auto',
                                maxWidth: '100%',
                                boxSizing: 'border-box',
                                whiteSpace: 'pre-wrap',
                                overflowWrap: 'anywhere',
                                wordBreak: 'break-word',
                            }}
                        >
                            <code>{sqlExecuted}</code>
                        </pre>
                    )}
                </div>
            )}
        </div>
    );
}

export default AssistantResponsePanel;
