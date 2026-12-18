import type {
  BankDetailsConfig,
  DocumentMode,
  GlobalDocumentDefaults,
  GlobalLayoutStyleDefaults,
  NumberGeneratorConfig,
  NumberPatternModeConfig,
  PresetLayoutConfig,
  ProductThumbnailSize,
  Quotation,
  SectionLabelsMap,
  ValidityDefaultsConfig,
  ValidityPresetOption,
} from '../types';
import { DEFAULT_SECTION_LABELS } from './layoutEngine';
import { DEFAULT_BANK_DETAILS } from './publicQuoteNormalizer';

export interface ProductThumbnailDimensionSpec {
  size: ProductThumbnailSize;
  shortLabel: string;
  label: string;
  px: number;
  scaledPx: number;
  tableColWidthPx: number;
  radiusClass: string;
}

export const PRODUCT_THUMBNAIL_SIZE_OPTIONS: ReadonlyArray<{
  size: ProductThumbnailSize;
  shortLabel: string;
  label: string;
  px: number;
  radiusClass: string;
  description: string;
}> = [
  {
    size: 'sm',
    shortLabel: 'SM',
    label: 'Small',
    px: 36,
    radiusClass: 'rounded-lg',
    description: 'Compact 36×36px',
  },
  {
    size: 'md',
    shortLabel: 'MD',
    label: 'Medium',
    px: 52,
    radiusClass: 'rounded-xl',
    description: 'Balanced 52×52px',
  },
  {
    size: 'lg',
    shortLabel: 'LG',
    label: 'Large',
    px: 76,
    radiusClass: 'rounded-xl',
    description: 'Visual Reference 76×76px',
  },
  {
    size: 'xl',
    shortLabel: 'XL',
    label: 'Extra Large',
    px: 104,
    radiusClass: 'rounded-2xl',
    description: 'Showcase 104×104px',
  },
];

export function normalizeProductThumbnailSize(raw?: unknown): ProductThumbnailSize {
  if (raw === 'sm' || raw === 'md' || raw === 'lg' || raw === 'xl') {
    return raw;
  }
  return 'md';
}

/**
 * Resolves exact A4 pixel dimensions and table column width for catalog item thumbnails.
 * - 'sm' -> 36px (Compact)
 * - 'md' -> 52px (Balanced / Default)
 * - 'lg' -> 76px (Large)
 * - 'xl' -> 104px (Extra Large)
 */
export function resolveProductThumbnailDimensions(
  size?: ProductThumbnailSize | null,
  typographyScale: number = 1
): ProductThumbnailDimensionSpec {
  const normalized = normalizeProductThumbnailSize(size);
  const spec =
    PRODUCT_THUMBNAIL_SIZE_OPTIONS.find((opt) => opt.size === normalized) ||
    PRODUCT_THUMBNAIL_SIZE_OPTIONS[1];
  const safeScale =
    Number.isFinite(typographyScale) && typographyScale > 0
      ? Math.min(1.15, Math.max(0.85, typographyScale))
      : 1;
  const scaledPx = Math.round(spec.px * safeScale);
  return {
    size: spec.size,
    shortLabel: spec.shortLabel,
    label: spec.label,
    px: spec.px,
    scaledPx,
    tableColWidthPx: scaledPx + 16,
    radiusClass: spec.radiusClass,
  };
}

export const DEFAULT_NUMBER_GENERATOR_CONFIG: NumberGeneratorConfig = {
  quotation: {
    prefix: 'WE-Q',
    suffix: '',
    pattern: '[PREFIX]-[YY][MM]-[SEQ]',
    nextSequence: 100001,
    padLength: 6,
  },
  invoice: {
    prefix: 'WE-INV',
    suffix: '',
    pattern: '[PREFIX]-[YY][MM]-[SEQ]',
    nextSequence: 500001,
    padLength: 6,
  },
  note: {
    prefix: 'WE-NTC',
    suffix: '',
    pattern: '[PREFIX]-[YY][MM]-[SEQ]',
    nextSequence: 900001,
    padLength: 6,
  },
  autoSyncActivePreview: true,
};

