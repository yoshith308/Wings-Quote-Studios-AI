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

export const FACTORY_PLACEHOLDER_PHONE = '+94 11 248 9200';
export const FACTORY_PLACEHOLDER_WHATSAPP = '+94772489200';
export const FACTORY_PLACEHOLDER_EMAIL = 'sales@wingsenterprises.lk';

export function isFactoryPlaceholderPhone(value?: string | null): boolean {
  const trimmed = (value || '').trim();
  if (!trimmed) return false;
  const digits = trimmed.replace(/[^0-9]/g, '');
  return trimmed === FACTORY_PLACEHOLDER_PHONE || digits === '94112489200';
}

export function isFactoryPlaceholderWhatsApp(value?: string | null): boolean {
  const trimmed = (value || '').trim();
  if (!trimmed) return false;
  const digits = trimmed.replace(/[^0-9]/g, '');
  return trimmed === FACTORY_PLACEHOLDER_WHATSAPP || digits === '94772489200';
}

export function isFactoryPlaceholderEmail(value?: string | null): boolean {
  return (value || '').trim().toLowerCase() === FACTORY_PLACEHOLDER_EMAIL;
}

export interface ResolvedPortalContactDetails {
  displayPhone: string;
  displayEmail: string;
  whatsAppNumber: string;
  cleanWhatsAppDigits: string;
}

/**
 * Resolves accurate contact details for Public QR Verification pages:
 * - Never hardcodes the factory dummy phone/email when the user provided real details.
 * - If `contactPhone` still equals the untouched factory placeholder `+94 11 248 9200`
 *   while `contactWhatsApp` has a custom user-entered number, prefers `contactWhatsApp`.
 * - Falls back cleanly to `contactWhatsApp` and the document's `companyPhone` / `companyEmail`.
 */
export function resolvePublicPortalContactDetails(
  cfg: Partial<QrVerificationConfig> | null | undefined,
  fallbackCompanyPhone?: string | null,
  fallbackCompanyEmail?: string | null
): ResolvedPortalContactDetails {
  const cfgPhone = (cfg?.contactPhone || '').trim();
  const cfgWhatsApp = (cfg?.contactWhatsApp || '').trim();
  const cfgEmail = (cfg?.contactEmail || '').trim();
  const payloadPhone = (fallbackCompanyPhone || '').trim();
  const payloadEmail = (fallbackCompanyEmail || '').trim();

  const hasCustomWhatsApp = Boolean(cfgWhatsApp) && !isFactoryPlaceholderWhatsApp(cfgWhatsApp);
  const hasCustomPayloadPhone = Boolean(payloadPhone) && !isFactoryPlaceholderPhone(payloadPhone);
  const hasCustomPayloadEmail = Boolean(payloadEmail) && !isFactoryPlaceholderEmail(payloadEmail);

  let displayPhone = '';
  if (cfgPhone && !isFactoryPlaceholderPhone(cfgPhone)) {
    displayPhone = cfgPhone;
  } else if (hasCustomWhatsApp) {
    displayPhone = cfgWhatsApp;
  } else if (hasCustomPayloadPhone) {
    displayPhone = payloadPhone;
  } else {
    displayPhone = cfgPhone || cfgWhatsApp || payloadPhone || '';
  }

  let displayEmail = '';
  if (cfgEmail && !isFactoryPlaceholderEmail(cfgEmail)) {
    displayEmail = cfgEmail;
  } else if (hasCustomPayloadEmail) {
    displayEmail = payloadEmail;
  } else {
    displayEmail = cfgEmail || payloadEmail || '';
  }

  let whatsAppNumber = '';
  if (hasCustomWhatsApp) {
    whatsAppNumber = cfgWhatsApp;
  } else if (cfgPhone && !isFactoryPlaceholderPhone(cfgPhone)) {
    whatsAppNumber = cfgPhone;
  } else if (hasCustomPayloadPhone) {
    whatsAppNumber = payloadPhone;
  } else {
    whatsAppNumber = cfgWhatsApp || cfgPhone || payloadPhone || '';
  }

  return {
    displayPhone,
    displayEmail,
    whatsAppNumber,
    cleanWhatsAppDigits: whatsAppNumber.replace(/[^0-9]/g, ''),
  };
}

