import {
  BankDetailsConfig,
  CurrencyCode,
  ElementTransform,
  PresetLayoutConfig,
  PublicActivityEvent,
  PublicActivityEventType,
  PublicQuoteSnapshot,
  PublicViewTelemetry,
  QrVerificationConfig,
  Quotation,
  QuotationPayload,
  TemplatePreset,
} from '../types';
import {
  DEFAULT_LOGO_TRANSFORM,
  DEFAULT_QR_VERIFICATION,
  OFFICIAL_WINGS_BOTTOM_BORDER_PATH,
} from './defaultPresets';
import {
  DEFAULT_A4_SECTION_ORDER,
  DEFAULT_QR_SECTION_ORDER,
  normalizeSectionOrder,
} from './layoutEngine';
import { sanitizeSvgMarkup } from './svgSanitizer';

const DEFAULT_TRANSFORM = DEFAULT_LOGO_TRANSFORM;
const OFFICIAL_WINGS_BOTTOM_BORDER_URL = OFFICIAL_WINGS_BOTTOM_BORDER_PATH;

export const DEFAULT_BANK_DETAILS: BankDetailsConfig = {
  bankName: 'Commercial Bank of Ceylon PLC',
  accountName: 'Wings Enterprises (Pvt) Ltd',
  accountNumber: '',
  branchName: 'Colombo Corporate Branch',
  swiftCode: 'CCEYLKLX',
};

const VALID_CURRENCIES: CurrencyCode[] = [
  'LKR',
  'USD',
  'EUR',
  'GBP',
  'AED',
  'INR',
  'SGD',
  'AUD',
  'JPY',
];

function normalizeTransform(
  t?: Partial<ElementTransform> | null,
  fallback: ElementTransform = DEFAULT_TRANSFORM
): ElementTransform {
  return {
    x: Number.isFinite(Number(t?.x)) ? Number(t?.x) : fallback.x,
    y: Number.isFinite(Number(t?.y)) ? Number(t?.y) : fallback.y,
    scale:
      Number.isFinite(Number(t?.scale)) && Number(t?.scale) > 0
        ? Number(t?.scale)
        : fallback.scale,
    rotation: Number.isFinite(Number(t?.rotation)) ? Number(t?.rotation) : fallback.rotation,
    opacity:
      Number.isFinite(Number(t?.opacity)) && Number(t?.opacity) >= 0
        ? Math.min(1, Number(t?.opacity))
        : fallback.opacity,
  };
}

