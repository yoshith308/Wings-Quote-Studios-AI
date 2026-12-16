import test from 'node:test';
import assert from 'node:assert/strict';
import type { Quotation } from '../types';
import {
  applyClientApprovalToQuotation,
  buildFollowUpDraft,
  buildWhatsAppQuoteShareUrl,
  convertQuotationToDocument,
  createRevisionSnapshot,
  diffQuotationRevision,
  getQuoteExpiryStatus,
  isDeliveryNoteDocument,
  restoreQuotationFromRevision,
  sanitizeClientApprovalRecord,
  sanitizeWhatsAppPhone,
} from './quoteWorkflows';

function makeSampleQuote(overrides: Partial<Quotation> = {}): Quotation {
  return {
    id: 'qt-base-1',
    ownerId: 'user-1',
    quoteNumber: 'WE-Q-100001',
    status: 'Sent',
    currency: 'LKR',
    exchangeRate: 1,
    presetId: 'preset-1',
    grandTotal: 118000,
    grandTotalLkr: 118000,
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: '2026-12-01T08:00:00.000Z',
    payload: {
      title: 'Quotation',
      issueDate: '2026-12-01',
      validUntil: '2026-12-18',
      customerName: 'Ceylon Safety Distributors',
      customerContact: 'Nimal Perera',
      customerEmail: 'procurement@ceylonsafety.lk',
      customerPhone: '+94 77 123 4567',
      customerAddress: 'Colombo 03',
      customerTaxNumber: 'VAT-111',
      companyName: 'Wings Enterprises',
      companyAddress: 'Biyagama Industrial Zone',
      companyPhone: '+94 11 222 3333',
      companyEmail: 'sales@wingsenterprises.lk',
      companyTaxNumber: 'VAT-999',
      lineItems: [
        {
          id: 'li-1',
          name: 'Nitrile Heavy Duty Gloves',
          sku: 'WG-NIT-01',
          quantity: 100,
          unit: 'Pairs',
          unitMultiplier: 1,
          unitPriceLkr: 1000,
          discountPercent: 0,
        },
      ],
      taxRatePercent: 18,
      vatEnabled: true,
      freightChargeLkr: 0,
      globalDiscountPercent: 0,
      notes: 'Standard dispatch in 5 days.',
      paymentTerms: '50% Advance',
      footerDisclaimer: 'Subject to terms.',
      documentMode: 'quotation',
      signature: {
        mode: 'none',
        drawnDataUrl: '',
        uploadedDataUrl: '',
        signerName: '',
        signerTitle: '',
        transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
      },
      presetOverrides: {},
      auditLog: [],
    },
    ...overrides,
  };
}

test('sanitizeWhatsAppPhone and buildWhatsAppQuoteShareUrl format phone and encoded summary cleanly', () => {
  assert.equal(sanitizeWhatsAppPhone('+94 77 123-4567'), '94771234567');
  assert.equal(sanitizeWhatsAppPhone('0094 71 999 8888'), '94719998888');
  assert.equal(sanitizeWhatsAppPhone(''), '');

  const withPhone = buildWhatsAppQuoteShareUrl({
    companyName: 'Wings Enterprises',
    quoteNumber: 'WE-Q-100001',
    customerName: 'Ceylon Safety',
    formattedTotal: 'Rs. 118,000.00',
    validUntil: '2026-12-30',
    publicQuoteUrl: 'https://wings.example.com/quote/share123',
    phone: '+94 77 123 4567',
  });
  assert.ok(withPhone.startsWith('https://wa.me/94771234567?text='));
  const decoded = decodeURIComponent(withPhone.split('?text=')[1]);
  assert.match(decoded, /Wings Enterprises/);
  assert.match(decoded, /WE-Q-100001/);
  assert.match(decoded, /Ceylon Safety/);
  assert.match(decoded, /Rs\. 118,000\.00/);
  assert.match(decoded, /2026-12-30/);
  assert.match(decoded, /https:\/\/wings\.example\.com\/quote\/share123/);

  const withoutPhone = buildWhatsAppQuoteShareUrl({
    companyName: 'Wings Enterprises',
    quoteNumber: 'WE-Q-100001',
    customerName: 'Walk-in Buyer',
    formattedTotal: 'Rs. 10,000.00',
    validUntil: '2026-12-30',
  });
  assert.ok(withoutPhone.startsWith('https://wa.me/?text='));
});

