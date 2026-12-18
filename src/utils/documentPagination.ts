import type {
  QuotationLineItem,
  PresetLayoutConfig,
  ProductThumbnailSize,
} from '../types';
import {
  isNoteBulletLine,
  isStandaloneNoteHeading,
  stripMarkdownSyntaxForMeasure,
} from './noteFormatting';

export interface AutoLayoutMetrics {
  effectiveDensity: 'compact' | 'balanced' | 'executive';
  effectiveTypographyScale: number;
  cellPadClass: string;
  sectionGapClass: string;
  itemPages: QuotationLineItem[][];
  totalPages: number;
}

export interface NotePaginationOptions {
  /** Approximate characters per line based on typographyScale & horizontal padding */
  charsPerLine?: number;
  /** Available body lines on Page 1 (accounting for letterhead + recipient + subject) */
  firstPageMaxLines?: number;
  /** Available body lines on continuation pages (Page 2..N-1) */
  continuationPageMaxLines?: number;
  /** Reserve lines on the last page for sign-off + signature + footer + bottom border */
  signatureReserveLines?: number;
}

export interface NotePageSlice {
  pageNumber: number;
  totalPages: number;
  paragraphs: string[];
  isFirstPage: boolean;
  isLastPage: boolean;
}

/**
 * Pure auto-arranging layout engine for quotations.
 * Dynamically adjusts row density and cleanly chunks line items into A4 pages
 * so single-page quotations never clip or leave awkward gaps, and large multi-item
 * quotations flow smoothly across discrete A4 sheets.
 */
export function computeAutoLayoutMetrics(
  items: QuotationLineItem[],
  baseDensity: PresetLayoutConfig['layoutDensity'] = 'balanced',
  baseTypographyScale = 1,
  autoArrange = true,
  hasSpecsBlock = false,
  hasBankBlock = false
): AutoLayoutMetrics {
  const safeScale = Math.min(1.2, Math.max(0.85, Number(baseTypographyScale) || 1));
  const count = items.length;

  // Auto-tighten spacing when item count is near the 1-page threshold so quotes fit cleanly
  let effectiveDensity: 'compact' | 'balanced' | 'executive' = baseDensity || 'balanced';
  let effectiveTypographyScale = safeScale;

  if (autoArrange) {
    if (count >= 7 && count <= 11) {
      effectiveDensity = 'compact';
      effectiveTypographyScale = Math.min(safeScale, 0.94);
    } else if (count >= 5 && effectiveDensity === 'executive') {
      effectiveDensity = 'balanced';
    }
  }

  const cellPadClass =
    effectiveDensity === 'compact'
      ? 'py-1.5'
      : effectiveDensity === 'executive'
        ? 'py-3.5'
        : 'py-2.5';

  const sectionGapClass =
    effectiveDensity === 'compact'
      ? 'mb-3.5'
      : effectiveDensity === 'executive'
        ? 'mb-6'
        : 'mb-4.5';

  // Estimate per-page line-item capacity for crisp A4 pagination (794x1123px)
  const overheadPenalty = (hasSpecsBlock ? 1 : 0) + (hasBankBlock ? 2 : 0);
  const scaleFactor = effectiveTypographyScale > 1.05 ? 0.85 : effectiveTypographyScale < 0.95 ? 1.12 : 1;

  const baseFirstPageCapacity =
    effectiveDensity === 'compact' ? 11 : effectiveDensity === 'executive' ? 6 : 8;
  const firstPageMax = Math.max(
    4,
    Math.floor((baseFirstPageCapacity - overheadPenalty) * scaleFactor)
  );
  const continuationPageMax = Math.max(
    6,
    Math.floor((effectiveDensity === 'compact' ? 15 : 11) * scaleFactor)
  );

  if (count === 0) {
    return {
      effectiveDensity,
      effectiveTypographyScale,
      cellPadClass,
      sectionGapClass,
      itemPages: [[]],
      totalPages: 1,
    };
  }

  if (count <= firstPageMax) {
    return {
      effectiveDensity,
      effectiveTypographyScale,
      cellPadClass,
      sectionGapClass,
      itemPages: [items],
      totalPages: 1,
    };
  }

  const pages: QuotationLineItem[][] = [];
  // Page 1 gets a slightly larger chunk when there are more pages (since totals/signature move to the last page)
  const page1Count = Math.min(count, firstPageMax + 2);
  pages.push(items.slice(0, page1Count));

  let cursor = page1Count;
  while (cursor < count) {
    const remaining = count - cursor;
    // If remaining fits comfortably with totals/signature on the final page, place them together
    const finalPageLimit = Math.max(4, continuationPageMax - 4 - (hasBankBlock ? 2 : 0));
    if (remaining <= finalPageLimit) {
      pages.push(items.slice(cursor));
      cursor = count;
    } else if (remaining <= continuationPageMax) {
      // Split slightly earlier so the last page isn't overcrowded with totals + signature
      const take = Math.max(2, remaining - Math.min(3, finalPageLimit));
      pages.push(items.slice(cursor, cursor + take));
      cursor += take;
    } else {
      pages.push(items.slice(cursor, cursor + continuationPageMax));
      cursor += continuationPageMax;
    }
  }

  return {
    effectiveDensity,
    effectiveTypographyScale,
    cellPadClass,
    sectionGapClass,
    itemPages: pages,
    totalPages: pages.length,
  };
}

