import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampGlassTint,
  computeGlassTintVariables,
  evaluateSquircleBevel,
  IOS27_MOTION,
  IOS27_RADII,
} from './liquidGlassTokens';
import {
  generateInvoiceNumber,
  generateInvoicePoNumber,
  generateNoticeNumber,
  generateQuoteNumber,
  WORKSPACE_SEQUENCE_BANDS,
} from './calculations';

test('massive-gap workspace document numbering isolates Q (100000+), INV (500000+), and NTC (900000+)', () => {
  const q1 = generateQuoteNumber(0);
  const inv1 = generateInvoiceNumber(0);
  const ntc1 = generateNoticeNumber(0);
  const po1 = generateInvoicePoNumber(0);

  assert.match(q1, /^WE-Q-\d{4}-100001$/);
  assert.match(inv1, /^WE-INV-\d{4}-500001$/);
  assert.match(ntc1, /^WE-NTC-\d{4}-900001$/);
  assert.match(po1, /^PO-INV-\d{4}-500001$/);

  // Massive gap separation (>350,000 apart) guarantees zero overlap
  assert.ok(
    WORKSPACE_SEQUENCE_BANDS.invoice.base - WORKSPACE_SEQUENCE_BANDS.quotation.base >= 400000
  );
  assert.ok(
    WORKSPACE_SEQUENCE_BANDS.note.base - WORKSPACE_SEQUENCE_BANDS.invoice.base >= 400000
  );

  // Existing highest sequence in same band increments monotonically
  const qNext = generateQuoteNumber(1, [q1, 'WE-Q-2612-100042']);
  assert.match(qNext, /^WE-Q-\d{4}-100043$/);

  const invNext = generateInvoiceNumber(1, ['WE-INV-2612-500019']);
  assert.match(invNext, /^WE-INV-\d{4}-500020$/);

  const ntcNext = generateNoticeNumber(1, ['WE-NTC-2612-900007']);
  assert.match(ntcNext, /^WE-NTC-\d{4}-900008$/);
});

test('evaluateSquircleBevel keeps flat center neutral (128,128) and bends smoothly near bevel edges', () => {
  const center = evaluateSquircleBevel(0, 0, 0.18);
  assert.equal(center.r, 128);
  assert.equal(center.g, 128);
  assert.equal(center.strength, 0);

  const rightEdge = evaluateSquircleBevel(0.96, 0, 0.18);
  assert.ok(rightEdge.r > 200, `Expected strong positive X displacement, got ${rightEdge.r}`);
  assert.equal(rightEdge.g, 128);

  const topEdge = evaluateSquircleBevel(0, -0.96, 0.18);
  assert.equal(topEdge.r, 128);
  assert.ok(topEdge.g < 60, `Expected strong negative Y displacement, got ${topEdge.g}`);
});

test('computeGlassTintVariables scales fill, blur (<=28px), and edge dark smoothly from 0 to 1', () => {
  assert.equal(clampGlassTint(-2), 0);
  assert.equal(clampGlassTint(5), 1);
  assert.equal(clampGlassTint('bad'), 0.25);

  const defaultLight = computeGlassTintVariables(0.25, false);
  const defaultDark = computeGlassTintVariables(0.25, true);
  assert.equal(defaultLight['--glass-fill'], 'rgba(255, 255, 255, 0.18)');
  assert.equal(defaultDark['--glass-fill'], 'rgba(30, 30, 32, 0.35)');
  assert.equal(defaultLight['--glass-blur'], '20px');

  const clearLight = computeGlassTintVariables(0, false);
  const tintedLight = computeGlassTintVariables(1, false);
  const clearBlur = parseInt(clearLight['--glass-blur'], 10);
  const tintedBlur = parseInt(tintedLight['--glass-blur'], 10);

  assert.ok(clearBlur >= 12 && clearBlur <= 24);
  assert.ok(tintedBlur > clearBlur && tintedBlur <= 28);
  assert.equal(IOS27_RADII.card, '28px');
  assert.ok(IOS27_MOTION.spring.startsWith('linear('));
});
