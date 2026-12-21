import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resampleFloat32,
  float32ToInt16Pcm,
  int16ToFloat32,
  int16ToBase64,
  base64ToInt16Array,
  buildLiveBridgeWebSocketUrl,
  createAdaptiveNoiseGateState,
  applyAdaptiveNoiseGate,
  applyPcmEdgeRamp,
  computePcmChunkStartTime,
  SpeakingTailDebouncer,
} from './geminiLiveClient.ts';

describe('geminiLiveClient PCM audio codec & resampler utilities', () => {
  it('round-trips Float32 -> Int16 PCM -> Base64 -> Int16 PCM -> Float32 accurately', () => {
    const original = new Float32Array([-1, -0.5, 0, 0.25, 0.5, 1]);
    const int16 = float32ToInt16Pcm(original);
    assert.equal(int16[0], -32768);
    assert.equal(int16[2], 0);
    assert.equal(int16[5], 32767);

    const b64 = int16ToBase64(int16);
    assert.equal(typeof b64, 'string');
    assert.equal(b64.length > 0, true);

    const decoded = base64ToInt16Array(b64);
    assert.deepEqual(Array.from(decoded), Array.from(int16));

    const floatBack = int16ToFloat32(decoded);
    assert.equal(Math.abs(floatBack[0] - -1) < 0.001, true);
    assert.equal(Math.abs(floatBack[3] - 0.25) < 0.001, true);
    assert.equal(Math.abs(floatBack[5] - 1) < 0.001, true);
  });

  it('downsamples 48 kHz Float32 audio cleanly to 16 kHz (3:1 ratio) for Live API input', () => {
    const input48k = new Float32Array(480);
    for (let i = 0; i < input48k.length; i += 1) {
      input48k[i] = Math.sin((2 * Math.PI * 440 * i) / 48000);
    }
    const output16k = resampleFloat32(input48k, 48000, 16000);
    assert.equal(output16k.length, 160);
    // Same sample rate returns unchanged reference
    assert.equal(resampleFloat32(output16k, 16000, 16000), output16k);
  });

  it('handles empty base64 safely', () => {
    assert.equal(base64ToInt16Array('').length, 0);
  });

  it('builds same-origin ws/wss bridge URLs and falls back to /api/live for invalid paths', () => {
    assert.equal(
      buildLiveBridgeWebSocketUrl({ protocol: 'https:', host: 'app.wings.lk' }, '/api/live'),
      'wss://app.wings.lk/api/live'
    );
    assert.equal(
      buildLiveBridgeWebSocketUrl({ protocol: 'http:', host: 'localhost:3000' }),
      'ws://localhost:3000/api/live'
    );
    assert.equal(
      buildLiveBridgeWebSocketUrl({ protocol: 'https:', host: 'app.wings.lk' }, 'https://evil.example/ws'),
      'wss://app.wings.lk/api/live'
    );
  });

  it('attenuates quiet ambient noise frames and opens cleanly for foreground speech with hangover', () => {
    const gate = createAdaptiveNoiseGateState();

    // Feed quiet ambient room/fan hum (~0.006 amplitude)
    const quietFrame = new Float32Array(128).fill(0.006);
    let lastQuiet = applyAdaptiveNoiseGate(quietFrame, gate);
    for (let i = 0; i < 6; i += 1) {
      lastQuiet = applyAdaptiveNoiseGate(quietFrame, gate);
    }
    assert.equal(lastQuiet.speechActive, false);
    assert.ok(
      Math.abs(lastQuiet.gated[0]) < 0.002,
      `Expected quiet ambient frame to be attenuated below 0.002, got ${lastQuiet.gated[0]}`
    );

    // Feed clear foreground speech (~0.18 amplitude)
    const speechFrame = new Float32Array(128).fill(0.18);
    const firstSpeech = applyAdaptiveNoiseGate(speechFrame, gate);
    const secondSpeech = applyAdaptiveNoiseGate(speechFrame, gate);
    assert.equal(firstSpeech.speechActive, true);
    assert.equal(secondSpeech.speechActive, true);
    assert.ok(
      secondSpeech.gated[0] > 0.14,
      `Expected foreground speech to pass cleanly (>0.14), got ${secondSpeech.gated[0]}`
    );

    // Immediate brief pause right after speech should stay open via hangover frames
    const trailingPause = applyAdaptiveNoiseGate(quietFrame, gate);
    assert.equal(trailingPause.speechActive, true);
  });

  it('ducks speaker bleed to ~0.08x during active model playback and requires rms > 0.065 (2 frames) for human barge-in', () => {
    const gate = createAdaptiveNoiseGateState();

    // Moderate speaker bleed (~0.055 RMS <= 0.065) while model is speaking must NOT trigger speechActive
    const speakerBleed = new Float32Array(128).fill(0.055);
    let bleedResult = applyAdaptiveNoiseGate(speakerBleed, gate, { isModelSpeaking: true });
    for (let i = 0; i < 4; i += 1) {
      bleedResult = applyAdaptiveNoiseGate(speakerBleed, gate, { isModelSpeaking: true });
    }
    assert.equal(bleedResult.speechActive, false);
    assert.ok(
      gate.gateGain <= 0.09 && gate.gateGain >= 0.07,
      `Expected speaking-time speaker bleed to duck near 0.08x gain, got ${gate.gateGain}`
    );

    // Single transient loud spike (1 frame) must NOT falsely barge-in
    const loudSpeech = new Float32Array(128).fill(0.11);
    const firstSpike = applyAdaptiveNoiseGate(loudSpeech, gate, { isModelSpeaking: true });
    assert.equal(firstSpike.speechActive, false);

    // Second consecutive loud human speech frame (rms > 0.065) DOES open the gate cleanly for real barge-in
    const secondHumanFrame = applyAdaptiveNoiseGate(loudSpeech, gate, { isModelSpeaking: true });
    assert.equal(secondHumanFrame.speechActive, true);
    assert.ok(
      gate.gateGain > 0.75,
      `Expected confirmed 2-frame human barge-in to open gate gain (>0.75), got ${gate.gateGain}`
    );
  });

  it('applies a smooth 2ms linear micro-ramp to PCM chunk boundaries without distorting the center', () => {
    const flat = new Float32Array(256).fill(0.8);
    const ramped = applyPcmEdgeRamp(flat, 48);
    assert.equal(ramped.length, 256);
    assert.equal(ramped[0], 0);
    assert.equal(ramped[255], 0);
    assert.ok(ramped[24] > 0.35 && ramped[24] < 0.45);
    assert.ok(Math.abs(ramped[128] - 0.8) < 1e-6);
  });

  it('schedules an 80ms jitter pre-buffer on new bursts and gapless consecutive chunks thereafter', () => {
    // Initial burst when nextStartTime is 0 -> exact 80ms jitter pre-buffer
    const firstStart = computePcmChunkStartTime(10.0, 0);
    assert.ok(Math.abs(firstStart - 10.08) < 1e-6);

    // Drained queue within 5ms of now -> re-arms 80ms pre-buffer
    const drainedStart = computePcmChunkStartTime(10.5, 10.504);
    assert.ok(Math.abs(drainedStart - 10.58) < 1e-6);

    // Consecutive chunk while queue is healthy -> stitches gaplessly at nextStartTime
    const secondStart = computePcmChunkStartTime(10.02, 10.28);
    assert.ok(Math.abs(secondStart - 10.28) < 1e-6);

    // Barely ahead of now (<15ms) -> clamps to safe 15ms floor
    const nearUnderrun = computePcmChunkStartTime(10.0, 10.008);
    assert.ok(Math.abs(nearUnderrun - 10.015) < 1e-6);
  });

  it('debounces speaking->listening by 350ms, deduplicates speaking emissions, and cleans timers on interrupt', async () => {
    const phases: string[] = [];
    const debouncer = new SpeakingTailDebouncer((p) => phases.push(p), 60);

    // Multiple consecutive chunks emit 'speaking' only once
    debouncer.onChunkScheduled();
    debouncer.onChunkScheduled();
    debouncer.onChunkScheduled();
    assert.deepEqual(phases, ['speaking']);

    // Queue empties -> starts tail timer, cancelled cleanly when next chunk arrives early
    let settledCount = 0;
    debouncer.scheduleListeningTail(() => {
      settledCount += 1;
      debouncer.emitPhase('listening');
    });
    assert.equal(debouncer.hasPendingTail(), true);
    await new Promise((r) => setTimeout(r, 20));
    debouncer.onChunkScheduled();
    assert.equal(debouncer.hasPendingTail(), false);
    assert.equal(settledCount, 0);
    assert.deepEqual(phases, ['speaking']);

    // Queue empties again and stays silent past tail -> settles cleanly to 'listening'
    debouncer.scheduleListeningTail(() => {
      settledCount += 1;
      debouncer.emitPhase('listening');
    });
    await new Promise((r) => setTimeout(r, 85));
    assert.equal(settledCount, 1);
    assert.deepEqual(phases, ['speaking', 'listening']);

    // Interrupt cleans up any pending tail so no late callback fires
    debouncer.onChunkScheduled();
    debouncer.scheduleListeningTail(() => {
      settledCount += 1;
      debouncer.emitPhase('listening');
    });
    debouncer.cancelTail();
    assert.equal(debouncer.hasPendingTail(), false);
    await new Promise((r) => setTimeout(r, 85));
    assert.equal(settledCount, 1);
  });
});
