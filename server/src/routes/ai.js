const express = require('express');
const router = express.Router();
const n8nService = require('../../services/n8nService');
const { authMiddleware } = require('../middleware/authMiddleware');

/**
 * AI Chat Routes — Protected by JWT & routed through n8n WF5 (Owner AI Assistant)
 */
router.use(authMiddleware);

// POST /api/v1/ai/chat/:chatflowId - Route chat through n8n WF5
router.post('/chat/:chatflowId', async (req, res) => {
    const query = String(req.body?.query ?? req.body?.question ?? '').trim();
    if (!query) {
        return res.status(400).json({ error: 'Question is required' });
    }

    const organizationId = req.organizationId;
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
