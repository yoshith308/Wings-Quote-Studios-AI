import type {
  ClientApprovalRecord,
  DocumentSubtype,
  PackageTierName,
  Quotation,
  QuotationLineItem,
  QuotationRevision,
} from '../types';
import { calculateQuotationTotals, createSafeId, formatMoney } from './calculations';

export type DocumentConversionTarget = 'tax_invoice' | 'proforma_invoice' | 'delivery_note';

export interface WhatsAppQuoteShareInput {
  companyName: string;
  quoteNumber: string;
  customerName: string;
  formattedTotal: string;
  validUntil: string;
  publicQuoteUrl?: string;
  phone?: string;
  documentLabel?: string;
}

export interface QuoteExpiryStatus {
  state: 'none' | 'expiring_soon' | 'expired';
  daysDiff: number;
  label: string;
}

export interface FollowUpDraft {
  subject: string;
  message: string;
  whatsappUrl: string;
  mailtoUrl: string;
}

export interface RevisionItemChange {
  key: string;
  name: string;
  sku: string;
  oldQty: number;
  newQty: number;
  oldUnitPriceLkr: number;
  newUnitPriceLkr: number;
  oldDiscountPercent: number;
  newDiscountPercent: number;
}

export interface RevisionDiffResult {
  totalDelta: number;
  totalDeltaLkr: number;
  addedItems: QuotationLineItem[];
  removedItems: QuotationLineItem[];
  changedItems: RevisionItemChange[];
  unchangedCount: number;
}

/**
 * Strips non-digit characters and leading international `00` prefix for wa.me links.
 */
export function sanitizeWhatsAppPhone(phone?: string | null): string {
  if (!phone) return '';
  let digits = String(phone).replace(/[^\d]/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.length < 7) return '';
  return digits.slice(0, 15);
}

/**
 * Builds a zero-API `https://wa.me/...` share URL pre-filled with key quotation details.
 */
export function buildWhatsAppQuoteShareUrl(input: WhatsAppQuoteShareInput): string {
  const company = input.companyName.trim() || 'Wings Enterprises';
  const docLabel = input.documentLabel?.trim() || 'Quotation';
  const customer = input.customerName.trim() || 'Valued Client';
  const lines = [
    `Hello ${customer},`,
    '',
    `Please find your ${docLabel} from *${company}*:`,
    `• Document #: ${input.quoteNumber}`,
    `• Client: ${customer}`,
    `• Grand Total: ${input.formattedTotal}`,
    ...(input.validUntil ? [`• Valid Until: ${input.validUntil}`] : []),
    ...(input.publicQuoteUrl ? ['', `Live Verified Portal: ${input.publicQuoteUrl}`] : []),
    '',
    'Please reply here or sign online if you would like to proceed.',
  ];
  const summary = lines.join('\n');
  const sanitizedPhone = sanitizeWhatsAppPhone(input.phone);
  const encoded = encodeURIComponent(summary);
  return sanitizedPhone
    ? `https://wa.me/${sanitizedPhone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

export function isDeliveryNoteDocument(quote: Pick<Quotation, 'quoteNumber' | 'payload'>): boolean {
  return (
    quote.payload?.documentSubtype === 'delivery_note' ||
    /^DN-/i.test(quote.quoteNumber || '')
  );
}

export function resolveDocumentSubtypeLabel(
  quote: Pick<Quotation, 'quoteNumber' | 'payload'>
): string {
  const subtype = quote.payload?.documentSubtype;
  if (subtype === 'delivery_note' || /^DN-/i.test(quote.quoteNumber || '')) {
    return 'Delivery Note';
  }
  if (subtype === 'proforma_invoice' || /^PI-/i.test(quote.quoteNumber || '')) {
    return 'Proforma Invoice';
  }
  if (subtype === 'tax_invoice' || quote.payload?.documentMode === 'invoice' || /^(WE-)?INV-/i.test(quote.quoteNumber || '')) {
    return 'Tax Invoice';
  }
  if (quote.payload?.documentMode === 'note') {
    return 'Notice';
  }
  return 'Quotation';
}

function generateNextPrefixedNumber(prefix: string, existingNumbers: string[]): string {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^${escaped}(\\d+)$`, 'i');
  let maxSeq = 1000;
  for (const num of existingNumbers) {
    const match = String(num || '').trim().match(re);
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }
  return `${prefix}${maxSeq + 1}`;
}

