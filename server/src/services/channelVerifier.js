/**
 * Omnichannel Provider Verification & Webhook Registration Service
 *
 * Performs live validation against Telegram Bot API and Meta Graph API v26.0,
 * automatically registers inbound webhooks where supported, enforces SSRF
 * allowlisting and a 10-second outbound timeout, and redacts secrets on error.
 */

const ALLOWED_INSTAGRAM_API_HOSTS = ['graph.facebook.com', 'graph.instagram.com'];
const GRAPH_API_VERSION = 'v26.0';
const PROVIDER_TIMEOUT_MS = 10000;

function redactSecret(text, secret) {
    const raw = String(text || 'Network error while contacting provider');
    if (!secret) return raw;
    return raw
        .split(secret)
        .join('[REDACTED]')
        .split(encodeURIComponent(secret))
        .join('[REDACTED]');
}

async function fetchJson(url, options, fetchImpl, secretToRedact) {
    try {
        const res = await fetchImpl(url, {
            ...options,
            signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
        });
        const rawText = await res.text();
        let data = null;
        try {
            data = rawText ? JSON.parse(rawText) : null;
        } catch {
            data = null;
        }
        return { networkError: false, res, data, error: null };
    } catch (err) {
        const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
        const causeMsg = err?.cause?.message ? `: ${err.cause.message}` : '';
        const rawMessage = isTimeout
            ? 'Provider request timed out after 10s'
            : `${err?.message || 'Network request failed'}${causeMsg}`;
        const message = redactSecret(rawMessage, secretToRedact);
        return { networkError: true, res: null, data: null, error: message };
    }
}

async function verifyAndRegisterTelegram({ token, organizationId, webhookBaseUrl, fetchImpl = fetch }) {
    const trimmedToken = String(token || '').trim();
    if (!trimmedToken) {
        return { ok: false, error: 'Telegram bot token is required' };
    }
    if (/[\s/?#\\]/.test(trimmedToken)) {
        return { ok: false, error: 'Invalid Telegram bot token format' };
    }

    const meCall = await fetchJson(
        `https://api.telegram.org/bot${trimmedToken}/getMe`,
        { method: 'GET' },
        fetchImpl,
        trimmedToken
    );

    if (meCall.networkError || !meCall.res?.ok || !meCall.data?.ok) {
        return {
            ok: false,
            error: meCall.data?.description || meCall.error || 'Invalid Telegram bot token',
        };
    }

    const botResult = meCall.data.result || {};
    const accountLabel = botResult.username
        ? `@${botResult.username}`
        : botResult.first_name || 'Telegram Bot';

    const cleanBase = String(webhookBaseUrl || '').trim().replace(/\/+$/, '');
    const webhookRoot = cleanBase
        ? cleanBase.endsWith('/webhook')
            ? cleanBase
            : `${cleanBase}/webhook`
        : '';
    const orgQuery = organizationId ? `?organization_id=${encodeURIComponent(organizationId)}` : '';
    const webhookUrl = webhookRoot ? `${webhookRoot}/inbound-telegram${orgQuery}` : '';

    if (!webhookUrl || !webhookUrl.startsWith('https://')) {
        return {
            ok: true,
            accountLabel,
            webhookRegistered: false,
            webhookUrl: null,
            warning:
                'Bot token verified, but automatic setWebhook was skipped because N8N_WEBHOOK_BASE_URL is not an HTTPS URL.',
        };
    }

    const whCall = await fetchJson(
        `https://api.telegram.org/bot${trimmedToken}/setWebhook`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                url: webhookUrl,
                drop_pending_updates: false,
            }),
        },
        fetchImpl,
        trimmedToken
    );

    if (whCall.networkError || !whCall.res?.ok || !whCall.data?.ok) {
        return {
            ok: false,
            error: `Token verified (${accountLabel}), but setWebhook failed: ${
                whCall.data?.description || whCall.error || 'Unknown error'
            }`,
        };
    }

    return {
        ok: true,
        accountLabel,
        webhookRegistered: true,
        webhookUrl,
        warning: null,
    };
}

async function verifyAndRegisterMessenger({ pageId, token, fetchImpl = fetch }) {
    const trimmedPageId = String(pageId || '').trim();
    const trimmedToken = String(token || '').trim();

    if (!trimmedPageId) {
        return { ok: false, error: 'Facebook Page ID is required' };
    }
    if (!trimmedToken) {
        return { ok: false, error: 'Facebook Page Access Token is required' };
    }

    const authHeaders = { Authorization: `Bearer ${trimmedToken}` };
    const pageCall = await fetchJson(
        `https://graph.facebook.com/${GRAPH_API_VERSION}/${encodeURIComponent(trimmedPageId)}?fields=id,name`,
        { method: 'GET', headers: authHeaders },
        fetchImpl,
        trimmedToken
    );

    if (pageCall.networkError || !pageCall.res?.ok || !pageCall.data?.id) {
        return {
            ok: false,
            error:
                pageCall.data?.error?.message ||
                pageCall.error ||
                'Invalid Facebook Page ID or Page Access Token',
        };
    }

    const accountLabel = pageCall.data.name || trimmedPageId;

    const subCall = await fetchJson(
        `https://graph.facebook.com/${GRAPH_API_VERSION}/${encodeURIComponent(trimmedPageId)}/subscribed_apps?subscribed_fields=messages,messaging_postbacks`,
        { method: 'POST', headers: authHeaders },
        fetchImpl,
        trimmedToken
    );

    if (!subCall.networkError && subCall.res?.ok && subCall.data?.success !== false) {
        return {
            ok: true,
            accountLabel,
            webhookRegistered: true,
            warning: null,
        };
    }

    return {
        ok: true,
        accountLabel,
        webhookRegistered: false,
        warning: `Page verified, but webhook subscription failed: ${
            subCall.data?.error?.message ||
            subCall.error ||
            'Check pages_manage_metadata permission in Meta App Dashboard'
        }`,
    };
}

