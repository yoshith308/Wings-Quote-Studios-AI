import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createLiquidParticles,
  parseMultiPageProgressMeta,
  resolveParticleColors,
  stepLiquidParticles,
} from './pdfLiquidParticles';

test('parseMultiPageProgressMeta detects explicit multi-page counts and clamps currentPage', () => {
  const res = parseMultiPageProgressMeta({ currentPage: 2, totalPages: 5 });
  assert.equal(res.isMultiPage, true);
  assert.equal(res.currentPage, 2);
  assert.equal(res.totalPages, 5);

  const clamped = parseMultiPageProgressMeta({ currentPage: 9, totalPages: 4 });
  assert.equal(clamped.isMultiPage, true);
  assert.equal(clamped.currentPage, 4);
  assert.equal(clamped.totalPages, 4);

  const single = parseMultiPageProgressMeta({ currentPage: 1, totalPages: 1 });
  assert.equal(single.isMultiPage, false);
  assert.equal(single.totalPages, 1);
});

test('parseMultiPageProgressMeta parses stage strings for sheets, pages, and bulk exports', () => {
  const rendered = parseMultiPageProgressMeta({ stage: 'Rendered A4 sheet 3 of 6…' });
  assert.equal(rendered.isMultiPage, true);
  assert.equal(rendered.currentPage, 3);
  assert.equal(rendered.totalPages, 6);

  const capturing = parseMultiPageProgressMeta({ stage: 'Capturing 4 A4 sheets at 2× HD…' });
  assert.equal(capturing.isMultiPage, true);
  assert.equal(capturing.currentPage, 1);
  assert.equal(capturing.totalPages, 4);

  const downloaded = parseMultiPageProgressMeta({ stage: 'Downloaded 4 A4 sheets!' });
  assert.equal(downloaded.isMultiPage, true);
  assert.equal(downloaded.currentPage, 4);
  assert.equal(downloaded.totalPages, 4);

  const bulk = parseMultiPageProgressMeta({ formatLabel: 'Bulk PDF', stage: 'Preparing bulk PDF…' });
  assert.equal(bulk.isMultiPage, true);
  assert.ok(bulk.totalPages >= 2);

  const singleSheet = parseMultiPageProgressMeta({ stage: 'Capturing 1 A4 sheet at 2× HD…' });
  assert.equal(singleSheet.isMultiPage, false);
});

test('createLiquidParticles is deterministic and clamps particle counts within bounds', () => {
  const first = createLiquidParticles(28, 42);
  const second = createLiquidParticles(28, 42);
  assert.deepEqual(first, second);
  assert.equal(first.length, 28);

  const minClamped = createLiquidParticles(2, 42);
  assert.equal(minClamped.length, 8);

  const maxClamped = createLiquidParticles(200, 42);
  assert.equal(maxClamped.length, 64);

  for (const p of first) {
    assert.ok(p.x >= 0.06 && p.x <= 0.94);
    assert.ok(p.y >= 0 && p.y <= 1);
    assert.ok(p.radius > 0);
    assert.ok(p.speedY > 0);
    assert.ok(p.tintIndex === 0 || p.tintIndex === 1 || p.tintIndex === 2);
  }
});

test('stepLiquidParticles advances buoyancy upward, wraps cleanly, and settles slower upon completion', () => {
  const base = createLiquidParticles(16, 7).map((p, idx) => ({
    ...p,
    y: idx === 0 ? -0.079 : 0.5,
  }));

  const activeStep = stepLiquidParticles(base, 0.05, 1.0, {
    progressPercent: 60,
    isComplete: false,
  });
  const completeStep = stepLiquidParticles(base, 0.05, 1.0, {
    progressPercent: 100,
    isComplete: true,
  });

  // Particle 0 crossed top boundary (-0.08) and wrapped to bottom (> 1.0)
  assert.ok(activeStep[0].y > 1.0, `Expected wrapped y > 1.0, got ${activeStep[0].y}`);

  // Particle 1 moved upward (lower y) and moved faster during active export than when complete
  const activeDeltaY = base[1].y - activeStep[1].y;
  const completeDeltaY = base[1].y - completeStep[1].y;
  assert.ok(activeDeltaY > 0);
  assert.ok(completeDeltaY > 0);
  assert.ok(activeDeltaY > completeDeltaY);

  // Zero delta returns identical coordinates
  const zeroStep = stepLiquidParticles(base, 0, 1.0);
  assert.deepEqual(zeroStep, base);
});

test('resolveParticleColors produces valid RGBA strings for light, dark, and completion states', () => {
  const rgbaRe = /^rgba\(\d+,\s*\d+,\s*\d+,\s*0?\.\d{3}\)$/;
  for (const tint of [0, 1, 2] as const) {
    for (const isDark of [false, true]) {
      for (const isComplete of [false, true]) {
        const colors = resolveParticleColors(tint, isDark, isComplete, 0.5);
        assert.match(colors.fill, rgbaRe);
        assert.match(colors.rim, rgbaRe);
      }
    }
  }
  const completeTint = resolveParticleColors(1, false, true, 0.6);
  assert.ok(completeTint.fill.startsWith('rgba(16, 185, 129,'));
});
