/**
 * Pure-JS Document Text Extractor Service (Serverless-Safe)
 *
 * Extracts clean, RAG-ready text in memory from .pdf, .docx, .xlsx, .csv, .txt, and .md
 * without native bindings or disk writes.
 */

const path = require('node:path');

const ALLOWED_EXTENSIONS = ['.pdf', '.docx', '.xlsx', '.csv', '.txt', '.md'];
const MAX_EXTRACTED_CHARS = 100000;
const MIN_EXTRACTED_CHARS = 10;

function deriveTitleFromFilename(originalname) {
    const raw = String(originalname || '').trim();
    if (!raw) return 'Uploaded Document';
    const ext = path.extname(raw);
    const base = path.basename(raw, ext);
    const cleaned = base
        .replace(/[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return cleaned || 'Uploaded Document';
}

function normalizeWhitespace(text) {
    return String(text || '')
        .replace(/^\uFEFF/, '')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .replace(/\u0000/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function parseCsvRows(rawText) {
    const text = String(rawText || '')
        .replace(/^\uFEFF/, '')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n');

    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];

        if (inQuotes) {
            if (ch === '"') {
                if (text[i + 1] === '"') {
                    cell += '"';
                    i += 1;
                } else {
                    inQuotes = false;
                }
            } else {
                cell += ch;
            }
            continue;
        }

        if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            row.push(cell.trim());
            cell = '';
        } else if (ch === '\n') {
            row.push(cell.trim());
            if (row.some((v) => v.length > 0)) {
                rows.push(row);
            }
            row = [];
            cell = '';
        } else {
            cell += ch;
        }
    }

    row.push(cell.trim());
    if (row.some((v) => v.length > 0)) {
        rows.push(row);
    }

    return rows;
}

function formatTabularRows(rows, sheetPrefix = '') {
    if (!rows.length) return [];

    if (rows.length === 1) {
        const singleValues = rows[0].filter((v) => v.length > 0);
        if (!singleValues.length) return [];
        const line = singleValues.join(' | ');
        return [sheetPrefix ? `${sheetPrefix} ${line}` : line];
    }

    const headerRow = rows[0];
    const lines = [];

    for (let r = 1; r < rows.length; r += 1) {
        const current = rows[r];
        const pairs = [];
        const maxCols = Math.max(headerRow.length, current.length);

        for (let c = 0; c < maxCols; c += 1) {
            const val = String(current[c] || '').trim();
            if (!val) continue;
            const header = String(headerRow[c] || '').trim() || `Column ${c + 1}`;
            pairs.push(`${header}: ${val}`);
        }

        if (pairs.length > 0) {
            const joined = pairs.join(' | ');
            lines.push(sheetPrefix ? `${sheetPrefix} ${joined}` : joined);
        }
    }

    return lines;
}

function stringifyCellValue(val) {
    if (val === null || val === undefined) return '';
    if (typeof val === 'string') return val.trim();
    if (typeof val === 'number' || typeof val === 'boolean') return String(val);
    if (val instanceof Date) {
        return Number.isNaN(val.getTime()) ? '' : val.toISOString().slice(0, 10);
    }
    if (Array.isArray(val)) {
        return val.map(stringifyCellValue).filter(Boolean).join('');
    }
    if (typeof val === 'object') {
        if (Array.isArray(val.richText)) {
            return val.richText
                .map((part) => String(part?.text || ''))
                .join('')
                .trim();
        }
        if (Object.prototype.hasOwnProperty.call(val, 'result')) {
            return stringifyCellValue(val.result);
        }
        if (typeof val.text === 'string') {
            return val.text.trim();
        }
        if (typeof val.hyperlink === 'string') {
            return val.hyperlink.trim();
        }
        if (val.error !== undefined) {
            return '';
        }
        try {
            const json = JSON.stringify(val);
            return json === '{}' ? '' : json;
        } catch {
            return '';
        }
    }
    return String(val).trim();
}

async function extractFromExcel(buffer) {
    const ExcelJS = require('exceljs');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);

    const allLines = [];

    for (const worksheet of workbook.worksheets) {
        const sheetRows = [];
        let maxCol = 0;

        worksheet.eachRow({ includeEmpty: false }, (row) => {
            const values = Array.isArray(row.values) ? row.values : [];
            const rowArray = [];
            let hasContent = false;

            // row.values in ExcelJS is 1-indexed (index 0 is empty)
            for (let c = 1; c < values.length; c += 1) {
                const str = stringifyCellValue(values[c]);
                rowArray[c - 1] = str;
                if (str.length > 0) {
                    hasContent = true;
                }
            }

            if (hasContent) {
                maxCol = Math.max(maxCol, rowArray.length);
                sheetRows.push(rowArray);
            }
        });

        if (sheetRows.length > 0) {
            const padded = sheetRows.map((r) => {
                const copy = [];
                for (let i = 0; i < maxCol; i += 1) {
                    copy.push(String(r[i] || '').trim());
                }
                return copy;
            });
            const formatted = formatTabularRows(padded, `[Sheet: ${worksheet.name}]`);
            allLines.push(...formatted);
        }
    }

    return {
        text: allLines.join('\n'),
        pagesOrRows: allLines.length,
    };
}

