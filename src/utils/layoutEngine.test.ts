import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_A4_SECTION_ORDER,
  DEFAULT_QR_SECTION_ORDER,
  applyCanvasDragDelta,
  applyCanvasScaleDelta,
  createSnapToGridModifier,
  moveSectionByDelta,
  normalizeSectionOrder,
  reorderSectionList,
  snapValueToGrid,
} from './layoutEngine';

test('normalizeSectionOrder preserves custom order, removes duplicates, and appends missing sections', () => {
  const result = normalizeSectionOrder(
    ['items', 'header', 'items', 'invalid' as never],
    DEFAULT_A4_SECTION_ORDER
  );
  assert.equal(result[0], 'items');
  assert.equal(result[1], 'header');
  assert.equal(result.length, DEFAULT_A4_SECTION_ORDER.length);
  assert.equal(new Set(result).size, DEFAULT_A4_SECTION_ORDER.length);
});

test('reorderSectionList moves dragged section cleanly without mutating source', () => {
  const original = [...DEFAULT_A4_SECTION_ORDER];
  const moved = reorderSectionList(original, 'bank', 'client');
  assert.deepEqual(original, DEFAULT_A4_SECTION_ORDER);
  assert.equal(moved.indexOf('bank'), 1);
  assert.equal(moved.indexOf('client'), 2);
});

test('moveSectionByDelta shifts up/down and respects list boundaries', () => {
  const movedUp = moveSectionByDelta(DEFAULT_QR_SECTION_ORDER, 'kpis', -1);
  assert.equal(movedUp[0], 'kpis');
  assert.equal(movedUp[1], 'announcement');

  const atTop = moveSectionByDelta(DEFAULT_QR_SECTION_ORDER, 'announcement', -1);
  assert.deepEqual(atTop, DEFAULT_QR_SECTION_ORDER);
});

test('applyCanvasDragDelta accounts for preview scale, clamps bounds, and snaps to center zero', () => {
  const origin = { x: 10, y: 20, scale: 1, rotation: 0, opacity: 1 };
  // Move by 40px at 0.8x zoom => +50px A4 units
  const dragged = applyCanvasDragDelta(origin, 40, -16, 0.8);
  assert.equal(dragged.transform.x, 60);
  assert.equal(dragged.transform.y, 0);
  assert.equal(dragged.snappedY, true);

  // Snap to zero when within 6px
  const snapped = applyCanvasDragDelta({ x: 3, y: -4, scale: 1, rotation: 0, opacity: 1 }, 0, 0, 1);
  assert.equal(snapped.transform.x, 0);
  assert.equal(snapped.transform.y, 0);
  assert.equal(snapped.snappedX, true);

  // Clamp bounds
  const clamped = applyCanvasDragDelta(origin, 5000, -5000, 1);
  assert.equal(clamped.transform.x, 320);
  assert.equal(clamped.transform.y, -360);
});

test('applyCanvasScaleDelta adjusts scale smoothly and clamps within min/max', () => {
  const origin = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
  const grown = applyCanvasScaleDelta(origin, 80, 1);
  assert.equal(grown.scale, 1.5);

  const maxClamped = applyCanvasScaleDelta(origin, 999, 1);
  assert.equal(maxClamped.scale, 2.4);

  const minClamped = applyCanvasScaleDelta(origin, -999, 1);
  assert.equal(minClamped.scale, 0.4);
});

test('snapValueToGrid and createSnapToGridModifier snap widget drag coordinates to exact grid increments', () => {
  assert.equal(snapValueToGrid(23, 16), 16);
  assert.equal(snapValueToGrid(25, 16), 32);
  assert.equal(snapValueToGrid(-19, 16), -16);
  assert.equal(snapValueToGrid(17, 8), 16);

  const modOn = createSnapToGridModifier(16, true);
  const snapped = modOn({ transform: { x: 26, y: -39, scaleX: 1, scaleY: 1 } });
  assert.equal(snapped.x, 32);
  assert.equal(snapped.y, -32);

  const modOff = createSnapToGridModifier(16, false);
  const raw = modOff({ transform: { x: 26, y: -39, scaleX: 1, scaleY: 1 } });
  assert.equal(raw.x, 26);
  assert.equal(raw.y, -39);

  // Canvas drag with gridSize=16
  const canvasSnapped = applyCanvasDragDelta(
    { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    26,
    41,
    1,
    { gridSize: 16 }
  );
  assert.equal(canvasSnapped.transform.x, 32);
  assert.equal(canvasSnapped.transform.y, 48);
});