export const NUMBER_PATTERN_PRESETS: Array<{ label: string; pattern: string }> = [
  { label: 'Standard YYMM', pattern: '[PREFIX]-[YY][MM]-[SEQ]' },
  { label: 'Full Year', pattern: '[PREFIX]-[YYYY]-[SEQ]' },
  { label: 'Compact Seq', pattern: '[PREFIX]-[SEQ]' },
  { label: 'Date + Suffix', pattern: '[PREFIX]-[YY][MM][DD]-[SEQ]-[SUFFIX]' },
];

export const DEFAULT_VALIDITY_CONFIG: ValidityDefaultsConfig = {
  defaultPreset: '30d',
  customDays: 45,
};

export const DEFAULT_LAYOUT_STYLE_DEFAULTS: GlobalLayoutStyleDefaults = {
  headerBannerStyle: 'split',
  paperFrameStyle: 'none',
  fontFamily: 'sans',
  tableStyle: 'modern',
  layoutDensity: 'balanced',
  cornerStyle: 'rounded',
  accentColorOverride: '',
  secondaryColorOverride: '',
  paperBgColor: '#ffffff',
  tableHeaderBgOverride: '',
  textColorOverride: '#0f172a',
  textAlignment: 'left',
  typographyScale: 1,
  paperPaddingPx: 40,
  footerDisclaimer:
    'This quotation is valid for 30 days from issue date. Goods remain property of Wings Enterprises until full settlement.',
  showBankDetails: false,
  showItemNumbers: true,
  showProductThumbnails: false,
  productThumbnailSize: 'md',
  showSkuColumn: true,
  showItemDescription: true,
  showItemQuantity: true,
  showItemUnit: true,
  showItemUnitPrice: true,
  showDiscountColumn: false,
  showItemLineTotal: true,
  showFinancialSummary: true,
  showCommercialSpecsRow: true,
  showNotesBlock: true,
  showClientAddressBlock: true,
  showCompanyContactHeader: true,
  showQuoteValidityBadge: false,
  showQuoteAcceptanceBox: false,
  invoicePaymentStamp: 'none',
  showInvoiceDueHighlight: false,
  showInvoiceRemittanceStrip: false,
  showNoticeRecipientBlock: true,
  noticeSubjectStyle: 'accent-left',
  noticeCategoryBadge: '',
  noticeLineSpacing: 'comfortable',
  noticeItemsLayout: 'cards',
  showNoticeItemsTotal: false,
};

export const DEFAULT_GLOBAL_DOCUMENT_DEFAULTS: GlobalDocumentDefaults = {
  sectionLabels: { ...DEFAULT_SECTION_LABELS },
  layoutStyling: { ...DEFAULT_LAYOUT_STYLE_DEFAULTS },
  bankDetails: { ...DEFAULT_BANK_DETAILS },
  numberGenerator: {
    quotation: { ...DEFAULT_NUMBER_GENERATOR_CONFIG.quotation },
    invoice: { ...DEFAULT_NUMBER_GENERATOR_CONFIG.invoice },
    note: { ...DEFAULT_NUMBER_GENERATOR_CONFIG.note },
    autoSyncActivePreview: true,
  },
  validityDefaults: { ...DEFAULT_VALIDITY_CONFIG },
};

function sanitizeTokenText(raw: string, maxLen = 24): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, maxLen);
}

export function normalizeModeNumberConfig(
  raw: Partial<NumberPatternModeConfig> | undefined,
  fallback: NumberPatternModeConfig
): NumberPatternModeConfig {
  const prefix = sanitizeTokenText(raw?.prefix ?? fallback.prefix, 24) || fallback.prefix;
  const suffix = sanitizeTokenText(raw?.suffix ?? fallback.suffix, 24);
  const rawPattern = String(raw?.pattern ?? fallback.pattern).trim();
  const pattern = (rawPattern || fallback.pattern).slice(0, 64);
  const parsedSeq = Number(raw?.nextSequence);
  const nextSequence =
    Number.isFinite(parsedSeq) && parsedSeq >= 1
      ? Math.min(999_999_999, Math.floor(parsedSeq))
      : fallback.nextSequence;
  const parsedPad = Number(raw?.padLength);
  const padLength =
    Number.isFinite(parsedPad) && parsedPad >= 1
      ? Math.min(10, Math.max(1, Math.floor(parsedPad)))
      : fallback.padLength;

  return {
    prefix,
    suffix,
    pattern,
    nextSequence,
    padLength,
  };
}

