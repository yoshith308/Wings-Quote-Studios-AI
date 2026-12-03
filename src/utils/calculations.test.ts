import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateLineItemLkr,
  calculateQuotationTotals,
  formatMoney,
  generateQuoteNumber,
  createSafeId,
} from './calculations';

test('calculateLineItemLkr computes multiplier and percentage discounts accurately', () => {
  const res = calculateLineItemLkr({
    id: 'li_1',
    name: 'Nitrile Industrial Gloves',
    sku: 'WG-NIT-01',
    quantity: 5,
    unit: 'Box (100)',
    unitMultiplier: 100,
    unitPriceLkr: 40,
    discountPercent: 10,
  });
  assert.equal(res.grossLkr, 20000);
  assert.equal(res.discountLkr, 2000);
  assert.equal(res.netLkr, 18000);
});

test('calculateQuotationTotals honors VAT toggle, global discount, freight, and currency conversion', () => {
  const basePayload = {
    lineItems: [
      {
        id: 'li_1',
        name: 'Heavy Duty Latex Gloves',
        sku: 'WG-LAT-02',
        quantity: 100,
        unit: 'Pair',
        unitMultiplier: 1,
        unitPriceLkr: 250,
        discountPercent: 0,
      },
    ],
    taxRatePercent: 18,
    vatEnabled: true,
    freightChargeLkr: 1500,
    globalDiscountPercent: 10,
  };

  const withVat = calculateQuotationTotals(basePayload, 1);
  // Gross 25,000 -> -10% global = 22,500 -> +18% VAT (4,050) + 1,500 freight = 28,050
  assert.equal(withVat.taxableAmountLkr, 22500);
  assert.equal(withVat.taxAmountLkr, 4050);
  assert.equal(withVat.grandTotalLkr, 28050);

  const withoutVat = calculateQuotationTotals({ ...basePayload, vatEnabled: false }, 0.00338);
  assert.equal(withoutVat.taxAmountLkr, 0);
  assert.equal(withoutVat.grandTotalLkr, 24000);
  assert.ok(Math.abs(withoutVat.grandTotalDisplay - 81.12) < 0.01);
});

test('formatMoney formats LKR and USD cleanly', () => {
  assert.equal(formatMoney(28050, 'LKR'), 'Rs. 28,050.00');
  assert.equal(formatMoney(125.5, 'USD'), '$ 125.50');
});

test('generateQuoteNumber and createSafeId obey Firestore ID rules', () => {
  const num = generateQuoteNumber(4);
  assert.match(num, /^WE-Q-\d{4}-100005$/);
  const id = createSafeId('quote');
  assert.match(id, /^[a-zA-Z0-9_-]+$/);
});