/**
 * Clones and converts an existing quotation into a Tax Invoice (INV-), Proforma Invoice (PI-),
 * or Delivery Note (DN-) without mutating the source quotation.
 */
export function convertQuotationToDocument(
  source: Quotation,
  target: DocumentConversionTarget,
  existingQuotes: Quotation[] = [],
  nowIso: string = new Date().toISOString()
): Quotation {
  const existingNumbers = existingQuotes.map((q) => q.quoteNumber);
  const todayStr = nowIso.slice(0, 10);
  const clonedItems = source.payload.lineItems.map((li) => ({ ...li }));

  const targetMeta: Record<
    DocumentConversionTarget,
    {
      prefix: string;
      title: string;
      docTitle: string;
      mode: 'quotation' | 'invoice';
      subtype: DocumentSubtype;
      stamp?: 'UNPAID' | 'PROFORMA' | 'none';
      isDeliveryNote?: boolean;
    }
  > = {
    tax_invoice: {
      prefix: 'INV-',
      title: 'Tax Invoice',
      docTitle: 'TAX INVOICE',
      mode: 'invoice',
      subtype: 'tax_invoice',
      stamp: 'UNPAID',
    },
    proforma_invoice: {
      prefix: 'PI-',
      title: 'Proforma Invoice',
      docTitle: 'PROFORMA INVOICE',
      mode: 'invoice',
      subtype: 'proforma_invoice',
      stamp: 'PROFORMA',
    },
    delivery_note: {
      prefix: 'DN-',
      title: 'Delivery Note',
      docTitle: 'DELIVERY NOTE',
      mode: 'quotation',
      subtype: 'delivery_note',
      stamp: 'none',
      isDeliveryNote: true,
    },
  };

  const meta = targetMeta[target];
  const nextNumber = generateNextPrefixedNumber(meta.prefix, existingNumbers);

  const nextOverrides = {
    ...(source.payload.presetOverrides || {}),
    documentTitle: meta.docTitle,
    documentMode: meta.mode,
    ...(meta.stamp ? { invoicePaymentStamp: meta.stamp } : {}),
    ...(meta.isDeliveryNote
      ? {
          showItemUnitPrice: false,
          showItemLineTotal: false,
          showDiscountColumn: false,
          showFinancialSummary: false,
          showBankDetails: false,
        }
      : {
          showItemUnitPrice: true,
          showItemLineTotal: true,
          showFinancialSummary: true,
        }),
  };

  const auditEntry = {
    id: createSafeId('aud'),
    timestamp: nowIso,
    actor: source.payload.preparedByName || 'Workspace User',
    action: `Converted from ${source.quoteNumber}`,
    detail: `Generated ${meta.title} (${nextNumber}) from source quotation ${source.quoteNumber}.`,
  };

  return {
    ...source,
    id: createSafeId('qt'),
    quoteNumber: nextNumber,
    status: 'Draft',
    publicShareId: undefined,
    clientApproval: undefined,
    revisionNumber: 1,
    revisions: [],
    convertedFromQuoteNumber: source.quoteNumber,
    createdAt: nowIso,
    updatedAt: nowIso,
    payload: {
      ...source.payload,
      title: meta.title,
      issueDate: todayStr,
      documentMode: meta.mode,
      documentSubtype: meta.subtype,
      invoiceNumber: meta.mode === 'invoice' ? nextNumber : source.payload.invoiceNumber,
      invoiceDueDate:
        meta.mode === 'invoice'
          ? source.payload.invoiceDueDate || source.payload.validUntil
          : source.payload.invoiceDueDate,
      referencePoNumber: source.payload.referencePoNumber || source.quoteNumber,
      lineItems: clonedItems,
      presetOverrides: nextOverrides,
      auditLog: [auditEntry, ...(source.payload.auditLog || []).slice(0, 29)],
    },
  };
}

