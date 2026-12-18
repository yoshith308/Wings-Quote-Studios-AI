import type { DocumentMode, PresetLayoutConfig } from '../types';

export interface ResolvedItemVisibility {
  showItemNumbers: boolean;
  showProductThumbnails: boolean;
  showSkuColumn: boolean;
  showItemDescription: boolean;
  showItemQuantity: boolean;
  showItemUnit: boolean;
  showItemUnitPrice: boolean;
  showDiscountColumn: boolean;
  showItemLineTotal: boolean;
  showFinancialSummary: boolean;
  /** True when either quantity or unit should be shown in the Qty/Unit column */
  showQtyOrUnitColumn: boolean;
  /** True when at least one monetary column (unit price or line total) is visible */
  hasAnyPriceColumn: boolean;
  /** Exact number of visible columns for Quote/Invoice/Notice table colSpan math */
  tableColumnCount: number;
}

export type NoticeSubjectStyle =
  | 'accent-left'
  | 'tinted-card'
  | 'minimal-underline'
  | 'solid-banner';

export type NoticeLineSpacing = 'compact' | 'comfortable' | 'relaxed';
export type NoticeItemsLayout = 'cards' | 'table';
export type InvoicePaymentStamp = 'none' | 'UNPAID' | 'PAID' | 'PARTIAL' | 'OVERDUE' | 'PROFORMA';

export interface WorkspaceQuickPreset {
  id: string;
  label: string;
  description: string;
  patch: Partial<PresetLayoutConfig>;
}

/**
 * Resolves all granular item-level and column visibility settings cleanly with
 * backward-compatible defaults across Quotation, Invoice, and Notice workspaces.
 */
export function resolveItemVisibility(
  config: Partial<PresetLayoutConfig>,
  mode: DocumentMode
): ResolvedItemVisibility {
  const showItemNumbers = config.showItemNumbers !== false;
  const showProductThumbnails = Boolean(config.showProductThumbnails);
  const showSkuColumn = config.showSkuColumn !== false;
  const showItemDescription = config.showItemDescription !== false;
  const showItemQuantity = config.showItemQuantity !== false;
  const showItemUnit = config.showItemUnit !== false;
  const showItemUnitPrice = config.showItemUnitPrice !== false;
  const showDiscountColumn =
    mode === 'note' ? Boolean(config.showDiscountColumn) : Boolean(config.showDiscountColumn);
  const showItemLineTotal = config.showItemLineTotal !== false;
  const showFinancialSummary = config.showFinancialSummary !== false;

  const showQtyOrUnitColumn = showItemQuantity || showItemUnit;
  const hasAnyPriceColumn = showItemUnitPrice || showItemLineTotal;

  // Base 1 column is always Item & Specification
  const tableColumnCount =
    1 +
    (showItemNumbers ? 1 : 0) +
    (showProductThumbnails ? 1 : 0) +
    (showQtyOrUnitColumn ? 1 : 0) +
    (showItemUnitPrice ? 1 : 0) +
    (showDiscountColumn ? 1 : 0) +
    (showItemLineTotal ? 1 : 0);

  return {
    showItemNumbers,
    showProductThumbnails,
    showSkuColumn,
    showItemDescription,
    showItemQuantity,
    showItemUnit,
    showItemUnitPrice,
    showDiscountColumn,
    showItemLineTotal,
    showFinancialSummary,
    showQtyOrUnitColumn,
    hasAnyPriceColumn,
    tableColumnCount,
  };
}

/**
 * Formats the Qty / Unit cell cleanly based on which sub-details are enabled.
 */
export function formatItemQtyUnitDisplay(
  quantity: number,
  unit: string,
  visibility: Pick<ResolvedItemVisibility, 'showItemQuantity' | 'showItemUnit'>
): string {
  const cleanUnit = (unit || '').trim();
  if (visibility.showItemQuantity && visibility.showItemUnit) {
    return cleanUnit ? `${quantity} ${cleanUnit}` : String(quantity);
  }
  if (visibility.showItemQuantity) {
    return String(quantity);
  }
  if (visibility.showItemUnit) {
    return cleanUnit || '—';
  }
  return '';
}

/**
 * Determines whether the currency metadata line should appear in the A4 document header.
 * In Notice mode, hides currency when there are no items or all price columns are disabled.
 */
export function shouldShowHeaderCurrency(
  mode: DocumentMode,
  visibility: Pick<ResolvedItemVisibility, 'hasAnyPriceColumn'>,
  itemCount: number
): boolean {
  if (mode === 'note') {
    return itemCount > 0 && visibility.hasAnyPriceColumn;
  }
  return visibility.hasAnyPriceColumn;
}

/**
 * Detects legacy/default Quotation validity & ownership disclaimers that should
 * never appear on standalone Note documents unless explicitly replaced with custom Note copy.
 */
export function isDefaultQuotationFooterDisclaimer(text?: string | null): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed) return false;
  return /this quotation is valid for/i.test(trimmed);
}

