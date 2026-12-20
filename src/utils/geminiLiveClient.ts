/**
 * Real-Time Bidirectional Gemini 4 Live API Client (`gemini-4-live`, `v1beta`)
 * Connects over the same-origin `/api/live` WebSocket bridge using a single-use
 * server-issued session ticket (NEVER exposes `GEMINI_API_KEY` to the browser and
 * avoids iframe-proxied direct browser sockets to generativelanguage.googleapis.com).
 * - Captures microphone audio and streams 16-bit little-endian PCM at 16 kHz.
 * - Schedules incoming 24 kHz PCM audio chunks gaplessly on a dedicated 24 kHz AudioContext.
 * - Supports instant barge-in (flushes queued audio immediately on `interrupted` or user interrupt).
 * - Emits live `inputTranscript` & `outputTranscript` captions and completed turn transcripts.
 */

import type { CursorAction, WebSearchCitation } from '../types';
import type { UniversalUiStep } from './universalDomAgent';

export interface LiveTokenPayload {
  ephemeralToken: string;
  liveTicket?: string;
  wsPath?: string;
  model: string;
  apiVersion: 'v1beta' | 'v1alpha' | string;
}

export interface LiveToolCallPayload {
  id: string;
  name: string;
  actions?: CursorAction[];
  steps?: UniversalUiStep[];
  voiceName?: string;
  voiceGender?: 'male' | 'female';
}

export interface LiveToolResponsePayload {
  ok: boolean;
  appliedSummary: string;
  results?: unknown[];
  updatedScreen?: string;
}

export interface LiveSearchResultPayload {
  query: string;
  answer: string;
  citations: WebSearchCitation[];
}

export interface AdaptiveNoiseGateState {
  noiseFloor: number;
  hangoverFrames: number;
  gateGain: number;
}

export function createAdaptiveNoiseGateState(): AdaptiveNoiseGateState {
  return {
    noiseFloor: 0.008,
    hangoverFrames: 0,
    gateGain: 0.15,
  };
}

/**
 * Adaptive RMS noise gate for foreground speech clarity:
 * - Tracks rolling ambient noise floor during quiet frames.
 * - Opens smoothly whenever foreground speech exceeds `max(0.012, noiseFloor * 2.2)`.
 * - Holds open for 3 trailing frames (~750ms at 4096/16kHz) so soft syllable endings never clip.
 * - Attenuates distant background rumble/chatter to 12% instead of hard-muting so VAD stays natural.
 */
export function applyAdaptiveNoiseGate(
  samples: Float32Array,
  state: AdaptiveNoiseGateState
): { gated: Float32Array; rms: number; speechActive: boolean } {
  if (!samples.length) {
    return { gated: samples, rms: 0, speechActive: false };
  }
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i];
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  const threshold = Math.max(0.012, state.noiseFloor * 2.2);

  let speechActive = false;
  if (rms >= threshold) {
    speechActive = true;
    state.hangoverFrames = 3;
    // Slowly adapt floor upward only slightly in noisy rooms
    state.noiseFloor = Math.min(0.035, state.noiseFloor * 0.995 + rms * 0.005);
  } else {
    // Track ambient room floor downward/steadily during silence
    state.noiseFloor = Math.max(0.004, Math.min(0.03, state.noiseFloor * 0.92 + rms * 0.08));
    if (state.hangoverFrames > 0) {
      state.hangoverFrames -= 1;
      speechActive = true;
    }
  }

  const targetGain = speechActive ? 1 : 0.12;
  const startGain = state.gateGain;
  state.gateGain = startGain + (targetGain - startGain) * (speechActive ? 0.65 : 0.35);

  const gated = new Float32Array(samples.length);
  const g = state.gateGain;
  for (let i = 0; i < samples.length; i += 1) {
    gated[i] = samples[i] * g;
  }

  return { gated, rms, speechActive };
}

export interface GeminiLiveCallbacks {
  onOpen?: () => void;
  onPhaseChange?: (phase: 'listening' | 'speaking' | 'on_hold') => void;
  onInputTranscript?: (text: string) => void;
  onOutputTranscript?: (text: string) => void;
  onTurnComplete?: (turn: { userText: string; assistantText: string }) => void;
  onToolCall?: (
    call: LiveToolCallPayload
  ) => Promise<LiveToolResponsePayload> | LiveToolResponsePayload;
  onSearchResult?: (result: LiveSearchResultPayload) => void;
  onInterrupted?: () => void;
  onError?: (err: Error) => void;
  onClose?: (reason?: string) => void;
}

