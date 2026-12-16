import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FAST_PASSTHROUGH_MAX_BYTES,
  MAX_SCAN_IMAGE_DIMENSION,
  MAX_SCAN_IMAGE_RAW_BYTES,
  computeScaledDimensions,
  estimateDataUrlBytes,
  shouldBypassCompression,
  validateScanImageFile,
} from './imageCompression.ts';

test('validateScanImageFile accepts PNG, JPG, and WebP up to 8 MB and rejects invalid files', () => {
  assert.deepEqual(validateScanImageFile({ type: 'image/jpeg', size: 2_500_000 }), { valid: true });
  assert.deepEqual(validateScanImageFile({ type: 'image/png', size: 512_000 }), { valid: true });
  assert.deepEqual(validateScanImageFile({ type: 'image/webp', size: MAX_SCAN_IMAGE_RAW_BYTES }), { valid: true });

  const badType = validateScanImageFile({ type: 'application/pdf', size: 100_000 });
  assert.equal(badType.valid, false);
  assert.match(badType.error || '', /PNG, JPG, or WebP/i);

  const tooLarge = validateScanImageFile({ type: 'image/jpeg', size: MAX_SCAN_IMAGE_RAW_BYTES + 1 });
  assert.equal(tooLarge.valid, false);
  assert.match(tooLarge.error || '', /8 MB/i);

  const empty = validateScanImageFile({ type: 'image/png', size: 0 });
  assert.equal(empty.valid, false);
});

test('computeScaledDimensions scales landscape and portrait images within 1600px preserving aspect ratio', () => {
  const landscape = computeScaledDimensions(4000, 3000, MAX_SCAN_IMAGE_DIMENSION);
  assert.equal(landscape.width, 1600);
  assert.equal(landscape.height, 1200);
  assert.equal(landscape.wasResized, true);

  const portrait = computeScaledDimensions(2400, 3200, MAX_SCAN_IMAGE_DIMENSION);
  assert.equal(portrait.width, 1200);
  assert.equal(portrait.height, 1600);
  assert.equal(portrait.wasResized, true);
});

test('computeScaledDimensions never upscales small images', () => {
  const small = computeScaledDimensions(1024, 768, MAX_SCAN_IMAGE_DIMENSION);
  assert.deepEqual(small, { width: 1024, height: 768, wasResized: false });
});

test('shouldBypassCompression passes through crisp small images under 800 KB within 1600px only', () => {
  assert.equal(shouldBypassCompression(500 * 1024, 1200, 900), true);
  assert.equal(shouldBypassCompression(FAST_PASSTHROUGH_MAX_BYTES, 1200, 900), false);
  assert.equal(shouldBypassCompression(500 * 1024, 2000, 1000), false);
  assert.equal(shouldBypassCompression(4_500_000, 1200, 900), false);
});

test('estimateDataUrlBytes measures UTF-8 byte length accurately', () => {
  const sample = 'data:image/jpeg;base64,' + 'A'.repeat(1000);
  assert.equal(estimateDataUrlBytes(sample), sample.length);
});