/**
 * Automatically syncs updated Company Profile phone/email into `qrVerificationConfig`
 * whenever the QR contact fields are empty or still hold factory placeholder values,
 * without overwriting custom QR-specific contact overrides entered by the user.
 */
export function syncCompanyContactsIntoQrConfig(
  currentQrConfig: Partial<QrVerificationConfig> | null | undefined,
  companyPhone?: string | null,
  companyEmail?: string | null
): QrVerificationConfig {
  const normalized = normalizeQrVerificationConfig(currentQrConfig);
  const nextPhone = (companyPhone || '').trim();
  const nextEmail = (companyEmail || '').trim();

  let contactPhone = normalized.contactPhone || '';
  let contactWhatsApp = normalized.contactWhatsApp || '';
  let contactEmail = normalized.contactEmail || '';

  if (nextPhone && (!contactPhone.trim() || isFactoryPlaceholderPhone(contactPhone))) {
    contactPhone = nextPhone;
  }
  if (
    nextPhone &&
    !isFactoryPlaceholderPhone(nextPhone) &&
    (!contactWhatsApp.trim() || isFactoryPlaceholderWhatsApp(contactWhatsApp))
  ) {
    contactWhatsApp = nextPhone;
  }
  if (nextEmail && (!contactEmail.trim() || isFactoryPlaceholderEmail(contactEmail))) {
    contactEmail = nextEmail;
  }

  return {
    ...normalized,
    contactPhone,
    contactWhatsApp,
    contactEmail,
  };
}

/**
 * Resolves the Public QR Portal title, verified badge text, and AI concierge greeting
 * across Quotation, Invoice, and Note documents:
 * - Whenever the user customizes a field in Public QR Portal settings, that exact value is
 *   immediately applied to ALL Quotes, Invoices, and Notes.
 * - When a user intentionally clears a field to `""`, it stays empty so the element stays hidden.
 * - When a field is omitted or still at its default quotation copy, it adapts naturally to Invoice or Note.
 */
export function resolvePortalHeaderBranding(
  rawConfig: Partial<QrVerificationConfig> | null | undefined,
  mode: DocumentMode
): ResolvedPortalHeaderBranding {
  const cfg = normalizeQrVerificationConfig(rawConfig);
  const titleExplicitlyCleared =
    typeof rawConfig?.portalTitle === 'string' && rawConfig.portalTitle.trim() === '';
  const badgeExplicitlyCleared =
    typeof rawConfig?.verifiedBadgeText === 'string' && rawConfig.verifiedBadgeText.trim() === '';
  const greetingExplicitlyCleared =
    typeof rawConfig?.aiGreeting === 'string' && rawConfig.aiGreeting.trim() === '';

  const rawTitle = (rawConfig?.portalTitle ?? cfg.portalTitle ?? '').trim();
  const rawBadge = (rawConfig?.verifiedBadgeText ?? cfg.verifiedBadgeText ?? '').trim();
  const rawGreeting = (rawConfig?.aiGreeting ?? cfg.aiGreeting ?? '').trim();

  const isDefaultTitle =
    !titleExplicitlyCleared &&
    (!rawTitle ||
      rawTitle === DEFAULT_QR_VERIFICATION.portalTitle ||
      rawTitle === 'Wings Enterprises · Verified Quotation Portal');

  const isDefaultBadge =
    !badgeExplicitlyCleared &&
    (!rawBadge ||
      rawBadge === DEFAULT_QR_VERIFICATION.verifiedBadgeText ||
      rawBadge === 'Authentic Digital Quotation');

  const isDefaultGreeting =
    !greetingExplicitlyCleared &&
    (!rawGreeting || rawGreeting === DEFAULT_QR_VERIFICATION.aiGreeting);

  const portalTitle = titleExplicitlyCleared
    ? ''
    : isDefaultTitle
      ? mode === 'invoice'
        ? 'Official Live Invoice Verification'
        : mode === 'note'
          ? 'Official Live Note Verification'
          : DEFAULT_QR_VERIFICATION.portalTitle
      : rawTitle;

  const verifiedBadgeText = badgeExplicitlyCleared
    ? ''
    : isDefaultBadge
      ? mode === 'invoice'
        ? 'Authentic Official Invoice'
        : mode === 'note'
          ? 'Authentic Official Note'
          : DEFAULT_QR_VERIFICATION.verifiedBadgeText
      : rawBadge;

  const aiGreeting = greetingExplicitlyCleared
    ? ''
    : isDefaultGreeting
      ? mode === 'invoice'
        ? 'Welcome to the verified invoice portal. Ask me anything about billed items, payment terms, bank transfer details, due date, or invoice totals.'
        : mode === 'note'
          ? DEFAULT_NOTE_AI_GREETING
          : DEFAULT_QR_VERIFICATION.aiGreeting
      : rawGreeting;

  return {
    portalTitle,
    verifiedBadgeText,
    aiGreeting,
  };
}

