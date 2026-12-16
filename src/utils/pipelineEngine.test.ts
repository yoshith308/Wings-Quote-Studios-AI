import test from 'node:test';
import assert from 'node:assert/strict';
import type { Quotation, QuotationLineItem } from '../types';
import {
  calculateQuotationTotals,
  extractAvailablePackageTiers,
  isLineItemIncludedInTotals,
  resolveActivePackageTier,
} from './calculations';
import {
  applyKanbanStageTransition,
  computeDealStrategistMetrics,
  groupQuotationsByKanbanStage,
  resolveKanbanStage,
} from './pipelineEngine';

function makeLineItem(overrides: Partial<QuotationLineItem> = {}): QuotationLineItem {
  return {
    id: 'li_1',
    name: 'Nitrile Grip Gloves',
    sku: 'WE-NG-101',
    quantity: 10,
    unit: 'Pair',
    unitMultiplier: 1,
    unitPriceLkr: 500,
    discountPercent: 0,
    ...overrides,
  };
}

function makeQuote(overrides: Partial<Quotation> = {}): Quotation {
  return {
    id: 'qt_1',
    ownerId: 'u_1',
    quoteNumber: 'WE-Q-2612-100001',
    status: 'Draft',
    currency: 'LKR',
    exchangeRate: 1,
    presetId: 'preset_official_wings',
    grandTotal: 100000,
    grandTotalLkr: 100000,
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: '2026-12-01T08:00:00.000Z',
    payload: {
      title: 'QUOTATION',
      issueDate: '2026-12-01',
      validUntil: '2026-12-15',
      customerName: 'Secret Buyer Corp',
      customerContact: 'Alice Perera',
      customerEmail: 'alice@secretbuyer.lk',
      customerPhone: '+94771234567',
      customerAddress: '123 Harbor Rd',
      customerTaxNumber: 'VAT-999',
      companyName: 'Wings Enterprises',
      companyAddress: '',
      companyPhone: '',
      companyEmail: '',
      companyTaxNumber: '',
      lineItems: [makeLineItem({ quantity: 200, unitPriceLkr: 500 })],
      taxRatePercent: 0,
      vatEnabled: false,
      freightChargeLkr: 0,
      globalDiscountPercent: 5,
      notes: '',
      paymentTerms: '',
      footerDisclaimer: '',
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

test('calculateQuotationTotals excludes deselected optional add-ons and includes selected ones', () => {
  const baseItem = makeLineItem({ id: 'base', quantity: 10, unitPriceLkr: 1000 });
  const addonSelected = makeLineItem({
    id: 'addon_1',
    name: 'Express Air Freight',
    quantity: 1,
    unitPriceLkr: 2500,
    optional: true,
    selected: true,
  });
  const addonUnselected = makeLineItem({
    id: 'addon_2',
    name: 'Custom Embossed Cartons',
    quantity: 1,
    unitPriceLkr: 4000,
    optional: true,
    selected: false,
  });

  const totals = calculateQuotationTotals(
    {
      lineItems: [baseItem, addonSelected, addonUnselected],
      taxRatePercent: 18,
      vatEnabled: false,
      freightChargeLkr: 0,
      globalDiscountPercent: 0,
    },
    1
  );

  assert.equal(totals.grandTotalLkr, 12500);
  assert.equal(isLineItemIncludedInTotals(addonSelected), true);
  assert.equal(isLineItemIncludedInTotals(addonUnselected), false);
});

test('calculateQuotationTotals switches cleanly between Standard, Pro, and Enterprise package tiers', () => {
  const sharedBase = makeLineItem({ id: 'shared', quantity: 1, unitPriceLkr: 1000 });
  const stdItem = makeLineItem({
    id: 'std',
    quantity: 1,
    unitPriceLkr: 5000,
    packageTier: 'Standard',
  });
  const proItem = makeLineItem({
    id: 'pro',
    quantity: 1,
    unitPriceLkr: 12000,
    packageTier: 'Pro',
  });
  const entItem = makeLineItem({
    id: 'ent',
    quantity: 1,
    unitPriceLkr: 25000,
    packageTier: 'Enterprise',
  });
  const lineItems = [sharedBase, stdItem, proItem, entItem];

  assert.deepEqual(extractAvailablePackageTiers(lineItems), ['Standard', 'Pro', 'Enterprise']);
  assert.equal(resolveActivePackageTier({ lineItems }), 'Standard');

  const stdTotals = calculateQuotationTotals({
    lineItems,
    selectedPackageTier: 'Standard',
    taxRatePercent: 0,
    vatEnabled: false,
    freightChargeLkr: 0,
    globalDiscountPercent: 0,
  });
  const proTotals = calculateQuotationTotals({
    lineItems,
    selectedPackageTier: 'Pro',
    taxRatePercent: 0,
    vatEnabled: false,
    freightChargeLkr: 0,
    globalDiscountPercent: 0,
  });
  const entTotals = calculateQuotationTotals({
    lineItems,
    selectedPackageTier: 'Enterprise',
    taxRatePercent: 0,
    vatEnabled: false,
    freightChargeLkr: 0,
    globalDiscountPercent: 0,
  });

  assert.equal(stdTotals.grandTotalLkr, 6000);
  assert.equal(proTotals.grandTotalLkr, 13000);
  assert.equal(entTotals.grandTotalLkr, 26000);
});

test('Kanban pipeline resolves stages, aggregates LKR column totals, and applies transitions cleanly', () => {
  const qDraft = makeQuote({ id: 'q1', status: 'Draft', grandTotalLkr: 40000 });
  const qSentSigned = makeQuote({
    id: 'q2',
    status: 'Sent',
    grandTotalLkr: 120000,
    clientApproval: {
      approved: true,
      signerName: 'Buyer',
      signerTitle: 'Director',
      signatureDataUrl: 'data:image/png;base64,AAAA',
      approvedAt: '2026-12-02T08:00:00.000Z',
    },
  });
  const qInProgress = makeQuote({ id: 'q3', status: 'In Progress', grandTotalLkr: 200000 });
  const qPaid = makeQuote({ id: 'q4', status: 'Paid', grandTotalLkr: 350000 });
  const qDeclined = makeQuote({ id: 'q5', status: 'Declined', grandTotalLkr: 90000 });

  assert.equal(resolveKanbanStage(qSentSigned), 'Approved');
  assert.equal(resolveKanbanStage(qDeclined), null);

  const grouped = groupQuotationsByKanbanStage([qDraft, qSentSigned, qInProgress, qPaid, qDeclined]);
  assert.equal(grouped.columns.length, 6);
  assert.equal(grouped.archivedCount, 1);
  assert.equal(grouped.totalActivePipelineLkr, 710000);

  const approvedCol = grouped.columns.find((c) => c.spec.id === 'Approved');
  assert.equal(approvedCol?.spec.label, 'Client Approved');
  assert.equal(approvedCol?.cards.length, 1);
  assert.equal(approvedCol?.totalValueLkr, 120000);

  const moved = applyKanbanStageTransition(qDraft, 'Delivered', '2026-12-10T10:00:00.000Z');
  assert.equal(moved.status, 'Delivered');
  assert.equal(moved.updatedAt, '2026-12-10T10:00:00.000Z');
});

test('computeDealStrategistMetrics aggregates anonymized win-rate metrics with zero customer PII', () => {
  const q1 = makeQuote({
    id: 'q1',
    customerId: 'cust_a',
    status: 'Approved',
    grandTotalLkr: 150000,
    createdAt: '2026-12-01T08:00:00.000Z',
    clientApproval: {
      approved: true,
      signerName: 'Hidden Person',
      signerTitle: 'CEO',
      signatureDataUrl: 'data:image/png;base64,AAAA',
      approvedAt: '2026-12-02T08:00:00.000Z',
    },
  });
  const q2 = makeQuote({
    id: 'q2',
    customerId: 'cust_a',
    status: 'Paid',
    grandTotalLkr: 320000,
  });
  const q3 = makeQuote({
    id: 'q3',
    customerId: 'cust_b',
    status: 'Declined',
    grandTotalLkr: 40000,
  });

  const metrics = computeDealStrategistMetrics([q1, q2, q3]);
  assert.equal(metrics.totalQuotations, 3);
  assert.equal(metrics.wonQuotations, 2);
  assert.equal(metrics.lostQuotations, 1);
  assert.equal(metrics.overallWinRatePercent, 67);
  assert.equal(metrics.averageTimeToApprovalHours, 24);
  assert.equal(metrics.repeatCustomerCount, 1);
  assert.equal(metrics.uniqueCustomerCount, 2);
  assert.equal(metrics.repeatCustomerRatePercent, 50);

  const serialized = JSON.stringify(metrics);
  assert.equal(serialized.includes('Secret Buyer Corp'), false);
  assert.equal(serialized.includes('alice@secretbuyer.lk'), false);
  assert.equal(serialized.includes('+94771234567'), false);
  assert.equal(serialized.includes('Hidden Person'), false);
});
