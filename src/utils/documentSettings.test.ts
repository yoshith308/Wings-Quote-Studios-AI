import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceNumberGeneratorCounter,
  buildMergedPresetConfig,
  computeValidUntilDate,
  DEFAULT_GLOBAL_DOCUMENT_DEFAULTS,
  DEFAULT_NUMBER_GENERATOR_CONFIG,
  extractSequenceFromDocumentNumber,
  formatDocumentNumber,
  generateConfiguredDocumentNumber,
  inferValidityPreset,
  normalizeGlobalDocumentDefaults,
  normalizeProductThumbnailSize,
  reformatDocumentNumberWithPattern,
  resolveEffectiveBankDetails,
  resolveProductThumbnailDimensions,
} from './documentSettings';
import { buildDefaultPresets } from './defaultPresets';

test('formatDocumentNumber replaces all pattern tokens and trims empty suffix cleanly', () => {
  const refDate = new Date('2026-12-07T10:00:00Z');
  const rendered = formatDocumentNumber(
    {
      prefix: 'WINGS-Q',
      suffix: '',
      pattern: '[PREFIX]-[YYYY][MM][DD]-[SEQ]-[SUFFIX]',
      nextSequence: 42,
      padLength: 5,
    },
    42,
    refDate
  );
  assert.equal(rendered, 'WINGS-Q-20261207-00042');

  const withSuffix = formatDocumentNumber(
    {
      prefix: 'INV',
      suffix: 'LK',
      pattern: '[PREFIX]/[YY]/[SEQ]-[SUFFIX]',
      nextSequence: 500001,
      padLength: 6,
    },
    500001,
    refDate
  );
  assert.equal(withSuffix, 'INV/26/500001-LK');
});

test('generateConfiguredDocumentNumber avoids collisions and advanceNumberGeneratorCounter increments persisted sequence', () => {
  const refDate = new Date('2026-12-07T10:00:00Z');
  const config = {
    ...DEFAULT_NUMBER_GENERATOR_CONFIG,
    quotation: {
      prefix: 'WE-Q',
      suffix: '',
      pattern: '[PREFIX]-[YY][MM]-[SEQ]',
      nextSequence: 100001,
      padLength: 6,
    },
  };

  // First generation skips already-existing 100001
  const first = generateConfiguredDocumentNumber(
    'quotation',
    config,
    ['WE-Q-2612-100001'],
    refDate
  );
  assert.equal(first.number, 'WE-Q-2612-100002');
  assert.equal(first.sequenceUsed, 100002);

  // Advancing counter sets nextSequence to 100003
  const advanced = advanceNumberGeneratorCounter(config, 'quotation', first.number);
  assert.equal(advanced.quotation.nextSequence, 100003);
  assert.equal(advanced.invoice.nextSequence, 500001);
  assert.equal(advanced.note.nextSequence, 900001);

  const second = generateConfiguredDocumentNumber('quotation', advanced, [first.number], refDate);
  assert.equal(second.number, 'WE-Q-2612-100003');
});

test('reformatDocumentNumberWithPattern preserves existing sequence when user updates pattern in Settings', () => {
  const refDate = new Date('2026-12-07T10:00:00Z');
  const updatedConfig = {
    ...DEFAULT_NUMBER_GENERATOR_CONFIG,
    quotation: {
      prefix: 'PRO-Q',
      suffix: 'EX',
      pattern: '[PREFIX]-[YYYY]-[SEQ]-[SUFFIX]',
      nextSequence: 100001,
      padLength: 6,
    },
  };

  const reformatted = reformatDocumentNumberWithPattern(
    'WE-Q-2612-100007',
    'quotation',
    updatedConfig,
    refDate
  );
  assert.equal(reformatted, 'PRO-Q-2026-100007-EX');
  assert.equal(extractSequenceFromDocumentNumber(reformatted), 100007);
});

test('computeValidUntilDate defaults to 30 days, supports 1 year (including leap day clamping) and custom durations', () => {
  assert.equal(DEFAULT_GLOBAL_DOCUMENT_DEFAULTS.validityDefaults.defaultPreset, '30d');

  // 30 days from 2026-12-07 -> 2027-01-06
  assert.equal(computeValidUntilDate('2026-12-07', '30d'), '2027-01-06');

  // 1 year from 2026-12-07 -> 2027-12-07
  assert.equal(computeValidUntilDate('2026-12-07', '1y'), '2027-12-07');

  // Leap day clamping: 2028-02-29 + 1 year -> 2029-02-28
  assert.equal(computeValidUntilDate('2028-02-29', '1y'), '2029-02-28');

  // Custom 45 days from 2026-12-07 -> 2027-01-21
  assert.equal(computeValidUntilDate('2026-12-07', 'custom', 45), '2027-01-21');

  assert.deepEqual(inferValidityPreset('2026-12-07', '2027-01-06'), { preset: '30d', days: 30 });
  assert.deepEqual(inferValidityPreset('2026-12-07', '2027-12-07'), { preset: '1y', days: 365 });
  assert.deepEqual(inferValidityPreset('2026-12-07', '2027-01-21'), { preset: 'custom', days: 45 });
});