async function extractFromPdf(buffer) {
    const { getDocumentProxy, extractText } = await import('unpdf');
    const uint8 = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    let pdf = null;

    try {
        pdf = await getDocumentProxy(uint8);
        const result = await extractText(pdf, { mergePages: true });
        const rawText = Array.isArray(result?.text)
            ? result.text.join('\n\n')
            : String(result?.text || '');
        const normalized = normalizeWhitespace(rawText);

        if (!normalized) {
            return {
                scannedEmpty: true,
                text: '',
                pagesOrRows: result?.totalPages || 0,
            };
        }

        return {
            scannedEmpty: false,
            text: normalized,
            pagesOrRows: result?.totalPages || 1,
        };
    } finally {
        if (pdf && typeof pdf.destroy === 'function') {
            await pdf.destroy().catch(() => {});
        }
    }
}

async function extractFromDocx(buffer) {
    const mammoth = require('mammoth');
    const result = await mammoth.extractRawText({ buffer });
    const normalized = normalizeWhitespace(result?.value || '');
    return {
        text: normalized,
        pagesOrRows: normalized ? normalized.split(/\n+/).filter(Boolean).length : 0,
    };
}

function extractFromCsv(buffer) {
    const raw = buffer.toString('utf8');
    const rows = parseCsvRows(raw);
    const lines = formatTabularRows(rows);
    return {
        text: lines.join('\n'),
        pagesOrRows: lines.length,
    };
}

function extractFromPlainText(buffer) {
    const normalized = normalizeWhitespace(buffer.toString('utf8'));
    return {
        text: normalized,
        pagesOrRows: normalized ? normalized.split(/\n+/).filter(Boolean).length : 0,
    };
}

async function extractTextFromFile({ buffer, originalname }) {
    if (!buffer || (!Buffer.isBuffer(buffer) && !(buffer instanceof Uint8Array))) {
        return { ok: false, error: 'Uploaded file buffer is missing or invalid.' };
    }

    const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    if (buf.length === 0) {
        return { ok: false, error: 'Uploaded file is empty.' };
    }

    const ext = path.extname(String(originalname || '').trim()).toLowerCase();
    if (ext === '.doc') {
        return {
            ok: false,
            error: 'Legacy .doc binary files are not supported. Please save as .docx (Word) and try again.',
        };
    }
    if (ext === '.xls') {
        return {
            ok: false,
            error: 'Legacy .xls binary files are not supported. Please save as .xlsx (Excel) or .csv and try again.',
        };
    }
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
        return {
            ok: false,
            error: 'Unsupported file type. Allowed formats: .pdf, .docx, .xlsx, .csv, .txt, .md',
        };
    }

    const format = ext.slice(1);
    const title = deriveTitleFromFilename(originalname);
    let extracted;

    try {
        if (ext === '.pdf') {
            extracted = await extractFromPdf(buf);
            if (extracted.scannedEmpty) {
                return {
                    ok: false,
                    error:
                        'This PDF appears to be a scanned image with no selectable text. Please upload a text-based PDF, Word doc, or paste the text directly.',
                };
            }
        } else if (ext === '.docx') {
            extracted = await extractFromDocx(buf);
        } else if (ext === '.xlsx') {
            extracted = await extractFromExcel(buf);
        } else if (ext === '.csv') {
            extracted = extractFromCsv(buf);
        } else {
            extracted = extractFromPlainText(buf);
        }
    } catch (err) {
        return {
            ok: false,
            error: `Could not read this .${format} file. Please ensure it is not password-protected or corrupted.`,
        };
    }

    let content = normalizeWhitespace(extracted?.text || '');
    if (content.length < MIN_EXTRACTED_CHARS) {
        return {
            ok: false,
            error: 'The uploaded file does not contain enough readable text (minimum 10 characters required).',
        };
    }

    let truncated = false;
    let warning = null;
    if (content.length > MAX_EXTRACTED_CHARS) {
        content = content.slice(0, MAX_EXTRACTED_CHARS).trimEnd();
        truncated = true;
        warning = `Document exceeded ${MAX_EXTRACTED_CHARS.toLocaleString()} characters and was truncated to fit the AI indexing limit.`;
    }

    return {
        ok: true,
        title,
        content,
        format,
        truncated,
        warning,
        stats: {
            chars: content.length,
            pagesOrRows: extracted?.pagesOrRows || 1,
        },
    };
}

module.exports = {
    ALLOWED_EXTENSIONS,
    MAX_EXTRACTED_CHARS,
    extractTextFromFile,
    parseCsvRows,
    stringifyCellValue,
};
