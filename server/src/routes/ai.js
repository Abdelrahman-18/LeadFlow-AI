const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const n8nService = require('../../services/n8nService');

/**
 * AI Chat Routes — Routed through n8n WF5 (Owner AI Assistant)
 */

function resolveOrganizationId(req) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
        try {
            const decoded = jwt.verify(authHeader.substring(7), process.env.JWT_SECRET);
            if (decoded?.organizationId) return decoded.organizationId;
        } catch {
            // Fall through to body/default fallback when token lacks org or is absent
        }
    }
    return (
        req.body?.organization_id ||
        req.body?.organizationId ||
        process.env.DEFAULT_ORGANIZATION_ID ||
        '28f4d43b-ed80-4f98-bef0-1fe7ca20d10c'
    );
}

// POST /api/v1/ai/chat/:chatflowId - Route chat through n8n WF5
router.post('/chat/:chatflowId', async (req, res) => {
    const query = String(req.body?.query ?? req.body?.question ?? '').trim();
    if (!query) {
        return res.status(400).json({ error: 'Question is required' });
    }

    const organizationId = resolveOrganizationId(req);
    const sessionId = String(
        req.body?.session_id || req.body?.sessionId || req.body?.chatId || 'ai-chat-default'
    );
    const focusConversationId =
        req.body?.focus_conversation_id || req.body?.focusConversationId || undefined;

    try {
        const result = await n8nService.askOwnerAssistant({
            organizationId,
            sessionId,
            query,
            focusConversationId,
        });

        res.json({
            ...result,
            text: result.reply,
            source: 'n8n-wf5',
        });
    } catch (error) {
        console.error('❌ [AI Route -> WF5] error:', error.message);
        res.status(error.statusCode || 502).json({
            success: false,
            error: error.message || 'AI assistant request failed',
            details: error.details || null,
        });
    }
});

// GET /api/v1/ai/chatflows - List available assistants
router.get('/chatflows', (req, res) => {
    res.json([{ id: 'owner-assistant', name: 'LeadFlow Owner AI Assistant (WF5)' }]);
});

// GET /api/v1/ai/sessions - List chat sessions
router.get('/sessions', (req, res) => {
    res.json([]);
});

module.exports = router;
