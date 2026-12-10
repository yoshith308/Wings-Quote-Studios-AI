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
 * Hermetically locks `?invoice=<shareId>`, `?notice=<shareId>`, `?quote=<shareId>` (and clean path
 * variants `/invoice/<shareId>`, `/notice/<shareId>`, `/quote/<shareId>`) requests to
 * PublicQuoteView so background auth transitions or workspace listeners can never redirect a
 * verified QR link, while strictly isolating Quotation, Invoice, and Notice routes.
 */
export function resolveAppRouteLock(search: string, pathname?: string): AppRouteLockResult {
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

  const cleanPath = (pathname || '').trim();
  if (cleanPath) {
    const pathMatch = cleanPath.match(/^\/(quote|invoice|notice)\/([a-zA-Z0-9_-]{3,128})\/?$/i);
    if (pathMatch) {
      const kind = pathMatch[1].toLowerCase() as PublicRouteKind;
      const id = pathMatch[2];
      return {
        isPublicQuotePortal: true,
        routeKind: kind,
        lockedShareId: id,
      };
    }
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

export const PUBLIC_SHARE_ORIGIN_STORAGE_KEY = 'wings_public_share_origin_v1';

export interface PublicOriginProbeStatus {
  currentOrigin: string;
  sharedCandidate: string | null;
  sharedReachable: boolean;
  sharedHttpStatus: number | null;
  recommendedOrigin: string;
  reason: 'direct_origin' | 'shared_live' | 'shared_not_published_404';
}

let verifiedSharedOriginForCurrentHost: {
  sourceOrigin: string;
  verifiedOrigin: string;
} | null = null;

let lastPublicOriginProbeStatus: PublicOriginProbeStatus | null = null;
const publicOriginListeners = new Set<() => void>();

function notifyPublicOriginListeners(): void {
  for (const listener of publicOriginListeners) {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribePublicShareOriginChanges(listener: () => void): () => void {
  publicOriginListeners.add(listener);
  return () => {
    publicOriginListeners.delete(listener);
  };
}

export function getLastPublicOriginProbeStatus(): PublicOriginProbeStatus | null {
  return lastPublicOriginProbeStatus;
}

/**
 * Records a server-verified reachable public shared origin (e.g., an actively deployed
 * `ais-pre-*.run.app` endpoint that returned 2xx/3xx rather than 404). Pass `null` to clear.
 */
export function setVerifiedPublicShareOrigin(
  sourceOrigin: string | null,
  verifiedOrigin: string | null
): void {
  const normSource = normalizeOriginString(sourceOrigin);
  const normVerified = normalizeOriginString(verifiedOrigin);
  if (normSource && normVerified) {
    verifiedSharedOriginForCurrentHost = {
      sourceOrigin: normSource,
      verifiedOrigin: normVerified,
    };
  } else {
    verifiedSharedOriginForCurrentHost = null;
  }
  notifyPublicOriginListeners();
}

/**
 * Loads an optional custom public share origin (e.g. a Vercel or custom domain) from localStorage.
 */
export function loadCustomPublicShareOrigin(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (localStorage.getItem(PUBLIC_SHARE_ORIGIN_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveCustomPublicShareOrigin(origin: string): string {
  const cleaned = normalizeOriginString(origin);
  if (typeof window !== 'undefined') {
    try {
      if (cleaned) {
        localStorage.setItem(PUBLIC_SHARE_ORIGIN_STORAGE_KEY, cleaned);
      } else {
        localStorage.removeItem(PUBLIC_SHARE_ORIGIN_STORAGE_KEY);
      }
    } catch {
      // ignore storage quota
    }
  }
  notifyPublicOriginListeners();
  return cleaned;
}

function normalizeOriginString(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '';
  }
}

/**
 * Checks via the backend `/api/public-origin-status` endpoint whether an AI Studio shared URL
 * (`ais-pre-*.run.app`) is actually deployed & reachable before upgrading QR links to it.
 * If the shared URL returns 404 (not published yet), keeps the live active origin so scanned
 * QR codes NEVER hit "The requested URL was not found on this server".
 */
export async function probePublicShareOriginStatus(
  originOverride?: string
): Promise<PublicOriginProbeStatus | null> {
  if (typeof window === 'undefined' && !originOverride) return null;
  const origin = normalizeOriginString(originOverride || window.location.origin);
  if (!origin) return null;

  try {
    const res = await fetch(
      `/api/public-origin-status?origin=${encodeURIComponent(origin)}`,
      { method: 'GET', cache: 'no-store' }
    );
    if (!res.ok) return null;
    const status = (await res.json()) as PublicOriginProbeStatus;
    lastPublicOriginProbeStatus = status;
    if (status.sharedReachable && status.sharedCandidate) {
      setVerifiedPublicShareOrigin(origin, status.sharedCandidate);
    } else {
      setVerifiedPublicShareOrigin(null, null);
    }
    return status;
  } catch {
    return null;
  }
}

/**
 * Resolves a live, reachable origin for QR codes and shared document links:
 * 1. Uses an explicitly configured custom public domain if provided (e.g. Vercel or company domain).
 * 2. Uses a runtime-verified shared origin (`ais-pre-*.run.app`) ONLY when our server probe has
 *    confirmed that endpoint is deployed and reachable (2xx/3xx — NEVER an unpublished 404 URL).
 * 3. Falls back safely to the current live origin (`window.location.origin`), preserving Vercel,
 *    custom domains, Cloud Run active URLs, and localhost cleanly.
 */
export function resolvePublicShareOrigin(
  currentOrigin?: string,
  customOrigin?: string | null
): string {
  const explicit = normalizeOriginString(customOrigin ?? loadCustomPublicShareOrigin());
  if (explicit) return explicit;

  const fallbackRaw =
    currentOrigin || (typeof window !== 'undefined' ? window.location.origin : '');
  const normalized = normalizeOriginString(fallbackRaw);
  if (!normalized) return (fallbackRaw || '').replace(/\/+$/, '');

  if (
    verifiedSharedOriginForCurrentHost &&
    verifiedSharedOriginForCurrentHost.sourceOrigin === normalized
  ) {
    return verifiedSharedOriginForCurrentHost.verifiedOrigin;
  }

  return normalized;
}

/**
 * Builds the strictly isolated public verification URL for Quotation (`?quote=`),
 * Invoice (`?invoice=`), or standalone Notice (`?notice=`).
 */
export function buildPublicShareUrl(
  origin: string,
  shareId: string,
  documentMode: DocumentMode = 'quotation',
  customPublicOrigin?: string | null
): string {
  const cleanOrigin = resolvePublicShareOrigin(origin, customPublicOrigin).replace(/\/+$/, '');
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
