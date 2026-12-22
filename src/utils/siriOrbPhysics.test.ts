import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getSiriOrbStateProfile,
  IOS27_SIRI_DROP_VARIANTS,
  IOS27_SIRI_MENISCUS_VARIANTS,
  IOS27_SIRI_STATE_PROFILES,
  normalizeSiriOrbState,
  stepSiriOrbPhysics,
  type SiriOrbFrameState,
} from './siriOrbPhysics';

test('IOS27_SIRI_DROP_VARIANTS matches exact Apple top-bezel pour & elastic retract spring specification', () => {
  assert.equal(IOS27_SIRI_DROP_VARIANTS.initial.y, -58);
  assert.equal(IOS27_SIRI_DROP_VARIANTS.initial.scaleX, 0.52);
  assert.equal(IOS27_SIRI_DROP_VARIANTS.initial.scaleY, 1.48);
  assert.equal(IOS27_SIRI_DROP_VARIANTS.initial.opacity, 0.88);
  assert.equal(
    IOS27_SIRI_DROP_VARIANTS.initial.borderRadius,
    '26% 26% 50% 50% / 16% 16% 68% 68%'
  );

  assert.equal(IOS27_SIRI_DROP_VARIANTS.animate.y, 8);
  assert.equal(IOS27_SIRI_DROP_VARIANTS.animate.scaleX, 1);
  assert.equal(IOS27_SIRI_DROP_VARIANTS.animate.scaleY, 1);
  assert.equal(IOS27_SIRI_DROP_VARIANTS.animate.transition.type, 'spring');
  assert.equal(IOS27_SIRI_DROP_VARIANTS.animate.transition.stiffness, 340);
  assert.equal(IOS27_SIRI_DROP_VARIANTS.animate.transition.damping, 18);
  assert.equal(IOS27_SIRI_DROP_VARIANTS.animate.transition.mass, 0.82);

  assert.equal(IOS27_SIRI_DROP_VARIANTS.exit.y, -56);
  assert.equal(IOS27_SIRI_DROP_VARIANTS.exit.scaleX, 0.56);
  assert.equal(IOS27_SIRI_DROP_VARIANTS.exit.scaleY, 1.42);
  assert.equal(IOS27_SIRI_DROP_VARIANTS.exit.opacity, 0);
  assert.equal(IOS27_SIRI_DROP_VARIANTS.exit.transition.duration, 0.28);

  // Meniscus bridge stretches during pour/exit and settles subtly when active
  assert.ok(IOS27_SIRI_MENISCUS_VARIANTS.initial.scaleY > IOS27_SIRI_MENISCUS_VARIANTS.animate.scaleY);
  assert.equal(IOS27_SIRI_MENISCUS_VARIANTS.exit.opacity, 0);
});

test('IOS27_SIRI_STATE_PROFILES defines exact 6-state physics profiles and normalizes fallback_idle cleanly', () => {
  assert.deepEqual(Object.keys(IOS27_SIRI_STATE_PROFILES).sort(), [
    'connecting',
    'idle',
    'listening',
    'on_hold',
    'speaking',
    'thinking',
  ]);

  assert.deepEqual(IOS27_SIRI_STATE_PROFILES.idle, {
    baseAmp: 0.06,
    audioGain: 0.15,
    swirlSpeed: 0.25,
    bloomIntensity: 0.35,
    damping: 0.08,
  });
  assert.deepEqual(IOS27_SIRI_STATE_PROFILES.on_hold, {
    baseAmp: 0.04,
    audioGain: 0.0,
    swirlSpeed: 0.15,
    bloomIntensity: 0.22,
    damping: 0.08,
  });
  assert.deepEqual(IOS27_SIRI_STATE_PROFILES.listening, {
    baseAmp: 0.12,
    audioGain: 1.15,
    swirlSpeed: 0.85,
    bloomIntensity: 0.88,
    damping: 0.16,
  });
  assert.deepEqual(IOS27_SIRI_STATE_PROFILES.thinking, {
    baseAmp: 0.26,
    audioGain: 0.2,
    swirlSpeed: 2.85,
    bloomIntensity: 0.92,
    damping: 0.12,
  });
  assert.deepEqual(IOS27_SIRI_STATE_PROFILES.speaking, {
    baseAmp: 0.22,
    audioGain: 1.05,
    swirlSpeed: 1.45,
    bloomIntensity: 1.0,
    damping: 0.14,
  });

  assert.equal(normalizeSiriOrbState('fallback_idle'), 'idle');
  assert.deepEqual(getSiriOrbStateProfile('fallback_idle'), IOS27_SIRI_STATE_PROFILES.idle);
});

test('stepSiriOrbPhysics responds rapidly in listening/speaking, swirls fastest in thinking, and ignores mic audio in on_hold', () => {
  const initial: SiriOrbFrameState = { amp: 0.06, swirlSpeed: 0.25, bloom: 0.35, phaseTime: 0 };

  let holdState = initial;
  let listenState = initial;
  let thinkState = initial;
  let speakState = initial;

  for (let i = 0; i < 30; i += 1) {
    holdState = stepSiriOrbPhysics(holdState, 'on_hold', 0.95);
    listenState = stepSiriOrbPhysics(listenState, 'listening', 0.72);
    thinkState = stepSiriOrbPhysics(thinkState, 'thinking', 0.1);
    speakState = stepSiriOrbPhysics(speakState, 'speaking', 0.65);
  }

  // On hold ignores audio completely and dims bloom
  assert.ok(holdState.amp < 0.08, `Expected muted on_hold amp, got ${holdState.amp}`);
  assert.ok(holdState.bloom < 0.25, `Expected dimmed on_hold bloom, got ${holdState.bloom}`);

  // Listening reacts strongly to audio input
  assert.ok(listenState.amp > 0.75, `Expected high listening amp with 0.72 audio, got ${listenState.amp}`);

  // Thinking exhibits highest chromatic swirl velocity
  assert.ok(
    thinkState.swirlSpeed > speakState.swirlSpeed && thinkState.swirlSpeed > 2.5,
    `Expected thinking swirlSpeed > 2.5 and > speaking, got ${thinkState.swirlSpeed}`
  );

  // Speaking reaches peak bloom intensity (~1.0)
  assert.ok(speakState.bloom > 0.95, `Expected speaking bloom near 1.0, got ${speakState.bloom}`);
});