export function normalizeGlobalDocumentDefaults(
  raw?: Partial<GlobalDocumentDefaults> | null
): GlobalDocumentDefaults {
  const safe = raw || {};
  const rawNum = safe.numberGenerator || ({} as Partial<NumberGeneratorConfig>);
  const rawValidity = safe.validityDefaults || ({} as Partial<ValidityDefaultsConfig>);
  const validPreset: ValidityPresetOption =
    rawValidity.defaultPreset === '1y' || rawValidity.defaultPreset === 'custom'
      ? rawValidity.defaultPreset
      : '30d';
  const parsedCustomDays = Number(rawValidity.customDays);
  const customDays =
    Number.isFinite(parsedCustomDays) && parsedCustomDays >= 1
      ? Math.min(3650, Math.floor(parsedCustomDays))
      : DEFAULT_VALIDITY_CONFIG.customDays;

  const rawLayout = safe.layoutStyling || ({} as Partial<GlobalLayoutStyleDefaults>);
  const typographyScale = Number(rawLayout.typographyScale);
  const paperPaddingPx = Number(rawLayout.paperPaddingPx);

  return {
    sectionLabels: {
      ...DEFAULT_SECTION_LABELS,
      ...(safe.sectionLabels || {}),
    },
    layoutStyling: {
      ...DEFAULT_LAYOUT_STYLE_DEFAULTS,
      ...rawLayout,
      productThumbnailSize: normalizeProductThumbnailSize(rawLayout.productThumbnailSize),
      typographyScale:
        Number.isFinite(typographyScale) && typographyScale >= 0.8 && typographyScale <= 1.3
          ? typographyScale
          : DEFAULT_LAYOUT_STYLE_DEFAULTS.typographyScale,
      paperPaddingPx:
        Number.isFinite(paperPaddingPx) && paperPaddingPx >= 12 && paperPaddingPx <= 64
          ? Math.round(paperPaddingPx)
          : DEFAULT_LAYOUT_STYLE_DEFAULTS.paperPaddingPx,
    },
    bankDetails: {
      ...DEFAULT_BANK_DETAILS,
      ...(safe.bankDetails || {}),
    },
    numberGenerator: {
      quotation: normalizeModeNumberConfig(
        rawNum.quotation,
        DEFAULT_NUMBER_GENERATOR_CONFIG.quotation
      ),
      invoice: normalizeModeNumberConfig(
        rawNum.invoice,
        DEFAULT_NUMBER_GENERATOR_CONFIG.invoice
      ),
      note: normalizeModeNumberConfig(
        rawNum.note,
        DEFAULT_NUMBER_GENERATOR_CONFIG.note
      ),
      autoSyncActivePreview: rawNum.autoSyncActivePreview !== false,
    },
    validityDefaults: {
      defaultPreset: validPreset,
      customDays,
    },
  };
}

/**
 * Formats a document number using configurable tokens:
 * [PREFIX], [YYYY], [YY], [MM], [DD], [SEQ], [SUFFIX]
 */
export function formatDocumentNumber(
  modeConfig: NumberPatternModeConfig,
  sequenceNumber: number,
  referenceDate: Date = new Date()
): string {
  const safeSeq = Math.max(1, Math.floor(Number.isFinite(sequenceNumber) ? sequenceNumber : 1));
  const pad = Math.min(10, Math.max(1, Math.floor(modeConfig.padLength || 6)));
  const seqStr = String(safeSeq).padStart(pad, '0');

  const yyyy = String(referenceDate.getFullYear());
  const yy = yyyy.slice(-2);
  const mm = String(referenceDate.getMonth() + 1).padStart(2, '0');
  const dd = String(referenceDate.getDate()).padStart(2, '0');

  const prefix = sanitizeTokenText(modeConfig.prefix, 24) || 'DOC';
  const suffix = sanitizeTokenText(modeConfig.suffix, 24);
  const template = (modeConfig.pattern || '[PREFIX]-[YY][MM]-[SEQ]').trim();

  let rendered = template
    .replace(/\[PREFIX\]/gi, prefix)
    .replace(/\[YYYY\]/gi, yyyy)
    .replace(/\[YY\]/gi, yy)
    .replace(/\[MM\]/gi, mm)
    .replace(/\[DD\]/gi, dd)
    .replace(/\[SEQ\]/gi, seqStr)
    .replace(/\[SUFFIX\]/gi, suffix);

  // If the pattern omitted [SEQ], append sequence to guarantee uniqueness
  if (!/\[SEQ\]/i.test(template)) {
    rendered = `${rendered}-${seqStr}`;
  }

  // Collapse repeated separators and trim stray edge separators when suffix/prefix is empty
  rendered = rendered
    .replace(/-{2,}/g, '-')
    .replace(/\/{2,}/g, '/')
    .replace(/^[-/]+|[-/]+$/g, '');

  return rendered.slice(0, 64);
}