test('buildMergedPresetConfig applies global Settings defaults while letting per-document Builder overrides win', () => {
  const officialPreset = buildDefaultPresets('u1')[0];
  const globalDefaults = normalizeGlobalDocumentDefaults({
    sectionLabels: {
      ...DEFAULT_GLOBAL_DOCUMENT_DEFAULTS.sectionLabels,
      preparedFor: 'Valued Buyer',
      bankDetails: 'Wire Remittance Details',
    },
    layoutStyling: {
      ...DEFAULT_GLOBAL_DOCUMENT_DEFAULTS.layoutStyling,
      fontFamily: 'serif',
      paperFrameStyle: 'double-formal',
      accentColorOverride: '#0369a1',
      showBankDetails: true,
    },
    bankDetails: {
      bankName: 'Sampath Bank PLC',
      accountName: 'Wings Industrial Exports',
      accountNumber: '1044-5566-7788',
      branchName: 'Colombo Corporate',
      swiftCode: 'BSAMLKLX',
    },
  });

  // Without per-document overrides, global defaults take effect
  const mergedGlobalOnly = buildMergedPresetConfig(officialPreset.config, globalDefaults, {});
  assert.equal(mergedGlobalOnly.fontFamily, 'serif');
  assert.equal(mergedGlobalOnly.paperFrameStyle, 'double-formal');
  assert.equal(mergedGlobalOnly.accentColorOverride, '#0369a1');
  assert.equal(mergedGlobalOnly.showBankDetails, true);
  assert.equal(mergedGlobalOnly.sectionLabels?.preparedFor, 'Valued Buyer');
  assert.equal(mergedGlobalOnly.sectionLabels?.bankDetails, 'Wire Remittance Details');

  // With per-document Builder override, document override wins without mutating globalDefaults
  const mergedWithDocOverride = buildMergedPresetConfig(officialPreset.config, globalDefaults, {
    fontFamily: 'mono',
    sectionLabels: { preparedFor: 'Export Consignee' },
  });
  assert.equal(mergedWithDocOverride.fontFamily, 'mono');
  assert.equal(mergedWithDocOverride.paperFrameStyle, 'double-formal');
  assert.equal(mergedWithDocOverride.sectionLabels?.preparedFor, 'Export Consignee');
  assert.equal(mergedWithDocOverride.sectionLabels?.bankDetails, 'Wire Remittance Details');
  assert.equal(globalDefaults.sectionLabels.preparedFor, 'Valued Buyer');

  // Bank details helper falls back to global defaults and lets doc override win
  assert.equal(resolveEffectiveBankDetails(undefined, globalDefaults).bankName, 'Sampath Bank PLC');
  assert.equal(
    resolveEffectiveBankDetails(
      { ...globalDefaults.bankDetails, bankName: 'HNB Corporate' },
      globalDefaults
    ).bankName,
    'HNB Corporate'
  );
});

test('resolveProductThumbnailDimensions maps sm/md/lg/xl accurately and persists via global defaults + per-doc overrides', () => {
  assert.equal(normalizeProductThumbnailSize(undefined), 'md');
  assert.equal(normalizeProductThumbnailSize('invalid'), 'md');
  assert.equal(normalizeProductThumbnailSize('xl'), 'xl');

  assert.equal(resolveProductThumbnailDimensions('sm').px, 36);
  assert.equal(resolveProductThumbnailDimensions('md').px, 52);
  assert.equal(resolveProductThumbnailDimensions('lg').px, 76);
  assert.equal(resolveProductThumbnailDimensions('xl').px, 104);
  assert.equal(resolveProductThumbnailDimensions('xl').tableColWidthPx, 120);

  // Smooth scaling with typographyScale
  assert.equal(resolveProductThumbnailDimensions('lg', 1.1).scaledPx, 84);

  const officialPreset = buildDefaultPresets('u1')[0];
  const savedDefaults = normalizeGlobalDocumentDefaults({
    layoutStyling: {
      ...DEFAULT_GLOBAL_DOCUMENT_DEFAULTS.layoutStyling,
      productThumbnailSize: 'lg',
    },
  });
  assert.equal(savedDefaults.layoutStyling.productThumbnailSize, 'lg');

  // Global default applies cleanly when doc has no override
  const mergedDefault = buildMergedPresetConfig(officialPreset.config, savedDefaults, {});
  assert.equal(mergedDefault.productThumbnailSize, 'lg');

  // Per-document override wins without mutating saved global default
  const mergedOverride = buildMergedPresetConfig(officialPreset.config, savedDefaults, {
    productThumbnailSize: 'xl',
  });
  assert.equal(mergedOverride.productThumbnailSize, 'xl');
  assert.equal(savedDefaults.layoutStyling.productThumbnailSize, 'lg');
});