export function normalizePresetConfig(
  raw?: Partial<PresetLayoutConfig> | null
): PresetLayoutConfig {
  const c = raw || {};
  return {
    showLogo: c.showLogo ?? true,
    logoUrl: c.logoUrl || '',
    logoTransform: normalizeTransform(c.logoTransform, DEFAULT_TRANSFORM),
    showCompanyTaxDetails: c.showCompanyTaxDetails ?? true,
    showVatNumber: c.showVatNumber ?? true,
    showDiscountColumn: c.showDiscountColumn ?? true,
    showProductThumbnails: c.showProductThumbnails ?? true,
    showPaymentTerms: c.showPaymentTerms ?? true,
    showSignatureBlock: c.showSignatureBlock ?? true,
    showFooterDisclaimer: c.showFooterDisclaimer ?? true,
    showQrCodeFooter: c.showQrCodeFooter ?? true,
    customQrUrl: c.customQrUrl || '',
    qrLabel: c.qrLabel || 'Scan for Live Quote',
    showWatermark: c.showWatermark ?? false,
    watermarkImageUrl: c.watermarkImageUrl || '',
    watermarkText: c.watermarkText || 'WINGS ENTERPRISES',
    watermarkTransform: normalizeTransform(c.watermarkTransform, {
      ...DEFAULT_TRANSFORM,
      rotation: -24,
      opacity: 0.08,
    }),
    showBottomBorder: c.showBottomBorder ?? true,
    bottomBorderImageUrl: c.bottomBorderImageUrl ?? OFFICIAL_WINGS_BOTTOM_BORDER_URL,
    bottomBorderSvg: sanitizeSvgMarkup(c.bottomBorderSvg || ''),
    bottomBorderHeightPx:
      Number.isFinite(Number(c.bottomBorderHeightPx)) && Number(c.bottomBorderHeightPx) > 0
        ? Number(c.bottomBorderHeightPx)
        : 58,
    bottomBorderTransform: normalizeTransform(c.bottomBorderTransform, DEFAULT_TRANSFORM),
    emptyLetterheadMode: c.emptyLetterheadMode ?? false,
    letterheadImageUrl: c.letterheadImageUrl || '',
    letterheadTopPaddingMm:
      Number.isFinite(Number(c.letterheadTopPaddingMm)) ? Number(c.letterheadTopPaddingMm) : 44,
    letterheadBottomPaddingMm:
      Number.isFinite(Number(c.letterheadBottomPaddingMm))
        ? Number(c.letterheadBottomPaddingMm)
        : 28,
    headerBannerStyle: c.headerBannerStyle || 'split',
    paymentTerms:
      c.paymentTerms || '50% advance upon order confirmation, balance prior to dispatch.',
    footerDisclaimer:
      c.footerDisclaimer ||
      'This quotation is electronically generated and valid for 14 days from the date of issue.',
    documentTitle: c.documentTitle || 'QUOTATION',
    fontFamily: c.fontFamily || 'sans',
    tableStyle: c.tableStyle || 'modern',
    accentColorOverride: c.accentColorOverride || undefined,
    secondaryColorOverride: c.secondaryColorOverride || undefined,
    showOfficialSeal: c.showOfficialSeal ?? false,
    sealImageUrl: c.sealImageUrl || '',
    sealTransform: normalizeTransform(c.sealTransform, DEFAULT_TRANSFORM),
    showBankDetails: c.showBankDetails ?? false,
    showStatusRibbon: c.showStatusRibbon ?? false,
    statusRibbonText: c.statusRibbonText || 'OFFICIAL QUOTE',
    paperFrameStyle: c.paperFrameStyle || 'none',
    layoutDensity: c.layoutDensity || 'balanced',
    cornerStyle: c.cornerStyle || 'rounded',
    showItemNumbers: c.showItemNumbers ?? true,
    showSkuColumn: c.showSkuColumn ?? true,
    showTotalInWords: c.showTotalInWords ?? false,
    showPreparedBy: c.showPreparedBy ?? false,
    sectionOrder: normalizeSectionOrder(c.sectionOrder, DEFAULT_A4_SECTION_ORDER),
    sectionLabels: c.sectionLabels ? { ...c.sectionLabels } : undefined,
    documentMode:
      c.documentMode === 'invoice'
        ? 'invoice'
        : c.documentMode === 'note'
          ? 'note'
          : 'quotation',
    textAlignment:
      c.textAlignment === 'center' || c.textAlignment === 'right'
        ? c.textAlignment
        : 'left',
    showCertificateBadge: c.showCertificateBadge,
    certificateBadgeText:
      typeof c.certificateBadgeText === 'string' ? c.certificateBadgeText : undefined,
    autoArrangeLayout: c.autoArrangeLayout ?? true,
    typographyScale:
      Number.isFinite(Number(c.typographyScale)) && Number(c.typographyScale) > 0.6
        ? Math.min(1.25, Math.max(0.8, Number(c.typographyScale)))
        : 1,
    paperPaddingPx:
      Number.isFinite(Number(c.paperPaddingPx)) && Number(c.paperPaddingPx) >= 16
        ? Math.min(52, Math.max(16, Number(c.paperPaddingPx)))
        : undefined,
    paperBgColor: c.paperBgColor || '#ffffff',
    tableHeaderBgOverride: c.tableHeaderBgOverride || undefined,
    textColorOverride: c.textColorOverride || undefined,
    companyNameOverride: c.companyNameOverride,
    companyAddressOverride: c.companyAddressOverride,
    companyPhoneOverride: c.companyPhoneOverride,
    companyEmailOverride: c.companyEmailOverride,
    companyTaxOverride: c.companyTaxOverride,
  };
}