/**
 * Snapshots the current quotation state into `revisions` and bumps `revisionNumber` (v1 -> v2 -> v3...).
 */
export function createRevisionSnapshot(
  quote: Quotation,
  summaryNote?: string,
  nowIso: string = new Date().toISOString()
): { nextQuote: Quotation; snapshot: QuotationRevision } {
  const existingRevisions = Array.isArray(quote.revisions) ? quote.revisions : [];
  const highestArchived = existingRevisions.reduce(
    (max, r) => Math.max(max, Number(r.revisionNumber) || 0),
    0
  );
  const currentRevNumber = Math.max(Number(quote.revisionNumber) || 1, highestArchived + 1);

  const snapshot: QuotationRevision = {
    revisionNumber: currentRevNumber,
    savedAt: nowIso,
    grandTotal: quote.grandTotal,
    grandTotalLkr: quote.grandTotalLkr,
    currency: quote.currency,
    lineItems: quote.payload.lineItems.map((item) => ({ ...item })),
    taxRatePercent: quote.payload.taxRatePercent,
    vatEnabled: quote.payload.vatEnabled,
    freightChargeLkr: quote.payload.freightChargeLkr,
    globalDiscountPercent: quote.payload.globalDiscountPercent,
    notes: quote.payload.notes,
    paymentTerms: quote.payload.paymentTerms,
    validUntil: quote.payload.validUntil,
    ...(summaryNote?.trim() ? { summaryNote: summaryNote.trim().slice(0, 160) } : {}),
  };

  // Cap stored revisions at 25 most recent to keep Firestore document compact
  const nextRevisions = [snapshot, ...existingRevisions].slice(0, 25);
  const nextRevNumber = currentRevNumber + 1;

  const auditEntry = {
    id: createSafeId('aud'),
    timestamp: nowIso,
    actor: quote.payload.preparedByName || 'Workspace User',
    action: `Saved Revision v${nextRevNumber}`,
    detail: `Archived v${currentRevNumber} (${formatMoney(snapshot.grandTotal, snapshot.currency)}, ${snapshot.lineItems.length} items).`,
  };

  const nextQuote: Quotation = {
    ...quote,
    revisionNumber: nextRevNumber,
    revisions: nextRevisions,
    updatedAt: nowIso,
    payload: {
      ...quote.payload,
      auditLog: [auditEntry, ...(quote.payload.auditLog || []).slice(0, 29)],
    },
  };

  return { nextQuote, snapshot };
}

function itemMatchKey(item: QuotationLineItem): string {
  const sku = (item.sku || '').trim().toLowerCase();
  if (sku) return `sku:${sku}`;
  const name = (item.name || '').trim().toLowerCase();
  if (name) return `name:${name}`;
  return `id:${item.id}`;
}

/**
 * Computes side-by-side total and line-item differences between the current quotation and a saved revision.
 */
export function diffQuotationRevision(
  current: Quotation,
  revision: QuotationRevision
): RevisionDiffResult {
  const revMap = new Map<string, QuotationLineItem>();
  for (const item of revision.lineItems || []) {
    revMap.set(itemMatchKey(item), item);
  }

  const curMap = new Map<string, QuotationLineItem>();
  for (const item of current.payload.lineItems || []) {
    curMap.set(itemMatchKey(item), item);
  }

  const addedItems: QuotationLineItem[] = [];
  const removedItems: QuotationLineItem[] = [];
  const changedItems: RevisionItemChange[] = [];
  let unchangedCount = 0;

  for (const [key, curItem] of curMap.entries()) {
    const oldItem = revMap.get(key);
    if (!oldItem) {
      addedItems.push(curItem);
    } else {
      const changed =
        oldItem.quantity !== curItem.quantity ||
        oldItem.unitPriceLkr !== curItem.unitPriceLkr ||
        oldItem.discountPercent !== curItem.discountPercent;
      if (changed) {
        changedItems.push({
          key,
          name: curItem.name,
          sku: curItem.sku,
          oldQty: oldItem.quantity,
          newQty: curItem.quantity,
          oldUnitPriceLkr: oldItem.unitPriceLkr,
          newUnitPriceLkr: curItem.unitPriceLkr,
          oldDiscountPercent: oldItem.discountPercent,
          newDiscountPercent: curItem.discountPercent,
        });
      } else {
        unchangedCount += 1;
      }
    }
  }

  for (const [key, oldItem] of revMap.entries()) {
    if (!curMap.has(key)) {
      removedItems.push(oldItem);
    }
  }

  return {
    totalDelta: Number((current.grandTotal - revision.grandTotal).toFixed(2)),
    totalDeltaLkr: Number((current.grandTotalLkr - revision.grandTotalLkr).toFixed(2)),
    addedItems,
    removedItems,
    changedItems,
    unchangedCount,
  };
}

