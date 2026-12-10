import type { DocumentMode, PublicQuoteSnapshot, QrVerificationConfig, Quotation } from '../types';
import { DEFAULT_QR_VERIFICATION } from './defaultPresets';
import { normalizeQrVerificationConfig } from './publicQuoteNormalizer';

const SHARE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

export function isValidShareId(value: string | undefined | null): value is string {
  return typeof value === 'string' && SHARE_ID_PATTERN.test(value.trim());
}

/**
 * Collects every valid published `shareId` across Quotations, Invoices, and Notices
 * belonging to the given owner (combining saved workspace records and cached public snapshots).
 */
export function collectPropagatableShareIds(
  quotations: ReadonlyArray<Pick<Quotation, 'publicShareId' | 'ownerId'>>,
  localSnapshotMap: Readonly<Record<string, PublicQuoteSnapshot>> | null | undefined,
  ownerId: string,
  extraShareIds: ReadonlyArray<string | undefined | null> = []
): string[] {
  const seen = new Set<string>();
  const normalizedOwner = String(ownerId || '').trim();

  const tryAdd = (raw: string | undefined | null) => {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (isValidShareId(trimmed)) {
      seen.add(trimmed);
    }
  };

  for (const q of quotations) {
    if (!q) continue;
    const qOwner = String(q.ownerId || '').trim();
    if (!normalizedOwner || !qOwner || qOwner === normalizedOwner) {
      tryAdd(q.publicShareId);
    }
  }

  for (const extra of extraShareIds) {
    tryAdd(extra);
  }

  if (localSnapshotMap && typeof localSnapshotMap === 'object') {
    for (const [key, snap] of Object.entries(localSnapshotMap)) {
      if (!snap || typeof snap !== 'object') continue;
      const snapOwner = String(snap.ownerId || snap.quoteData?.ownerId || '').trim();
      if (!normalizedOwner || !snapOwner || snapOwner === normalizedOwner) {
        tryAdd(snap.shareId || key);
      }
    }
  }

  return Array.from(seen);
}

export interface SnapshotPropagationResult {
  nextMap: Record<string, PublicQuoteSnapshot>;
  updatedShareIds: string[];
}

/**
 * Pure immutable updater that applies new Public QR Portal `verificationConfig`
 * across all matching published Quotes, Invoices, and Notices while strictly
 * preserving every document's `shareId`, `createdAt`, `quoteNumber`, `quoteData`, and `presetData`.
 * Because none of the URL or authenticity-hash inputs change, existing QR codes and URLs stay 100% valid.
 */
export function applyVerificationConfigToSnapshotMap(
  currentMap: Readonly<Record<string, PublicQuoteSnapshot>>,
  targetShareIds: ReadonlyArray<string>,
  nextConfig: Partial<QrVerificationConfig>,
  nowIso: string = new Date().toISOString()
): SnapshotPropagationResult {
  const normalizedConfig = normalizeQrVerificationConfig(nextConfig);
  const targetSet = new Set(targetShareIds.map((id) => id.trim()).filter(isValidShareId));
  const nextMap: Record<string, PublicQuoteSnapshot> = { ...currentMap };
  const updatedShareIds: string[] = [];

  for (const [key, existing] of Object.entries(currentMap)) {
    if (!existing || typeof existing !== 'object') continue;
    const canonicalId = String(existing.shareId || key).trim();
    if (!targetSet.has(canonicalId) && !targetSet.has(key)) continue;

    nextMap[key] = {
      ...existing,
      shareId: existing.shareId || key,
      createdAt: existing.createdAt,
      quoteNumber: existing.quoteNumber,
      quoteData: existing.quoteData,
      presetData: existing.presetData,
      verificationConfig: { ...normalizedConfig },
      updatedAt: nowIso,
    };
    updatedShareIds.push(canonicalId);
  }

  return { nextMap, updatedShareIds };
}

export interface ResolvedPortalHeaderBranding {
  portalTitle: string;
  verifiedBadgeText: string;
  aiGreeting: string;
}

/**
 * Resolves the Public QR Portal title, verified badge text, and AI concierge greeting
 * across Quotation, Invoice, and Notice documents:
 * - Whenever the user customizes a field in Public QR Portal settings, that exact value is
 *   immediately applied to ALL Quotes, Invoices, and Notices.
 * - When a field is still at its default quotation copy, it adapts naturally to Invoice or Notice.
 */
export function resolvePortalHeaderBranding(
  rawConfig: Partial<QrVerificationConfig> | null | undefined,
  mode: DocumentMode
): ResolvedPortalHeaderBranding {
  const cfg = normalizeQrVerificationConfig(rawConfig);
  const rawTitle = (rawConfig?.portalTitle ?? cfg.portalTitle ?? '').trim();
  const rawBadge = (rawConfig?.verifiedBadgeText ?? cfg.verifiedBadgeText ?? '').trim();
  const rawGreeting = (rawConfig?.aiGreeting ?? cfg.aiGreeting ?? '').trim();

  const isDefaultTitle =
    !rawTitle ||
    rawTitle === DEFAULT_QR_VERIFICATION.portalTitle ||
    rawTitle === 'Wings Enterprises · Verified Quotation Portal';

  const isDefaultBadge =
    !rawBadge ||
    rawBadge === DEFAULT_QR_VERIFICATION.verifiedBadgeText ||
    rawBadge === 'Authentic Digital Quotation';

  const isDefaultGreeting =
    !rawGreeting || rawGreeting === DEFAULT_QR_VERIFICATION.aiGreeting;

  const portalTitle = isDefaultTitle
    ? mode === 'invoice'
      ? 'Official Live Invoice Verification'
      : mode === 'note'
        ? 'Official Live Notice Verification'
        : DEFAULT_QR_VERIFICATION.portalTitle
    : rawTitle;

  const verifiedBadgeText = isDefaultBadge
    ? mode === 'invoice'
      ? 'Authentic Official Invoice'
      : mode === 'note'
        ? 'Authentic Official Notice'
        : DEFAULT_QR_VERIFICATION.verifiedBadgeText
    : rawBadge;

  const aiGreeting = isDefaultGreeting
    ? mode === 'invoice'
      ? 'Welcome to the verified invoice portal. Ask me anything about billed items, payment terms, bank transfer details, due date, or invoice totals.'
      : mode === 'note'
        ? 'Welcome to the verified notice portal. Ask me anything about this official announcement, referenced products, or contact details.'
        : DEFAULT_QR_VERIFICATION.aiGreeting
    : rawGreeting;

  return {
    portalTitle,
    verifiedBadgeText,
    aiGreeting,
  };
}