/**
 * Splits a single overly long paragraph at sentence or word boundaries so it never
 * overflows the bottom of an A4 Note page.
 */
function splitParagraphToFitLines(
  paragraph: string,
  maxLines: number,
  charsPerLine: number
): [string, string] {
  const maxChars = Math.max(charsPerLine, maxLines * charsPerLine);
  if (paragraph.length <= maxChars) return [paragraph, ''];

  // Prefer breaking on sentence boundary near maxChars, otherwise last space
  let cut = paragraph.lastIndexOf('. ', maxChars);
  if (cut < maxChars * 0.55) {
    cut = paragraph.lastIndexOf(' ', maxChars);
  } else {
    cut += 1; // keep period on current page
  }
  if (cut <= 0) {
    cut = maxChars;
  }
  return [paragraph.slice(0, cut).trim(), paragraph.slice(cut).trim()];
}

/**
 * Computes realistic vertical reserve lines for the Notice Items block on the final A4 page.
 * Scales gently with item count and thumbnail size without over-reserving and forcing a
 * standard 1-page letter + 1–2 items prematurely onto Page 2.
 */
export function computeNoticeItemsReserveLines(
  itemCount: number,
  layout: 'cards' | 'table' = 'cards',
  showThumbnails: boolean = false,
  thumbnailSize: ProductThumbnailSize = 'md'
): number {
  const safeCount = Math.max(0, Math.floor(Number.isFinite(itemCount) ? itemCount : 0));
  if (safeCount === 0) return 0;

  let linesPerItem: number;
  if (showThumbnails) {
    const baseBySize: Record<ProductThumbnailSize, number> = {
      sm: 2.1,
      md: 2.6,
      lg: 3.7,
      xl: 4.9,
    };
    linesPerItem = baseBySize[thumbnailSize] ?? 2.6;
    if (layout === 'table') {
      linesPerItem = Math.max(1.8, linesPerItem - 0.25);
    }
  } else {
    linesPerItem = layout === 'table' ? 1.55 : 2.1;
  }

  // Header bar (~1 line) + compact per-item height, capped so pagination stays sane
  return Math.min(18, Math.ceil(0.8 + safeCount * linesPerItem));
}

