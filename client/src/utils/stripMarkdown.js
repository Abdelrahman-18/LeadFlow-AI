/**
 * Cleanly strips Markdown syntax from a string for single-line / compact UI previews
 * while preserving readable plain text, numbers, currencies, and punctuation.
 *
 * Examples:
 *   "The Heavyweight Oversized Hoodie is **1,250 EGP**"
 *   -> "The Heavyweight Oversized Hoodie is 1,250 EGP"
 */
export function stripMarkdown(input) {
    if (input === null || input === undefined) return '';
    let text = String(input);
    if (!text.trim()) return '';

    // 1. Replace fenced code blocks with their inner content
    text = text.replace(/```(?:[\w+-]+)?\n?([\s\S]*?)```/g, ' $1 ');

    // 2. Replace inline code (`code`)
    text = text.replace(/`([^`]+)`/g, '$1');

    // 3. Replace Markdown images ![alt](url) -> alt, and links [label](url) -> label
    text = text.replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1');
    text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

    // 4. Strip ATX headings (# Heading) and blockquote markers (> quote)
    text = text.replace(/^\s*#{1,6}\s+/gm, '');
    text = text.replace(/^\s*>\s?/gm, '');

    // 5. Strip unordered list bullets at start of lines (- item, * item, + item)
    text = text.replace(/^\s*[-*+]\s+/gm, '');

    // 6. Strip bold, italic, and strikethrough markers (preserving snake_case words)
    text = text.replace(/\*\*\*([^*]+)\*\*\*/g, '$1');
    text = text.replace(/___([^_]+)___/g, '$1');
    text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
    text = text.replace(/__([^_]+)__/g, '$1');
    text = text.replace(/~~([^~]+)~~/g, '$1');
    text = text.replace(/(^|[\s([{"'])(\*|_)(?=\S)([^*\n]+?\S)\2(?=[\s)\]}"'.,!?:;]|$)/g, '$1$3');

    // 7. Collapse newlines, tabs, and repeated spaces into single spaces
    return text.replace(/\s+/g, ' ').trim();
}

export default stripMarkdown;
