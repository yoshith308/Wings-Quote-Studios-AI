import React, { useState } from 'react';
import {
  Check,
  Columns3,
  FileSpreadsheet,
  Image as ImageIcon,
  LayoutGrid,
  LayoutList,
  Receipt,
  Sparkles,
  Stamp,
  ScrollText,
} from 'lucide-react';
import type { DocumentMode, PresetLayoutConfig, ProductThumbnailSize } from '../types';
import {
  normalizeProductThumbnailSize,
  PRODUCT_THUMBNAIL_SIZE_OPTIONS,
} from '../utils/documentSettings';
import {
  WORKSPACE_QUICK_PRESETS,
  resolveItemVisibility,
  type InvoicePaymentStamp,
  type NoticeLineSpacing,
  type NoticeSubjectStyle,
} from '../utils/workspaceCustomization';
import { LiquidToggleSwitch } from './LiquidToggleSwitch';
import { InfoTooltip } from './InfoTooltip';

interface WorkspaceCustomizationPanelProps {
  mode: DocumentMode;
  mergedConfig: PresetLayoutConfig;
  isDarkTheme: boolean;
  onUpdateOverride: (patch: Partial<PresetLayoutConfig>, label: string) => void;
  defaultThumbnailSize?: ProductThumbnailSize;
  onSetDefaultThumbnailSize?: (size: ProductThumbnailSize) => Promise<void> | void;
}

const NOTICE_CATEGORY_SUGGESTIONS = [
  '',
  'OFFICIAL NOTE',
  'PRICE REVISION',
  'DISPATCH UPDATE',
  'URGENT ADVISORY',
  'POLICY UPDATE',
  'HOLIDAY SCHEDULE',
] as const;

const INVOICE_STAMP_OPTIONS: ReadonlyArray<{
  value: InvoicePaymentStamp;
  label: string;
  activeClass: string;
}> = [
  {
    value: 'none',
    label: 'None',
    activeClass: 'bg-slate-600 text-white border-slate-600',
  },
  {
    value: 'UNPAID',
    label: 'Unpaid',
    activeClass: 'bg-slate-700 text-white border-slate-700',
  },
  {
    value: 'PAID',
    label: 'Paid',
    activeClass: 'bg-emerald-600 text-white border-emerald-600',
  },
  {
    value: 'PARTIAL',
    label: 'Partial',
    activeClass: 'bg-amber-600 text-white border-amber-600',
  },
  {
    value: 'OVERDUE',
    label: 'Overdue',
    activeClass: 'bg-rose-600 text-white border-rose-600',
  },
  {
    value: 'PROFORMA',
    label: 'Proforma',
    activeClass: 'bg-sky-600 text-white border-sky-600',
  },
];

