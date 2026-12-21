import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampGlassBlurPx,
  clampGlassRefractionPct,
  clampGlassTint,
  computeGlassTintVariables,
  computeLiquidGlass2Variables,
  evaluateIos27OpticalPixel,
  evaluateSiriBellyLens,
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

test('computeLiquidGlass2Variables enforces crystal-clear 2px glass blur, 1px dock blur, 100% refraction, and ultra-transparent fills', () => {
  assert.equal(clampGlassBlurPx(-5), 0);
  assert.equal(clampGlassBlurPx(42), 18);
  assert.equal(clampGlassBlurPx('bad'), 2);

  assert.equal(clampGlassRefractionPct(-10), 0);
  assert.equal(clampGlassRefractionPct(250), 150);
  assert.equal(clampGlassRefractionPct('bad'), 100);

  const lightVars = computeLiquidGlass2Variables({ blurPx: 2, refractionPct: 100, isDark: false });
  assert.equal(lightVars['--ios27-glass-blur'], '2px');
  assert.equal(lightVars['--ios27-dock-blur'], '1px');
  assert.equal(lightVars['--glass-blur'], '2px');
  assert.equal(lightVars['--glass-blur-dock'], '1px');
  assert.equal(lightVars['--glass-blur-menu'], '2px');
  assert.equal(lightVars['--glass-blur-droplet'], '0px');
  assert.equal(lightVars['--glass-refraction-pct'], '100%');
  assert.equal(lightVars['--glass-saturate'], '195%');
  assert.equal(lightVars['--glass-fill'], 'rgba(255, 255, 255, 0.24)');
  assert.equal(lightVars['--glass-fill-dock'], 'rgba(255, 255, 255, 0.180)');

  const darkVars = computeLiquidGlass2Variables({ blurPx: 0, refractionPct: 150, isDark: true });
  assert.equal(darkVars['--ios27-glass-blur'], '0px');
  assert.equal(darkVars['--ios27-dock-blur'], '0px');
  assert.equal(darkVars['--glass-refraction-pct'], '150%');
  assert.equal(darkVars['--glass-fill'], 'rgba(18, 22, 32, 0.3)');
});

test('evaluateIos27OpticalPixel computes physical Snell Law (n=1.50, slope=2.6) displacement and Blue-channel 3D specular rim light', () => {
  const panelOpts = { width: 320, height: 224, radius: 28, bevelPx: 24, ior: 1.5, slope: 2.6, bodyMagnify: 0 };

  // Center of an editable panel (bodyMagnify = 0) stays 100% neutral (128, 128) with zero rim light
  const center = evaluateIos27OpticalPixel(0, 0, panelOpts);
  assert.equal(center.r, 128);
  assert.equal(center.g, 128);
  assert.equal(center.b, 0);

  // Near top-left bevel rim (inside r=28 corner arc) -> strong INWARD (+X/+Y) Snell displacement + bright Blue specular rim
  const topLeftRim = evaluateIos27OpticalPixel(-150, -100, panelOpts);
  assert.ok(topLeftRim.r > 180, `Expected strong inward +X bevel refraction, got ${topLeftRim.r}`);
  assert.ok(topLeftRim.g > 180, `Expected strong inward +Y bevel refraction, got ${topLeftRim.g}`);
  assert.ok(topLeftRim.b > 150, `Expected bright Blue-channel 3D top-left specular rim, got ${topLeftRim.b}`);

  // Droplet lens with bodyMagnify=0.26 exhibits gentle inward convex lens magnification
  const dropletOpts = { width: 240, height: 112, radius: 56, bevelPx: 28, ior: 1.5, slope: 2.6, bodyMagnify: 0.26 };
  const innerRight = evaluateIos27OpticalPixel(68, 0, dropletOpts);
  assert.ok(innerRight.r < 121, `Expected gentle inward convex body magnification on droplet, got ${innerRight.r}`);
});

test('evaluateSiriBellyLens keeps upper hemisphere neutral and bends lower hemisphere inward with Blue-channel bottom crescent', () => {
  const upper = evaluateSiriBellyLens(0, -0.5);
  assert.equal(upper.r, 128);
  assert.equal(upper.g, 128);
  assert.equal(upper.b, 0);

  const lowerBottomRim = evaluateSiriBellyLens(0, 0.92);
  assert.equal(lowerBottomRim.r, 128);
  assert.ok(lowerBottomRim.g < 45, `Expected strong inward lower spherical Snell refraction, got ${lowerBottomRim.g}`);
  assert.ok(lowerBottomRim.b > 140, `Expected bright Blue-channel lower specular crescent, got ${lowerBottomRim.b}`);
});
