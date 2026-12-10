import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampExportProgress,
  computeBulkPdfExportProgress,
  computeLiquidRingGeometry,
  formatExportResolutionLabel,
  resolvePdfExportPipeline,
  stepLiquidSpring,
} from './pdfExportSpring';

test('clampExportProgress guards NaN, negative, and >100 values', () => {
  assert.equal(clampExportProgress(Number.NaN), 0);
  assert.equal(clampExportProgress(-15), 0);
  assert.equal(clampExportProgress(42.5), 42.5);
  assert.equal(clampExportProgress(130), 100);
});

test('stepLiquidSpring smoothly converges from 0 to target within bounded [0..100] range', () => {
  let state = { value: 0, velocity: 0, settled: false };
  for (let i = 0; i < 180; i += 1) {
    state = stepLiquidSpring(state, 74, 1 / 60);
    assert.ok(state.value >= 0 && state.value <= 100);
  }
  assert.equal(state.settled, true);
  assert.equal(state.value, 74);
  assert.equal(state.velocity, 0);
});

test('stepLiquidSpring remains stable across large frame dt spikes during canvas rasterization', () => {
  const stepped = stepLiquidSpring({ value: 26, velocity: 12 }, 84, 0.25);
  assert.ok(Number.isFinite(stepped.value));
  assert.ok(Number.isFinite(stepped.velocity));
  assert.ok(stepped.value > 26 && stepped.value <= 100);
});

test('computeLiquidRingGeometry locks dashOffset, orb coordinates, and wave height to percent', () => {
  const start = computeLiquidRingGeometry(0, 60, 82);
  assert.equal(start.showOrb, false);
  assert.equal(Math.round(start.dashOffset), Math.round(start.circumference));
  assert.equal(start.waveTranslateYPct, 94);

  const quarter = computeLiquidRingGeometry(25, 60, 82);
  assert.equal(quarter.showOrb, true);
  assert.ok(Math.abs(quarter.orbX - 142) < 0.01);
  assert.ok(Math.abs(quarter.orbY - 82) < 0.01);
  assert.ok(quarter.waveTranslateYPct < start.waveTranslateYPct);

  const done = computeLiquidRingGeometry(100, 60, 82);
  assert.equal(done.showOrb, false);
  assert.equal(done.dashOffset, 0);
  assert.equal(done.waveTranslateYPct, 4);
});

test('resolvePdfExportPipeline transitions cleanly through Prepare, Rasterize, Compose, and Save', () => {
  const p1 = resolvePdfExportPipeline(12);
  assert.equal(p1.activePhase.id, 'prepare');
  assert.equal(p1.isComplete, false);
  assert.deepEqual(
    p1.phases.map((p) => p.status),
    ['active', 'pending', 'pending', 'pending']
  );

  const p2 = resolvePdfExportPipeline(52);
  assert.equal(p2.activePhase.id, 'rasterize');
  assert.deepEqual(
    p2.phases.map((p) => p.status),
    ['completed', 'active', 'pending', 'pending']
  );

  const p3 = resolvePdfExportPipeline(86);
  assert.equal(p3.activePhase.id, 'compose');
  assert.deepEqual(
    p3.phases.map((p) => p.status),
    ['completed', 'completed', 'active', 'pending']
  );

  const p4 = resolvePdfExportPipeline(100);
  assert.equal(p4.activePhase.id, 'save');
  assert.equal(p4.isComplete, true);
  assert.deepEqual(
    p4.phases.map((p) => p.status),
    ['completed', 'completed', 'completed', 'completed']
  );
});

test('computeBulkPdfExportProgress & formatExportResolutionLabel produce deterministic labels', () => {
  assert.equal(computeBulkPdfExportProgress(0, 4), 16);
  assert.equal(computeBulkPdfExportProgress(2, 4), 52);
  assert.equal(computeBulkPdfExportProgress(4, 4), 88);
  assert.equal(formatExportResolutionLabel(1), '1× Standard');
  assert.equal(formatExportResolutionLabel(2), '2× HD');
  assert.equal(formatExportResolutionLabel(3), '3× Ultra Print');
});
