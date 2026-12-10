import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveActiveCaretIndex,
  computeDirectionalCaretPhysics,
  resolveVerticalColumnIndex,
  findAdjacentFieldByArrow,
} from './caretNavigation';

test('resolveActiveCaretIndex tracks active selection edge for forward and backward arrow selections', () => {
  assert.equal(resolveActiveCaretIndex(2, 7, 'forward', 12), 7);
  assert.equal(resolveActiveCaretIndex(2, 7, 'backward', 12), 2);
  assert.equal(resolveActiveCaretIndex(4, 4, 'none', 12), 4);
  assert.equal(resolveActiveCaretIndex(null, null, null, 9), 9);
  assert.equal(resolveActiveCaretIndex(25, 30, 'forward', 10), 10);
});

test('computeDirectionalCaretPhysics bends opposite horizontal travel and stretches on vertical arrows', () => {
  const idle = computeDirectionalCaretPhysics(0, 0);
  assert.equal(idle.direction, 'idle');
  assert.equal(idle.bendPx, 0);

  const right = computeDirectionalCaretPhysics(16, 0);
  assert.equal(right.direction, 'right');
  assert.ok(right.bendPx < 0, 'rightward movement should bend trailing arc left');
  assert.ok(right.tiltDeg > 0);

  const left = computeDirectionalCaretPhysics(-16, 0);
  assert.equal(left.direction, 'left');
  assert.ok(left.bendPx > 0, 'leftward movement should bend trailing arc right');
  assert.ok(left.tiltDeg < 0);

  const down = computeDirectionalCaretPhysics(0, 36);
  assert.equal(down.direction, 'down');
  assert.ok(down.scaleY > 1.15, 'vertical arrow movement should produce liquid stretch');

  const up = computeDirectionalCaretPhysics(0, -36);
  assert.equal(up.direction, 'up');
  assert.ok(up.scaleY > 1.15);
});

test('resolveVerticalColumnIndex maps proportional caret position safely', () => {
  assert.equal(resolveVerticalColumnIndex('', 0.5), 0);
  assert.equal(resolveVerticalColumnIndex('QUOTATION', 0), 0);
  assert.equal(resolveVerticalColumnIndex('QUOTATION', 1), 9);
  assert.equal(resolveVerticalColumnIndex('ABCD', 0.5), 2);
});

test('findAdjacentFieldByArrow selects nearest aligned input across all 4 arrow directions', () => {
  const fields = [
    { id: 'top-left', left: 20, top: 20, width: 200, height: 36 },
    { id: 'top-right', left: 240, top: 20, width: 200, height: 36 },
    { id: 'mid-left', left: 20, top: 84, width: 200, height: 36 },
    { id: 'mid-right', left: 240, top: 84, width: 200, height: 36 },
    { id: 'bottom-wide', left: 20, top: 150, width: 420, height: 36 },
  ];

  assert.equal(findAdjacentFieldByArrow(fields[0], fields, 'down')?.id, 'mid-left');
  assert.equal(findAdjacentFieldByArrow(fields[0], fields, 'right')?.id, 'top-right');
  assert.equal(findAdjacentFieldByArrow(fields[3], fields, 'up')?.id, 'top-right');
  assert.equal(findAdjacentFieldByArrow(fields[3], fields, 'left')?.id, 'mid-left');
  assert.equal(findAdjacentFieldByArrow(fields[2], fields, 'down')?.id, 'bottom-wide');
  assert.equal(findAdjacentFieldByArrow(fields[0], fields, 'up'), null);
});