/**
 * Restores a quotation's line items and commercial terms from a previous revision snapshot
 * while preserving the revision history intact.
 */
export function restoreQuotationFromRevision(
  current: Quotation,
  revision: QuotationRevision,
  nowIso: string = new Date().toISOString()
): Quotation {
  const restoredItems = (revision.lineItems || []).map((item) => ({ ...item }));
  const auditEntry = {
    id: createSafeId('aud'),
    timestamp: nowIso,
    actor: current.payload.preparedByName || 'Workspace User',
    action: `Restored Revision v${revision.revisionNumber}`,
    detail: `Restored ${restoredItems.length} item(s) and pricing from v${revision.revisionNumber}.`,
  };

  const nextPayload = {
    ...current.payload,
    lineItems: restoredItems,
    taxRatePercent: revision.taxRatePercent,
    vatEnabled: revision.vatEnabled,
    freightChargeLkr: revision.freightChargeLkr,
    globalDiscountPercent: revision.globalDiscountPercent,
    notes: revision.notes ?? current.payload.notes,
    paymentTerms: revision.paymentTerms ?? current.payload.paymentTerms,
    validUntil: revision.validUntil ?? current.payload.validUntil,
    auditLog: [auditEntry, ...(current.payload.auditLog || []).slice(0, 29)],
  };

  const totals = calculateQuotationTotals(nextPayload, current.exchangeRate || 1);

  return {
    ...current,
    grandTotal: totals.grandTotalDisplay,
    grandTotalLkr: totals.grandTotalLkr,
    updatedAt: nowIso,
    payload: nextPayload,
  };
}

/**
 * Evaluates whether an unapproved quotation is expiring within 3 days or has already expired.
 */
export function getQuoteExpiryStatus(
  quote: Quotation,
  nowMs: number = Date.now()
): QuoteExpiryStatus {
  const mode = quote.payload?.documentMode || 'quotation';
  if (mode !== 'quotation' || isDeliveryNoteDocument(quote)) {
    return { state: 'none', daysDiff: 0, label: '' };
  }
  if (
    quote.status === 'Approved' ||
    quote.status === 'Declined' ||
    quote.status === 'Rejected' ||
    quote.clientApproval?.approved
  ) {
    return { state: 'none', daysDiff: 0, label: '' };
  }

  const rawDate = (quote.payload?.validUntil || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    return { state: 'none', daysDiff: 0, label: '' };
  }

  const today = new Date(nowMs);
  const startOfTodayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const [y, m, d] = rawDate.split('-').map(Number);
  const validUntilUtc = Date.UTC(y, m - 1, d);
  const daysRemaining = Math.round((validUntilUtc - startOfTodayUtc) / (24 * 60 * 60 * 1000));

  if (daysRemaining < 0) {
    return {
      state: 'expired',
      daysDiff: Math.abs(daysRemaining),
      label: 'Expired',
    };
  }
  if (daysRemaining <= 3) {
    return {
      state: 'expiring_soon',
      daysDiff: daysRemaining,
      label: daysRemaining === 0 ? 'Expiring today' : `Expiring in ${daysRemaining}d`,
    };
  }
  return { state: 'none', daysDiff: daysRemaining, label: '' };
}