test('convertQuotationToDocument converts to Tax Invoice, Proforma Invoice, and Delivery Note without mutating source', () => {
  const source = makeSampleQuote();
  const existing = [
    source,
    makeSampleQuote({ id: 'inv-1', quoteNumber: 'INV-1004' }),
    makeSampleQuote({ id: 'pi-1', quoteNumber: 'PI-1002' }),
    makeSampleQuote({ id: 'dn-1', quoteNumber: 'DN-1009' }),
  ];

  const taxInv = convertQuotationToDocument(source, 'tax_invoice', existing);
  assert.equal(taxInv.quoteNumber, 'INV-1005');
  assert.equal(taxInv.payload.documentMode, 'invoice');
  assert.equal(taxInv.payload.documentSubtype, 'tax_invoice');
  assert.equal(taxInv.payload.presetOverrides.documentTitle, 'TAX INVOICE');
  assert.equal(taxInv.convertedFromQuoteNumber, 'WE-Q-100001');
  assert.equal(taxInv.publicShareId, undefined);

  const proforma = convertQuotationToDocument(source, 'proforma_invoice', existing);
  assert.equal(proforma.quoteNumber, 'PI-1003');
  assert.equal(proforma.payload.documentSubtype, 'proforma_invoice');
  assert.equal(proforma.payload.presetOverrides.invoicePaymentStamp, 'PROFORMA');

  const deliveryNote = convertQuotationToDocument(source, 'delivery_note', existing);
  assert.equal(deliveryNote.quoteNumber, 'DN-1010');
  assert.equal(isDeliveryNoteDocument(deliveryNote), true);
  assert.equal(deliveryNote.payload.presetOverrides.showItemUnitPrice, false);
  assert.equal(deliveryNote.payload.presetOverrides.showItemLineTotal, false);
  assert.equal(deliveryNote.payload.presetOverrides.showDiscountColumn, false);
  assert.equal(deliveryNote.payload.presetOverrides.showFinancialSummary, false);

  // Source remains untouched
  assert.equal(source.quoteNumber, 'WE-Q-100001');
  assert.equal(source.payload.documentMode, 'quotation');
});

test('createRevisionSnapshot, diffQuotationRevision, and restoreQuotationFromRevision track v1 -> v2 -> v3 cleanly', () => {
  const v1 = makeSampleQuote();
  const { nextQuote: v2, snapshot: snapV1 } = createRevisionSnapshot(v1, 'Initial client offer');
  assert.equal(snapV1.revisionNumber, 1);
  assert.equal(v2.revisionNumber, 2);
  assert.equal(v2.revisions?.length, 1);

  // Modify v2: change qty of item 1 and add item 2
  const editedV2: Quotation = {
    ...v2,
    grandTotal: 259600,
    grandTotalLkr: 259600,
    payload: {
      ...v2.payload,
      lineItems: [
        { ...v2.payload.lineItems[0], quantity: 200 },
        {
          id: 'li-2',
          name: 'Cut-Resistant Kevlar Gloves',
          sku: 'WG-KEV-05',
          quantity: 20,
          unit: 'Pairs',
          unitMultiplier: 1,
          unitPriceLkr: 1000,
          discountPercent: 0,
        },
      ],
    },
  };

  const diff = diffQuotationRevision(editedV2, snapV1);
  assert.equal(diff.totalDelta, 141600);
  assert.equal(diff.addedItems.length, 1);
  assert.equal(diff.addedItems[0].sku, 'WG-KEV-05');
  assert.equal(diff.removedItems.length, 0);
  assert.equal(diff.changedItems.length, 1);
  assert.equal(diff.changedItems[0].oldQty, 100);
  assert.equal(diff.changedItems[0].newQty, 200);

  const restored = restoreQuotationFromRevision(editedV2, snapV1);
  assert.equal(restored.payload.lineItems.length, 1);
  assert.equal(restored.payload.lineItems[0].quantity, 100);
  assert.equal(restored.grandTotal, 118000);
  assert.equal(restored.revisions?.length, 1);
});