/**
 * Extracts the trailing numeric sequence component from a document number (e.g. WE-Q-2612-100004 -> 100004).
 */
export function extractSequenceFromDocumentNumber(docNumber: string): number | null {
  const cleaned = String(docNumber || '').trim();
  if (!cleaned) return null;
  // Prefer the last 3+ digit group (often separated by - or /)
  const matches = cleaned.match(/\d{3,}/g);
  if (!matches || matches.length === 0) {
    const anyDigit = cleaned.match(/\d+/g);
    if (!anyDigit || anyDigit.length === 0) return null;
    const val = parseInt(anyDigit[anyDigit.length - 1], 10);
    return Number.isFinite(val) ? val : null;
  }
  // If pattern ends with -SUFFIX, the sequence may be second-to-last digit group or largest >= 100
  const last = parseInt(matches[matches.length - 1], 10);
  if (Number.isFinite(last)) return last;
  return null;
}

/**
 * Generates the next unique document number for the given workspace mode, honoring
 * the configured pattern + persisted nextSequence counter while preventing collisions
 * with any already-saved document numbers.
 */
export function generateConfiguredDocumentNumber(
  mode: DocumentMode,
  numberConfig: NumberGeneratorConfig,
  existingNumbers: string[] = [],
  referenceDate: Date = new Date()
): { number: string; sequenceUsed: number } {
  const cfg = normalizeModeNumberConfig(
    numberConfig[mode],
    DEFAULT_NUMBER_GENERATOR_CONFIG[mode]
  );

  const existingSet = new Set(existingNumbers.map((n) => String(n || '').trim().toUpperCase()));
  let candidateSeq = cfg.nextSequence;

  // Ensure candidate doesn't collide with existing saved numbers
  let candidate = formatDocumentNumber(cfg, candidateSeq, referenceDate);
  let guard = 0;
  while (existingSet.has(candidate.toUpperCase()) && guard < 10000) {
    candidateSeq += 1;
    candidate = formatDocumentNumber(cfg, candidateSeq, referenceDate);
    guard += 1;
  }

  return { number: candidate, sequenceUsed: candidateSeq };
}

/**
 * Advances the persisted sequence counter for a workspace mode after a document is saved/issued.
 */
export function advanceNumberGeneratorCounter(
  numberConfig: NumberGeneratorConfig,
  mode: DocumentMode,
  usedDocumentNumber: string
): NumberGeneratorConfig {
  const current = normalizeModeNumberConfig(
    numberConfig[mode],
    DEFAULT_NUMBER_GENERATOR_CONFIG[mode]
  );
  const extracted = extractSequenceFromDocumentNumber(usedDocumentNumber);
  const nextSequence =
    extracted !== null && extracted >= current.nextSequence
      ? extracted + 1
      : current.nextSequence + 1;

  return {
    ...numberConfig,
    [mode]: {
      ...current,
      nextSequence,
    },
  };
}

/**
 * Reformats an existing document number cleanly when the user updates the number pattern
 * in Settings — preserving its sequence number (or falling back to configured nextSequence)
 * so live previews and persistent QR snapshots update dynamically without changing share URLs.
 */
export function reformatDocumentNumberWithPattern(
  currentDocumentNumber: string,
  mode: DocumentMode,
  numberConfig: NumberGeneratorConfig,
  referenceDate: Date = new Date()
): string {
  const cfg = normalizeModeNumberConfig(
    numberConfig[mode],
    DEFAULT_NUMBER_GENERATOR_CONFIG[mode]
  );
  const extracted = extractSequenceFromDocumentNumber(currentDocumentNumber);
  const seqToUse = extracted !== null && extracted >= 1 ? extracted : cfg.nextSequence;
  return formatDocumentNumber(cfg, seqToUse, referenceDate);
}