export const WorkspaceCustomizationPanel: React.FC<WorkspaceCustomizationPanelProps> = ({
  mode,
  mergedConfig,
  isDarkTheme,
  onUpdateOverride,
  defaultThumbnailSize = 'md',
  onSetDefaultThumbnailSize,
}) => {
  const [savingDefaultThumb, setSavingDefaultThumb] = useState(false);
  const itemVis = resolveItemVisibility(mergedConfig, mode);
  const quickPresets = WORKSPACE_QUICK_PRESETS[mode];
  const currentThumbSize = normalizeProductThumbnailSize(mergedConfig.productThumbnailSize);
  const savedDefaultThumbSize = normalizeProductThumbnailSize(defaultThumbnailSize);
  const isCurrentThumbDefault = currentThumbSize === savedDefaultThumbSize;

  const modeTitle =
    mode === 'note'
      ? 'Note Studio Customizations'
      : mode === 'invoice'
        ? 'Invoice Studio Customizations'
        : 'Quotation Studio Customizations';

  const handleToggleAllPrices = () => {
    const turningOn = !itemVis.hasAnyPriceColumn;
    onUpdateOverride(
      {
        showItemUnitPrice: turningOn,
        showItemLineTotal: turningOn,
        showDiscountColumn: turningOn ? mergedConfig.showDiscountColumn : false,
        ...(mode === 'note'
          ? { showNoticeItemsTotal: turningOn }
          : { showFinancialSummary: turningOn }),
      },
      turningOn ? 'Show all item prices' : 'Hide all item prices'
    );
  };

  const itemVisibilityRows: Array<{
    key: keyof PresetLayoutConfig;
    label: string;
    checked: boolean;
  }> = [
    { key: 'showItemUnitPrice', label: 'Unit Price', checked: itemVis.showItemUnitPrice },
    { key: 'showItemQuantity', label: 'Quantity (Qty)', checked: itemVis.showItemQuantity },
    { key: 'showItemUnit', label: 'Unit Label', checked: itemVis.showItemUnit },
    { key: 'showItemLineTotal', label: 'Line Total', checked: itemVis.showItemLineTotal },
    { key: 'showItemDescription', label: 'Description', checked: itemVis.showItemDescription },
    { key: 'showSkuColumn', label: 'SKU Code', checked: itemVis.showSkuColumn },
    { key: 'showItemNumbers', label: 'Row #', checked: itemVis.showItemNumbers },
    { key: 'showProductThumbnails', label: 'Thumbnails', checked: itemVis.showProductThumbnails },
    { key: 'showDiscountColumn', label: 'Discount %', checked: itemVis.showDiscountColumn },
    ...(mode === 'note'
      ? [
          {
            key: 'showNoticeItemsTotal' as keyof PresetLayoutConfig,
            label: 'Total Summary Bar',
            checked: Boolean(mergedConfig.showNoticeItemsTotal),
          },
        ]
      : [
          {
            key: 'showFinancialSummary' as keyof PresetLayoutConfig,
            label: 'Financial Totals Box',
            checked: itemVis.showFinancialSummary,
          },
        ]),
  ];

  const currentSubjectStyle: NoticeSubjectStyle = mergedConfig.noticeSubjectStyle || 'accent-left';
  const currentLineSpacing: NoticeLineSpacing = mergedConfig.noticeLineSpacing || 'comfortable';
  const currentNoticeLayout = mergedConfig.noticeItemsLayout || 'cards';
  const currentInvoiceStamp: InvoicePaymentStamp = mergedConfig.invoicePaymentStamp || 'none';

  return (
    <div
      data-testid="workspace-customization-panel"
      data-workspace-mode={mode}
      className="space-y-3.5 pt-2 border-t border-slate-900/10 dark:border-sky-200/15"
    >
      {/* 1. Quick 1-Click Workspace Layout Presets */}
      <div className="p-3.5 rounded-2xl bg-white/45 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              1-Click {mode === 'note' ? 'Note' : mode === 'invoice' ? 'Invoice' : 'Quote'} Layouts
            </p>
          </div>
          <InfoTooltip
            title="Quick Workspace Layouts"
            content="Instantly switch column visibility and layout blocks tailored for this document type — e.g. hiding prices for a Delivery Challan, Dispatch List, or Product Showcase."
            isDark={isDarkTheme}
            testId="info-workspace-quick-presets"
          />
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {quickPresets.map((qp) => (
            <button
              key={qp.id}
              type="button"
              data-testid={`workspace-quick-preset-${qp.id}`}
              onClick={() => onUpdateOverride(qp.patch, `Applied ${qp.label} layout`)}
              className="text-left px-2.5 py-2 rounded-xl bg-white/60 dark:bg-slate-950/45 hover:bg-sky-500/12 border border-slate-900/10 dark:border-sky-200/15 hover:border-sky-500/45 transition-colors cursor-pointer"
            >
              <span className="block text-[11px] font-semibold text-slate-800 dark:text-slate-100 leading-tight">
                {qp.label}
              </span>
              <span className="block text-[9.5px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                {qp.description}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* 2. Granular Item Columns & Detail Visibility (Price, Qty, Unit, Total, Description, etc.) */}
      <div
        data-testid="item-detail-visibility-panel"
        className="p-3.5 rounded-2xl bg-white/45 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Columns3 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              Item Details &amp; Column Visibility
            </p>
          </div>
          <button
            type="button"
            data-testid="toggle-all-item-prices-btn"
            onClick={handleToggleAllPrices}
            className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold border transition-colors cursor-pointer ${
              itemVis.hasAnyPriceColumn
                ? 'bg-sky-500/12 text-sky-800 dark:text-sky-200 border-sky-500/30 hover:bg-sky-500/20'
                : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/35 hover:bg-amber-500/25'
            }`}
          >
            {itemVis.hasAnyPriceColumn ? 'Hide All Prices' : 'Show Prices'}
          </button>
        </div>
        <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
          Enable or disable Price, Qty, Unit, Line Total, Description, SKU, and Thumbnails on your{' '}
          {mode === 'note' ? 'Note' : mode === 'invoice' ? 'Invoice' : 'Quotation'}.
        </p>

        <div className="grid grid-cols-2 gap-1.5">
          {itemVisibilityRows.map((row) => (
            <div
              key={String(row.key)}
              data-testid={`item-vis-toggle-${String(row.key)}`}
              className="px-2.5 py-2 rounded-xl bg-white/55 dark:bg-slate-950/40 border border-white/70 dark:border-sky-200/10"
            >
              <LiquidToggleSwitch
                checked={row.checked}
                onChange={(next) => onUpdateOverride({ [row.key]: next }, `${row.label} visibility`)}
                label={row.label}
                size="sm"
              />
            </div>
          ))}
        </div>

        {/* Item Image / Thumbnail Size Selector + 1-Click Persistent Default */}
        <div
          data-testid="item-thumbnail-size-control"
          className="pt-2.5 mt-1 border-t border-slate-900/10 dark:border-sky-200/15 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Item Image Size
              </span>
            </div>
            {onSetDefaultThumbnailSize && (
              <button
                type="button"
                data-testid="set-default-thumbnail-size-btn"
                disabled={isCurrentThumbDefault || savingDefaultThumb}
                onClick={async () => {
                  if (isCurrentThumbDefault || savingDefaultThumb) return;
                  setSavingDefaultThumb(true);
                  try {
                    await onSetDefaultThumbnailSize(currentThumbSize);
                  } finally {
                    setSavingDefaultThumb(false);
                  }
                }}
                title={
                  isCurrentThumbDefault
                    ? 'Current image size is saved as your global default across Quotes, Invoices & Notes'
                    : 'Save this image size as your persistent default for all future Quotes, Invoices & Notes'
                }
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold border transition-colors ${
                  isCurrentThumbDefault
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 cursor-default'
                    : 'bg-sky-500/12 hover:bg-sky-500/20 text-sky-800 dark:text-sky-200 border-sky-500/30 cursor-pointer'
                }`}
              >
                {isCurrentThumbDefault ? (
                  <>
                    <Check className="w-3 h-3" />
                    <span>Default</span>
                  </>
                ) : (
                  <span>{savingDefaultThumb ? 'Saving…' : 'Set as Default'}</span>
                )}
              </button>
            )}
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {PRODUCT_THUMBNAIL_SIZE_OPTIONS.map((opt) => {
              const active = currentThumbSize === opt.size;
              return (
                <button
                  key={opt.size}
                  type="button"
                  data-testid={`item-thumb-size-${opt.size}`}
                  title={`${opt.label} (${opt.description})`}
                  onClick={() =>
                    onUpdateOverride(
                      { productThumbnailSize: opt.size },
                      `Item image size: ${opt.label} (${opt.px}px)`
                    )
                  }
                  className={`px-2 py-1.5 rounded-xl border text-center transition-colors cursor-pointer ${
                    active
                      ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                      : 'bg-white/60 dark:bg-slate-950/45 text-slate-700 dark:text-slate-200 border-slate-900/10 dark:border-sky-200/15 hover:border-sky-500/40'
                  }`}
                >
                  <span className="block text-[11px] font-bold leading-tight">
                    {opt.shortLabel}
                  </span>
                  <span
                    className={`block text-[9px] font-mono-num leading-tight mt-0.5 ${
                      active ? 'text-sky-100' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {opt.px}px
                  </span>
                </button>
              );
            })}
          </div>
          {!itemVis.showProductThumbnails && (
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              Enable <span className="font-semibold">Thumbnails</span> above to display item photos on this document.
            </p>
          )}
        </div>
      </div>

      {/* 3. Workspace-Specific Studio Controls */}
      <div
        data-testid="workspace-specific-controls"
        className="p-3.5 rounded-2xl bg-sky-500/6 dark:bg-sky-500/10 border border-sky-500/20 space-y-3"
      >
        <div className="flex items-center gap-1.5">
          {mode === 'note' ? (
            <ScrollText className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
          ) : mode === 'invoice' ? (
            <Receipt className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
          ) : (
            <FileSpreadsheet className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
          )}
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">{modeTitle}</p>
        </div>

        {mode === 'note' && (
          <div className="space-y-3">
            {/* Note Items Presentation: Cards vs Structured Table */}
            <div>
              <span className="block text-[10.5px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Note Items Display Mode
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-testid="notice-items-layout-cards"
                  onClick={() =>
                    onUpdateOverride({ noticeItemsLayout: 'cards' }, 'Note items card layout')
                  }
                  className={`px-2.5 py-2 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1.5 border transition-colors cursor-pointer ${
                    currentNoticeLayout === 'cards'
                      ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                      : 'bg-white/60 dark:bg-slate-900/50 text-slate-700 dark:text-slate-200 border-slate-900/10 dark:border-sky-200/15'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Showcase Cards</span>
                </button>
                <button
                  type="button"
                  data-testid="notice-items-layout-table"
                  onClick={() =>
                    onUpdateOverride({ noticeItemsLayout: 'table' }, 'Note items table layout')
                  }
                  className={`px-2.5 py-2 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1.5 border transition-colors cursor-pointer ${
                    currentNoticeLayout === 'table'
                      ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                      : 'bg-white/60 dark:bg-slate-900/50 text-slate-700 dark:text-slate-200 border-slate-900/10 dark:border-sky-200/15'
                  }`}
                >
                  <LayoutList className="w-3.5 h-3.5" />
                  <span>Structured Table</span>
                </button>
              </div>
            </div>

            {/* Subject Banner Style */}
            <div>
              <span className="block text-[10.5px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Subject Banner Style
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ['accent-left', 'Accent Left Bar'],
                    ['tinted-card', 'Tinted Card'],
                    ['minimal-underline', 'Minimal Underline'],
                    ['solid-banner', 'Solid Header Band'],
                  ] as ReadonlyArray<[NoticeSubjectStyle, string]>
                ).map(([styleId, label]) => (
                  <button
                    key={styleId}
                    type="button"
                    data-testid={`notice-subject-style-${styleId}`}
                    onClick={() =>
                      onUpdateOverride({ noticeSubjectStyle: styleId }, `Subject style: ${label}`)
                    }
                    className={`px-2.5 py-1.5 rounded-xl text-[10.5px] font-semibold border transition-colors cursor-pointer ${
                      currentSubjectStyle === styleId
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-white/60 dark:bg-slate-900/50 text-slate-700 dark:text-slate-200 border-slate-900/10 dark:border-sky-200/15'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Note Category / Priority Stamp */}
            <div className="space-y-1.5">
              <label
                htmlFor="notice-category-badge-input"
                className="block text-[10.5px] font-medium text-slate-600 dark:text-slate-300"
              >
                Note Category / Priority Stamp
              </label>
              <input
                id="notice-category-badge-input"
                data-testid="notice-category-badge-input"
                type="text"
                value={mergedConfig.noticeCategoryBadge || ''}
                onChange={(e) =>
                  onUpdateOverride({ noticeCategoryBadge: e.target.value }, 'Note category stamp')
                }
                placeholder="e.g. PRICE REVISION, URGENT ADVISORY, DISPATCH"
                className="liquid-input w-full px-3 py-1.5 rounded-xl text-xs"
              />
              <div className="flex flex-wrap gap-1">
                {NOTICE_CATEGORY_SUGGESTIONS.map((tag) => (
                  <button
                    key={tag || 'none'}
                    type="button"
                    data-testid={`notice-category-quick-${tag || 'none'}`}
                    onClick={() =>
                      onUpdateOverride(
                        { noticeCategoryBadge: tag },
                        tag ? `Set stamp: ${tag}` : 'Cleared note stamp'
                      )
                    }
                    className={`px-2 py-0.5 rounded-md text-[9.5px] font-semibold border transition-colors cursor-pointer ${
                      (mergedConfig.noticeCategoryBadge || '') === tag
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-white/60 dark:bg-slate-900/50 text-slate-600 dark:text-slate-300 border-slate-900/10 dark:border-sky-200/15'
                    }`}
                  >
                    {tag || 'None'}
                  </button>
                ))}
              </div>
            </div>

            {/* Body Line Spacing */}
            <div>
              <span className="block text-[10.5px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Note Body Line Spacing
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['compact', 'Compact'],
                    ['comfortable', 'Comfortable'],
                    ['relaxed', 'Relaxed'],
                  ] as ReadonlyArray<[NoticeLineSpacing, string]>
                ).map(([spacingId, label]) => (
                  <button
                    key={spacingId}
                    type="button"
                    data-testid={`notice-line-spacing-${spacingId}`}
                    onClick={() =>
                      onUpdateOverride({ noticeLineSpacing: spacingId }, `Line spacing: ${label}`)
                    }
                    className={`px-2 py-1.5 rounded-xl text-[10.5px] font-semibold border transition-colors cursor-pointer ${
                      currentLineSpacing === spacingId
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-white/60 dark:bg-slate-900/50 text-slate-700 dark:text-slate-200 border-slate-900/10 dark:border-sky-200/15'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Recipient Block Toggle */}
            <div
              data-testid="notice-toggle-recipient-block"
              className="px-2.5 py-2 rounded-xl bg-white/55 dark:bg-slate-950/40 border border-white/70 dark:border-sky-200/10"
            >
              <LiquidToggleSwitch
                checked={mergedConfig.showNoticeRecipientBlock !== false}
                onChange={(next) =>
                  onUpdateOverride({ showNoticeRecipientBlock: next }, 'Recipient & Ref box')
                }
                label="Show Recipient & Correspondence Box"
                size="sm"
              />
            </div>
          </div>
        )}

        {mode === 'invoice' && (
          <div className="space-y-3">
            <div>
              <div className="flex items-center gap-1.5 mb-1.5">
                <Stamp className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                <span className="text-[10.5px] font-medium text-slate-600 dark:text-slate-300">
                  Invoice Payment Status Stamp
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {INVOICE_STAMP_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    data-testid={`invoice-stamp-btn-${opt.value}`}
                    onClick={() =>
                      onUpdateOverride(
                        { invoicePaymentStamp: opt.value },
                        `Invoice stamp: ${opt.label}`
                      )
                    }
                    className={`px-2 py-1.5 rounded-xl text-[10.5px] font-semibold border transition-colors cursor-pointer ${
                      currentInvoiceStamp === opt.value
                        ? opt.activeClass
                        : 'bg-white/60 dark:bg-slate-900/50 text-slate-700 dark:text-slate-200 border-slate-900/10 dark:border-sky-200/15'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div
                data-testid="invoice-toggle-due-highlight"
                className="px-2.5 py-2 rounded-xl bg-white/55 dark:bg-slate-950/40 border border-white/70 dark:border-sky-200/10"
              >
                <LiquidToggleSwitch
                  checked={Boolean(mergedConfig.showInvoiceDueHighlight)}
                  onChange={(next) =>
                    onUpdateOverride({ showInvoiceDueHighlight: next }, 'Highlight due date')
                  }
                  label="Highlight Due Date Callout"
                  size="sm"
                />
              </div>
              <div
                data-testid="invoice-toggle-remittance-strip"
                className="px-2.5 py-2 rounded-xl bg-white/55 dark:bg-slate-950/40 border border-white/70 dark:border-sky-200/10"
              >
                <LiquidToggleSwitch
                  checked={Boolean(mergedConfig.showInvoiceRemittanceStrip)}
                  onChange={(next) =>
                    onUpdateOverride(
                      { showInvoiceRemittanceStrip: next },
                      'Remittance advice slip'
                    )
                  }
                  label="Remittance Advice Tear-Off Slip"
                  size="sm"
                />
              </div>
            </div>
          </div>
        )}

        {mode === 'quotation' && (
          <div className="space-y-1.5">
            <div
              data-testid="quote-toggle-validity-badge"
              className="px-2.5 py-2 rounded-xl bg-white/55 dark:bg-slate-950/40 border border-white/70 dark:border-sky-200/10"
            >
              <LiquidToggleSwitch
                checked={Boolean(mergedConfig.showQuoteValidityBadge)}
                onChange={(next) =>
                  onUpdateOverride({ showQuoteValidityBadge: next }, 'Highlight Valid Until')
                }
                label="Highlight Valid Until Callout"
                size="sm"
              />
            </div>
            <div
              data-testid="quote-toggle-specs-row"
              className="px-2.5 py-2 rounded-xl bg-white/55 dark:bg-slate-950/40 border border-white/70 dark:border-sky-200/10"
            >
              <LiquidToggleSwitch
                checked={mergedConfig.showCommercialSpecsRow !== false}
                onChange={(next) =>
                  onUpdateOverride({ showCommercialSpecsRow: next }, 'Commercial specs row')
                }
                label="Show Commercial Specs Strip (Incoterms / Lead Time)"
                size="sm"
              />
            </div>
            <div
              data-testid="quote-toggle-acceptance-box"
              className="px-2.5 py-2 rounded-xl bg-white/55 dark:bg-slate-950/40 border border-white/70 dark:border-sky-200/10"
            >
              <LiquidToggleSwitch
                checked={Boolean(mergedConfig.showQuoteAcceptanceBox)}
                onChange={(next) =>
                  onUpdateOverride(
                    { showQuoteAcceptanceBox: next },
                    'Client acceptance & PO box'
                  )
                }
                label="Client Acceptance & PO Confirmation Box"
                size="sm"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
