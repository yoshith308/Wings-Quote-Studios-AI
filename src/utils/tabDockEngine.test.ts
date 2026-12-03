import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyDockPointerGesture,
  focusDetachedWindow,
  isPointerInDockReattachZone,
  moveDetachedWindow,
  openOrFocusDetachedWindow,
  reattachDetachedWindow,
} from './tabDockEngine';

test('classifies small pointer movement as idle click', () => {
  const res = classifyDockPointerGesture(3, -4, 0);
  assert.equal(res.phase, 'idle');
  assert.equal(res.detachProgress, 0);
  assert.equal(res.scaleX, 1);
  assert.equal(res.scaleY, 1);
});

test('classifies horizontal glide along fixed dock as scrub with elastic jelly stretch', () => {
  const res = classifyDockPointerGesture(42, -6, 14);
  assert.equal(res.phase, 'scrub');
  assert.ok(res.scaleX > 1);
  assert.ok(res.skewXDeg > 0);
});

test('triggers detach phase when pulling a tab upward past threshold', () => {
  const res = classifyDockPointerGesture(6, -64, 0);
  assert.equal(res.phase, 'detach');
  assert.equal(res.detachProgress, 1);
  assert.ok(res.scaleY > 1.08);
});

test('detects magnetic re-attach zone near the bottom dock', () => {
  assert.equal(isPointerInDockReattachZone(840, 900), true);
  assert.equal(isPointerInDockReattachZone(420, 900), false);
});

test('detaches, focuses, moves, and re-attaches floating tab windows within viewport bounds', () => {
  let wins = openOrFocusDetachedWindow([], 'catalog', 600, 320, 1440, 900);
  assert.equal(wins.length, 1);
  assert.equal(wins[0].id, 'catalog');
  assert.ok(wins[0].zIndex >= 61);

  wins = openOrFocusDetachedWindow(wins, 'crm', 820, 340, 1440, 900);
  assert.equal(wins.length, 2);
  assert.ok(wins[1].zIndex > wins[0].zIndex);

  wins = focusDetachedWindow(wins, 'catalog');
  const catalog = wins.find((w) => w.id === 'catalog')!;
  const crm = wins.find((w) => w.id === 'crm')!;
  assert.ok(catalog.zIndex > crm.zIndex);

  wins = moveDetachedWindow(wins, 'catalog', -400, -100, 1440, 900);
  const clamped = wins.find((w) => w.id === 'catalog')!;
  assert.ok(clamped.x >= 12);
  assert.ok(clamped.y >= 72);

  wins = reattachDetachedWindow(wins, 'catalog');
  assert.equal(wins.length, 1);
  assert.equal(wins[0].id, 'crm');
});