test('getQuoteExpiryStatus and buildFollowUpDraft detect expiring-soon, expired, and approved quotes accurately', () => {
  const nowMs = Date.UTC(2026, 11, 16, 10, 0, 0); // 2026-12-16
  const expiringIn2d = makeSampleQuote();
  expiringIn2d.payload.validUntil = '2026-12-18';
  const stSoon = getQuoteExpiryStatus(expiringIn2d, nowMs);
  assert.equal(stSoon.state, 'expiring_soon');
  assert.equal(stSoon.daysDiff, 2);
  assert.equal(stSoon.label, 'Expiring in 2d');

  const expiredQuote = makeSampleQuote();
  expiredQuote.payload.validUntil = '2026-12-12';
  const stExp = getQuoteExpiryStatus(expiredQuote, nowMs);
  assert.equal(stExp.state, 'expired');
  assert.equal(stExp.daysDiff, 4);
  assert.equal(stExp.label, 'Expired');

  const approvedQuote = makeSampleQuote({ status: 'Approved' });
  approvedQuote.payload.validUntil = '2026-12-12';
  assert.equal(getQuoteExpiryStatus(approvedQuote, nowMs).state, 'none');

  const draft = buildFollowUpDraft(expiringIn2d, 'https://wings.example.com/quote/abc', nowMs);
  assert.match(draft.subject, /WE-Q-100001/);
  assert.match(draft.message, /expiring in 2 days/i);
  assert.ok(draft.whatsappUrl.startsWith('https://wa.me/94771234567?text='));
  assert.ok(draft.mailtoUrl.startsWith('mailto:procurement%40ceylonsafety.lk?subject='));
});

