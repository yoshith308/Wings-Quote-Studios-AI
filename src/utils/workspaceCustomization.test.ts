import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatItemQtyUnitDisplay,
  isDefaultQuotationFooterDisclaimer,
  resolveDefaultStatusRibbonText,
  resolveDocumentDisplayTitle,
  resolveDocumentFooterDisclaimer,
  resolveItemVisibility,
  resolveNoticeTypographyClasses,
  resolveTextAlignmentClass,
  shouldShowHeaderCurrency,
  WORKSPACE_QUICK_PRESETS,
} from './workspaceCustomization';

test('resolveItemVisibility defaults all core item columns ON for backward compatibility', () => {
  const vis = resolveItemVisibility({}, 'quotation');
  assert.equal(vis.showItemNumbers, true);
  assert.equal(vis.showSkuColumn, true);
  assert.equal(vis.showItemDescription, true);
  assert.equal(vis.showItemQuantity, true);
  assert.equal(vis.showItemUnit, true);
  assert.equal(vis.showItemUnitPrice, true);
  assert.equal(vis.showItemLineTotal, true);
  assert.equal(vis.showFinancialSummary, true);
  assert.equal(vis.showQtyOrUnitColumn, true);
  assert.equal(vis.hasAnyPriceColumn, true);
  // Item#, Item, Qty/Unit, Unit Price, Amount = 5 columns (thumbnails & discount off by default)
  assert.equal(vis.tableColumnCount, 5);
});

test('resolveItemVisibility accurately hides price, qty, unit, and recomputes tableColumnCount', () => {
  const vis = resolveItemVisibility(
    {
      showItemNumbers: false,
      showProductThumbnails: true,
      showItemQuantity: false,
      showItemUnit: false,
      showItemUnitPrice: false,
      showDiscountColumn: false,
      showItemLineTotal: false,
      showFinancialSummary: false,
    },
    'note'
  );
  assert.equal(vis.showQtyOrUnitColumn, false);
  assert.equal(vis.hasAnyPriceColumn, false);
  assert.equal(vis.showFinancialSummary, false);
  // Image + Item = 2 columns
  assert.equal(vis.tableColumnCount, 2);
});

test('formatItemQtyUnitDisplay respects independent quantity and unit toggles', () => {
  assert.equal(
    formatItemQtyUnitDisplay(250, 'Pairs', { showItemQuantity: true, showItemUnit: true }),
    '250 Pairs'
  );
  assert.equal(
    formatItemQtyUnitDisplay(250, 'Pairs', { showItemQuantity: true, showItemUnit: false }),
    '250'
  );
  assert.equal(
    formatItemQtyUnitDisplay(250, 'Pairs', { showItemQuantity: false, showItemUnit: true }),
    'Pairs'
  );
  assert.equal(
    formatItemQtyUnitDisplay(250, 'Pairs', { showItemQuantity: false, showItemUnit: false }),
    ''
  );
});

test('shouldShowHeaderCurrency hides currency in Notice mode when prices are disabled or no items exist', () => {
  assert.equal(shouldShowHeaderCurrency('note', { hasAnyPriceColumn: true }, 0), false);
  assert.equal(shouldShowHeaderCurrency('note', { hasAnyPriceColumn: false }, 3), false);
  assert.equal(shouldShowHeaderCurrency('note', { hasAnyPriceColumn: true }, 2), true);
  assert.equal(shouldShowHeaderCurrency('quotation', { hasAnyPriceColumn: false }, 2), false);
  assert.equal(shouldShowHeaderCurrency('invoice', { hasAnyPriceColumn: true }, 1), true);
});

test('resolveDefaultStatusRibbonText adapts per workspace and respects custom text', () => {
  assert.equal(resolveDefaultStatusRibbonText('quotation'), 'OFFICIAL QUOTE');
  assert.equal(resolveDefaultStatusRibbonText('invoice'), 'TAX INVOICE');
  assert.equal(resolveDefaultStatusRibbonText('note'), 'OFFICIAL NOTE');
  assert.equal(resolveDefaultStatusRibbonText('note', 'OFFICIAL NOTICE'), 'OFFICIAL NOTE');
  assert.equal(resolveDefaultStatusRibbonText('note', 'URGENT MEMO'), 'URGENT MEMO');
});