export function normalizeQrVerificationConfig(
  raw?: Partial<QrVerificationConfig> | null
): QrVerificationConfig {
  const v = raw || {};
  return {
    ...DEFAULT_QR_VERIFICATION,
    ...v,
    portalTitle: v.portalTitle ?? DEFAULT_QR_VERIFICATION.portalTitle,
    verifiedBadgeText: v.verifiedBadgeText ?? DEFAULT_QR_VERIFICATION.verifiedBadgeText,
    accentColor: v.accentColor || DEFAULT_QR_VERIFICATION.accentColor,
    supportNote: v.supportNote ?? DEFAULT_QR_VERIFICATION.supportNote,
    allowClientPdfDownload: v.allowClientPdfDownload ?? true,
    allowClientPngDownload: v.allowClientPngDownload ?? true,
    showQrOnWeb: v.showQrOnWeb ?? false,
    enablePublicAiAgent: v.enablePublicAiAgent ?? true,
    aiGreeting: v.aiGreeting ?? DEFAULT_QR_VERIFICATION.aiGreeting,
    inquiryHeading: v.inquiryHeading ?? DEFAULT_QR_VERIFICATION.inquiryHeading,
    contactPhone: v.contactPhone ?? '',
    contactEmail: v.contactEmail ?? '',
    contactWhatsApp: v.contactWhatsApp ?? '',
    bannerSubtitle: v.bannerSubtitle ?? DEFAULT_QR_VERIFICATION.bannerSubtitle,
    footerEncryptionBadge:
      v.footerEncryptionBadge ?? DEFAULT_QR_VERIFICATION.footerEncryptionBadge,
    allowVolumeSimulator: v.allowVolumeSimulator ?? true,
    allowCurrencySwitch: v.allowCurrencySwitch ?? true,
    enableClientResponseActions: v.enableClientResponseActions ?? true,
    showVerificationHash: v.showVerificationHash ?? true,
    portalThemePreference: v.portalThemePreference || 'match-user',
    customHeroBadge: typeof v.customHeroBadge === 'string' ? v.customHeroBadge : '',
    announcementBanner: v.announcementBanner || '',
    showValidityCountdown: v.showValidityCountdown ?? true,
    allowClientCsvExport: v.allowClientCsvExport ?? true,
    showQuickSummaryCards: v.showQuickSummaryCards ?? true,
    customCtaLabel: v.customCtaLabel || '',
    customCtaUrl: v.customCtaUrl || '',
    portalHeaderStyle: v.portalHeaderStyle || 'glass-pill',
    portalTintStyle: v.portalTintStyle || 'crystal',
    portalGlassIntensity: v.portalGlassIntensity || 'crystal',
    portalButtonRadius: v.portalButtonRadius || 'pill',
    qrLogoStyle:
      v.qrLogoStyle === 'minimal' ||
      v.qrLogoStyle === 'classic' ||
      v.qrLogoStyle === 'professional'
        ? v.qrLogoStyle
        : 'classic',
    qrSectionOrder: normalizeSectionOrder(v.qrSectionOrder, DEFAULT_QR_SECTION_ORDER),
  };
}