export function estimateParagraphLines(paragraph: string, charsPerLine: number): number {
  const trimmed = (paragraph || '').trim();
  if (!trimmed) return 0.5;
  const safeCpl = Math.max(24, charsPerLine);
  const visible = stripMarkdownSyntaxForMeasure(trimmed);
  const subLines = visible.split('\n');
  const visualLines = subLines.reduce(
    (sum, line) => sum + Math.max(1, Math.ceil(line.trim().length / safeCpl)),
    0
  );

  // Calibrated fractional vertical spacing per block type so short lines, headings,
  // bullets, and grouped sign-offs don't inflate line counts artificially.
  if (isStandaloneNoteHeading(trimmed)) {
    return visualLines + 0.35;
  }
  if (isNoteBulletLine(trimmed)) {
    return visualLines + 0.35;
  }
  if (subLines.length === 1 && visible.length <= safeCpl * 0.75) {
    return visualLines + 0.45;
  }
  return visualLines + 0.55;
}

/**
 * Splits normalized note text into logical blocks:
 * - Blank lines (\n\n+) always separate paragraphs.
 * - Standalone headings and bullet lines become their own blocks so they render
 *   and paginate cleanly (and headings can stick to the content below them).
 * - Consecutive regular lines separated by single newlines (e.g. "Yours faithfully,\nWings Enterprises")
 *   stay tightly grouped together as one cohesive block.
 */
export function groupNoteBodyBlocks(normalized: string): string[] {
  const rawChunks = normalized.split(/\n{2,}/);
  const blocks: string[] = [];

  for (const chunk of rawChunks) {
    const lines = chunk
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    let plainGroup: string[] = [];
    const flushPlain = () => {
      if (plainGroup.length > 0) {
        blocks.push(plainGroup.join('\n'));
        plainGroup = [];
      }
    };

    for (const line of lines) {
      if (isStandaloneNoteHeading(line) || isNoteBulletLine(line)) {
        flushPlain();
        blocks.push(line);
      } else {
        plainGroup.push(line);
      }
    }
    flushPlain();
  }

  return blocks;
}

/**
 * Pure multi-page paginator for standalone Note / Letter / Memo documents.
 * Cleanly splits extended text across discrete A4 pages while reserving room
 * for header/recipient on Page 1 and signature/footer on the final page,
 * and preventing orphaned standalone headings at the bottom of a page.
 */
