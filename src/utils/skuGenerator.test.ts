import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SKU_FORMAT_CONFIG,
  deriveCategoryCode,
  generateUniqueSku,
  normalizeSkuFormatConfig,
} from './skuGenerator.ts';

test('generateUniqueSku produces default WINGS-PROD-[RANDOM]-[DATE] format', () => {
  const fixedDate = new Date('2026-12-03T10:00:00Z');
  let seed = 0;
  const deterministicRand = () => {
    seed = (seed + 0.17) % 1;
    return seed;
  };

  const sku = generateUniqueSku({
    config: DEFAULT_SKU_FORMAT_CONFIG,
    existingSkus: [],
    now: fixedDate,
    randomFn: deterministicRand,
  });

  assert.match(sku, /^WINGS-PROD-[A-Z0-9]{4}-2612$/);
});

test('generateUniqueSku guarantees distinct SKUs across 50 generated catalog items', () => {
  const existing: string[] = [];
  const fixedDate = new Date('2026-12-03T10:00:00Z');

  for (let i = 0; i < 50; i += 1) {
    const nextSku = generateUniqueSku({
      config: DEFAULT_SKU_FORMAT_CONFIG,
      existingSkus: existing,
      now: fixedDate,
    });
    assert.equal(existing.includes(nextSku), false, `duplicate SKU detected: ${nextSku}`);
    existing.push(nextSku);
  }

  assert.equal(new Set(existing).size, 50);
});

test('generateUniqueSku avoids collisions even when randomFn returns constant values or static pattern is used', () => {
  const fixedDate = new Date('2026-12-03T10:00:00Z');
  const first = generateUniqueSku({
    config: {
      prefix: 'ACME',
      suffix: 'LK',
      pattern: '[PREFIX]-[CAT]-[DATE]',
      dateFormat: 'YYMMDD',
    },
    category: 'Industrial Gloves',
    existingSkus: [],
    now: fixedDate,
  });
  assert.equal(first, 'ACME-GLV-261203-LK');

  const second = generateUniqueSku({
    config: {
      prefix: 'ACME',
      suffix: 'LK',
      pattern: '[PREFIX]-[CAT]-[DATE]',
      dateFormat: 'YYMMDD',
    },
    category: 'Industrial Gloves',
    existingSkus: [first],
    now: fixedDate,
  });
  assert.notEqual(second, first);
  assert.equal(second, 'ACME-GLV-261203-LK-02');
});

test('deriveCategoryCode extracts smart 3-letter codes and normalizeSkuFormatConfig clamps values', () => {
  assert.equal(deriveCategoryCode('Industrial Gloves'), 'GLV');
  assert.equal(deriveCategoryCode('Cotton'), 'CTN');
  assert.equal(deriveCategoryCode(''), 'GEN');

  const normalized = normalizeSkuFormatConfig({
    prefix: 'wings co!',
    suffix: 'v2',
    randomLength: 99,
  });
  assert.equal(normalized.prefix, 'WINGSCO');
  assert.equal(normalized.suffix, 'V2');
  assert.equal(normalized.randomLength, 8);
});
