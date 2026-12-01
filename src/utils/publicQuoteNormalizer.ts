import {
  BankDetailsConfig,
  CurrencyCode,
  ElementTransform,
  PresetLayoutConfig,
  PublicQuoteSnapshot,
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
    bottomBorderSvg: c.bottomBorderSvg || '',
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
    showBankDetails: c.showBankDetails ?? false,
    showStatusRibbon: c.showStatusRibbon ?? false,
    statusRibbonText: c.statusRibbonText || 'OFFICIAL QUOTE',
    paperFrameStyle: c.paperFrameStyle || 'none',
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
    portalTitle: v.portalTitle || DEFAULT_QR_VERIFICATION.portalTitle,
    verifiedBadgeText: v.verifiedBadgeText || DEFAULT_QR_VERIFICATION.verifiedBadgeText,
    accentColor: v.accentColor || DEFAULT_QR_VERIFICATION.accentColor,
    supportNote: v.supportNote || DEFAULT_QR_VERIFICATION.supportNote,
    allowClientPdfDownload: v.allowClientPdfDownload ?? true,
    allowClientPngDownload: v.allowClientPngDownload ?? true,
    showQrOnWeb: v.showQrOnWeb ?? false,
    enablePublicAiAgent: v.enablePublicAiAgent ?? true,
    aiGreeting: v.aiGreeting || DEFAULT_QR_VERIFICATION.aiGreeting,
    inquiryHeading: v.inquiryHeading || DEFAULT_QR_VERIFICATION.inquiryHeading,
    contactPhone: v.contactPhone || '',
    contactEmail: v.contactEmail || '',
    contactWhatsApp: v.contactWhatsApp || '',
    bannerSubtitle: v.bannerSubtitle || DEFAULT_QR_VERIFICATION.bannerSubtitle,
    footerEncryptionBadge:
      v.footerEncryptionBadge || DEFAULT_QR_VERIFICATION.footerEncryptionBadge,
    allowVolumeSimulator: v.allowVolumeSimulator ?? true,
    allowCurrencySwitch: v.allowCurrencySwitch ?? true,
    enableClientResponseActions: v.enableClientResponseActions ?? true,
    showVerificationHash: v.showVerificationHash ?? true,
    portalThemePreference: v.portalThemePreference || 'match-user',
    customHeroBadge: v.customHeroBadge || '',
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

  return {
    shareId: String(raw.shareId),
    ownerId: String(raw.ownerId || normalizedQuote.ownerId || ''),
    quoteNumber: String(raw.quoteNumber || normalizedQuote.quoteNumber || 'WE-Q-OFFICIAL'),
    quoteData: {
      ...normalizedQuote,
      publicShareId: String(raw.shareId),
    },
    presetData: normalizedPreset,
    verificationConfig: normalizedVerification,
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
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
