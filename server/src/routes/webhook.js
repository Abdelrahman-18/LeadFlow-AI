/**
 * Legacy Webhook Routes (Retired)
 *
 * Inbound Telegram and Facebook Messenger webhooks now terminate directly at
 * n8n WF1 (/webhook/inbound-telegram and /webhook/inbound-messenger).
 */

const express = require('express');
const router = express.Router();

router.all('*', (req, res) => {
    res.status(410).json({
        error: 'Gone',
        message:
            'Legacy Express webhook endpoints have been retired. Inbound Telegram and Messenger traffic is now handled by n8n WF1 (/webhook/inbound-telegram and /webhook/inbound-messenger).',
    });
});

module.exports = router;