/**
 * Generates an Invoice PO number aligned with the configured Invoice pattern sequence.
 */
export function generateConfiguredInvoicePoNumber(
  numberConfig: NumberGeneratorConfig,
  existingPoNumbers: string[] = [],
  referenceDate: Date = new Date()
): string {
  const invCfg = normalizeModeNumberConfig(
    numberConfig.invoice,
    DEFAULT_NUMBER_GENERATOR_CONFIG.invoice
  );
  const poCfg: NumberPatternModeConfig = {
    ...invCfg,
    prefix: `PO-${invCfg.prefix.replace(/^WE-/i, '')}`,
  };
  const existingSet = new Set(existingPoNumbers.map((n) => String(n || '').trim().toUpperCase()));
  let seq = invCfg.nextSequence;
  let candidate = formatDocumentNumber(poCfg, seq, referenceDate);
  let guard = 0;
  while (existingSet.has(candidate.toUpperCase()) && guard < 10000) {
    seq += 1;
    candidate = formatDocumentNumber(poCfg, seq, referenceDate);
    guard += 1;
  }
  return candidate;
}

/**
 * Computes an ISO date string (YYYY-MM-DD) offset from `issueDateIso` for the chosen validity preset.
 * - '30d' -> +30 calendar days (default)
 * - '1y'  -> +1 calendar year (clamped cleanly for Feb 29 -> Feb 28)
 * - 'custom' -> +customDays calendar days
 */
export function computeValidUntilDate(
  issueDateIso: string,
  preset: ValidityPresetOption,
  customDays: number = 30
): string {
  const parts = String(issueDateIso || '').split('-').map((n) => parseInt(n, 10));
  const baseDate =
    parts.length === 3 && parts.every((n) => Number.isFinite(n))
      ? new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]))
      : new Date();

  if (preset === '1y') {
    const year = baseDate.getUTCFullYear() + 1;
    const month = baseDate.getUTCMonth();
    const day = baseDate.getUTCDate();
    const lastDayOfMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const target = new Date(Date.UTC(year, month, Math.min(day, lastDayOfMonth)));
    return target.toISOString().slice(0, 10);
  }

  const daysToAdd =
    preset === '30d'
      ? 30
      : Math.max(1, Math.min(3650, Math.floor(Number.isFinite(customDays) ? customDays : 30)));
  const target = new Date(baseDate.getTime() + daysToAdd * 24 * 60 * 60 * 1000);
  return target.toISOString().slice(0, 10);
}

/**
 * Infers which validity preset matches a given issueDate -> validUntil pair.
 */
export function inferValidityPreset(
  issueDateIso: string,
  validUntilIso: string
): { preset: ValidityPresetOption; days: number } {
  if (!issueDateIso || !validUntilIso) {
    return { preset: '30d', days: 30 };
  }
  if (validUntilIso === computeValidUntilDate(issueDateIso, '30d')) {
    return { preset: '30d', days: 30 };
  }
  if (validUntilIso === computeValidUntilDate(issueDateIso, '1y')) {
    return { preset: '1y', days: 365 };
  }
  const start = Date.parse(`${issueDateIso}T00:00:00Z`);
  const end = Date.parse(`${validUntilIso}T00:00:00Z`);
  if (Number.isFinite(start) && Number.isFinite(end)) {
    const diffDays = Math.max(1, Math.round((end - start) / (24 * 60 * 60 * 1000)));
    return { preset: 'custom', days: diffDays };
  }
  return { preset: 'custom', days: 30 };
}

/**
 * Merges centralized Global Document Defaults -> Template Preset -> Per-Document Overrides.
 * Global Settings establish the baseline; per-document Builder overrides always win cleanly
 * without mutating global settings.
 */
