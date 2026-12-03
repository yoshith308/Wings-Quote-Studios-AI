import type {
  DocumentMode,
  PublicQuoteSnapshot,
  TemplatePreset,
  Quotation,
} from '../types';

const SAFE_SHARE_ID_REGEX = /^[a-zA-Z0-9_-]{3,128}$/;

export type PublicRouteKind = 'quote' | 'invoice' | 'notice';

export interface PersistentShareIdInput {
  existingSavedShareId?: string | null;
  currentShareId?: string | null;
  isExistingSavedQuotation: boolean;
  generateId: () => string;
}

/**
 * Strictly preserves the public share ID (URL & QR code) for an existing saved quotation/invoice/notice across edits.
 * Never regenerates an active shareId when editing/re-saving or refreshing a live QR link.
 */
export function resolveStrictPersistentShareId(input: PersistentShareIdInput): string {
  const saved = (input.existingSavedShareId || '').trim();
  const current = (input.currentShareId || '').trim();

  if (input.isExistingSavedQuotation && SAFE_SHARE_ID_REGEX.test(saved)) {
    return saved;
  }

  if (SAFE_SHARE_ID_REGEX.test(current)) {
    return current;
  }

  if (SAFE_SHARE_ID_REGEX.test(saved)) {
    return saved;
  }

  return input.generateId();
}

export interface AppRouteLockResult {
  isPublicQuotePortal: boolean;
  routeKind: PublicRouteKind | null;
  lockedShareId: string | null;
}

/**
 * Hermetically locks `?invoice=<shareId>`, `?notice=<shareId>`, and `?quote=<shareId>` requests
 * to PublicQuoteView so background auth transitions or workspace listeners can never redirect a
 * verified QR link, while strictly isolating Quotation, Invoice, and Notice routes.
 */
export function resolveAppRouteLock(search: string): AppRouteLockResult {
  const params = new URLSearchParams(search || '');

  const invoiceId = (params.get('invoice') || '').trim();
  if (invoiceId && SAFE_SHARE_ID_REGEX.test(invoiceId)) {
    return {
      isPublicQuotePortal: true,
      routeKind: 'invoice',
      lockedShareId: invoiceId,
    };
  }

  const noticeId = (params.get('notice') || '').trim();
  if (noticeId && SAFE_SHARE_ID_REGEX.test(noticeId)) {
    return {
      isPublicQuotePortal: true,
      routeKind: 'notice',
      lockedShareId: noticeId,
    };
  }

  const quoteId = (params.get('quote') || '').trim();
  if (quoteId && SAFE_SHARE_ID_REGEX.test(quoteId)) {
    return {
      isPublicQuotePortal: true,
      routeKind: 'quote',
      lockedShareId: quoteId,
    };
  }

  return {
    isPublicQuotePortal: false,
    routeKind: null,
    lockedShareId: null,
  };
}

/**
 * Resolves the canonical DocumentMode ('quotation' | 'invoice' | 'note') across payload, overrides, and preset.
 */
export function resolveDocumentMode(
  documentMode?: DocumentMode | null,
  preset?: Partial<TemplatePreset> | null,
  quote?: Partial<Quotation> | null
): DocumentMode {
  if (documentMode === 'invoice' || documentMode === 'note' || documentMode === 'quotation') {
    return documentMode;
  }
  const payloadMode = quote?.payload?.documentMode;
  if (payloadMode === 'invoice' || payloadMode === 'note' || payloadMode === 'quotation') {
    return payloadMode;
  }
  const overrideMode = quote?.payload?.presetOverrides?.documentMode;
  if (overrideMode === 'invoice' || overrideMode === 'note' || overrideMode === 'quotation') {
    return overrideMode;
  }
  const presetMode = preset?.config?.documentMode;
  if (presetMode === 'invoice' || presetMode === 'note' || presetMode === 'quotation') {
    return presetMode;
  }
  return 'quotation';
}

/**
 * Determines whether a document or snapshot is in Notice ('note') mode.
 */
export function isNoticeDocument(
  documentMode?: DocumentMode | null,
  preset?: Partial<TemplatePreset> | null,
  quote?: Partial<Quotation> | null
): boolean {
  return resolveDocumentMode(documentMode, preset, quote) === 'note';
}

