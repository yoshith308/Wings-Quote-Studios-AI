import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DENSITY_MODES,
  getDensityCssVariables,
  normalizeDensityMode,
} from './densityConfig';

test('normalizeDensityMode validates known modes and falls back to comfortable', () => {
  assert.equal(normalizeDensityMode('compact'), 'compact');
  assert.equal(normalizeDensityMode('comfortable'), 'comfortable');
  assert.equal(normalizeDensityMode('spacious'), 'spacious');
  assert.equal(normalizeDensityMode('unknown'), 'comfortable');
  assert.equal(normalizeDensityMode(null), 'comfortable');
});

test('getDensityCssVariables scales container padding and grid gaps monotonically', () => {
  const compact = getDensityCssVariables('compact');
  const comfortable = getDensityCssVariables('comfortable');
  const spacious = getDensityCssVariables('spacious');

  assert.ok(parseInt(compact['--ws-container-pad'], 10) < parseInt(comfortable['--ws-container-pad'], 10));
  assert.ok(parseInt(comfortable['--ws-container-pad'], 10) < parseInt(spacious['--ws-container-pad'], 10));
  assert.ok(parseInt(compact['--ws-grid-gap'], 10) < parseInt(comfortable['--ws-grid-gap'], 10));
  assert.ok(parseInt(comfortable['--ws-grid-gap'], 10) < parseInt(spacious['--ws-grid-gap'], 10));
  assert.equal(compact['--ws-density-duration'], '420ms');
  assert.ok(comfortable['--ws-density-ease'].includes('cubic-bezier'));
  assert.equal(Object.keys(DENSITY_MODES).length, 3);
});
