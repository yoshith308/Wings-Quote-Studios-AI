import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCrmFollowUpRadar,
  hasDuplicateActiveSku,
  parseCatalogCsv,
} from './crmRadar.ts';
import type { CatalogItem, Customer, Quotation } from '../types.ts';

test('computeCrmFollowUpRadar scores open Draft/Sent quotations and sorts by urgency and value', () => {
  const now = Date.parse('2026-11-30T12:00:00Z');
  const customers: Customer[] = [
    {
      id: 'c1',
      ownerId: 'u1',
      businessName: 'Lanka Ports Authority',
      contactPerson: 'Ruwan Silva',
      email: 'ruwan@lpa.lk',
      phone: '+94 11 242 1201',
      address: 'Colombo 01',
      taxNumber: 'VAT-1',
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
    },
  ];

  const basePayload = {
    title: 'QUOTATION',
    issueDate: '2026-11-20',
    validUntil: '2026-12-05',
    customerName: 'Lanka Ports Authority',
    customerContact: 'Ruwan Silva',
    customerEmail: 'ruwan@lpa.lk',
    customerPhone: '',
    customerAddress: '',
    customerTaxNumber: '',
    companyName: 'Wings Enterprises',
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
      mode: 'none' as const,
      drawnDataUrl: '',
      uploadedDataUrl: '',
      signerName: '',
      signerTitle: '',
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    },
    presetOverrides: {},
    auditLog: [],
  };

  const quotations: Quotation[] = [
    {
      id: 'q1',
      ownerId: 'u1',
      quoteNumber: 'WE-Q-1001',
      status: 'Sent',
      currency: 'LKR',
      exchangeRate: 1,
      customerId: 'c1',
      presetId: 'preset_wings_official',
      payload: basePayload,
      grandTotal: 600000,
      grandTotalLkr: 600000,
      createdAt: '2026-11-20T00:00:00Z',
      updatedAt: '2026-11-22T00:00:00Z', // 8 days old -> high urgency
    },
    {
      id: 'q2',
      ownerId: 'u1',
      quoteNumber: 'WE-Q-1002',
      status: 'Approved', // closed -> ignored
      currency: 'LKR',
      exchangeRate: 1,
      customerId: 'c1',
      presetId: 'preset_wings_official',
      payload: basePayload,
      grandTotal: 900000,
      grandTotalLkr: 900000,
      createdAt: '2026-11-10T00:00:00Z',
      updatedAt: '2026-11-10T00:00:00Z',
    },
    {
      id: 'q3',
      ownerId: 'u1',
      quoteNumber: 'WE-Q-1003',
      status: 'Draft',
      currency: 'LKR',
      exchangeRate: 1,
      presetId: 'preset_wings_official',
      payload: { ...basePayload, customerName: 'Kandy Agro' },
      grandTotal: 45000,
      grandTotalLkr: 45000,
      createdAt: '2026-11-29T00:00:00Z',
      updatedAt: '2026-11-29T00:00:00Z', // 1 day old -> low urgency
    },
  ];

  const signals = computeCrmFollowUpRadar(customers, quotations, now);
  assert.equal(signals.length, 2);
  assert.equal(signals[0].quoteNumber, 'WE-Q-1001');
  assert.equal(signals[0].urgency, 'high');
  assert.equal(signals[0].ageDays, 8);
  assert.equal(signals[1].quoteNumber, 'WE-Q-1003');
  assert.equal(signals[1].urgency, 'low');
});

test('parseCatalogCsv parses headers, quoted commas, and flags invalid rows', () => {
  const csv = `Name, SKU, Category, UnitPrice, UnitType, Weight, Material, StockQty, ReorderPoint
"Heavy-Duty Nitrile Glove, Blue", WE-NIT-400, Nitrile Gloves, 240, Pair, 65g/pair, "100% NBR Nitrile, Powder-Free", 500, 120
InvalidRowMissingSku, , Cotton Gloves, 90, Pair`;

  const { rows, errors } = parseCatalogCsv(csv);
  assert.equal(rows.length, 1);
  assert.equal(errors.length, 1);
  assert.equal(rows[0].name, 'Heavy-Duty Nitrile Glove, Blue');
  assert.equal(rows[0].sku, 'WE-NIT-400');
  assert.equal(rows[0].unitPrice, 240);
  assert.equal(rows[0].stockLevel, 500);
  assert.equal(rows[0].reorderPoint, 120);
});

test('hasDuplicateActiveSku ignores archived items and current editing item', () => {
  const items: CatalogItem[] = [
    {
      id: 'i1',
      ownerId: 'u1',
      name: 'Knitted Cotton Glove',
      sku: 'WE-COT-10G',
      category: 'Cotton Gloves',
      unitPrice: 120,
      unit: 'Pair',
      stockLevel: 100,
      reorderPoint: 20,
      deleted: false,
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'i2',
      ownerId: 'u1',
      name: 'Old Nylon Glove',
      sku: 'WE-NYL-OLD',
      category: 'Nylon Gloves',
      unitPrice: 150,
      unit: 'Pair',
      stockLevel: 0,
      reorderPoint: 10,
      deleted: true,
      createdAt: '',
      updatedAt: '',
    },
  ];

  assert.equal(hasDuplicateActiveSku(items, 'we-cot-10g'), true);
  assert.equal(hasDuplicateActiveSku(items, 'WE-COT-10G', 'i1'), false);
  assert.equal(hasDuplicateActiveSku(items, 'WE-NYL-OLD'), false);
});