/**
 * Resolves the A4 footer disclaimer text by workspace mode:
 * - Note mode: NEVER falls back to global Quotation preset or branding footers, and suppresses
 *   legacy default quotation validity disclaimers ("This quotation is valid for ..."). Renders
 *   only an explicit custom disclaimer entered for that Note.
 * - Quotation & Invoice modes: preserves normal payload -> preset -> custom branding fallback.
 */
export function resolveDocumentFooterDisclaimer(params: {
  mode: DocumentMode;
  showFooterDisclaimer: boolean;
  payloadFooterDisclaimer?: string;
  presetFooterDisclaimer?: string;
  customFooterText?: string;
}): string {
  if (!params.showFooterDisclaimer) return '';

  if (params.mode === 'note') {
    const explicit = (params.payloadFooterDisclaimer || '').trim();
    if (!explicit || isDefaultQuotationFooterDisclaimer(explicit)) {
      return '';
    }
    return explicit;
  }

  return (
    params.payloadFooterDisclaimer?.trim() ||
    params.presetFooterDisclaimer?.trim() ||
    params.customFooterText?.trim() ||
    ''
  );
}

/**
 * Resolves the A4 document header title per workspace mode, upgrading untouched
 * legacy 'OFFICIAL NOTICE' titles to 'OFFICIAL NOTE' while preserving custom user titles.
 */
export function resolveDocumentDisplayTitle(
  mode: DocumentMode,
  payloadTitle?: string,
  presetTitle?: string
): string {
  const rawPayload = (payloadTitle || '').trim();
  const rawPreset = (presetTitle || '').trim();

  if (mode === 'invoice') {
    return rawPayload || 'INVOICE';
  }
  if (mode === 'note') {
    if (!rawPayload || rawPayload.toUpperCase() === 'OFFICIAL NOTICE') {
      return 'OFFICIAL NOTE';
    }
    return rawPayload;
  }
  return rawPayload || rawPreset || 'QUOTATION';
}

/**
 * Returns a workspace-appropriate default status ribbon text when no custom text is set.
 */
export function resolveDefaultStatusRibbonText(
  mode: DocumentMode,
  customText?: string
): string {
  const trimmed = (customText || '').trim();
  if (trimmed) {
    if (mode === 'note' && trimmed.toUpperCase() === 'OFFICIAL NOTICE') {
      return 'OFFICIAL NOTE';
    }
    return trimmed;
  }
  if (mode === 'invoice') return 'TAX INVOICE';
  if (mode === 'note') return 'OFFICIAL NOTE';
  return 'OFFICIAL QUOTE';
}

/**
 * Resolves Notice body line-height and paragraph spacing classes from Notice settings + layout density.
 */
export function resolveNoticeTypographyClasses(
  lineSpacing: NoticeLineSpacing = 'comfortable',
  density: 'compact' | 'balanced' | 'executive' = 'balanced'
): {
  lineHeightClass: string;
  paragraphGapClass: string;
  itemRowPadClass: string;
} {
  const lineHeightClass =
    lineSpacing === 'compact'
      ? 'leading-[1.45]'
      : lineSpacing === 'relaxed'
        ? 'leading-[1.82]'
        : 'leading-[1.58]';

  const paragraphGapClass =
    density === 'compact'
      ? 'space-y-2'
      : density === 'executive'
        ? 'space-y-3.5'
        : 'space-y-2.5';

  const itemRowPadClass =
    density === 'compact'
      ? 'px-3 py-1.5'
      : density === 'executive'
        ? 'px-4 py-3.5'
        : 'px-3.5 py-2.5';

  return { lineHeightClass, paragraphGapClass, itemRowPadClass };
}

/**
 * Maps textAlignment ('left' | 'center' | 'right') to Tailwind alignment utility class.
 */
export function resolveTextAlignmentClass(alignment?: 'left' | 'center' | 'right'): string {
  if (alignment === 'center') return 'text-center';
  if (alignment === 'right') return 'text-right';
  return 'text-left';
}

/**
 * Curated 1-click customization presets tailored specifically for Quotation, Invoice, and Notice workspaces.
 */
