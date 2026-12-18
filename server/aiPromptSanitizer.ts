/**
 * Pure sanitization helpers for server-side AI prompt construction.
 * 1. Recursively strips heavy Base64 / SVG media payloads and summarizes revisions so AI calls stay fast (1-3s).
 * 2. Physically deletes ALL pricing fields when a public document hides pricing (Delivery Notes, Official Notes without prices, or hidden price columns).
 */

const MEDIA_KEY_NAMES = new Set([
  'imageDataUrl',
  'customLogoDataUrl',
  'letterheadDataUrl',
  'watermarkDataUrl',
  'bottomBorderSvg',
  'signatureDataUrl',
  'photoUrl',
  'defaultLogoUrl',
  'logoUrl',
  'audioDataUrl',
]);

const PRICING_KEY_NAMES = new Set([
  'unitPrice',
  'unitPriceLkr',
  'discount',
  'discountPercent',
  'grandTotal',
  'grandTotalLkr',
  'subtotal',
  'subtotalDisplay',
  'subtotalLkr',
  'taxAmount',
  'taxAmountLkr',
  'vatAmount',
  'vatAmountLkr',
  'taxLkr',
  'freightCharge',
  'freightChargeLkr',
  'lockedGrandTotal',
  'lockedGrandTotalLkr',
  'taxRatePercent',
  'globalDiscountPercent',
  'globalDiscountLkr',
  'lineTotal',
  'lineTotalLkr',
  'netLkr',
  'grossLkr',
  'discountLkr',
  'priceBreakdown',
  'pricingBreakdown',
  'packagePricing',
  'tierPricing',
  'totals',
  'summaryTotals',
]);

const RAW_BASE64_BLOB_RE = /^[A-Za-z0-9+/=\r\n]{500,}$/;

function isHeavyMediaString(str: string, isMediaKey: boolean): boolean {
  const trimmed = str.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('data:image/') ||
    lower.startsWith('data:audio/') ||
    lower.startsWith('<svg')
  ) {
    return true;
  }
  if (isMediaKey && trimmed.length > 200) {
    return true;
  }
  if (trimmed.length > 500 && RAW_BASE64_BLOB_RE.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Recursively removes/replaces heavy base64 images, audio data URLs, inline SVG strings,
 * and long media URLs (>200 chars) with '[omitted]', and summarizes nested `revisions` arrays.
 */
export function stripHeavyMediaForPrompt(value: unknown, maxDepth = 12): unknown {
  const seen = new WeakSet<object>();

  const walk = (node: unknown, depth: number, keyName?: string): unknown => {
    if (node === null || node === undefined) return node;
    if (typeof node === 'string') {
      const isMediaKey = Boolean(keyName && MEDIA_KEY_NAMES.has(keyName));
      if (isHeavyMediaString(node, isMediaKey)) {
        return '[omitted-media]';
      }
      return node;
    }
    if (typeof node !== 'object') return node;
    if (depth > maxDepth) return '[truncated]';
    if (seen.has(node as object)) return '[circular]';
    seen.add(node as object);

    if (Array.isArray(node)) {
      if (keyName === 'revisions') {
        const latest = node[node.length - 1] as Record<string, unknown> | undefined;
        return {
          count: node.length,
          ...(latest && typeof latest === 'object'
            ? {
                latestRevisionNumber:
                  typeof latest.revisionNumber === 'number' ? latest.revisionNumber : node.length,
                latestCreatedAt:
                  typeof latest.createdAt === 'string' ? latest.createdAt : undefined,
              }
            : {}),
        };
      }
      return node.map((item) => walk(item, depth + 1));
    }

    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (typeof v === 'string' && isHeavyMediaString(v, MEDIA_KEY_NAMES.has(k))) {
        out[k] = '[omitted-media]';
        continue;
      }
      if (k === 'revisions' && Array.isArray(v)) {
        out[k] = walk(v, depth + 1, k);
        continue;
      }
      out[k] = walk(v, depth + 1, k);
    }
    return out;
  };

  return walk(value, 0);
}

/**
 * Detects whether a public document intentionally hides pricing:
 * - Delivery Note / Dispatch Note
 * - `showItemUnitPrice === false` or `showItemLineTotal === false`
 * - Official Note mode (`documentMode === 'note'`) unless `showItemUnitPrice === true`
 */