test('resolveDocumentFooterDisclaimer suppresses Quotation validity disclaimer on Notes while preserving explicit custom Note footers and Quotation/Invoice fallbacks', () => {
  const defaultQuoteFooter =
    'This quotation is valid for 30 days from issue date. Goods remain property of Wings Enterprises until full settlement.';

  assert.equal(isDefaultQuotationFooterDisclaimer(defaultQuoteFooter), true);
  assert.equal(isDefaultQuotationFooterDisclaimer('Confidential internal distribution.'), false);

  // Note mode never falls back to global Quotation preset or custom branding footers
  assert.equal(
    resolveDocumentFooterDisclaimer({
      mode: 'note',
      showFooterDisclaimer: true,
      payloadFooterDisclaimer: '',
      presetFooterDisclaimer: defaultQuoteFooter,
      customFooterText: 'Global Wings Quote Footer',
    }),
    ''
  );

  // Note mode suppresses legacy default quotation validity disclaimer even if saved on payload
  assert.equal(
    resolveDocumentFooterDisclaimer({
      mode: 'note',
      showFooterDisclaimer: true,
      payloadFooterDisclaimer: defaultQuoteFooter,
      presetFooterDisclaimer: defaultQuoteFooter,
      customFooterText: 'Global Wings Quote Footer',
    }),
    ''
  );

  // Note mode renders explicit custom Note footer disclaimer
  assert.equal(
    resolveDocumentFooterDisclaimer({
      mode: 'note',
      showFooterDisclaimer: true,
      payloadFooterDisclaimer: 'Please acknowledge receipt to dispatch@wingsenterprises.lk.',
      presetFooterDisclaimer: defaultQuoteFooter,
      customFooterText: 'Global Wings Quote Footer',
    }),
    'Please acknowledge receipt to dispatch@wingsenterprises.lk.'
  );

  // Quotation and Invoice modes preserve normal fallback chain
  assert.equal(
    resolveDocumentFooterDisclaimer({
      mode: 'quotation',
      showFooterDisclaimer: true,
      payloadFooterDisclaimer: '',
      presetFooterDisclaimer: defaultQuoteFooter,
      customFooterText: 'Custom branding footer',
    }),
    defaultQuoteFooter
  );
  assert.equal(
    resolveDocumentFooterDisclaimer({
      mode: 'invoice',
      showFooterDisclaimer: true,
      payloadFooterDisclaimer: '',
      presetFooterDisclaimer: '',
      customFooterText: 'Wire transfer invoice footer',
    }),
    'Wire transfer invoice footer'
  );
  assert.equal(
    resolveDocumentFooterDisclaimer({
      mode: 'quotation',
      showFooterDisclaimer: false,
      payloadFooterDisclaimer: defaultQuoteFooter,
    }),
    ''
  );
});

test('resolveDocumentDisplayTitle upgrades legacy OFFICIAL NOTICE to OFFICIAL NOTE while preserving custom Note titles', () => {
  assert.equal(resolveDocumentDisplayTitle('note', ''), 'OFFICIAL NOTE');
  assert.equal(resolveDocumentDisplayTitle('note', 'OFFICIAL NOTICE'), 'OFFICIAL NOTE');
  assert.equal(resolveDocumentDisplayTitle('note', 'official notice'), 'OFFICIAL NOTE');
  assert.equal(resolveDocumentDisplayTitle('note', 'DISPATCH NOTE'), 'DISPATCH NOTE');
  assert.equal(resolveDocumentDisplayTitle('quotation', '', 'COMMERCIAL QUOTE'), 'COMMERCIAL QUOTE');
  assert.equal(resolveDocumentDisplayTitle('invoice', ''), 'INVOICE');
});

test('resolveNoticeTypographyClasses & resolveTextAlignmentClass map cleanly', () => {
  const comfortable = resolveNoticeTypographyClasses('comfortable', 'balanced');
  assert.equal(comfortable.lineHeightClass, 'leading-[1.58]');
  assert.equal(comfortable.paragraphGapClass, 'space-y-2.5');

  const compact = resolveNoticeTypographyClasses('compact', 'compact');
  assert.equal(compact.lineHeightClass, 'leading-[1.45]');
  assert.equal(compact.paragraphGapClass, 'space-y-2');

  const relaxed = resolveNoticeTypographyClasses('relaxed', 'executive');
  assert.equal(relaxed.lineHeightClass, 'leading-[1.82]');
  assert.equal(relaxed.paragraphGapClass, 'space-y-3.5');
  assert.equal(relaxed.itemRowPadClass, 'px-4 py-3.5');

  assert.equal(resolveTextAlignmentClass('center'), 'text-center');
  assert.equal(resolveTextAlignmentClass('right'), 'text-right');
  assert.equal(resolveTextAlignmentClass(undefined), 'text-left');
});

test('WORKSPACE_QUICK_PRESETS defines valid presets for quotation, invoice, and note workspaces', () => {
  assert.ok(WORKSPACE_QUICK_PRESETS.quotation.length >= 3);
  assert.ok(WORKSPACE_QUICK_PRESETS.invoice.length >= 3);
  assert.ok(WORKSPACE_QUICK_PRESETS.note.length >= 4);
  const specSheet = WORKSPACE_QUICK_PRESETS.quotation.find((p) => p.id === 'quote-spec-sheet');
  assert.ok(specSheet);
  assert.equal(specSheet.patch.showItemUnitPrice, false);
  assert.equal(specSheet.patch.showItemLineTotal, false);
  assert.equal(specSheet.patch.showFinancialSummary, false);
});
