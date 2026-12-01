import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveRecordConflict,
  resolveQuotationConflict,
  renderEmailTemplate,
} from './conflictResolver.ts';
import type { Quotation } from '../types.ts';

test('resolveRecordConflict respects local-wins, cloud-wins, and smart-merge strategies', () => {
  const local = {
    id: 'item_1',
    name: '13G Nitrile Glove',
    notes: 'Local updated spec',
    sku: '',
    updatedAt: '2026-11-30T12:00:00.000Z',
  };
  const cloud = {
    id: 'item_1',
    name: '13G Nitrile Old',
    notes: 'Cloud spec',
    sku: 'WE-NIT-13G',
    updatedAt: '2026-11-30T11:00:00.000Z',
  };

  assert.equal(resolveRecordConflict(local, cloud, 'local-wins').name, '13G Nitrile Glove');
  assert.equal(resolveRecordConflict(local, cloud, 'cloud-wins').name, '13G Nitrile Old');

  const merged = resolveRecordConflict(local, cloud, 'smart-merge');
  assert.equal(merged.name, '13G Nitrile Glove');
  assert.equal(merged.sku, 'WE-NIT-13G'); // Preserves non-empty secondary field
});

test('resolveQuotationConflict merges line items without losing offline additions', () => {
  const basePayload = {
    title: 'QUOTATION',
    issueDate: '2026-11-30',
    validUntil: '2026-12-14',
    customerName: 'Ceylon Safety Ltd',
    customerContact: 'Nimal',
    customerEmail: 'nimal@ceylon.lk',
    customerPhone: '+94 11 2345678',
    customerAddress: 'Colombo',
    customerTaxNumber: 'VAT-1',
    companyName: 'Wings Enterprises',
    companyAddress: 'Biyagama',
    companyPhone: '+94 11 2489200',
    companyEmail: 'sales@wingsenterprises.lk',
    companyTaxNumber: 'VAT-LK-1',
    taxRatePercent: 18,
    vatEnabled: true,
    freightChargeLkr: 0,
    globalDiscountPercent: 0,
    notes: '',
    paymentTerms: '50% advance',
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

  const local: Quotation = {
    id: 'qt_1',
    ownerId: 'u1',
    quoteNumber: 'WE-Q-2611-0001',
    status: 'Draft',
    currency: 'LKR',
    exchangeRate: 1,
    presetId: 'preset_wings_official',
    payload: {
      ...basePayload,
      lineItems: [
        {
          id: 'ln_1',
          name: 'Cotton Glove',
          sku: 'WE-COT-1',
          quantity: 100,
          unit: 'Pair',
          unitMultiplier: 1,
          unitPriceLkr: 120,
          discountPercent: 0,
        },
        {
          id: 'ln_2',
          name: 'Offline Added Kevlar Glove',
          sku: 'WE-KEV-2',
          quantity: 50,
          unit: 'Pair',
          unitMultiplier: 1,
          unitPriceLkr: 450,
          discountPercent: 5,
        },
      ],
    },
    grandTotal: 33375,
    grandTotalLkr: 33375,
    createdAt: '2026-11-30T10:00:00.000Z',
    updatedAt: '2026-11-30T12:00:00.000Z',
  };

  const cloud: Quotation = {
    ...local,
    payload: {
      ...basePayload,
      lineItems: [
        {
          id: 'ln_1',
          name: 'Cotton Glove',
          sku: 'WE-COT-1',
          quantity: 80,
          unit: 'Pair',
          unitMultiplier: 1,
          unitPriceLkr: 120,
          discountPercent: 0,
        },
        {
          id: 'ln_3',
          name: 'Cloud Added Nitrile Glove',
          sku: 'WE-NIT-3',
          quantity: 200,
          unit: 'Pair',
          unitMultiplier: 1,
          unitPriceLkr: 240,
          discountPercent: 0,
        },
      ],
    },
    updatedAt: '2026-11-30T11:00:00.000Z',
  };

  const merged = resolveQuotationConflict(local, cloud, 'smart-merge');
  assert.equal(merged.payload.lineItems.length, 3);
  const ln1 = merged.payload.lineItems.find((l) => l.id === 'ln_1');
  assert.equal(ln1?.quantity, 100); // Newer local quantity wins
});

test('renderEmailTemplate interpolates variables and respects includeQuoteNumber toggle', () => {
  const tpl = {
    subject: 'Quotation #{{quoteNumber}} from {{companyName}}',
    body: 'Dear {{contactPerson}},\nTotal: {{grandTotal}} valid until {{validUntil}}.\nLink: {{publicQuoteUrl}}\n— {{senderName}}, {{senderPosition}}',
    includeQuoteNumber: true,
  };
  const vars = {
    customerName: 'Lanka Logistics',
    contactPerson: 'Saman',
    quoteNumber: 'WE-Q-2611-0005',
    grandTotal: 'Rs. 145,000.00',
    validUntil: '2026-12-15',
    companyName: 'Wings Enterprises',
    publicQuoteUrl: 'https://wings.example/?quote=share_1',
    senderName: 'Yoshith',
    senderPosition: 'Export Manager',
  };

  const withNum = renderEmailTemplate(tpl, vars, true);
  assert.match(withNum.subject, /WE-Q-2611-0005/);
  assert.match(withNum.body, /Dear Saman/);
  assert.match(withNum.body, /Export Manager/);

  const withoutNum = renderEmailTemplate(tpl, vars, false);
  assert.ok(!withoutNum.subject.includes('WE-Q-2611-0005'));
  assert.match(withoutNum.subject, /Wings Enterprises/);
});