export function isPublicDocumentPricingHidden(
  quoteData: unknown,
  presetData?: unknown
): boolean {
  const q = quoteData && typeof quoteData === 'object' ? (quoteData as Record<string, unknown>) : {};
  const payload =
    q.payload && typeof q.payload === 'object' ? (q.payload as Record<string, unknown>) : {};
  const preset =
    presetData && typeof presetData === 'object' ? (presetData as Record<string, unknown>) : {};
  const presetConfig =
    preset.config && typeof preset.config === 'object'
      ? (preset.config as Record<string, unknown>)
      : {};
  const presetOverrides =
    payload.presetOverrides && typeof payload.presetOverrides === 'object'
      ? (payload.presetOverrides as Record<string, unknown>)
      : {};

  const mergedConfig: Record<string, unknown> = {
    ...presetConfig,
    ...presetOverrides,
  };

  const subtype = String(payload.documentSubtype || '').toLowerCase();
  const title = String(
    payload.title || payload.documentTitle || mergedConfig.documentTitle || ''
  ).toUpperCase();
  const isDeliveryNote =
    subtype === 'delivery_note' ||
    title.includes('DELIVERY NOTE') ||
    title.includes('DISPATCH NOTE');

  if (isDeliveryNote) {
    return true;
  }

  const showUnitPrice =
    payload.showItemUnitPrice !== undefined
      ? payload.showItemUnitPrice
      : mergedConfig.showItemUnitPrice;
  const showLineTotal =
    payload.showItemLineTotal !== undefined
      ? payload.showItemLineTotal
      : mergedConfig.showItemLineTotal;

  if (showUnitPrice === false || showLineTotal === false) {
    return true;
  }

  const docMode = String(payload.documentMode || mergedConfig.documentMode || 'quotation').toLowerCase();
  if (docMode === 'note' && showUnitPrice !== true) {
    return true;
  }

  return false;
}

/**
 * Physically deletes ALL pricing, discount, tax, freight, and total fields recursively from an object tree.
 */
export function stripPricingFieldsForPrompt(value: unknown, maxDepth = 12): unknown {
  const seen = new WeakSet<object>();

  const walk = (node: unknown, depth: number): unknown => {
    if (node === null || node === undefined || typeof node !== 'object') {
      return node;
    }
    if (depth > maxDepth) return '[truncated]';
    if (seen.has(node as object)) return '[circular]';
    seen.add(node as object);

    if (Array.isArray(node)) {
      return node.map((item) => walk(item, depth + 1));
    }

    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (PRICING_KEY_NAMES.has(k)) {
        continue;
      }
      out[k] = walk(v, depth + 1);
    }
    return out;
  };

  return walk(value, 0);
}

export interface SanitizedPublicPromptContext {
  pricingHidden: boolean;
  documentMode: 'quotation' | 'invoice' | 'note';
  safeQuoteData: unknown;
  safePresetData: unknown;
}

export const HIDDEN_PRICE_SYSTEM_GUARD =
  'Pricing is intentionally hidden on this document. Never reveal, estimate, or guess any unit prices, discounts, or totals. Politely direct the visitor to contact Wings Enterprises directly for pricing.';

export function preparePublicSnapshotForAi(
  snapshot: Record<string, unknown>
): SanitizedPublicPromptContext {
  const rawQuote = snapshot.quoteData || {};
  const rawPreset = snapshot.presetData || {};
  const pricingHidden = isPublicDocumentPricingHidden(rawQuote, rawPreset);

  const qObj = rawQuote && typeof rawQuote === 'object' ? (rawQuote as Record<string, unknown>) : {};
  const payload =
    qObj.payload && typeof qObj.payload === 'object' ? (qObj.payload as Record<string, unknown>) : {};
  const pObj = rawPreset && typeof rawPreset === 'object' ? (rawPreset as Record<string, unknown>) : {};
  const pCfg =
    pObj.config && typeof pObj.config === 'object' ? (pObj.config as Record<string, unknown>) : {};
  const rawMode = String(payload.documentMode || pCfg.documentMode || 'quotation').toLowerCase();
  const documentMode: 'quotation' | 'invoice' | 'note' =
    rawMode === 'invoice' ? 'invoice' : rawMode === 'note' ? 'note' : 'quotation';

  let safeQuoteData = stripHeavyMediaForPrompt(rawQuote);
  let safePresetData = stripHeavyMediaForPrompt(rawPreset);

  if (pricingHidden) {
    safeQuoteData = stripPricingFieldsForPrompt(safeQuoteData);
    safePresetData = stripPricingFieldsForPrompt(safePresetData);
  }

  return {
    pricingHidden,
    documentMode,
    safeQuoteData,
    safePresetData,
  };
}
