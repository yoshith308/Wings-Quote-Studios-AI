import test from 'node:test';
import assert from 'node:assert/strict';
import { computeHistoricalDemandMap, computeStockOutWarnings } from './inventoryForecast.ts';
import type { CatalogItem, Quotation } from '../types.ts';

function makeItem(overrides: Partial<CatalogItem>): CatalogItem {
  return {
    id: 'item_1',
    ownerId: 'u1',
    name: '7G Knitted Cotton Glove',
    sku: 'WG-KNT-7G',
    category: 'Knitted Gloves',
    unitPrice: 240,
    unit: 'Pair',
    material: '100% Cotton Yarn',
    stockLevel: 40,
    reorderPoint: 100,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
    ...overrides,
  };
}

function makeQuote(overrides: Partial<Quotation>): Quotation {
  return {
    id: 'qt_1',
    ownerId: 'u1',
    quoteNumber: 'WE-Q-2611-0001',
    status: 'Sent',
    currency: 'LKR',
    exchangeRate: 1,
    presetId: 'preset_wings_official',
    grandTotal: 10000,
    grandTotalLkr: 10000,
    createdAt: '2026-11-20T00:00:00Z',
    updatedAt: '2026-11-20T00:00:00Z',
    payload: {
      title: 'QUOTATION',
      issueDate: '2026-11-20',
      validUntil: '2026-12-04',
      customerName: 'Test Client',
      customerContact: 'A',
      customerEmail: 'a@b.com',
      customerPhone: '123',
      customerAddress: 'Colombo',
      customerTaxNumber: '',
      companyName: 'Wings',
      companyAddress: '',
      companyPhone: '',
      companyEmail: '',
      companyTaxNumber: '',
      lineItems: [],
      taxRatePercent: 18,
      vatEnabled: true,
      freightChargeLkr: 0,
      globalDiscountPercent: 0,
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

test('computeHistoricalDemandMap aggregates non-declined quotation line item quantities with unit multipliers', () => {
  const q1 = makeQuote({
    id: 'q1',
    status: 'Approved',
    payload: {
      ...makeQuote({}).payload,
      lineItems: [
        {
          id: 'l1',
          catalogItemId: 'item_1',
          name: '7G Knitted Cotton Glove',
          sku: 'WG-KNT-7G',
          quantity: 5,
          unit: 'Box (50)',
          unitMultiplier: 50,
          unitPriceLkr: 240,
          discountPercent: 0,
        },
      ],
    },
  });
  const qDeclined = makeQuote({
    id: 'q2',
    status: 'Declined',
    payload: {
      ...makeQuote({}).payload,
      lineItems: [
        {
          id: 'l2',
          catalogItemId: 'item_1',
          name: '7G Knitted Cotton Glove',
          sku: 'WG-KNT-7G',
          quantity: 20,
          unit: 'Box (50)',
          unitMultiplier: 50,
          unitPriceLkr: 240,
          discountPercent: 0,
        },
      ],
    },
  });

  const demand = computeHistoricalDemandMap([q1, qDeclined]);
  assert.equal(demand.get('item_1'), 250);
});

test('computeStockOutWarnings flags Critical items when quoted demand exceeds stock or stock is zero', () => {
  const lowItem = makeItem({ id: 'item_low', stockLevel: 30, reorderPoint: 100 });
  const healthyItem = makeItem({
    id: 'item_ok',
    name: '13G Nylon Glove',
    sku: 'WG-NYL-13G',
    stockLevel: 5000,
    reorderPoint: 100,
  });

  const q = makeQuote({
    payload: {
      ...makeQuote({}).payload,
      lineItems: [
        {
          id: 'l1',
          catalogItemId: 'item_low',
          name: '7G Knitted Cotton Glove',
          sku: 'WG-KNT-7G',
          quantity: 300,
          unit: 'Pair',
          unitMultiplier: 1,
          unitPriceLkr: 240,
          discountPercent: 0,
        },
      ],
    },
  });

  const warnings = computeStockOutWarnings([healthyItem, lowItem], [q]);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].itemId, 'item_low');
  assert.equal(warnings[0].severity, 'Critical');
  assert.ok(warnings[0].recommendedOrderQty >= 300);
});