export function buildMergedPresetConfig(
  presetConfig: PresetLayoutConfig,
  globalDefaults?: GlobalDocumentDefaults | null,
  documentOverrides?: Partial<PresetLayoutConfig> | null
): PresetLayoutConfig {
  const norm = normalizeGlobalDocumentDefaults(globalDefaults);
  const style = norm.layoutStyling;

  // Apply non-empty global styling defaults over base preset defaults,
  // while letting per-document overrides win cleanly.
  const globalOverlay: Partial<PresetLayoutConfig> = {
    headerBannerStyle: style.headerBannerStyle,
    paperFrameStyle: style.paperFrameStyle,
    fontFamily: style.fontFamily,
    tableStyle: style.tableStyle,
    layoutDensity: style.layoutDensity,
    cornerStyle: style.cornerStyle,
    textAlignment: style.textAlignment,
    typographyScale: style.typographyScale,
    paperPaddingPx: style.paperPaddingPx,
    ...(style.accentColorOverride ? { accentColorOverride: style.accentColorOverride } : {}),
    ...(style.secondaryColorOverride ? { secondaryColorOverride: style.secondaryColorOverride } : {}),
    ...(style.paperBgColor ? { paperBgColor: style.paperBgColor } : {}),
    ...(style.tableHeaderBgOverride ? { tableHeaderBgOverride: style.tableHeaderBgOverride } : {}),
    ...(style.textColorOverride ? { textColorOverride: style.textColorOverride } : {}),
    ...(style.footerDisclaimer ? { footerDisclaimer: style.footerDisclaimer } : {}),
    ...(typeof style.showBankDetails === 'boolean' && style.showBankDetails
      ? { showBankDetails: true }
      : {}),
    ...(typeof style.showItemNumbers === 'boolean' ? { showItemNumbers: style.showItemNumbers } : {}),
    ...(typeof style.showProductThumbnails === 'boolean' && style.showProductThumbnails
      ? { showProductThumbnails: true }
      : {}),
    productThumbnailSize: normalizeProductThumbnailSize(style.productThumbnailSize),
    ...(typeof style.showSkuColumn === 'boolean' ? { showSkuColumn: style.showSkuColumn } : {}),
    ...(typeof style.showItemDescription === 'boolean'
      ? { showItemDescription: style.showItemDescription }
      : {}),
    ...(typeof style.showItemQuantity === 'boolean'
      ? { showItemQuantity: style.showItemQuantity }
      : {}),
    ...(typeof style.showItemUnit === 'boolean' ? { showItemUnit: style.showItemUnit } : {}),
    ...(typeof style.showItemUnitPrice === 'boolean'
      ? { showItemUnitPrice: style.showItemUnitPrice }
      : {}),
    ...(typeof style.showDiscountColumn === 'boolean' && style.showDiscountColumn
      ? { showDiscountColumn: true }
      : {}),
    ...(typeof style.showItemLineTotal === 'boolean'
      ? { showItemLineTotal: style.showItemLineTotal }
      : {}),
    ...(typeof style.showFinancialSummary === 'boolean'
      ? { showFinancialSummary: style.showFinancialSummary }
      : {}),
    ...(typeof style.showCommercialSpecsRow === 'boolean'
      ? { showCommercialSpecsRow: style.showCommercialSpecsRow }
      : {}),
    ...(typeof style.showNotesBlock === 'boolean' ? { showNotesBlock: style.showNotesBlock } : {}),
    ...(typeof style.showClientAddressBlock === 'boolean'
      ? { showClientAddressBlock: style.showClientAddressBlock }
      : {}),
    ...(typeof style.showCompanyContactHeader === 'boolean'
      ? { showCompanyContactHeader: style.showCompanyContactHeader }
      : {}),
    ...(typeof style.showQuoteValidityBadge === 'boolean'
      ? { showQuoteValidityBadge: style.showQuoteValidityBadge }
      : {}),
    ...(typeof style.showQuoteAcceptanceBox === 'boolean'
      ? { showQuoteAcceptanceBox: style.showQuoteAcceptanceBox }
      : {}),
    ...(style.invoicePaymentStamp ? { invoicePaymentStamp: style.invoicePaymentStamp } : {}),
    ...(typeof style.showInvoiceDueHighlight === 'boolean'
      ? { showInvoiceDueHighlight: style.showInvoiceDueHighlight }
      : {}),
    ...(typeof style.showInvoiceRemittanceStrip === 'boolean'
      ? { showInvoiceRemittanceStrip: style.showInvoiceRemittanceStrip }
      : {}),
    ...(typeof style.showNoticeRecipientBlock === 'boolean'
      ? { showNoticeRecipientBlock: style.showNoticeRecipientBlock }
      : {}),
    ...(style.noticeSubjectStyle ? { noticeSubjectStyle: style.noticeSubjectStyle } : {}),
    ...(style.noticeCategoryBadge ? { noticeCategoryBadge: style.noticeCategoryBadge } : {}),
    ...(style.noticeLineSpacing ? { noticeLineSpacing: style.noticeLineSpacing } : {}),
    ...(style.noticeItemsLayout ? { noticeItemsLayout: style.noticeItemsLayout } : {}),
    ...(typeof style.showNoticeItemsTotal === 'boolean'
      ? { showNoticeItemsTotal: style.showNoticeItemsTotal }
      : {}),
  };

  const docOv = documentOverrides || {};

  return {
    ...presetConfig,
    ...globalOverlay,
    ...docOv,
    logoTransform: {
      ...presetConfig.logoTransform,
      ...(docOv.logoTransform || {}),
    },
    watermarkTransform: {
      ...presetConfig.watermarkTransform,
      ...(docOv.watermarkTransform || {}),
    },
    bottomBorderTransform: {
      ...presetConfig.bottomBorderTransform,
      ...(docOv.bottomBorderTransform || {}),
    },
    sealTransform: {
      ...(presetConfig.sealTransform || { x: 0, y: 0, scale: 1, rotation: 0, opacity: 0.92 }),
      ...(docOv.sealTransform || {}),
    },
    sectionLabels: {
      ...DEFAULT_SECTION_LABELS,
      ...(presetConfig.sectionLabels || {}),
      ...(norm.sectionLabels || {}),
      ...(docOv.sectionLabels || {}),
    },
  };
}