test('applyClientApprovalToQuotation syncs client-selected tier, optional add-ons, and locked totals', () => {
  const base = makeSampleQuote({
    currency: 'USD',
    exchangeRate: 0.0033,
    grandTotal: 389.4,
    grandTotalLkr: 118000,
    payload: {
      ...makeSampleQuote().payload,
      selectedPackageTier: 'Standard',
      lineItems: [
        {
          id: 'li-std',
          sku: 'WG-STD',
          name: 'Standard Nitrile Pack',
          description: 'Standard tier',
          quantity: 100,
          unit: 'Pair',
          unitMultiplier: 1,
          unitPriceLkr: 1000,
          discountPercent: 0,
          packageTier: 'Standard',
        },
        {
          id: 'li-pro',
          sku: 'WG-PRO',
          name: 'Pro Cut-Resistant Pack',
          description: 'Pro tier',
          quantity: 100,
          unit: 'Pair',
          unitMultiplier: 1,
          unitPriceLkr: 2000,
          discountPercent: 0,
          packageTier: 'Pro',
        },
        {
          id: 'li-opt-1',
          sku: 'WG-OPT-1',
          name: 'Express Air Freight',
          description: 'Optional add-on',
          quantity: 1,
          unit: 'Unit',
          unitMultiplier: 1,
          unitPriceLkr: 25000,
          discountPercent: 0,
          optional: true,
          selected: false,
        },
        {
          id: 'li-opt-2',
          sku: 'WG-OPT-2',
          name: 'Custom Logo Carton Print',
          description: 'Optional add-on',
          quantity: 1,
          unit: 'Unit',
          unitMultiplier: 1,
          unitPriceLkr: 15000,
          discountPercent: 0,
          optional: true,
          selected: true,
        },
      ],
    },
  });

  const approved = applyClientApprovalToQuotation(
    base,
    {
      approved: true,
      signerName: 'Nimal Perera',
      signerTitle: 'Head of Procurement',
      signatureDataUrl: 'data:image/png;base64,AAA',
      approvedAt: '2026-12-16T11:00:00.000Z',
      selectedPackageTier: 'Pro',
      selectedOptionalItemIds: ['li-opt-1'],
      lockedGrandTotal: 876.15,
      lockedGrandTotalLkr: 265500,
    },
    '2026-12-16T11:05:00.000Z'
  );

  assert.equal(approved.status, 'Approved');
  assert.equal(approved.grandTotal, 876.15);
  assert.equal(approved.grandTotalLkr, 265500);
  assert.equal(approved.payload.selectedPackageTier, 'Pro');
  assert.equal(approved.updatedAt, '2026-12-16T11:05:00.000Z');
  assert.equal(
    approved.payload.lineItems.find((li) => li.id === 'li-opt-1')?.selected,
    true
  );
  assert.equal(
    approved.payload.lineItems.find((li) => li.id === 'li-opt-2')?.selected,
    false
  );
  // Non-optional items remain unchanged
  assert.equal(
    approved.payload.lineItems.find((li) => li.id === 'li-pro')?.selected,
    undefined
  );

  // LKR fallback when lockedGrandTotal is set without lockedGrandTotalLkr
  const lkrQuote = makeSampleQuote({ currency: 'LKR', exchangeRate: 1 });
  const lkrApproved = applyClientApprovalToQuotation(lkrQuote, {
    approved: true,
    signerName: 'Saman Silva',
    signerTitle: 'Operations Director',
    signatureDataUrl: 'data:image/png;base64,BBB',
    approvedAt: '2026-12-16T12:00:00.000Z',
    lockedGrandTotal: 145000,
  });
  assert.equal(lkrApproved.grandTotal, 145000);
  assert.equal(lkrApproved.grandTotalLkr, 145000);
});

test('sanitizeClientApprovalRecord preserves valid locked metadata and strips invalid or unknown fields', () => {
  const full = sanitizeClientApprovalRecord({
    approved: true,
    signerName: '  Nimal Perera  ',
    signerTitle: 'Director',
    signatureDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwC',
    approvedAt: '2026-12-16T09:00:00.000Z',
    selectedPackageTier: 'Enterprise',
    selectedOptionalItemIds: ['opt-1', '  ', 'opt-2'],
    lockedGrandTotal: 1250.556,
    lockedGrandTotalLkr: 378950.4,
    unexpectedField: 'should-be-stripped',
  });

  assert.deepEqual(full, {
    approved: true,
    signerName: 'Nimal Perera',
    signerTitle: 'Director',
    signatureDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwC',
    approvedAt: '2026-12-16T09:00:00.000Z',
    selectedPackageTier: 'Enterprise',
    selectedOptionalItemIds: ['opt-1', 'opt-2'],
    lockedGrandTotal: 1250.56,
    lockedGrandTotalLkr: 378950.4,
  });

  // Drops invalid tier/negative totals and caps optional IDs at 60
  const manyIds = Array.from({ length: 75 }, (_, i) => `opt-${i + 1}`);
  const cleaned = sanitizeClientApprovalRecord({
    approved: true,
    signerName: 'Saman',
    signerTitle: '',
    signatureDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwC',
    approvedAt: '2026-12-16T09:00:00.000Z',
    selectedPackageTier: 'Platinum',
    selectedOptionalItemIds: manyIds,
    lockedGrandTotal: -50,
    lockedGrandTotalLkr: Number.NaN,
  });
  assert.ok(cleaned);
  assert.equal('selectedPackageTier' in cleaned!, false);
  assert.equal('lockedGrandTotal' in cleaned!, false);
  assert.equal('lockedGrandTotalLkr' in cleaned!, false);
  assert.equal(cleaned!.selectedOptionalItemIds?.length, 60);

  // Unapproved records return undefined
  assert.equal(sanitizeClientApprovalRecord({ approved: false }), undefined);
});


