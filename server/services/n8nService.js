/**
 * n8n Webhook Client Service
 *
 * Centralizes outbound calls from Express to LeadFlow AI's n8n workflows:
 * - WF3 (/webhook/outbound-dispatch)
 * - WF4 (/webhook/kb-ingest)
 * - WF5 (/webhook/owner-assistant)
 */

class N8nServiceError extends Error {
    constructor(message, { statusCode = 502, code = 'N8N_ERROR', details = null } = {}) {
        super(message);
        this.name = 'N8nServiceError';
        this.statusCode = statusCode;
        this.code = code;
        this.details = details;
    }
}

function getBaseUrl() {
    return (process.env.N8N_WEBHOOK_BASE_URL || 'http://localhost:5678/webhook').replace(/\/+$/, '');
}

function getWebhookSecret() {
    return process.env.LEADFLOW_WEBHOOK_SECRET || 'leadflow_dev_secret';
}

/**
 * Send a JSON POST request to an n8n webhook endpoint.
 */
async function callN8nWebhook(webhookPath, payload, { timeoutMs = 60000 } = {}) {
    const cleanPath = String(webhookPath || '').replace(/^\/+/, '');
    const url = `${getBaseUrl()}/${cleanPath}`;

    let response;
    try {
        response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-leadflow-secret': getWebhookSecret(),
                'ngrok-skip-browser-warning': 'true',
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(timeoutMs),
        });
    } catch (err) {
        if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
            throw new N8nServiceError(`n8n webhook timed out after ${timeoutMs}ms (${cleanPath})`, {
                statusCode: 504,
                code: 'N8N_TIMEOUT',
                details: { path: cleanPath },
            });
        }
        throw new N8nServiceError(`Failed to reach n8n webhook (${cleanPath}): ${err.message}`, {
            statusCode: 502,
            code: 'N8N_UNREACHABLE',
            details: { path: cleanPath },
        });
    }

    const text = await response.text();
    if (!text || !text.trim()) {
        // n8n closes responseNode webhooks with HTTP 200 and an empty body on unhandled node failures
        throw new N8nServiceError('n8n workflow returned an empty response (upstream execution error)', {
            statusCode: 502,
            code: 'N8N_EMPTY_RESPONSE',
            details: { path: cleanPath, httpStatus: response.status },
        });
    }

    let data;
    try {
        data = JSON.parse(text);
    } catch {
        throw new N8nServiceError('n8n workflow returned non-JSON response', {
            statusCode: 502,
            code: 'N8N_INVALID_JSON',
            details: { path: cleanPath, raw: text.slice(0, 500) },
        });
    }

    if (!response.ok || data.success === false) {
        throw new N8nServiceError(
            data.error || data.message || `n8n request failed with status ${response.status}`,
            {
                statusCode: response.ok ? 502 : response.status,
                code: 'N8N_WORKFLOW_ERROR',
                details: data,
            }
        );
    }

    return data;
}

/**
 * WF3 — Outbound Message Dispatcher (/webhook/outbound-dispatch)
 */
async function dispatchOutbound({
    action,
    organizationId,
    conversationId,
    messageId,
    content,
    pauseAi,
    isFollowup,
}) {
    const payload = {
        action,
        organization_id: organizationId,
        conversation_id: conversationId,
        ...(messageId ? { message_id: messageId } : {}),
        ...(content !== undefined ? { content } : {}),
        ...(pauseAi !== undefined ? { pause_ai: Boolean(pauseAi) } : {}),
        ...(isFollowup !== undefined ? { is_followup: Boolean(isFollowup) } : {}),
    };
    return callN8nWebhook('outbound-dispatch', payload);
}

/**
 * WF4 — Knowledge Base Ingestion Pipeline (/webhook/kb-ingest)
 */
async function ingestKnowledge({ action, organizationId, documentId, title, category, content }) {
    const payload = {
        action,
        organization_id: organizationId,
        document_id: String(documentId),
        ...(title !== undefined ? { title } : {}),
        ...(category !== undefined ? { category } : {}),
        ...(content !== undefined ? { content } : {}),
    };
    return callN8nWebhook('kb-ingest', payload);
}

/**
 * WF5 — Owner AI Assistant (/webhook/owner-assistant)
 */
async function askOwnerAssistant({ organizationId, sessionId, query, focusConversationId }) {
    const payload = {
        organization_id: organizationId,
        session_id: sessionId || 'default',
        query,
        ...(focusConversationId ? { focus_conversation_id: focusConversationId } : {}),
    };
    return callN8nWebhook('owner-assistant', payload, { timeoutMs: 90000 });
}

module.exports = {
    N8nServiceError,
    callN8nWebhook,
    dispatchOutbound,
    ingestKnowledge,
    askOwnerAssistant,
};