/**
 * Determines whether a document or snapshot is in Invoice ('invoice') mode.
 */
export function isInvoiceDocument(
  documentMode?: DocumentMode | null,
  preset?: Partial<TemplatePreset> | null,
  quote?: Partial<Quotation> | null
): boolean {
  return resolveDocumentMode(documentMode, preset, quote) === 'invoice';
}

/**
 * Builds the strictly isolated public verification URL for Quotation (`?quote=`),
 * Invoice (`?invoice=`), or standalone Notice (`?notice=`).
 */
export function buildPublicShareUrl(
  origin: string,
  shareId: string,
  documentMode: DocumentMode = 'quotation'
): string {
  const cleanOrigin = (origin || '').replace(/\/+$/, '');
  const paramName =
    documentMode === 'invoice' ? 'invoice' : documentMode === 'note' ? 'notice' : 'quote';
  return `${cleanOrigin}/?${paramName}=${encodeURIComponent(shareId)}`;
}

/**
 * Dynamically resolves the QR scan caption across Quotation, Invoice, and Notice modes.
 */
export function resolveDynamicQrLabel(
  configuredLabel: string | undefined,
  documentMode: DocumentMode = 'quotation'
): string {
  const trimmed = (configuredLabel || '').trim();
  const isDefaultCaption =
    !trimmed || /^scan for live (quote|invoice|notice)$/i.test(trimmed);

  if (documentMode === 'invoice') {
    return isDefaultCaption ? 'Scan for Live Invoice' : trimmed;
  }
  if (documentMode === 'note') {
    return isDefaultCaption ? 'Scan for Live Notice' : trimmed;
  }
  return isDefaultCaption ? 'Scan for Live Quote' : trimmed;
}

export interface PublicUnavailableState {
  unavailable: boolean;
  title: 'Quotation Unavailable' | 'Invoice Unavailable' | 'Notice Unavailable';
  message: string;
}

/**
 * Evaluates strict deletion & route-isolation state for public verification links:
 * - Deleted/missing `?quote=` -> `Quotation Unavailable`
 * - Deleted/missing `?invoice=` -> `Invoice Unavailable`
 * - Deleted/missing `?notice=` -> `Notice Unavailable`
 * - Cross-type mismatch across Quotation / Invoice / Notice -> Unavailable!
 */
export function resolvePublicUnavailableState(
  routeKind: PublicRouteKind,
  snapshot: PublicQuoteSnapshot | null | undefined
): PublicUnavailableState {
  const expectedTitle: PublicUnavailableState['title'] =
    routeKind === 'invoice'
      ? 'Invoice Unavailable'
      : routeKind === 'notice'
        ? 'Notice Unavailable'
        : 'Quotation Unavailable';

  if (!snapshot || !snapshot.quoteData) {
    return {
      unavailable: true,
      title: expectedTitle,
      message:
        routeKind === 'invoice'
          ? 'This official invoice has been removed or its live link is no longer active.'
          : routeKind === 'notice'
            ? 'This official notice has been removed or its live link is no longer active.'
            : 'This quotation has been removed or its live link is no longer active.',
    };
  }

  const snapshotMode = resolveDocumentMode(
    snapshot.quoteData.payload?.documentMode,
    snapshot.presetData,
    snapshot.quoteData
  );

  if (routeKind === 'invoice' && snapshotMode !== 'invoice') {
    return {
      unavailable: true,
      title: 'Invoice Unavailable',
      message: 'No active invoice exists at this verification link.',
    };
  }

  if (routeKind === 'notice' && snapshotMode !== 'note') {
    return {
      unavailable: true,
      title: 'Notice Unavailable',
      message: 'No active notice exists at this verification link.',
    };
  }

  if (routeKind === 'quote' && snapshotMode !== 'quotation') {
    return {
      unavailable: true,
      title: 'Quotation Unavailable',
      message: 'No active quotation exists at this verification link.',
    };
  }

  return {
    unavailable: false,
    title: expectedTitle,
    message: '',
  };
}