interface LiveBridgeServerMessage {
  ready?: boolean;
  audio?: string;
  inputTranscript?: string;
  outputTranscript?: string;
  interrupted?: boolean;
  turnComplete?: boolean;
  toolCall?: LiveToolCallPayload;
  searchResult?: LiveSearchResultPayload;
  error?: string;
  closed?: boolean;
  reason?: string;
}

/**
 * Resamples a mono Float32Array PCM buffer from `fromRate` Hz to `toRate` Hz via linear interpolation.
 */
export function resampleFloat32(
  input: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (!input.length || fromRate <= 0 || toRate <= 0 || fromRate === toRate) {
    return input;
  }
  const ratio = fromRate / toRate;
  const outputLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i += 1) {
    const srcPos = i * ratio;
    const idx0 = Math.floor(srcPos);
    const idx1 = Math.min(idx0 + 1, input.length - 1);
    const frac = srcPos - idx0;
    output[i] = input[idx0] * (1 - frac) + input[idx1] * frac;
  }
  return output;
}

/**
 * Converts normalized Float32 samples [-1, 1] into signed 16-bit little-endian PCM.
 */
export function float32ToInt16Pcm(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, input[i]));
    out[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
  }
  return out;
}

/**
 * Converts signed 16-bit PCM samples into normalized Float32 [-1, 1] for Web Audio playback.
 */
export function int16ToFloat32(input: Int16Array): Float32Array {
  const out = new Float32Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    out[i] = input[i] / 0x8000;
  }
  return out;
}

/**
 * Encodes an Int16Array (little-endian) to Base64 safely across browsers and Node.
 */
