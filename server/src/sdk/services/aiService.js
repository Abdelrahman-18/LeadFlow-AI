/**
 * AI Service (Legacy MicroMind / OpenAI v3 Wrappers — Deprecated)
 *
 * Replaced by n8n workflows WF1–WF5 via server/services/n8nService.js:
 * - Outbound dispatch -> dispatchOutbound (WF3)
 * - Knowledge ingestion -> ingestKnowledge (WF4)
 * - Analytics & Co-Pilot -> askOwnerAssistant (WF5)
 *
 * Exported stubs remain so legacy SDK barrel imports do not throw at boot.
 *
 * @module sdk/services/aiService
 */

function deprecatedError(methodName) {
    const err = new Error(
        `[aiService.${methodName}] Deprecated: MicroMind Core and legacy OpenAI v3 helpers have been replaced by server/services/n8nService.js (WF3/WF4/WF5).`
    );
    err.statusCode = 410;
    return err;
}

async function chatCompletion() {
    throw deprecatedError('chatCompletion');
}

async function generateEmbeddings() {
    throw deprecatedError('generateEmbeddings');
}

async function generateReport() {
    throw deprecatedError('generateReport');
}

async function analyzeDocument() {
    throw deprecatedError('analyzeDocument');
}

async function textToSQL() {
    throw deprecatedError('textToSQL');
}

async function callMicroMind() {
    throw deprecatedError('callMicroMind');
}

async function chatWithContext() {
    throw deprecatedError('chatWithContext');
}

function calculateCost() {
    return 0;
}

module.exports = {
    chatCompletion,
    generateEmbeddings,
    generateReport,
    analyzeDocument,
    textToSQL,
    callMicroMind,
    chatWithContext,
    calculateCost,
};