/**
 * Builds a polite pre-written WhatsApp & Email follow-up draft for an expiring or expired quote.
 */
export function buildFollowUpDraft(
  quote: Quotation,
  publicQuoteUrl?: string,
  nowMs: number = Date.now()
): FollowUpDraft {
  const expiry = getQuoteExpiryStatus(quote, nowMs);
  const company = quote.payload.companyName?.trim() || 'Wings Enterprises';
  const customer = quote.payload.customerName?.trim() || 'there';
  const formattedTotal = formatMoney(quote.grandTotal, quote.currency);
  const timingLine =
    expiry.state === 'expired'
      ? `Our quotation #${quote.quoteNumber} (valid until ${quote.payload.validUntil}) recently expired, and we would be happy to refresh or extend the pricing for you.`
      : expiry.state === 'expiring_soon'
        ? `This is a friendly reminder that quotation #${quote.quoteNumber} is ${expiry.daysDiff === 0 ? 'expiring today' : `expiring in ${expiry.daysDiff} day${expiry.daysDiff === 1 ? '' : 's'}`} (${quote.payload.validUntil}).`
        : `I wanted to follow up on quotation #${quote.quoteNumber} (${formattedTotal}) shared with your team.`;

  const subject = `Follow-Up: ${company} Quotation #${quote.quoteNumber}`;
  const messageLines = [
    `Hello ${customer},`,
    '',
    timingLine,
    `• Quotation #: ${quote.quoteNumber}`,
    `• Total Value: ${formattedTotal}`,
    ...(publicQuoteUrl ? ['', `Review & sign online: ${publicQuoteUrl}`] : []),
    '',
    'Please let us know if you have any questions or would like to confirm the order.',
    '',
    `Best regards,`,
    company,
  ];
  const message = messageLines.join('\n');
  const phone = sanitizeWhatsAppPhone(quote.payload.customerPhone);
  const whatsappUrl = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;
  const email = (quote.payload.customerEmail || '').trim();
  const mailtoUrl = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;

  return { subject, message, whatsappUrl, mailtoUrl };
}

/**
 * Merges a confirmed public client approval record back into the owner's quotation,
 * syncing the client-selected package tier, optional add-on toggles, and locked totals.
 */
export function applyClientApprovalToQuotation(
  quote: Quotation,
  approvedRecord: ClientApprovalRecord,
  nowIso: string = new Date().toISOString()
): Quotation {
  const hasSelectedOptionalIds = Array.isArray(approvedRecord.selectedOptionalItemIds);
  const selectedOptionalSet = hasSelectedOptionalIds
    ? new Set(approvedRecord.selectedOptionalItemIds!.map(String))
    : null;

  const nextLineItems = selectedOptionalSet
    ? quote.payload.lineItems.map((li) =>
        li.optional === true
          ? { ...li, selected: selectedOptionalSet.has(li.id) }
          : li
      )
    : quote.payload.lineItems;

  const nextPayload = {
    ...quote.payload,
    ...(approvedRecord.selectedPackageTier
      ? { selectedPackageTier: approvedRecord.selectedPackageTier }
      : {}),
    lineItems: nextLineItems,
  };

  const hasInteractiveChanges =
    Boolean(approvedRecord.selectedPackageTier) || hasSelectedOptionalIds;
  const recalculated = calculateQuotationTotals(nextPayload, quote.exchangeRate);

  const hasValidLockedGrandTotal =
    typeof approvedRecord.lockedGrandTotal === 'number' &&
    Number.isFinite(approvedRecord.lockedGrandTotal) &&
    approvedRecord.lockedGrandTotal >= 0;

  const hasValidLockedGrandTotalLkr =
    typeof approvedRecord.lockedGrandTotalLkr === 'number' &&
    Number.isFinite(approvedRecord.lockedGrandTotalLkr) &&
    approvedRecord.lockedGrandTotalLkr >= 0;

  const nextGrandTotal = hasValidLockedGrandTotal
    ? Number(approvedRecord.lockedGrandTotal!.toFixed(2))
    : hasInteractiveChanges
      ? Number(recalculated.grandTotalDisplay.toFixed(2))
      : quote.grandTotal;

  const nextGrandTotalLkr = hasValidLockedGrandTotalLkr
    ? Number(approvedRecord.lockedGrandTotalLkr!.toFixed(2))
    : hasValidLockedGrandTotal && quote.currency === 'LKR'
      ? nextGrandTotal
      : hasValidLockedGrandTotal && Number.isFinite(quote.exchangeRate) && quote.exchangeRate > 0
        ? Number((nextGrandTotal / quote.exchangeRate).toFixed(2))
        : hasInteractiveChanges
          ? Number(recalculated.grandTotalLkr.toFixed(2))
          : quote.grandTotalLkr;

  return {
    ...quote,
    status: 'Approved',
    clientApproval: approvedRecord,
    grandTotal: nextGrandTotal,
    grandTotalLkr: nextGrandTotalLkr,
    payload: nextPayload,
    updatedAt: nowIso,
  };
}