export const WORKSPACE_QUICK_PRESETS: Record<DocumentMode, ReadonlyArray<WorkspaceQuickPreset>> = {
  quotation: [
    {
      id: 'quote-full-commercial',
      label: 'Full Commercial',
      description: 'Show qty, unit, price, line total & grand totals',
      patch: {
        showItemNumbers: true,
        showSkuColumn: true,
        showItemDescription: true,
        showItemQuantity: true,
        showItemUnit: true,
        showItemUnitPrice: true,
        showItemLineTotal: true,
        showFinancialSummary: true,
        showCommercialSpecsRow: true,
      },
    },
    {
      id: 'quote-rate-card',
      label: 'Unit Rate Card',
      description: 'Show unit prices only (hide qty, line totals & grand total)',
      patch: {
        showItemNumbers: true,
        showSkuColumn: true,
        showItemDescription: true,
        showItemQuantity: false,
        showItemUnit: true,
        showItemUnitPrice: true,
        showDiscountColumn: false,
        showItemLineTotal: false,
        showFinancialSummary: false,
      },
    },
    {
      id: 'quote-spec-sheet',
      label: 'Spec Sheet (No Prices)',
      description: 'Hide all prices & totals; show specs, qty & thumbnails',
      patch: {
        showItemNumbers: true,
        showProductThumbnails: true,
        showSkuColumn: true,
        showItemDescription: true,
        showItemQuantity: true,
        showItemUnit: true,
        showItemUnitPrice: false,
        showDiscountColumn: false,
        showItemLineTotal: false,
        showFinancialSummary: false,
      },
    },
    {
      id: 'quote-executive-signoff',
      label: 'Executive Sign-Off',
      description: 'Clean pricing table with validity callout & client PO acceptance box',
      patch: {
        showItemNumbers: true,
        showSkuColumn: false,
        showItemDescription: true,
        showItemQuantity: true,
        showItemUnit: true,
        showItemUnitPrice: true,
        showItemLineTotal: true,
        showFinancialSummary: true,
        showQuoteValidityBadge: true,
        showQuoteAcceptanceBox: true,
      },
    },
  ],
  invoice: [
    {
      id: 'invoice-tax-standard',
      label: 'Standard Invoice',
      description: 'Full columns with prices, totals & bank wire details',
      patch: {
        showItemNumbers: true,
        showSkuColumn: true,
        showItemDescription: true,
        showItemQuantity: true,
        showItemUnit: true,
        showItemUnitPrice: true,
        showItemLineTotal: true,
        showFinancialSummary: true,
        showBankDetails: true,
      },
    },
    {
      id: 'invoice-delivery-challan',
      label: 'Delivery Challan',
      description: 'Hide prices & totals; keep qty, unit & item specs',
      patch: {
        showItemNumbers: true,
        showSkuColumn: true,
        showItemDescription: true,
        showItemQuantity: true,
        showItemUnit: true,
        showItemUnitPrice: false,
        showDiscountColumn: false,
        showItemLineTotal: false,
        showFinancialSummary: false,
        showInvoiceRemittanceStrip: false,
      },
    },
    {
      id: 'invoice-remittance-pro',
      label: 'B2B Remittance',
      description: 'Full invoice with payment stamp & remittance tear-off slip',
      patch: {
        showItemNumbers: true,
        showItemQuantity: true,
        showItemUnit: true,
        showItemUnitPrice: true,
        showItemLineTotal: true,
        showFinancialSummary: true,
        showBankDetails: true,
        showInvoiceRemittanceStrip: true,
        showInvoiceDueHighlight: true,
      },
    },
    {
      id: 'invoice-proforma',
      label: 'Proforma Invoice',
      description: 'Marks PROFORMA stamp with due date highlight & bank details',
      patch: {
        showItemNumbers: true,
        showItemQuantity: true,
        showItemUnit: true,
        showItemUnitPrice: true,
        showItemLineTotal: true,
        showFinancialSummary: true,
        showBankDetails: true,
        invoicePaymentStamp: 'PROFORMA',
        showInvoiceDueHighlight: true,
        showInvoiceRemittanceStrip: false,
      },
    },
  ],
  note: [
    {
      id: 'notice-catalog-showcase',
      label: 'Product Showcase',
      description: 'Show images, SKU & specs; hide prices & quantities',
      patch: {
        noticeItemsLayout: 'cards',
        showProductThumbnails: true,
        showItemNumbers: false,
        showSkuColumn: true,
        showItemDescription: true,
        showItemQuantity: false,
        showItemUnit: false,
        showItemUnitPrice: false,
        showItemLineTotal: false,
        showNoticeItemsTotal: false,
      },
    },
    {
      id: 'notice-price-revision',
      label: 'Price Revision',
      description: 'Structured table showing SKU, unit & new unit prices',
      patch: {
        noticeItemsLayout: 'table',
        showItemNumbers: true,
        showProductThumbnails: false,
        showSkuColumn: true,
        showItemDescription: true,
        showItemQuantity: false,
        showItemUnit: true,
        showItemUnitPrice: true,
        showItemLineTotal: false,
        showNoticeItemsTotal: false,
        noticeCategoryBadge: 'PRICE REVISION',
      },
    },
    {
      id: 'notice-dispatch-manifest',
      label: 'Dispatch List',
      description: 'Qty & unit counts only with no pricing details',
      patch: {
        noticeItemsLayout: 'table',
        showItemNumbers: true,
        showProductThumbnails: true,
        showSkuColumn: true,
        showItemDescription: true,
        showItemQuantity: true,
        showItemUnit: true,
        showItemUnitPrice: false,
        showItemLineTotal: false,
        showNoticeItemsTotal: false,
        noticeCategoryBadge: 'DISPATCH UPDATE',
      },
    },
    {
      id: 'notice-full-priced',
      label: 'Full Priced Note',
      description: 'Show qty, unit, price, line total & summary total',
      patch: {
        noticeItemsLayout: 'table',
        showItemNumbers: true,
        showProductThumbnails: true,
        showSkuColumn: true,
        showItemDescription: true,
        showItemQuantity: true,
        showItemUnit: true,
        showItemUnitPrice: true,
        showItemLineTotal: true,
        showNoticeItemsTotal: true,
      },
    },
  ],
};