export function normalizeQuotation(raw?: Partial<Quotation> | null): Quotation {
  const q = raw || {};
  const rawPayload = (q.payload || {}) as Partial<QuotationPayload>;
  const safeItems = Array.isArray(rawPayload.lineItems)
    ? rawPayload.lineItems.map((item, idx) => ({
        id: String(item?.id || `li_${idx}`),
        catalogItemId: item?.catalogItemId ? String(item.catalogItemId) : undefined,
        name: String(item?.name || 'Industrial Item'),
        sku: String(item?.sku || `SKU-${idx + 1}`),
        description: String(item?.description || ''),
        quantity: Number.isFinite(Number(item?.quantity)) ? Math.max(0, Number(item.quantity)) : 1,
        unit: String(item?.unit || 'Pair'),
        unitMultiplier:
          Number.isFinite(Number(item?.unitMultiplier)) && Number(item?.unitMultiplier) > 0
            ? Number(item.unitMultiplier)
            : 1,
        unitPriceLkr: Number.isFinite(Number(item?.unitPriceLkr))
          ? Math.max(0, Number(item.unitPriceLkr))
          : 0,
        discountPercent: Number.isFinite(Number(item?.discountPercent))
          ? Math.max(0, Math.min(100, Number(item.discountPercent)))
          : 0,
        imageDataUrl: item?.imageDataUrl ? String(item.imageDataUrl) : undefined,
        ...(typeof item?.optional === 'boolean' ? { optional: item.optional } : {}),
        ...(typeof item?.selected === 'boolean' ? { selected: item.selected } : {}),
        ...(item?.packageTier === 'Standard' ||
        item?.packageTier === 'Pro' ||
        item?.packageTier === 'Enterprise'
          ? { packageTier: item.packageTier }
          : {}),
      }))
    : [];

  const rawSig = rawPayload.signature;
  const normalizedPayload: QuotationPayload = {
    title: rawPayload.title || 'QUOTATION',
    issueDate: rawPayload.issueDate || new Date().toISOString().slice(0, 10),
    validUntil: rawPayload.validUntil || new Date().toISOString().slice(0, 10),
    referencePoNumber: rawPayload.referencePoNumber || '',
    deliveryLeadTime: rawPayload.deliveryLeadTime || '',
    warrantyNote: rawPayload.warrantyNote || '',
    incoterms: rawPayload.incoterms || '',
    packingSpec: rawPayload.packingSpec || '',
    preparedByName: rawPayload.preparedByName || '',
    preparedByPhone: rawPayload.preparedByPhone || '',
    documentMode:
      rawPayload.documentMode === 'invoice'
        ? 'invoice'
        : rawPayload.documentMode === 'note'
          ? 'note'
          : 'quotation',
    documentSubtype:
      rawPayload.documentSubtype === 'tax_invoice' ||
      rawPayload.documentSubtype === 'proforma_invoice' ||
      rawPayload.documentSubtype === 'delivery_note' ||
      rawPayload.documentSubtype === 'standard'
        ? rawPayload.documentSubtype
        : undefined,
    invoiceNumber: rawPayload.invoiceNumber || undefined,
    invoiceDueDate: rawPayload.invoiceDueDate || undefined,
    invoicePoNumber: rawPayload.invoicePoNumber || undefined,
    showPoNumberOnInvoice:
      typeof rawPayload.showPoNumberOnInvoice === 'boolean'
        ? rawPayload.showPoNumberOnInvoice
        : undefined,
    showDueDateOnInvoice:
      typeof rawPayload.showDueDateOnInvoice === 'boolean'
        ? rawPayload.showDueDateOnInvoice
        : undefined,
    noteSubject: rawPayload.noteSubject || '',
    noteSalutation: rawPayload.noteSalutation || '',
    noteBody: rawPayload.noteBody || '',
    noteSignOff: rawPayload.noteSignOff || '',
    noteReference: rawPayload.noteReference || '',
    customFields: Array.isArray(rawPayload.customFields)
      ? rawPayload.customFields
          .filter((f) => f && (f.label || f.value))
          .map((f) => ({ label: String(f.label || ''), value: String(f.value || '') }))
      : [],
    companyName: rawPayload.companyName || 'Wings Enterprises',
    companyAddress: rawPayload.companyAddress || '',
    companyPhone: rawPayload.companyPhone || '',
    companyEmail: rawPayload.companyEmail || '',
    companyTaxNumber: rawPayload.companyTaxNumber || '',
    customerName: rawPayload.customerName || 'Valued Client',
    customerContact: rawPayload.customerContact || '',
    customerEmail: rawPayload.customerEmail || '',
    customerPhone: rawPayload.customerPhone || '',
    customerAddress: rawPayload.customerAddress || '',
    customerTaxNumber: rawPayload.customerTaxNumber || '',
    lineItems: safeItems,
    ...(rawPayload.selectedPackageTier === 'Standard' ||
    rawPayload.selectedPackageTier === 'Pro' ||
    rawPayload.selectedPackageTier === 'Enterprise'
      ? { selectedPackageTier: rawPayload.selectedPackageTier }
      : {}),
    globalDiscountPercent: Number.isFinite(Number(rawPayload.globalDiscountPercent))
      ? Number(rawPayload.globalDiscountPercent)
      : 0,
    vatEnabled: rawPayload.vatEnabled ?? false,
    taxRatePercent: Number.isFinite(Number(rawPayload.taxRatePercent))
      ? Number(rawPayload.taxRatePercent)
      : 0,
    freightChargeLkr: Number.isFinite(Number(rawPayload.freightChargeLkr))
      ? Number(rawPayload.freightChargeLkr)
      : 0,
    notes: rawPayload.notes || '',
    paymentTerms: rawPayload.paymentTerms || '',
    footerDisclaimer: rawPayload.footerDisclaimer || '',
    bankDetails: {
      ...DEFAULT_BANK_DETAILS,
      ...(rawPayload.bankDetails || {}),
    },
    signature: {
      mode: rawSig?.mode || 'drawn',
      drawnDataUrl: rawSig?.drawnDataUrl || '',
      uploadedDataUrl: rawSig?.uploadedDataUrl || '',
      signerName: rawSig?.signerName || '',
      signerTitle: rawSig?.signerTitle || '',
      transform: normalizeTransform(rawSig?.transform, DEFAULT_TRANSFORM),
    },
    presetOverrides: rawPayload.presetOverrides || {},
    auditLog: Array.isArray(rawPayload.auditLog) ? rawPayload.auditLog : [],
  };

  const currencyCandidate = String(q.currency || 'LKR').toUpperCase() as CurrencyCode;
  const currency: CurrencyCode = VALID_CURRENCIES.includes(currencyCandidate)
    ? currencyCandidate
    : 'LKR';

  return {
    id: String(q.id || 'qt_public'),
    ownerId: String(q.ownerId || ''),
    quoteNumber: String(q.quoteNumber || 'WE-Q-OFFICIAL'),
    status: q.status || 'Draft',
    currency,
    exchangeRate:
      Number.isFinite(Number(q.exchangeRate)) && Number(q.exchangeRate) > 0
        ? Number(q.exchangeRate)
        : 1,
    customerId: String(q.customerId || ''),
    presetId: String(q.presetId || 'preset_official_wings'),
    publicShareId: String(q.publicShareId || ''),
    payload: normalizedPayload,
    grandTotal: Number.isFinite(Number(q.grandTotal)) ? Number(q.grandTotal) : 0,
    grandTotalLkr: Number.isFinite(Number(q.grandTotalLkr)) ? Number(q.grandTotalLkr) : 0,
    ...(Number.isFinite(Number(q.revisionNumber)) && Number(q.revisionNumber) >= 1
      ? { revisionNumber: Math.floor(Number(q.revisionNumber)) }
      : {}),
    ...(Array.isArray(q.revisions) ? { revisions: q.revisions } : {}),
    ...(q.clientApproval && q.clientApproval.approved === true
      ? {
          clientApproval: {
            approved: true as const,
            signerName: String(q.clientApproval.signerName || ''),
            signerTitle: String(q.clientApproval.signerTitle || ''),
            signatureDataUrl: String(q.clientApproval.signatureDataUrl || ''),
            approvedAt: String(q.clientApproval.approvedAt || ''),
            ...(q.clientApproval.selectedPackageTier === 'Standard' ||
            q.clientApproval.selectedPackageTier === 'Pro' ||
            q.clientApproval.selectedPackageTier === 'Enterprise'
              ? { selectedPackageTier: q.clientApproval.selectedPackageTier }
              : {}),
            ...(Array.isArray(q.clientApproval.selectedOptionalItemIds)
              ? {
                  selectedOptionalItemIds: q.clientApproval.selectedOptionalItemIds.map(String),
                }
              : {}),
            ...(Number.isFinite(Number(q.clientApproval.lockedGrandTotal))
              ? { lockedGrandTotal: Number(q.clientApproval.lockedGrandTotal) }
              : {}),
            ...(Number.isFinite(Number(q.clientApproval.lockedGrandTotalLkr))
              ? { lockedGrandTotalLkr: Number(q.clientApproval.lockedGrandTotalLkr) }
              : {}),
          },
        }
      : {}),
    ...(q.convertedFromQuoteNumber
      ? { convertedFromQuoteNumber: String(q.convertedFromQuoteNumber) }
      : {}),
    createdAt: q.createdAt || new Date().toISOString(),
    updatedAt: q.updatedAt || new Date().toISOString(),
  };
}

