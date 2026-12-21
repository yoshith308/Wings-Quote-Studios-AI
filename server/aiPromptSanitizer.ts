/**
 * Pure sanitization & Strict Zero-Leak Allowlist helpers for server-side AI prompt construction.
 * 1. Recursively strips heavy Base64 / SVG media payloads and summarizes revisions so AI calls stay fast (1-3s).
 * 2. Enforces a STRICT ALLOWLIST (`buildPublicAllowlistedAiContext`) for Public QR AI endpoints so internal
 *    workspace fields (`internalNotes`, `costPrice`, `margin`, `viewTelemetry`, `ownerEmail`, etc.) and hidden
 *    prices can NEVER reach Gemini or leak to external clients.
 */

import { EndSensitivity, StartSensitivity } from '@google/genai';
import { resolvePublicPortalContactDetails } from '../src/utils/qrPortalSync.js';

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
  'costPrice',
  'costPriceLkr',
  'margin',
  'marginPercent',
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

function cleanText(val: unknown, maxLen = 4000): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed || isHeavyMediaString(trimmed, false)) return undefined;
  return trimmed.slice(0, maxLen);
}

function finiteNumber(val: unknown): number | undefined {
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Recursively removes/replaces heavy base64 images, audio data URLs, inline SVG strings,
 * standalone >500-char base64 blobs, and long media URLs (>200 chars) with '[omitted-media]',
 * and summarizes nested `revisions` arrays.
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
 * Physically deletes ALL pricing, discount, tax, freight, cost, margin, and total fields recursively from an object tree.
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

export interface AllowlistedPublicLineItem {
  name: string;
  sku?: string;
  description?: string;
  quantity?: number;
  unit?: string;
  optional?: boolean;
  unitPrice?: number;
  discountPercent?: number;
  lineTotal?: number;
}

export interface AllowlistedPublicFooterContact {
  companyName: string;
  contactPhone?: string;
  contactEmail?: string;
  whatsappNumber?: string;
}

export interface AllowlistedPublicBankDetails {
  bankName?: string;
  branchName?: string;
  accountName?: string;
  accountNumber?: string;
  swiftCode?: string;
  iban?: string;
  routingNumber?: string;
  notes?: string;
}

export interface AllowlistedPublicAiContext {
  documentMode: 'quotation' | 'invoice' | 'note';
  documentTitle?: string;
  quoteNumber: string;
  issueDate?: string;
  validUntil?: string;
  invoiceDueDate?: string;
  companyAddress?: string;
  companyTaxNumber?: string;
  clientName?: string;
  recipientName?: string;
  recipientContact?: string;
  customerAddress?: string;
  customerEmail?: string;
  customerPhone?: string;
  customerTaxNumber?: string;
  purchaseOrderNumber?: string;
  incoterms?: string;
  deliveryTerms?: string;
  leadTime?: string;
  packingSpec?: string;
  warrantyNote?: string;
  customFields?: Array<{ label: string; value: string }>;
  noteSubject?: string;
  noteSalutation?: string;
  noteBody?: string;
  noteSignOff?: string;
  termsAndConditions?: string;
  additionalNotes?: string;
  notes?: string;
  bankDetails?: AllowlistedPublicBankDetails | string;
  currency?: string;
  pricingHidden: boolean;
  visibleLineItems: AllowlistedPublicLineItem[];
  totals?: {
    grandTotal?: number;
    taxRatePercent?: number;
    vatEnabled?: boolean;
    globalDiscountPercent?: number;
    freightChargeLkr?: number;
  };
  publicFooterContact: AllowlistedPublicFooterContact;
}

export interface SanitizedPublicPromptContext {
  pricingHidden: boolean;
  documentMode: 'quotation' | 'invoice' | 'note';
  allowlistedContext: AllowlistedPublicAiContext;
  /** @deprecated Alias kept for backward test/consumer compatibility; points to the strict allowlisted context. */
  safeQuoteData: AllowlistedPublicAiContext;
  safePresetData: {
    documentMode: 'quotation' | 'invoice' | 'note';
    pricingHidden: boolean;
    publicFooterContact: AllowlistedPublicFooterContact;
  };
}

export const HIDDEN_PRICE_SYSTEM_GUARD =
  'Pricing is intentionally hidden on this document. Never reveal, estimate, or guess any unit prices, discounts, taxes, or totals. Politely state that pricing is not listed on this document and refer the visitor to the public footer contact details.';

export const PUBLIC_AI_ISOLATION_GUARD =
  'ZERO-LEAK SECURITY BOUNDARY: You have ZERO access to internal Wings Enterprises workspace data, other clients, CRM records, internal catalog items not listed on this document, cost prices, margins, inventory, owner emails, or private account settings. Answer ONLY from the explicitly allowlisted document fields and public footer contact details provided below. Never reveal, infer, or speculate about anything outside this single verified document.';

/**
 * Builds a STRICT ALLOWLIST payload from a published public quote/invoice/note snapshot.
 * No raw Firestore fields, internal notes, cost/margin data, viewTelemetry, owner emails,
 * or hidden price numbers can ever pass through this boundary.
 */
export function buildPublicAllowlistedAiContext(
  snapshot: Record<string, unknown>
): AllowlistedPublicAiContext {
  const rawQuote =
    snapshot.quoteData && typeof snapshot.quoteData === 'object'
      ? (snapshot.quoteData as Record<string, unknown>)
      : {};
  const payload =
    rawQuote.payload && typeof rawQuote.payload === 'object'
      ? (rawQuote.payload as Record<string, unknown>)
      : {};
  const rawPreset =
    snapshot.presetData && typeof snapshot.presetData === 'object'
      ? (snapshot.presetData as Record<string, unknown>)
      : {};
  const presetConfig =
    rawPreset.config && typeof rawPreset.config === 'object'
      ? (rawPreset.config as Record<string, unknown>)
      : {};
  const presetOverrides =
    payload.presetOverrides && typeof payload.presetOverrides === 'object'
      ? (payload.presetOverrides as Record<string, unknown>)
      : {};
  const mergedConfig: Record<string, unknown> = {
    ...presetConfig,
    ...presetOverrides,
  };

  const pricingHidden = isPublicDocumentPricingHidden(rawQuote, rawPreset);
  const rawMode = String(payload.documentMode || mergedConfig.documentMode || 'quotation').toLowerCase();
  const documentMode: 'quotation' | 'invoice' | 'note' =
    rawMode === 'invoice' ? 'invoice' : rawMode === 'note' ? 'note' : 'quotation';

  // Exact visibility toggles governing which line-item columns are rendered on the public A4 document
  const showDescription = mergedConfig.showItemDescription !== false;
  const showQty = mergedConfig.showItemQty !== false;
  const showUnit = mergedConfig.showItemUnit !== false;
  const showUnitPrice = !pricingHidden && mergedConfig.showItemUnitPrice !== false;
  const showLineTotal = !pricingHidden && mergedConfig.showItemLineTotal !== false;
  const showDiscountColumn = !pricingHidden && mergedConfig.showDiscountColumn !== false;

  const rawItems = Array.isArray(payload.lineItems) ? payload.lineItems : [];
  const exchangeRate = finiteNumber(rawQuote.exchangeRate) || 1;

  const visibleLineItems: AllowlistedPublicLineItem[] = rawItems
    .slice(0, 80)
    .map((entry): AllowlistedPublicLineItem | null => {
      if (!entry || typeof entry !== 'object') return null;
      const item = entry as Record<string, unknown>;
      const name = cleanText(item.name, 220);
      if (!name) return null;

      const out: AllowlistedPublicLineItem = { name };
      const sku = cleanText(item.sku, 80);
      if (sku) out.sku = sku;

      if (showDescription) {
        const desc = cleanText(item.description, 500);
        if (desc) out.description = desc;
      }
      const qtyVal = finiteNumber(item.quantity);
      if (showQty && qtyVal !== undefined) {
        out.quantity = qtyVal;
      }
      if (showUnit) {
        const unit = cleanText(item.unit, 40);
        if (unit) out.unit = unit;
      }
      if (item.isOptional === true) {
        out.optional = true;
      }

      if (!pricingHidden) {
        const rawUnitPrice =
          finiteNumber(item.unitPrice) ??
          (finiteNumber(item.unitPriceLkr) !== undefined
            ? Number((finiteNumber(item.unitPriceLkr)! * exchangeRate).toFixed(2))
            : undefined);
        const discPct = finiteNumber(item.discountPercent);
        if (showUnitPrice && rawUnitPrice !== undefined) {
          out.unitPrice = rawUnitPrice;
        }
        if (showDiscountColumn && discPct !== undefined && discPct > 0) {
          out.discountPercent = discPct;
        }
        if (showLineTotal) {
          const explicitLineTotal = finiteNumber(item.lineTotal);
          if (explicitLineTotal !== undefined) {
            out.lineTotal = explicitLineTotal;
          } else if (rawUnitPrice !== undefined && qtyVal !== undefined) {
            const factor = discPct ? Math.max(0, 1 - discPct / 100) : 1;
            out.lineTotal = Number((rawUnitPrice * qtyVal * factor).toFixed(2));
          }
        }
      }

      return out;
    })
    .filter((x): x is AllowlistedPublicLineItem => x !== null);

  // Public footer contact details ONLY (resolved identically to PublicQuoteView footer)
  const verificationConfig =
    snapshot.verificationConfig && typeof snapshot.verificationConfig === 'object'
      ? (snapshot.verificationConfig as Record<string, unknown>)
      : null;
  const resolvedContact = resolvePublicPortalContactDetails(
    verificationConfig as Parameters<typeof resolvePublicPortalContactDetails>[0],
    cleanText(payload.companyPhone, 80) || null,
    cleanText(payload.companyEmail, 120) || null
  );

  const companyName =
    cleanText(payload.companyName, 140) ||
    cleanText(verificationConfig?.companyDisplayName, 140) ||
    'Wings Enterprises';

  const publicFooterContact: AllowlistedPublicFooterContact = {
    companyName,
    ...(resolvedContact.displayPhone ? { contactPhone: resolvedContact.displayPhone } : {}),
    ...(resolvedContact.displayEmail ? { contactEmail: resolvedContact.displayEmail } : {}),
    ...(resolvedContact.whatsAppNumber ? { whatsappNumber: resolvedContact.whatsAppNumber } : {}),
  };

  const clientName = cleanText(payload.customerName, 160);
  const recipientContact = cleanText(payload.customerContact, 160);
  const companyAddress = cleanText(
    payload.companyAddress || mergedConfig.companyAddressOverride,
    400
  );
  const companyTaxNumber = cleanText(payload.companyTaxNumber, 80);
  const customerAddress = cleanText(payload.customerAddress, 400);
  const customerEmail = cleanText(payload.customerEmail, 160);
  const customerPhone = cleanText(payload.customerPhone, 80);
  const customerTaxNumber = cleanText(payload.customerTaxNumber, 80);
  const purchaseOrderNumber = cleanText(
    payload.invoicePoNumber || payload.referencePoNumber || payload.purchaseOrderNumber,
    120
  );
  const incoterms = cleanText(payload.incoterms, 120);
  const deliveryTerms = cleanText(payload.deliveryTerms, 400);
  const leadTime = cleanText(payload.deliveryLeadTime || payload.leadTime, 200);
  const packingSpec = cleanText(payload.packingSpec, 300);
  const warrantyNote = cleanText(payload.warrantyNote, 600);
  const additionalNotes = cleanText(payload.additionalNotes, 1800);

  const customFields: Array<{ label: string; value: string }> = Array.isArray(payload.customFields)
    ? payload.customFields
        .slice(0, 20)
        .map((entry): { label: string; value: string } | null => {
          if (!entry || typeof entry !== 'object') return null;
          const cf = entry as Record<string, unknown>;
          const label = cleanText(cf.label, 80);
          const value = cleanText(cf.value, 240);
          return label && value ? { label, value } : null;
        })
        .filter((x): x is { label: string; value: string } => x !== null)
    : [];

  const subtypeLower = String(payload.documentSubtype || '').toLowerCase();
  const titleUpper = String(
    payload.title || payload.documentTitle || mergedConfig.documentTitle || ''
  ).toUpperCase();
  const isDeliveryNote =
    subtypeLower === 'delivery_note' ||
    titleUpper.includes('DELIVERY NOTE') ||
    titleUpper.includes('DISPATCH NOTE');

  // Include visible bank details whenever rendered on the public document (not a delivery note & not explicitly hidden)
  const showBankDetailsFlag =
    payload.showBankDetails !== undefined
      ? payload.showBankDetails !== false
      : mergedConfig.showBankDetails !== false;
  let visibleBankDetails: AllowlistedPublicBankDetails | string | undefined;
  if (!isDeliveryNote && showBankDetailsFlag) {
    const rawBank = payload.bankDetails ?? mergedConfig.bankDetails;
    if (typeof rawBank === 'string') {
      const cleaned = cleanText(rawBank, 1000);
      if (cleaned) visibleBankDetails = cleaned;
    } else if (rawBank && typeof rawBank === 'object') {
      const b = rawBank as Record<string, unknown>;
      const bankObj: AllowlistedPublicBankDetails = {
        ...(cleanText(b.bankName, 160) ? { bankName: cleanText(b.bankName, 160) } : {}),
        ...(cleanText(b.branchName || b.branch, 160)
          ? { branchName: cleanText(b.branchName || b.branch, 160) }
          : {}),
        ...(cleanText(b.accountName, 180) ? { accountName: cleanText(b.accountName, 180) } : {}),
        ...(cleanText(b.accountNumber, 120)
          ? { accountNumber: cleanText(b.accountNumber, 120) }
          : {}),
        ...(cleanText(b.swiftCode || b.swift, 60)
          ? { swiftCode: cleanText(b.swiftCode || b.swift, 60) }
          : {}),
        ...(cleanText(b.iban, 80) ? { iban: cleanText(b.iban, 80) } : {}),
        ...(cleanText(b.routingNumber, 80)
          ? { routingNumber: cleanText(b.routingNumber, 80) }
          : {}),
        ...(cleanText(b.notes, 400) ? { notes: cleanText(b.notes, 400) } : {}),
      };
      if (Object.keys(bankObj).length > 0) {
        visibleBankDetails = bankObj;
      }
    }
  }

  const paymentTerms =
    mergedConfig.showPaymentTerms !== false
      ? cleanText(payload.paymentTerms || mergedConfig.paymentTermsText, 1200)
      : undefined;
  const footerDisclaimer =
    documentMode === 'note'
      ? cleanText(payload.footerDisclaimer, 600)
      : mergedConfig.showFooterDisclaimer !== false
        ? cleanText(payload.footerDisclaimer || mergedConfig.footerDisclaimer, 600)
        : undefined;
  const termsAndConditions = [paymentTerms, footerDisclaimer].filter(Boolean).join('\n') || undefined;

  const ctx: AllowlistedPublicAiContext = {
    documentMode,
    ...(cleanText(payload.title || payload.documentTitle || mergedConfig.documentTitle, 140)
      ? {
          documentTitle: cleanText(
            payload.title || payload.documentTitle || mergedConfig.documentTitle,
            140
          ),
        }
      : {}),
    quoteNumber:
      cleanText(rawQuote.quoteNumber, 80) ||
      cleanText(snapshot.quoteNumber, 80) ||
      'Verified Document',
    ...(cleanText(payload.issueDate, 40) ? { issueDate: cleanText(payload.issueDate, 40) } : {}),
    ...(documentMode === 'quotation' && cleanText(payload.validUntil, 40)
      ? { validUntil: cleanText(payload.validUntil, 40) }
      : {}),
    ...(documentMode === 'invoice' &&
    payload.showDueDateOnInvoice !== false &&
    cleanText(payload.invoiceDueDate, 40)
      ? { invoiceDueDate: cleanText(payload.invoiceDueDate, 40) }
      : {}),
    ...(companyAddress ? { companyAddress } : {}),
    ...(companyTaxNumber ? { companyTaxNumber } : {}),
    ...(clientName ? { clientName, recipientName: clientName } : {}),
    ...(recipientContact ? { recipientContact } : {}),
    ...(customerAddress ? { customerAddress } : {}),
    ...(customerEmail ? { customerEmail } : {}),
    ...(customerPhone ? { customerPhone } : {}),
    ...(customerTaxNumber ? { customerTaxNumber } : {}),
    ...(purchaseOrderNumber ? { purchaseOrderNumber } : {}),
    ...(incoterms ? { incoterms } : {}),
    ...(deliveryTerms ? { deliveryTerms } : {}),
    ...(leadTime ? { leadTime } : {}),
    ...(packingSpec ? { packingSpec } : {}),
    ...(warrantyNote ? { warrantyNote } : {}),
    ...(customFields.length > 0 ? { customFields } : {}),
    ...(cleanText(payload.noteSubject, 300)
      ? { noteSubject: cleanText(payload.noteSubject, 300) }
      : {}),
    ...(cleanText(payload.noteSalutation, 160)
      ? { noteSalutation: cleanText(payload.noteSalutation, 160) }
      : {}),
    ...(cleanText(payload.noteBody, 6000) ? { noteBody: cleanText(payload.noteBody, 6000) } : {}),
    ...(cleanText(payload.noteSignOff, 300)
      ? { noteSignOff: cleanText(payload.noteSignOff, 300) }
      : {}),
    ...(termsAndConditions ? { termsAndConditions } : {}),
    ...(additionalNotes ? { additionalNotes } : {}),
    ...(cleanText(payload.notes, 1800) ? { notes: cleanText(payload.notes, 1800) } : {}),
    ...(visibleBankDetails ? { bankDetails: visibleBankDetails } : {}),
    pricingHidden,
    visibleLineItems,
    publicFooterContact,
  };

  if (!pricingHidden) {
    const currency = cleanText(rawQuote.currency, 12);
    if (currency) ctx.currency = currency;

    const totals: NonNullable<AllowlistedPublicAiContext['totals']> = {};
    const grandTotal = finiteNumber(rawQuote.grandTotal);
    if (grandTotal !== undefined) totals.grandTotal = grandTotal;
    const vatEnabled = payload.vatEnabled === true;
    const taxRatePercent = finiteNumber(payload.taxRatePercent);
    if (vatEnabled && taxRatePercent !== undefined) {
      totals.vatEnabled = true;
      totals.taxRatePercent = taxRatePercent;
    }
    const globalDiscountPercent = finiteNumber(payload.globalDiscountPercent);
    if (globalDiscountPercent !== undefined && globalDiscountPercent > 0) {
      totals.globalDiscountPercent = globalDiscountPercent;
    }
    const freightChargeLkr = finiteNumber(payload.freightChargeLkr);
    if (freightChargeLkr !== undefined && freightChargeLkr > 0) {
      totals.freightChargeLkr = freightChargeLkr;
    }
    if (Object.keys(totals).length > 0) {
      ctx.totals = totals;
    }
  }

  return ctx;
}

export function preparePublicSnapshotForAi(
  snapshot: Record<string, unknown>
): SanitizedPublicPromptContext {
  const allowlistedContext = buildPublicAllowlistedAiContext(snapshot);
  return {
    pricingHidden: allowlistedContext.pricingHidden,
    documentMode: allowlistedContext.documentMode,
    allowlistedContext,
    safeQuoteData: allowlistedContext,
    safePresetData: {
      documentMode: allowlistedContext.documentMode,
      pricingHidden: allowlistedContext.pricingHidden,
      publicFooterContact: allowlistedContext.publicFooterContact,
    },
  };
}

// =========================================================================
// Live Voice Patient Turn-Taking VAD, Sinhala (si-LK) TTS & Verbatim STT Helpers
// =========================================================================

export const LIVE_VOICE_VAD_SILENCE_MS = 1800;
export const LIVE_VOICE_VAD_PREFIX_PADDING_MS = 350;

/**
 * Returns the patient automatic voice activity detection config for `gemini-4-live`
 * so the model waits 1.8s of genuine silence before taking its turn and never cuts off
 * long English or Sinhala sentences mid-thought.
 */
export function buildGeminiLiveVadConfig() {
  return {
    automaticActivityDetection: {
      disabled: false,
      startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_LOW,
      endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_LOW,
      prefixPaddingMs: LIVE_VOICE_VAD_PREFIX_PADDING_MS,
      silenceDurationMs: LIVE_VOICE_VAD_SILENCE_MS,
    },
  };
}

const SINHALA_UNICODE_RE = /[\u0D80-\u0DFF]/;

export function hasSinhalaScript(text: string): boolean {
  return SINHALA_UNICODE_RE.test(String(text || ''));
}

export interface ResolvedTtsSpeechConfig {
  cleanText: string;
  languageCode: 'si-LK' | 'en-US';
  isSinhala: boolean;
  voiceName: string;
  style: string;
}

const ALLOWED_TTS_VOICE_MAP: Record<string, string> = {
  kore: 'Kore',
  zephyr: 'Zephyr',
  puck: 'Puck',
  orion: 'Puck',
  charon: 'Charon',
  fenrir: 'Fenrir',
  aoede: 'Aoede',
};

/**
 * Auto-detects Sinhala Unicode (`\u0D80-\u0DFF`) or explicit `si-LK` language preference
 * and resolves the calm, unhurried speech configuration for `gemini-3.8-flash-tts`.
 */
export function resolveTtsSpeechConfig(
  text: string,
  language?: string,
  voiceName = 'Kore',
  maxChars = 1200
): ResolvedTtsSpeechConfig {
  const safeMax = Math.max(1, Math.min(2000, Math.floor(maxChars)));
  const cleanText = String(text || '').trim().slice(0, safeMax);
  const normalizedLang = String(language || 'auto').trim().toLowerCase();
  const isSinhala =
    normalizedLang === 'si-lk' || normalizedLang === 'si' || hasSinhalaScript(cleanText);
  const safeVoice =
    ALLOWED_TTS_VOICE_MAP[String(voiceName || '').trim().toLowerCase()] || 'Kore';

  return {
    cleanText,
    languageCode: isSinhala ? 'si-LK' : 'en-US',
    isSinhala,
    voiceName: safeVoice,
    style: isSinhala
      ? 'Warm, natural Sri Lankan Sinhala speaker, calm and unhurried pace, clear pronunciation'
      : 'Warm, calm, unhurried executive enterprise assistant, clear pronunciation',
  };
}

/**
 * Builds the verbatim transcription prompt for `gemini-3.5-transcribe` so long Sinhala,
 * Singlish, and English voice turns are transcribed word-for-word without truncation.
 */
export function buildVerbatimTranscriptionPrompt(language?: string): string {
  const normalizedLang = String(language || 'auto').trim().toLowerCase();
  const hint =
    normalizedLang === 'si-lk' || normalizedLang === 'si'
      ? 'The speaker is primarily speaking Sri Lankan Sinhala (සිංහල), possibly mixing English business terms (Singlish). Transcribe Sinhala words in clean, accurate Sinhala Unicode script (සිංහල) and English words in exact English spelling.'
      : normalizedLang === 'en-us' || normalizedLang === 'en'
        ? 'The speaker is primarily speaking English, possibly with Sri Lankan business names or Sinhala phrases. Transcribe verbatim in the exact spoken language(s).'
        : 'The speaker may speak Sri Lankan Sinhala (සිංහල), English, or mixed Sri Lankan Singlish. Transcribe Sinhala in clean, accurate Sinhala Unicode script (සිංහල) and English words in exact English spelling.';

  return `${hint}
KEY VOCABULARY (spell these accurately when spoken): Wings Enterprises, Quotation, Invoice, Official Note, Delivery Note, CRM, Catalog, Physical Address, LKR, USD, Pair, Box, Carton, Doz, Kg, Unit, Cotton Knitted Gloves, Nitrile Examination Gloves, Latex Gloves, WhatsApp, Email, QR Code, Drag and Position, Export PDF.
STRICT VERBATIM RULE: Transcribe ONLY the primary foreground speaker—ignore distant faint background chatter or ambient room noise. Transcribe EVERY word, number, SKU, quantity, and clause of long sentences completely from start to finish without letter drift. Do NOT summarize, paraphrase, skip clauses, translate, or truncate. Output ONLY the clean verbatim transcript text.`;
}