async function verifyAndRegisterWhatsApp({ phoneNumberId, wabaId, token, fetchImpl = fetch }) {
    const trimmedPhoneId = String(phoneNumberId || '').trim();
    const trimmedWabaId = String(wabaId || '').trim();
    const trimmedToken = String(token || '').trim();

    if (!trimmedPhoneId) {
        return { ok: false, error: 'WhatsApp Phone Number ID is required' };
    }
    if (!trimmedToken) {
        return { ok: false, error: 'WhatsApp Access Token is required' };
    }

    const authHeaders = { Authorization: `Bearer ${trimmedToken}` };
    const phoneCall = await fetchJson(
        `https://graph.facebook.com/${GRAPH_API_VERSION}/${encodeURIComponent(trimmedPhoneId)}?fields=id,display_phone_number,verified_name`,
        { method: 'GET', headers: authHeaders },
        fetchImpl,
        trimmedToken
    );

    if (phoneCall.networkError || !phoneCall.res?.ok || !phoneCall.data?.id) {
        return {
            ok: false,
            error:
                phoneCall.data?.error?.message ||
                phoneCall.error ||
                'Invalid WhatsApp Phone Number ID or Access Token',
        };
    }

    const accountLabel =
        [phoneCall.data.verified_name, phoneCall.data.display_phone_number]
            .filter(Boolean)
            .join(' · ') || trimmedPhoneId;

    if (!trimmedWabaId) {
        return {
            ok: true,
            accountLabel,
            webhookRegistered: false,
            warning: 'Add WhatsApp Business Account ID (WABA ID) to auto-subscribe webhooks',
        };
    }

    const subCall = await fetchJson(
        `https://graph.facebook.com/${GRAPH_API_VERSION}/${encodeURIComponent(trimmedWabaId)}/subscribed_apps`,
        { method: 'POST', headers: authHeaders },
        fetchImpl,
        trimmedToken
    );

    if (!subCall.networkError && subCall.res?.ok && subCall.data?.success !== false) {
        return {
            ok: true,
            accountLabel,
            webhookRegistered: true,
            warning: null,
        };
    }

    return {
        ok: true,
        accountLabel,
        webhookRegistered: false,
        warning: `Phone verified, but WABA webhook subscription failed: ${
            subCall.data?.error?.message ||
            subCall.error ||
            'Check whatsapp_business_management permission in Meta App Dashboard'
        }`,
    };
}

async function verifyInstagram({
    accountId,
    token,
    apiHost = 'graph.facebook.com',
    fetchImpl = fetch,
}) {
    const normalizedHost = String(apiHost || 'graph.facebook.com').trim().toLowerCase();
    if (!ALLOWED_INSTAGRAM_API_HOSTS.includes(normalizedHost)) {
        return { ok: false, error: 'Unsupported Instagram API host' };
    }

    const trimmedAccountId = String(accountId || '').trim();
    const trimmedToken = String(token || '').trim();

    if (!trimmedAccountId) {
        return { ok: false, error: 'Instagram Account ID is required' };
    }
    if (!trimmedToken) {
        return { ok: false, error: 'Instagram Access Token is required' };
    }

    const igCall = await fetchJson(
        `https://${normalizedHost}/${GRAPH_API_VERSION}/${encodeURIComponent(trimmedAccountId)}?fields=id,username`,
        { method: 'GET', headers: { Authorization: `Bearer ${trimmedToken}` } },
        fetchImpl,
        trimmedToken
    );

    if (igCall.networkError || !igCall.res?.ok || !igCall.data?.id) {
        return {
            ok: false,
            error:
                igCall.data?.error?.message ||
                igCall.error ||
                'Invalid Instagram Account ID or Access Token',
        };
    }

    const accountLabel = igCall.data.username ? `@${igCall.data.username}` : trimmedAccountId;

    return {
        ok: true,
        accountLabel,
        webhookRegistered: null,
        warning:
            'Account & token verified. Ensure Instagram messages webhook is subscribed in Meta App Dashboard.',
    };
}

module.exports = {
    ALLOWED_INSTAGRAM_API_HOSTS,
    verifyAndRegisterTelegram,
    verifyAndRegisterMessenger,
    verifyAndRegisterWhatsApp,
    verifyInstagram,
};