export function normalizePreset(raw?: Partial<TemplatePreset> | null): TemplatePreset {
  const p = raw || {};
  return {
    id: String(p.id || 'preset_official_wings'),
    ownerId: String(p.ownerId || ''),
    name: String(p.name || 'Wings Enterprises Official'),
    category: String(p.category || 'Official Letterhead'),
    tags: Array.isArray(p.tags) ? p.tags.map(String) : ['Official'],
    isOfficial: Boolean(p.isOfficial ?? true),
    accentColor: p.accentColor || '#0088cc',
    secondaryColor: p.secondaryColor || '#0c4a6e',
    layoutStyle: p.layoutStyle || 'official',
    config: normalizePresetConfig(p.config),
    createdAt: p.createdAt || new Date().toISOString(),
    updatedAt: p.updatedAt || new Date().toISOString(),
  };
}

export function normalizePublicQuoteSnapshot(
  raw: Partial<PublicQuoteSnapshot> | null | undefined
): PublicQuoteSnapshot | null {
  if (!raw || !raw.shareId || !raw.quoteData) {
    return null;
  }
  const normalizedQuote = normalizeQuotation(raw.quoteData);
  const normalizedPreset = normalizePreset(raw.presetData);
  const normalizedVerification = normalizeQrVerificationConfig(raw.verificationConfig);

  const resolvedApproval =
    raw.clientApproval && raw.clientApproval.approved === true
      ? {
          approved: true as const,
          signerName: String(raw.clientApproval.signerName || ''),
          signerTitle: String(raw.clientApproval.signerTitle || ''),
          signatureDataUrl: String(raw.clientApproval.signatureDataUrl || ''),
          approvedAt: String(raw.clientApproval.approvedAt || ''),
          ...(raw.clientApproval.selectedPackageTier === 'Standard' ||
          raw.clientApproval.selectedPackageTier === 'Pro' ||
          raw.clientApproval.selectedPackageTier === 'Enterprise'
            ? { selectedPackageTier: raw.clientApproval.selectedPackageTier }
            : {}),
          ...(Array.isArray(raw.clientApproval.selectedOptionalItemIds)
            ? {
                selectedOptionalItemIds: raw.clientApproval.selectedOptionalItemIds.map(String),
              }
            : {}),
          ...(Number.isFinite(Number(raw.clientApproval.lockedGrandTotal))
            ? { lockedGrandTotal: Number(raw.clientApproval.lockedGrandTotal) }
            : {}),
          ...(Number.isFinite(Number(raw.clientApproval.lockedGrandTotalLkr))
            ? { lockedGrandTotalLkr: Number(raw.clientApproval.lockedGrandTotalLkr) }
            : {}),
        }
      : normalizedQuote.clientApproval;

  const normalizedViewTelemetry = normalizeViewTelemetry(raw.viewTelemetry);

  return {
    shareId: String(raw.shareId),
    ownerId: String(raw.ownerId || normalizedQuote.ownerId || ''),
    quoteNumber: String(raw.quoteNumber || normalizedQuote.quoteNumber || 'WE-Q-OFFICIAL'),
    quoteData: {
      ...normalizedQuote,
      publicShareId: String(raw.shareId),
      ...(resolvedApproval ? { clientApproval: resolvedApproval } : {}),
    },
    presetData: normalizedPreset,
    verificationConfig: normalizedVerification,
    ...(resolvedApproval ? { clientApproval: resolvedApproval } : {}),
    ...(normalizedViewTelemetry ? { viewTelemetry: normalizedViewTelemetry } : {}),
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

const VALID_PUBLIC_ACTIVITY_TYPES = new Set<PublicActivityEventType>([
  'page_view',
  'pdf_downloaded',
  'png_downloaded',
  'whatsapp_clicked',
  'email_clicked',
  'ai_question_asked',
  'tier_switched',
  'quote_signed',
]);

export function normalizeViewTelemetry(
  raw: Partial<PublicViewTelemetry> | null | undefined
): PublicViewTelemetry | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const totalViews = Number.isFinite(Number(raw.totalViews))
    ? Math.max(0, Math.min(1_000_000, Math.floor(Number(raw.totalViews))))
    : 0;
  const recentEvents: PublicActivityEvent[] = Array.isArray(raw.recentEvents)
    ? raw.recentEvents
        .filter((ev): ev is PublicActivityEvent => Boolean(ev && typeof ev === 'object'))
        .filter((ev) => VALID_PUBLIC_ACTIVITY_TYPES.has(ev.type))
        .slice(0, 25)
        .map((ev) => ({
          type: ev.type,
          ...(typeof ev.detail === 'string' && ev.detail.trim()
            ? { detail: ev.detail.trim().slice(0, 120) }
            : {}),
          at: typeof ev.at === 'string' ? ev.at.slice(0, 64) : '',
          location: typeof ev.location === 'string' ? ev.location.slice(0, 180) : 'Unknown location',
          device: typeof ev.device === 'string' ? ev.device.slice(0, 120) : 'Unknown Device',
          browser: typeof ev.browser === 'string' ? ev.browser.slice(0, 80) : 'Unknown Browser',
        }))
    : [];
  if (totalViews === 0 && recentEvents.length === 0 && !raw.lastViewedAt) {
    return undefined;
  }
  return {
    totalViews,
    lastViewedAt: typeof raw.lastViewedAt === 'string' ? raw.lastViewedAt.slice(0, 64) : '',
    lastLocation: typeof raw.lastLocation === 'string' ? raw.lastLocation.slice(0, 180) : '',
    lastDevice: typeof raw.lastDevice === 'string' ? raw.lastDevice.slice(0, 120) : '',
    recentEvents,
  };
}

/**
 * Pure deterministic verification fingerprint hash (FNV-1a dual-lane hex)
 * so clients on the public QR portal can audit quotation authenticity offline or online.
 */
export function computeQuoteFingerprint(snapshot: PublicQuoteSnapshot): string {
  const canonical = JSON.stringify({
    shareId: snapshot.shareId,
    quoteNumber: snapshot.quoteNumber,
    currency: snapshot.quoteData.currency,
    grandTotal: Math.round((snapshot.quoteData.grandTotal || 0) * 100),
    customer: snapshot.quoteData.payload.customerName,
    items: snapshot.quoteData.payload.lineItems.map((i) => [
      i.sku,
      i.quantity,
      i.unitPriceLkr,
      i.discountPercent,
    ]),
  });

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i += 1) {
    const ch = canonical.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0').toUpperCase();
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0').toUpperCase();
  return `WE-${part1.slice(0, 4)}-${part1.slice(4)}-${part2.slice(0, 4)}`;
}

/**
 * Pure helper computing remaining validity days for a quotation validUntil ISO date (YYYY-MM-DD).
 */
export function computeValidityCountdown(
  validUntilIso: string,
  nowDate: Date = new Date()
): { daysRemaining: number; status: 'active' | 'expiring' | 'expired'; label: string } {
  const parsed = Date.parse(validUntilIso);
  if (!Number.isFinite(parsed)) {
    return { daysRemaining: 0, status: 'active', label: `Valid until ${validUntilIso || '—'}` };
  }
  const startOfToday = Date.UTC(
    nowDate.getUTCFullYear(),
    nowDate.getUTCMonth(),
    nowDate.getUTCDate()
  );
  const diffDays = Math.ceil((parsed - startOfToday) / 86_400_000);
  if (diffDays < 0) {
    return {
      daysRemaining: diffDays,
      status: 'expired',
      label: `Expired ${Math.abs(diffDays)}d ago`,
    };
  }
  if (diffDays === 0) {
    return { daysRemaining: 0, status: 'expiring', label: 'Expires Today' };
  }
  if (diffDays <= 3) {
    return {
      daysRemaining: diffDays,
      status: 'expiring',
      label: `Expires in ${diffDays} day${diffDays === 1 ? '' : 's'}`,
    };
  }
  return {
    daysRemaining: diffDays,
    status: 'active',
    label: `Valid · ${diffDays} days left`,
  };
}

/**
 * Converts a non-negative monetary amount into clean English words for formal A4 quotations.
 */
export function amountToWords(amount: number, currency: CurrencyCode): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const whole = Math.floor(safe);
  const cents = Math.round((safe - whole) * 100);

  const ones = [
    'Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const underThousand = (n: number): string => {
    const parts: string[] = [];
    if (n >= 100) {
      parts.push(`${ones[Math.floor(n / 100)]} Hundred`);
      n %= 100;
    }
    if (n >= 20) {
      const t = Math.floor(n / 10);
      const r = n % 10;
      parts.push(r > 0 ? `${tens[t]}-${ones[r]}` : tens[t]);
    } else if (n > 0) {
      parts.push(ones[n]);
    }
    return parts.join(' ');
  };

  let words = '';
  if (whole === 0) {
    words = 'Zero';
  } else {
    const scales = ['', 'Thousand', 'Million', 'Billion'];
    let rem = whole;
    let scaleIdx = 0;
    const chunks: string[] = [];
    while (rem > 0 && scaleIdx < scales.length) {
      const chunk = rem % 1000;
      if (chunk > 0) {
        chunks.unshift(
          scales[scaleIdx] ? `${underThousand(chunk)} ${scales[scaleIdx]}` : underThousand(chunk)
        );
      }
      rem = Math.floor(rem / 1000);
      scaleIdx++;
    }
    words = chunks.join(' ');
  }

  return cents > 0
    ? `${currency} ${words} and ${String(cents).padStart(2, '0')}/100 Only`
    : `${currency} ${words} Only`;
}