export function resolveEffectiveBankDetails(
  quotationBankDetails?: BankDetailsConfig | null,
  globalDefaults?: GlobalDocumentDefaults | null
): BankDetailsConfig {
  const norm = normalizeGlobalDocumentDefaults(globalDefaults);
  if (quotationBankDetails) {
    return {
      ...norm.bankDetails,
      ...quotationBankDetails,
    };
  }
  return { ...norm.bankDetails };
}

/**
 * Checks whether a quotation has per-document overrides for any centralized section.
 */
export function hasPerDocumentOverrides(
  quotation: Quotation,
  globalDefaults?: GlobalDocumentDefaults | null
): {
  hasCustomLabels: boolean;
  hasCustomStyling: boolean;
  hasCustomBank: boolean;
} {
  const ov = quotation.payload.presetOverrides || {};
  const norm = normalizeGlobalDocumentDefaults(globalDefaults);

  const hasCustomLabels = Boolean(
    ov.sectionLabels &&
      Object.entries(ov.sectionLabels).some(
        ([k, v]) => v !== undefined && v !== norm.sectionLabels[k as keyof SectionLabelsMap]
      )
  );

  const stylingKeys: Array<keyof GlobalLayoutStyleDefaults> = [
    'headerBannerStyle',
    'paperFrameStyle',
    'fontFamily',
    'tableStyle',
    'layoutDensity',
    'cornerStyle',
    'accentColorOverride',
    'secondaryColorOverride',
    'paperBgColor',
    'tableHeaderBgOverride',
    'textColorOverride',
    'textAlignment',
    'typographyScale',
    'paperPaddingPx',
    'showItemNumbers',
    'showProductThumbnails',
    'productThumbnailSize',
    'showSkuColumn',
    'showItemDescription',
    'showItemQuantity',
    'showItemUnit',
    'showItemUnitPrice',
    'showItemLineTotal',
    'showFinancialSummary',
    'showCommercialSpecsRow',
    'showNotesBlock',
    'showClientAddressBlock',
    'showCompanyContactHeader',
    'showQuoteValidityBadge',
    'showQuoteAcceptanceBox',
    'invoicePaymentStamp',
    'showInvoiceDueHighlight',
    'showInvoiceRemittanceStrip',
    'showNoticeRecipientBlock',
    'noticeSubjectStyle',
    'noticeCategoryBadge',
    'noticeLineSpacing',
    'noticeItemsLayout',
    'showNoticeItemsTotal',
  ];
  const hasCustomStyling = stylingKeys.some(
    (k) => ov[k] !== undefined && ov[k] !== norm.layoutStyling[k]
  );

  const hasCustomBank = Boolean(
    quotation.payload.bankDetails &&
      JSON.stringify(quotation.payload.bankDetails) !== JSON.stringify(norm.bankDetails)
  );

  return { hasCustomLabels, hasCustomStyling, hasCustomBank };
}
