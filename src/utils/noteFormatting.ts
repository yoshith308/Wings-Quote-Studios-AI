export type NoteInlineSegment =
  | { type: 'text'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'italic'; text: string };

export type NoteBlockKind = 'heading' | 'bullet' | 'paragraph';

export interface ParsedNoteBlock {
  kind: NoteBlockKind;
  content: string;
  lines: NoteInlineSegment[][];
}

const STANDALONE_BOLD_HEADING_RE = /^\*\*(?!\s)([^*\n]+?)(?<!\s)\*\*:?$/;
const MARKDOWN_HASH_HEADING_RE = /^#{1,3}\s+(.+)$/;
const BULLET_LINE_RE = /^(?:[-•–])\s+(.+)$/;

/**
 * Returns true if a single trimmed line is a standalone section subheading
 * (e.g. "**Samples**", "**Appreciation:**", or "## Delivery Schedule").
 */
export function isStandaloneNoteHeading(block: string): boolean {
  const trimmed = (block || '').trim();
  if (!trimmed || trimmed.includes('\n') || trimmed.length > 96) {
    return false;
  }
  if (BULLET_LINE_RE.test(trimmed)) {
    return false;
  }
  return (
    STANDALONE_BOLD_HEADING_RE.test(trimmed) ||
    MARKDOWN_HASH_HEADING_RE.test(trimmed)
  );
}

/**
 * Returns true if a single trimmed line starts with a bullet marker ("- ", "• ", or "– ").
 */
export function isNoteBulletLine(block: string): boolean {
  const trimmed = (block || '').trim();
  if (!trimmed || trimmed.includes('\n')) {
    return false;
  }
  return BULLET_LINE_RE.test(trimmed);
}

/**
 * Parses safe inline Markdown-style tokens (**bold** and *italic*) into pure data segments
 * so React components can render <strong> and <em> elements with zero dangerouslySetInnerHTML.
 */
export function parseInlineNoteFormatting(text: string): NoteInlineSegment[] {
  const input = String(text ?? '');
  if (!input) return [];

  const segments: NoteInlineSegment[] = [];
  let cursor = 0;
  let plainBuffer = '';

  const flushPlain = () => {
    if (plainBuffer) {
      segments.push({ type: 'text', text: plainBuffer });
      plainBuffer = '';
    }
  };

  while (cursor < input.length) {
    // Check **bold** first
    if (input[cursor] === '*' && input[cursor + 1] === '*') {
      const closeIdx = input.indexOf('**', cursor + 2);
      if (closeIdx > cursor + 2) {
        const inner = input.slice(cursor + 2, closeIdx);
        // Require non-whitespace content and avoid spanning across newlines
        if (inner.trim().length > 0 && !inner.includes('\n')) {
          flushPlain();
          segments.push({ type: 'bold', text: inner });
          cursor = closeIdx + 2;
          continue;
        }
      }
      plainBuffer += '*';
      cursor += 1;
      continue;
    }

    // Check single *italic* (not part of **, and first/last char non-whitespace so math like "5 * 10" stays literal)
    if (input[cursor] === '*' && input[cursor + 1] !== '*') {
      const nextChar = input[cursor + 1];
      if (nextChar && !/\s/.test(nextChar)) {
        let searchFrom = cursor + 2;
        let matchedClose = -1;
        while (searchFrom < input.length) {
          const idx = input.indexOf('*', searchFrom);
          if (idx === -1) break;
          // Skip if this is part of **
          if (input[idx + 1] === '*') {
            searchFrom = idx + 2;
            continue;
          }
          const prevChar = input[idx - 1];
          const candidate = input.slice(cursor + 1, idx);
          if (prevChar && !/\s/.test(prevChar) && !candidate.includes('\n')) {
            matchedClose = idx;
            break;
          }
          searchFrom = idx + 1;
        }
        if (matchedClose > cursor + 1) {
          flushPlain();
          segments.push({ type: 'italic', text: input.slice(cursor + 1, matchedClose) });
          cursor = matchedClose + 1;
          continue;
        }
      }
      plainBuffer += '*';
      cursor += 1;
      continue;
    }

    plainBuffer += input[cursor];
    cursor += 1;
  }

  flushPlain();
  return segments;
}

/**
 * Classifies a note block into heading, bullet, or paragraph and parses its inline segments.
 */
export function parseNoteBlock(block: string): ParsedNoteBlock {
  const trimmed = (block || '').trim();

  if (isStandaloneNoteHeading(trimmed)) {
    const boldMatch = trimmed.match(STANDALONE_BOLD_HEADING_RE);
    if (boldMatch) {
      const hasTrailingColon = trimmed.endsWith(':');
      const headingText = `${boldMatch[1].trim()}${hasTrailingColon ? ':' : ''}`;
      return {
        kind: 'heading',
        content: headingText,
        lines: [[{ type: 'text', text: headingText }]],
      };
    }
    const hashMatch = trimmed.match(MARKDOWN_HASH_HEADING_RE);
    if (hashMatch) {
      const headingText = hashMatch[1].trim();
      return {
        kind: 'heading',
        content: headingText,
        lines: [parseInlineNoteFormatting(headingText)],
      };
    }
  }

  if (isNoteBulletLine(trimmed)) {
    const bulletMatch = trimmed.match(BULLET_LINE_RE);
    const bulletText = (bulletMatch ? bulletMatch[1] : trimmed).trim();
    return {
      kind: 'bullet',
      content: bulletText,
      lines: [parseInlineNoteFormatting(bulletText)],
    };
  }

  const rawLines = trimmed.split('\n');
  return {
    kind: 'paragraph',
    content: trimmed,
    lines: rawLines.map((line) => parseInlineNoteFormatting(line)),
  };
}

/**
 * Strips visible Markdown syntax (**bold**, *italic*, leading bullet/heading prefixes)
 * so pagination line estimates reflect rendered character widths accurately.
 */
export function stripMarkdownSyntaxForMeasure(block: string): string {
  const parsed = parseNoteBlock(block);
  return parsed.lines
    .map((lineSegs) => lineSegs.map((seg) => seg.text).join(''))
    .join('\n');
}
