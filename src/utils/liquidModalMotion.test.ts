import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIQUID_BACKDROP_VARIANTS,
  LIQUID_BUTTON_SPRING,
  LIQUID_CARD_ELEVATION_SPRING,
  LIQUID_CARD_ENTRANCE_VARIANTS,
  LIQUID_CARD_HOVER_ELEVATION,
  LIQUID_DRAWER_VARIANTS,
  LIQUID_DROPDOWN_VARIANTS,
  LIQUID_MODAL_EXIT_TRANSITION,
  LIQUID_MODAL_SPRING,
  LIQUID_MODAL_VARIANTS,
  LIQUID_PANEL_VARIANTS,
} from './liquidModalMotion';

test('liquidModalMotion exports valid spring physics and backdrop exit pointerEvents none', () => {
  assert.equal(LIQUID_MODAL_SPRING.type, 'spring');
  assert.ok(LIQUID_MODAL_SPRING.stiffness > 200);
  assert.ok(LIQUID_MODAL_SPRING.damping > 15);
  assert.equal(LIQUID_MODAL_EXIT_TRANSITION.type, 'spring');
  assert.equal(LIQUID_BUTTON_SPRING.type, 'spring');
  assert.equal(LIQUID_CARD_ELEVATION_SPRING.type, 'spring');
  assert.equal(LIQUID_BACKDROP_VARIANTS.exit.pointerEvents, 'none');
  assert.equal(LIQUID_BACKDROP_VARIANTS.hidden.opacity, 0);
  assert.equal(LIQUID_BACKDROP_VARIANTS.visible.opacity, 1);
});

test('panel, drawer, dropdown, and card entrance variants use smooth compositor transforms', () => {
  assert.equal(LIQUID_PANEL_VARIANTS, LIQUID_MODAL_VARIANTS);
  assert.equal(LIQUID_PANEL_VARIANTS.visible.scale, 1);
  assert.equal(LIQUID_PANEL_VARIANTS.visible.y, 0);
  assert.equal(LIQUID_DRAWER_VARIANTS.hidden.x, '100%');
  assert.equal(LIQUID_DRAWER_VARIANTS.visible.x, 0);
  assert.equal(LIQUID_DRAWER_VARIANTS.exit.x, '100%');
  assert.equal(LIQUID_DROPDOWN_VARIANTS.visible.opacity, 1);
  assert.equal(LIQUID_CARD_ENTRANCE_VARIANTS.visible.y, 0);
  assert.ok(LIQUID_CARD_HOVER_ELEVATION.y < 0);
  assert.ok(LIQUID_CARD_HOVER_ELEVATION.scale > 1);
});