export function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  if (typeof Buffer !== 'undefined' && typeof btoa === 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Decodes Base64 little-endian 16-bit PCM into an Int16Array safely across browsers and Node.
 */
export function base64ToInt16Array(base64: string): Int16Array {
  const clean = String(base64 || '').trim();
  if (!clean) return new Int16Array(0);

  let bytes: Uint8Array;
  if (typeof Buffer !== 'undefined' && typeof atob === 'undefined') {
    const buf = Buffer.from(clean, 'base64');
    bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  } else {
    const binary = atob(clean);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
  }

  const sampleCount = Math.floor(bytes.byteLength / 2);
  const out = new Int16Array(sampleCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  for (let i = 0; i < sampleCount; i += 1) {
    out[i] = view.getInt16(i * 2, true);
  }
  return out;
}

/**
 * Builds the same-origin WebSocket URL for the server Live Voice bridge.
 */
export function buildLiveBridgeWebSocketUrl(
  locationLike: { protocol: string; host: string },
  wsPath?: string
): string {
  const wsProto = locationLike.protocol === 'https:' ? 'wss:' : 'ws:';
  const normalizedPath =
    typeof wsPath === 'string' && wsPath.startsWith('/') ? wsPath : '/api/live';
  return `${wsProto}//${locationLike.host}${normalizedPath}`;
}

export class GeminiLiveVoiceSession {
  private readonly token: LiveTokenPayload;
  private readonly callbacks: GeminiLiveCallbacks;
  private ws: WebSocket | null = null;

  private micStream: MediaStream | null = null;
  private inputAudioCtx: AudioContext | null = null;
  private inputSource: MediaStreamAudioSourceNode | null = null;
  private inputHighPass: BiquadFilterNode | null = null;
  private inputProcessor: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;
  private noiseGateState: AdaptiveNoiseGateState = createAdaptiveNoiseGateState();

  private outputAudioCtx: AudioContext | null = null;
  private outputAnalyser: AnalyserNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;

  private inputRms = 0;
  private outputRms = 0;
  private onHold = false;
  private closed = false;
  private opened = false;

  private currentUserTranscript = '';
  private currentAssistantTranscript = '';
  private outputDataBuf = new Uint8Array(128);

  constructor(token: LiveTokenPayload, callbacks: GeminiLiveCallbacks = {}) {
    this.token = token;
    this.callbacks = callbacks;
  }

  public async connect(): Promise<void> {
    if (this.closed) return;

    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) {
      throw new Error('Web Audio API is unavailable in this browser.');
    }

    // 1. Request microphone stream first so user permission errors fail fast
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone capture is unavailable in this browser.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        sampleRate: 16000,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    if (this.closed) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.micStream = stream;

    // 2. Prepare 16 kHz input AudioContext and 24 kHz output AudioContext
    this.inputAudioCtx = new AudioCtxCtor({ sampleRate: 16000 });
    this.outputAudioCtx = new AudioCtxCtor({ sampleRate: 24000 });
    if (this.inputAudioCtx.state === 'suspended') {
      await this.inputAudioCtx.resume().catch(() => {});
    }
    if (this.outputAudioCtx.state === 'suspended') {
      await this.outputAudioCtx.resume().catch(() => {});
    }

    const analyser = this.outputAudioCtx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.8;
    analyser.connect(this.outputAudioCtx.destination);
    this.outputAnalyser = analyser;

    // 3. Connect to our same-origin Express /api/live WebSocket bridge using the single-use ticket
    const ticket = this.token.liveTicket || this.token.ephemeralToken;
    if (!ticket) {
      throw new Error('Missing Live voice session ticket.');
    }
    const wsUrl = buildLiveBridgeWebSocketUrl(window.location, this.token.wsPath);

    const connectPromise = new Promise<void>((resolve, reject) => {
      let settled = false;
      const failOnce = (err: Error) => {
        if (!settled) {
          settled = true;
          clearTimeout(handshakeTimer);
          reject(err);
        }
      };

      const handshakeTimer = window.setTimeout(() => {
        failOnce(new Error('Gemini 4 Live voice handshake timed out.'));
        try {
          ws.close();
        } catch {
          // ignore
        }
      }, 12000);

      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        if (this.closed) {
          ws.close();
          return;
        }
        try {
          ws.send(JSON.stringify({ type: 'auth', ticket }));
        } catch (err) {
          failOnce(err instanceof Error ? err : new Error('Failed to send Live auth ticket.'));
        }
      };

      ws.onmessage = (event) => {
        if (this.closed) return;
        let msg: LiveBridgeServerMessage;
        try {
          msg = JSON.parse(String(event.data || '{}')) as LiveBridgeServerMessage;
        } catch {
          return;
        }

        if (msg.ready) {
          this.opened = true;
          if (!settled) {
            settled = true;
            clearTimeout(handshakeTimer);
            resolve();
          }
          this.callbacks.onOpen?.();
          this.callbacks.onPhaseChange?.(this.onHold ? 'on_hold' : 'listening');
          return;
        }

        if (msg.error) {
          const err = new Error(msg.error);
          failOnce(err);
          if (this.opened && !this.closed) {
            this.callbacks.onError?.(err);
          }
          return;
        }

        if (msg.closed) {
          const reason = msg.reason || 'Live session closed';
          if (!this.opened) {
            failOnce(new Error(reason));
          } else if (!this.closed) {
            this.flushPendingTurn();
            this.callbacks.onClose?.(reason);
          }
          return;
        }

        this.handleBridgeMessage(msg);
      };

      ws.onerror = () => {
        const err = new Error('Live voice bridge WebSocket connection error.');
        failOnce(err);
        if (this.opened && !this.closed) {
          this.callbacks.onError?.(err);
        }
      };

      ws.onclose = (ev) => {
        clearTimeout(handshakeTimer);
        const reason = ev?.reason || (ev?.code ? `Closed (${ev.code})` : 'Session closed');
        if (!this.opened) {
          failOnce(new Error(reason));
        } else if (!this.closed) {
          this.flushPendingTurn();
          this.callbacks.onClose?.(reason);
        }
      };
    });

    try {
      await connectPromise;
    } catch (err) {
      this.close();
      throw err;
    }
    if (this.closed) return;

    // 4. Attach real-time 16 kHz PCM capture pipeline with 100 Hz high-pass filter + adaptive noise gate
    const source = this.inputAudioCtx.createMediaStreamSource(stream);
    const highPass = this.inputAudioCtx.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = 100;
    highPass.Q.value = 0.707;
    const processor = this.inputAudioCtx.createScriptProcessor(4096, 1, 1);
    const silentGain = this.inputAudioCtx.createGain();
    silentGain.gain.value = 0;

    processor.onaudioprocess = (ev) => {
      if (this.closed) return;
      const channelData = ev.inputBuffer.getChannelData(0);
      const { gated, rms, speechActive } = applyAdaptiveNoiseGate(channelData, this.noiseGateState);

      this.inputRms = this.onHold ? 0 : Math.min(1, (speechActive ? rms : rms * 0.25) * 4.2);

      if (this.onHold || !this.opened || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
        return;
      }

      const actualRate = this.inputAudioCtx?.sampleRate || 16000;
      const resampled = resampleFloat32(gated, actualRate, 16000);
      const int16 = float32ToInt16Pcm(resampled);
      const base64Pcm = int16ToBase64(int16);

      try {
        this.ws.send(JSON.stringify({ audio: base64Pcm }));
      } catch {
        // Ignore send errors during teardown
      }
    };

    source.connect(highPass);
    highPass.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(this.inputAudioCtx.destination);

    this.inputSource = source;
    this.inputHighPass = highPass;
    this.inputProcessor = processor;
    this.silentGain = silentGain;
  }

  private handleBridgeMessage(msg: LiveBridgeServerMessage): void {
    // 0. NON_BLOCKING Live Workspace Tool Call -> execute live on screen & send toolResponse back
    if (msg.toolCall && msg.toolCall.id && msg.toolCall.name) {
      const call = msg.toolCall;
      void (async () => {
        try {
          const result = this.callbacks.onToolCall
            ? await Promise.resolve(this.callbacks.onToolCall(call))
            : { ok: false, appliedSummary: 'Tool handler unavailable.' };
          const responsePayload: Record<string, unknown> = {
            ok: Boolean(result?.ok),
            appliedSummary: result?.appliedSummary || 'Completed workspace actions.',
          };
          if (Array.isArray(result?.results)) {
            responsePayload.results = result.results;
          }
          if (typeof result?.updatedScreen === 'string' && result.updatedScreen.trim()) {
            responsePayload.updatedScreen = result.updatedScreen.slice(0, 8000);
          }
          this.sendToolResponse(call.id, call.name, responsePayload);
        } catch (err) {
          this.sendToolResponse(call.id, call.name, {
            ok: false,
            appliedSummary:
              err instanceof Error ? err.message : 'Failed to execute workspace actions.',
          });
        }
      })();
    }

    // 0b. Workspace-only live Google & YouTube search results -> display clickable citations
    if (msg.searchResult && typeof msg.searchResult.query === 'string') {
      this.callbacks.onSearchResult?.(msg.searchResult);
    }

    // 1. Instant server-side barge-in notification -> flush playback queue immediately
    if (msg.interrupted) {
      this.interruptPlayback();
      this.callbacks.onInterrupted?.();
      if (!this.onHold) {
        this.callbacks.onPhaseChange?.('listening');
      }
    }

    // 2. Live user speech transcription
    if (msg.inputTranscript) {
      this.currentUserTranscript = this.appendTranscriptChunk(
        this.currentUserTranscript,
        msg.inputTranscript
      );
      this.callbacks.onInputTranscript?.(this.currentUserTranscript);
    }

    // 3. Live model speech transcription
    if (msg.outputTranscript) {
      this.currentAssistantTranscript = this.appendTranscriptChunk(
        this.currentAssistantTranscript,
        msg.outputTranscript
      );
      this.callbacks.onOutputTranscript?.(this.currentAssistantTranscript);
    }

    // 4. Incoming 24 kHz PCM audio chunks -> gapless Web Audio scheduling
    if (msg.audio) {
      this.schedulePcm24kChunk(msg.audio);
    }

    // 5. Turn completion -> persist spoken turn pair into chat history
    if (msg.turnComplete) {
      this.flushPendingTurn();
      if (this.activeSources.size === 0 && !this.onHold) {
        this.callbacks.onPhaseChange?.('listening');
      }
    }
  }

  public sendToolResponse(
    id: string,
    name: string,
    response: Record<string, unknown>
  ): void {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(
        JSON.stringify({
          type: 'toolResponse',
          id,
          name,
          response,
        })
      );
    } catch {
      // Ignore send errors during teardown
    }
  }

  public sendText(text: string): void {
    const clean = text.trim();
    if (!clean || this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify({ text: clean }));
    } catch {
      // Ignore send errors during teardown
    }
  }

  private appendTranscriptChunk(existing: string, incoming: string): string {
    if (!incoming) return existing;
    if (!existing) return incoming.trimStart();
    return `${existing}${incoming}`;
  }

  private schedulePcm24kChunk(base64Pcm: string): void {
    const ctx = this.outputAudioCtx;
    const analyser = this.outputAnalyser;
    if (!ctx || !analyser || this.closed) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const int16 = base64ToInt16Array(base64Pcm);
    if (int16.length === 0) return;
    const float32 = int16ToFloat32(int16);

    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.copyToChannel(new Float32Array(float32), 0);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(analyser);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.01, this.nextStartTime);
    this.nextStartTime = startAt + buffer.duration;

    this.activeSources.add(source);
    this.callbacks.onPhaseChange?.('speaking');

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0 && !this.closed && !this.onHold) {
        this.nextStartTime = 0;
        this.callbacks.onPhaseChange?.('listening');
      }
    };

    try {
      source.start(startAt);
    } catch {
      this.activeSources.delete(source);
    }
  }

  /**
   * Immediately halts all active & queued model playback (instant barge-in).
   */
  public interruptPlayback(): void {
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
    this.nextStartTime = 0;
    this.outputRms = 0;
  }

  public setHold(paused: boolean): void {
    this.onHold = paused;
    if (paused) {
      this.interruptPlayback();
      this.inputRms = 0;
      this.callbacks.onPhaseChange?.('on_hold');
    } else {
      this.callbacks.onPhaseChange?.('listening');
    }
  }

  /**
   * Returns combined real-time audio energy [0..1] across mic input and 24 kHz model output
   * for driving the Apple Clear Liquid Glass voice orb & fluid waveform.
   */
  public getAudioEnergy(): number {
    if (this.closed || this.onHold) return 0;

    if (this.outputAnalyser && this.activeSources.size > 0) {
      this.outputAnalyser.getByteTimeDomainData(this.outputDataBuf);
      let sumSq = 0;
      for (let i = 0; i < this.outputDataBuf.length; i += 1) {
        const norm = (this.outputDataBuf[i] - 128) / 128;
        sumSq += norm * norm;
      }
      this.outputRms = Math.min(1, Math.sqrt(sumSq / this.outputDataBuf.length) * 3.8);
    } else {
      this.outputRms = 0;
    }

    return Math.max(this.inputRms, this.outputRms);
  }

  public isSpeaking(): boolean {
    return this.activeSources.size > 0;
  }

  public flushPendingTurn(): void {
    const userText = this.currentUserTranscript.trim();
    const assistantText = this.currentAssistantTranscript.trim();
    this.currentUserTranscript = '';
    this.currentAssistantTranscript = '';
    if (userText || assistantText) {
      this.callbacks.onTurnComplete?.({ userText, assistantText });
    }
  }

  public close(): void {
    if (this.closed) return;
    this.flushPendingTurn();
    this.closed = true;
    this.interruptPlayback();

    try {
      this.inputProcessor?.disconnect();
    } catch {
      // ignore
    }
    try {
      this.inputHighPass?.disconnect();
    } catch {
      // ignore
    }
    try {
      this.inputSource?.disconnect();
    } catch {
      // ignore
    }
    try {
      this.silentGain?.disconnect();
    } catch {
      // ignore
    }
    this.inputProcessor = null;
    this.inputHighPass = null;
    this.inputSource = null;
    this.silentGain = null;

    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }

    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
          this.ws.close(1000, 'Client closed session');
        }
      } catch {
        // ignore
      }
      this.ws = null;
    }

    if (this.inputAudioCtx) {
      void this.inputAudioCtx.close().catch(() => {});
      this.inputAudioCtx = null;
    }
    if (this.outputAudioCtx) {
      void this.outputAudioCtx.close().catch(() => {});
      this.outputAudioCtx = null;
    }
    this.outputAnalyser = null;
  }
}