const VALID_CLIENT_APPROVAL_TIERS = new Set<PackageTierName>([
  'Standard',
  'Pro',
  'Enterprise',
]);

/**
 * Sanitizes a ClientApprovalRecord for Firestore persistence and hydration,
 * preserving all core signature fields plus optional locked-approval audit metadata
 * permitted by `isValidClientApproval` in firestore.rules.
 */
export function sanitizeClientApprovalRecord(
  raw: unknown
): ClientApprovalRecord | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  if (rec.approved !== true) return undefined;

  const signerName = String(rec.signerName ?? '').trim().slice(0, 120);
  const signerTitle = String(rec.signerTitle ?? '').trim().slice(0, 120);
  const signatureDataUrl = String(rec.signatureDataUrl ?? '').slice(0, 180000);
  const approvedAt = String(rec.approvedAt ?? '').trim().slice(0, 64);

  const rawTier =
    typeof rec.selectedPackageTier === 'string'
      ? rec.selectedPackageTier.trim()
      : '';
  const selectedPackageTier = VALID_CLIENT_APPROVAL_TIERS.has(
    rawTier as PackageTierName
  )
    ? (rawTier as PackageTierName)
    : undefined;

  const selectedOptionalItemIds = Array.isArray(rec.selectedOptionalItemIds)
    ? rec.selectedOptionalItemIds
        .map((id) => String(id ?? '').trim())
        .filter((id) => id.length > 0)
        .slice(0, 60)
    : undefined;

  const rawLockedGrandTotal =
    rec.lockedGrandTotal !== undefined &&
    rec.lockedGrandTotal !== null &&
    rec.lockedGrandTotal !== ''
      ? Number(rec.lockedGrandTotal)
      : NaN;
  const lockedGrandTotal =
    Number.isFinite(rawLockedGrandTotal) && rawLockedGrandTotal >= 0
      ? Number(rawLockedGrandTotal.toFixed(2))
      : undefined;

  const rawLockedGrandTotalLkr =
    rec.lockedGrandTotalLkr !== undefined &&
    rec.lockedGrandTotalLkr !== null &&
    rec.lockedGrandTotalLkr !== ''
      ? Number(rec.lockedGrandTotalLkr)
      : NaN;
  const lockedGrandTotalLkr =
    Number.isFinite(rawLockedGrandTotalLkr) && rawLockedGrandTotalLkr >= 0
      ? Number(rawLockedGrandTotalLkr.toFixed(2))
      : undefined;

  return {
    approved: true,
    signerName,
    signerTitle,
    signatureDataUrl,
    approvedAt,
    ...(selectedPackageTier ? { selectedPackageTier } : {}),
    ...(selectedOptionalItemIds !== undefined ? { selectedOptionalItemIds } : {}),
    ...(lockedGrandTotal !== undefined ? { lockedGrandTotal } : {}),
    ...(lockedGrandTotalLkr !== undefined ? { lockedGrandTotalLkr } : {}),
  };
}