export function paginateNoteContent(
  noteBody: string,
  options: NotePaginationOptions = {}
): NotePageSlice[] {
  const charsPerLine = Math.max(40, Math.round(options.charsPerLine ?? 86));
  const firstPageMaxLines = Math.max(12, Math.round(options.firstPageMaxLines ?? 36));
  const continuationPageMaxLines = Math.max(16, Math.round(options.continuationPageMaxLines ?? 48));
  const signatureReserveLines = Math.max(
    0,
    Number.isFinite(options.signatureReserveLines)
      ? Math.round(options.signatureReserveLines!)
      : 5
  );

  const normalized = (noteBody || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return [
      {
        pageNumber: 1,
        totalPages: 1,
        paragraphs: [],
        isFirstPage: true,
        isLastPage: true,
      },
    ];
  }

  const queue = groupNoteBodyBlocks(normalized);

  const rawPages: string[][] = [];
  let currentParas: string[] = [];
  let currentLines = 0;

  const getLimitForPageIndex = (pageIndex: number) =>
    pageIndex === 0 ? firstPageMaxLines : continuationPageMaxLines;

  let idx = 0;
  while (idx < queue.length) {
    const para = queue[idx];
    const pageLimit = getLimitForPageIndex(rawPages.length);
    const needed = estimateParagraphLines(para, charsPerLine);

    // Orphan-heading guard: if this is a standalone heading and there is a following block,
    // ensure the heading + at least the opening lines of the next block fit on this page;
    // otherwise move the heading cleanly to the top of the next page.
    if (
      currentParas.length > 0 &&
      isStandaloneNoteHeading(para) &&
      idx + 1 < queue.length
    ) {
      const nextNeeded = estimateParagraphLines(queue[idx + 1], charsPerLine);
      const minKeepWithNext = Math.min(nextNeeded, 2.5);
      if (currentLines + needed + minKeepWithNext > pageLimit) {
        rawPages.push(currentParas);
        currentParas = [];
        currentLines = 0;
        continue;
      }
    }

    if (currentLines + needed <= pageLimit) {
      currentParas.push(para);
      currentLines += needed;
      idx += 1;
    } else if (currentLines === 0) {
      // Single paragraph is longer than an entire page — split cleanly at word/sentence boundary
      const availableLines = Math.max(4, Math.floor(pageLimit - 1));
      const [head, tail] = splitParagraphToFitLines(para, availableLines, charsPerLine);
      currentParas.push(head);
      rawPages.push(currentParas);
      currentParas = [];
      currentLines = 0;
      if (tail) {
        queue[idx] = tail;
      } else {
        idx += 1;
      }
    } else {
      // If there's substantial space left (>= 6 lines) and paragraph is big, split smoothly
      const remainingLines = pageLimit - currentLines;
      if (
        !isStandaloneNoteHeading(para) &&
        !para.includes('\n') &&
        remainingLines >= 6 &&
        needed > remainingLines + 3
      ) {
        const [head, tail] = splitParagraphToFitLines(
          para,
          Math.floor(remainingLines - 1),
          charsPerLine
        );
        if (head && tail) {
          currentParas.push(head);
          rawPages.push(currentParas);
          currentParas = [];
          currentLines = 0;
          queue[idx] = tail;
          continue;
        }
      }
      rawPages.push(currentParas);
      currentParas = [];
      currentLines = 0;
    }
  }

  if (currentParas.length > 0) {
    rawPages.push(currentParas);
  }

  // Ensure the final page has breathing room for sign-off + signature + footer (+ notice items)
  if (rawPages.length > 0 && signatureReserveLines > 0) {
    const lastIdx = rawPages.length - 1;
    const lastPageLimit = getLimitForPageIndex(lastIdx);
    const lastPageUsed = rawPages[lastIdx].reduce(
      (sum, p) => sum + estimateParagraphLines(p, charsPerLine),
      0
    );
    if (lastPageUsed > lastPageLimit - signatureReserveLines) {
      if (rawPages[lastIdx].length > 1) {
        const moved = [rawPages[lastIdx].pop()!];
        // If popping the final block exposed a standalone heading at the bottom, keep it paired!
        while (
          rawPages[lastIdx].length > 1 &&
          isStandaloneNoteHeading(rawPages[lastIdx][rawPages[lastIdx].length - 1])
        ) {
          moved.unshift(rawPages[lastIdx].pop()!);
        }
        rawPages.push(moved);
      } else {
        rawPages.push([]);
      }
    }
  }

  // Final safety sweep: ensure no page ends with an orphaned standalone heading
  for (let i = 0; i < rawPages.length - 1; i += 1) {
    while (
      rawPages[i].length > 1 &&
      isStandaloneNoteHeading(rawPages[i][rawPages[i].length - 1])
    ) {
      const heading = rawPages[i].pop()!;
      rawPages[i + 1].unshift(heading);
    }
  }

  const totalPages = Math.max(1, rawPages.length);
  return rawPages.map((paragraphs, i) => ({
    pageNumber: i + 1,
    totalPages,
    paragraphs,
    isFirstPage: i === 0,
    isLastPage: i === totalPages - 1,
  }));
}

/**
 * Single source of truth for certificate / quality badge resolution (e.g. ISO 9001:2015)
 * across BOTH the A4 document preview AND the Public QR Portal.
 *
 * Rules:
 * - If preset explicitly sets `showCertificateBadge === false` -> returns '' (strictly hidden).
 * - If preset explicitly sets `certificateBadgeText` (even empty string '') -> uses that exact trimmed value (never falls back to hardcoded ISO text!).
 * - Otherwise falls back to pdfBrandingHeaderText or qrCustomHeroBadge.
 */