export const DEFAULT_NOTE_AI_GREETING =
  'Hello! I can summarize key points, dates, references, and details from this verified Wings Enterprises official note.';

/**
 * Resolves the initial AI Assistant welcome message for Public QR pages.
 * In Official Note mode, ensures empty greetings or default Quotation wording
 * ("pricing, VAT, delivery terms" / "quotation") are replaced with a clean Note-specific greeting.
 */
export function resolvePublicAiInitialGreeting(
  rawConfig: Partial<QrVerificationConfig> | null | undefined,
  mode: DocumentMode
): string {
  if (mode === 'note') {
    const rawCandidate = (rawConfig?.aiGreeting || '').trim();
    const hasQuotationWording =
      !rawCandidate ||
      /pricing,\s*vat,\s*delivery\s*terms/i.test(rawCandidate) ||
      /\bquotation\b/i.test(rawCandidate) ||
      rawCandidate === DEFAULT_QR_VERIFICATION.aiGreeting;
    if (hasQuotationWording) {
      return DEFAULT_NOTE_AI_GREETING;
    }
    return rawCandidate;
  }
  const branding = resolvePortalHeaderBranding(rawConfig, mode);
  return branding.aiGreeting || DEFAULT_QR_VERIFICATION.aiGreeting;
}

export interface BuildClientResponseTextInput {
  mode: 'approve' | 'revision';
  documentMode: DocumentMode;
  quoteNumber: string;
  customerName?: string;
  noteSubject?: string;
  formattedTotal?: string;
  volumeMultiplier?: number;
  clientPoRef?: string;
  clientNote?: string;
  fingerprintHash: string;
  publicUrl: string;
}

/**
 * Builds clean WhatsApp / Email client response copy tailored strictly to Quotation, Invoice, or Official Note.
 * In Official Note mode, omits Simulated Volume, Totals, PO/Remittance lines, and quotation approval wording.
 */
export function buildPublicClientResponseText(input: BuildClientResponseTextInput): string {
  const customer = (input.customerName || '').trim() || 'Client';
  const note = (input.clientNote || '').trim();
  const poRef = (input.clientPoRef || '').trim();

  if (input.documentMode === 'note') {
    const subject = (input.noteSubject || '').trim();
    const header =
      input.mode === 'approve'
        ? `Note Receipt Acknowledged: #${input.quoteNumber}`
        : `Inquiry regarding Note #${input.quoteNumber}`;
    return [
      header,
      subject ? `Subject: ${subject}` : '',
      `Client: ${customer}`,
      note ? `Notes: ${note}` : '',
      `Verification Hash: ${input.fingerprintHash}`,
      `Portal Link: ${input.publicUrl}`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  const isInvoice = input.documentMode === 'invoice';
  const docWord = isInvoice ? 'Invoice' : 'Quotation';
  const header =
    input.mode === 'approve'
      ? isInvoice
        ? `Payment Confirmation for Invoice #${input.quoteNumber}`
        : `${docWord} APPROVED: #${input.quoteNumber}`
      : `Billing / Revision Inquiry for ${docWord} #${input.quoteNumber}`;

  return [
    header,
    `Client: ${customer}`,
    isInvoice
      ? `Invoice Total: ${input.formattedTotal || ''}`
      : `Simulated Volume: ${input.volumeMultiplier ?? 1}× · Total: ${input.formattedTotal || ''}`,
    poRef ? `Client PO / Remittance Ref: ${poRef}` : '',
    note ? `Notes: ${note}` : '',
    `Verification Hash: ${input.fingerprintHash}`,
    `Portal Link: ${input.publicUrl}`,
  ]
    .filter(Boolean)
    .join('\n');
}
