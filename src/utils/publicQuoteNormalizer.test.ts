import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeQuoteFingerprint,
  normalizePublicQuoteSnapshot,
} from './publicQuoteNormalizer';
import { PublicQuoteSnapshot } from '../types';

test('normalizePublicQuoteSnapshot returns null for empty or invalid input', () => {
  assert.equal(normalizePublicQuoteSnapshot(null), null);
  assert.equal(normalizePublicQuoteSnapshot(undefined), null);
  assert.equal(normalizePublicQuoteSnapshot({ shareId: 'q_123' }), null);
});

test('normalizePublicQuoteSnapshot safely hydrates legacy partial snapshots without throwing', () => {
  const legacyRaw = {
    shareId: 'q_legacy_01',
    quoteNumber: 'WE-Q-2611-0009',
    quoteData: {
      id: 'qt_1',
      quoteNumber: 'WE-Q-2611-0009',
      currency: 'LKR',
      payload: {
        customerName: 'Lanka Safety Supplies',
        lineItems: [
          {
            id: 'li_1',
            name: '13G Nylon Grip Glove',
            sku: 'WE-NYL-13G',
            quantity: 500,
            unit: 'Pair',
            unitPriceLkr: 240,
          },
        ],
      },
    },
    presetData: {
      id: 'preset_legacy',
      name: 'Legacy Official',
      config: {
        showLogo: true,
      },
    },
  } as unknown as Partial<PublicQuoteSnapshot>;

  const normalized = normalizePublicQuoteSnapshot(legacyRaw);
  assert.ok(normalized);
  assert.equal(normalized.shareId, 'q_legacy_01');
  assert.equal(normalized.quoteData.exchangeRate, 1);
  assert.equal(normalized.quoteData.payload.lineItems.length, 1);
  assert.equal(normalized.quoteData.payload.lineItems[0].unitMultiplier, 1);
  assert.equal(normalized.quoteData.payload.signature.transform.scale, 1);
  assert.equal(normalized.presetData.config.logoTransform.opacity, 1);
  assert.equal(normalized.presetData.config.bottomBorderTransform.scale, 1);
  assert.equal(normalized.verificationConfig.allowVolumeSimulator, true);
  assert.equal(normalized.verificationConfig.enableClientResponseActions, true);
  assert.equal(normalized.verificationConfig.showVerificationHash, true);
});

test('computeQuoteFingerprint produces deterministic WE-XXXX-XXXX-XXXX verification code', () => {
  const snap = normalizePublicQuoteSnapshot({
    shareId: 'q_verify_77',
    quoteNumber: 'WE-Q-2612-0042',
    quoteData: {
      id: 'qt_42',
      ownerId: 'u_1',
      quoteNumber: 'WE-Q-2612-0042',
      status: 'Sent',
      currency: 'LKR',
      exchangeRate: 1,
      customerId: 'c_1',
      presetId: 'preset_official_wings',
      publicShareId: 'q_verify_77',
      grandTotal: 120000,
      grandTotalLkr: 120000,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      payload: {
        customerName: 'Colombo Port Logistics',
        lineItems: [
          {
            id: 'li_1',
            name: '7G Cotton Knitted Glove',
            sku: 'WE-COT-7G',
            quantity: 1000,
            unit: 'Pair',
            unitMultiplier: 1,
            unitPriceLkr: 120,
            discountPercent: 0,
          },
        ],
      } as PublicQuoteSnapshot['quoteData']['payload'],
    },
  });

  assert.ok(snap);
  const hash1 = computeQuoteFingerprint(snap);
  const hash2 = computeQuoteFingerprint(snap);
  assert.equal(hash1, hash2);
  assert.match(hash1, /^WE-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
});