export function resolveCertificateBadge(
  presetConfig?: Partial<PresetLayoutConfig> | null,
  pdfBrandingHeaderText?: string,
  qrCustomHeroBadge?: string
): string {
  if (presetConfig?.showCertificateBadge === false) {
    return '';
  }
  if (typeof presetConfig?.certificateBadgeText === 'string') {
    return presetConfig.certificateBadgeText.trim();
  }
  return (pdfBrandingHeaderText || qrCustomHeroBadge || '').trim();
}

/**
 * Guarantees editing & saving an existing quotation ALWAYS preserves its existing
 * publicShareId / URL / QR code instead of minting a brand new one.
 */
export function resolveStableShareId(
  existingSavedShareId: string | undefined,
  currentShareId: string | undefined,
  generateId: () => string
): string {
  const fromSaved = (existingSavedShareId || '').trim();
  if (fromSaved) return fromSaved;
  const fromCurrent = (currentShareId || '').trim();
  if (fromCurrent) return fromCurrent;
  return generateId();
}

const VALID_SHARE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

/**
 * Strictly locks an existing saved quotation's publicShareId so re-saving or
 * re-publishing can NEVER silently overwrite its persistent URL / QR code.
 */
export function resolveStrictPersistentShareId(params: {
  existingSavedShareId?: string;
  currentShareId?: string;
  candidatePublishShareId?: string;
  isExistingSavedQuotation: boolean;
  generateId: () => string;
}): string {
  const saved = (params.existingSavedShareId || '').trim();
  const current = (params.currentShareId || '').trim();
  const candidate = (params.candidatePublishShareId || '').trim();

  if (params.isExistingSavedQuotation) {
    if (saved && VALID_SHARE_ID_RE.test(saved)) return saved;
    if (current && VALID_SHARE_ID_RE.test(current)) return current;
  }

  if (saved && VALID_SHARE_ID_RE.test(saved)) return saved;
  if (current && VALID_SHARE_ID_RE.test(current)) return current;
  if (candidate && VALID_SHARE_ID_RE.test(candidate)) return candidate;
  return params.generateId();
}

/**
 * Evaluates window.location.search for a read-only Public QR Portal route (?invoice=<shareId>, ?quote=<shareId>, or ?notice=<shareId>).
 * When locked, the application must never redirect to login, onboarding, or workspace tabs.
 */
export function resolveAppRouteLock(
  search: string,
  pathname?: string
): {
  isPublicQuotePortal: boolean;
  routeKind: 'quote' | 'invoice' | 'notice' | null;
  lockedShareId: string | null;
} {
  try {
    const params = new URLSearchParams(search || '');
    const rawInvoice = (params.get('invoice') || '').trim();
    if (rawInvoice && VALID_SHARE_ID_RE.test(rawInvoice)) {
      return { isPublicQuotePortal: true, routeKind: 'invoice', lockedShareId: rawInvoice };
    }
    const rawNotice = (params.get('notice') || '').trim();
    if (rawNotice && VALID_SHARE_ID_RE.test(rawNotice)) {
      return { isPublicQuotePortal: true, routeKind: 'notice', lockedShareId: rawNotice };
    }
    const raw = (params.get('quote') || '').trim();
    if (raw && VALID_SHARE_ID_RE.test(raw)) {
      return { isPublicQuotePortal: true, routeKind: 'quote', lockedShareId: raw };
    }
    const cleanPath = (pathname || '').trim();
    if (cleanPath) {
      const pathMatch = cleanPath.match(/^\/(quote|invoice|notice)\/([a-zA-Z0-9_-]{3,128})\/?$/i);
      if (pathMatch) {
        return {
          isPublicQuotePortal: true,
          routeKind: pathMatch[1].toLowerCase() as 'quote' | 'invoice' | 'notice',
          lockedShareId: pathMatch[2],
        };
      }
    }
    return { isPublicQuotePortal: false, routeKind: null, lockedShareId: null };
  } catch {
    return { isPublicQuotePortal: false, routeKind: null, lockedShareId: null };
  }
}


