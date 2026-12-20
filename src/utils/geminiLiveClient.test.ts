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
});
