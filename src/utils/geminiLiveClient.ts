/**
 * Real-Time Bidirectional Gemini 4 Live API Client (`gemini-4-live`, `v1beta`)
 * Connects exclusively with a server-minted short-lived ephemeral token (NEVER `GEMINI_API_KEY`).
 * - Captures microphone audio and streams 16-bit little-endian PCM at 16 kHz (`audio/pcm;rate=16000`).
 * - Schedules incoming 24 kHz PCM audio chunks gaplessly on a dedicated 24 kHz AudioContext.
 * - Supports instant barge-in (flushes queued audio immediately on `serverContent.interrupted` or user interrupt).
 * - Emits live `inputTranscription` & `outputTranscription` captions and completed turn transcripts.
 */

import {
  EndSensitivity,
  GoogleGenAI,
  Modality,
  StartSensitivity,
  ThinkingLevel,
  type LiveServerMessage,
} from '@google/genai';

export interface LiveTokenPayload {
  ephemeralToken: string;
  model: string;
  apiVersion: 'v1beta' | 'v1alpha' | string;
}

export interface GeminiLiveCallbacks {
  onOpen?: () => void;
  onPhaseChange?: (phase: 'listening' | 'speaking' | 'on_hold') => void;
  onInputTranscript?: (text: string) => void;
  onOutputTranscript?: (text: string) => void;
  onTurnComplete?: (turn: { userText: string; assistantText: string }) => void;
  onInterrupted?: () => void;
  onError?: (err: Error) => void;
  onClose?: (reason?: string) => void;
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

type LiveSessionHandle = Awaited<ReturnType<GoogleGenAI['live']['connect']>>;

export class GeminiLiveVoiceSession {
  private readonly token: LiveTokenPayload;
  private readonly callbacks: GeminiLiveCallbacks;
  private sessionPromise: Promise<LiveSessionHandle> | null = null;
  private session: LiveSessionHandle | null = null;

  private micStream: MediaStream | null = null;
  private inputAudioCtx: AudioContext | null = null;
  private inputSource: MediaStreamAudioSourceNode | null = null;
  private inputProcessor: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;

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

    // 3. Connect to Gemini 4 Live API using ONLY the server-minted ephemeral token
    const apiVersion = this.token.apiVersion || 'v1beta';
    const ai = new GoogleGenAI({
      apiKey: this.token.ephemeralToken,
      apiVersion,
      httpOptions: { apiVersion },
    });

    const connectPromise = new Promise<void>((resolve, reject) => {
      let settled = false;
      const failOnce = (err: Error) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      };

      const sessionPromise = ai.live.connect({
        model: this.token.model || 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          realtimeInputConfig: {
            automaticActivityDetection: {
              disabled: false,
              startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_LOW,
              endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_LOW,
              prefixPaddingMs: 350,
              silenceDurationMs: 1800,
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
        callbacks: {
          onopen: () => {
            if (this.closed) return;
            this.opened = true;
            if (!settled) {
              settled = true;
              resolve();
            }
            this.callbacks.onOpen?.();
            this.callbacks.onPhaseChange?.(this.onHold ? 'on_hold' : 'listening');
          },
          onmessage: (message: LiveServerMessage) => {
            if (this.closed) return;
            this.handleServerMessage(message);
          },
          onerror: (ev: ErrorEvent) => {
            const err = new Error(ev?.message || 'Gemini 4 Live WebSocket error.');
            failOnce(err);
            if (!this.closed) {
              this.callbacks.onError?.(err);
            }
          },
          onclose: (ev: CloseEvent) => {
            const reason = ev?.reason || (ev?.code ? `Closed (${ev.code})` : 'Session closed');
            if (!this.opened) {
              failOnce(new Error(reason));
            }
            if (!this.closed) {
              this.flushPendingTurn();
              this.callbacks.onClose?.(reason);
            }
          },
        },
      });

      this.sessionPromise = sessionPromise;
      sessionPromise
        .then((sess) => {
          if (this.closed) {
            try {
              sess.close();
            } catch {
              // ignore
            }
            return;
          }
          this.session = sess;
          if (!settled) {
            settled = true;
            resolve();
          }
        })
        .catch((err) => {
          failOnce(err instanceof Error ? err : new Error(String(err)));
        });
    });

    await connectPromise;
    if (this.closed) return;

    // 4. Attach real-time 16 kHz PCM capture pipeline
    const source = this.inputAudioCtx.createMediaStreamSource(stream);
    const processor = this.inputAudioCtx.createScriptProcessor(4096, 1, 1);
    const silentGain = this.inputAudioCtx.createGain();
    silentGain.gain.value = 0;

    processor.onaudioprocess = (ev) => {
      if (this.closed) return;
      const channelData = ev.inputBuffer.getChannelData(0);

      // Compute input RMS for fluid waveform visualization
      let sumSq = 0;
      for (let i = 0; i < channelData.length; i += 1) {
        const s = channelData[i];
        sumSq += s * s;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, channelData.length));
      this.inputRms = this.onHold ? 0 : Math.min(1, rms * 4.2);

      if (this.onHold || !this.sessionPromise) return;

      const actualRate = this.inputAudioCtx?.sampleRate || 16000;
      const resampled = resampleFloat32(channelData, actualRate, 16000);
      const int16 = float32ToInt16Pcm(resampled);
      const base64Pcm = int16ToBase64(int16);

      void this.sessionPromise.then((sess) => {
        if (this.closed || this.onHold) return;
        try {
          sess.sendRealtimeInput({
            audio: {
              data: base64Pcm,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } catch {
          // Ignore send errors during teardown
        }
      });
    };

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(this.inputAudioCtx.destination);

    this.inputSource = source;
    this.inputProcessor = processor;
    this.silentGain = silentGain;
  }

  private handleServerMessage(message: LiveServerMessage): void {
    const content = message.serverContent;
    if (!content) return;

    // 1. Instant server-side barge-in notification -> flush playback queue immediately
    if (content.interrupted) {
      this.interruptPlayback();
      this.callbacks.onInterrupted?.();
      if (!this.onHold) {
        this.callbacks.onPhaseChange?.('listening');
      }
    }

    // 2. Live user speech transcription
    if (content.inputTranscription?.text) {
      const chunk = content.inputTranscription.text;
      this.currentUserTranscript = this.appendTranscriptChunk(this.currentUserTranscript, chunk);
      this.callbacks.onInputTranscript?.(this.currentUserTranscript);
    }

    // 3. Live model speech transcription
    if (content.outputTranscription?.text) {
      const chunk = content.outputTranscription.text;
      this.currentAssistantTranscript = this.appendTranscriptChunk(
        this.currentAssistantTranscript,
        chunk
      );
      this.callbacks.onOutputTranscript?.(this.currentAssistantTranscript);
    }

    // 4. Incoming 24 kHz PCM audio chunks -> gapless Web Audio scheduling
    const parts = content.modelTurn?.parts ?? [];
    for (const part of parts) {
      if (part.inlineData?.data) {
        this.schedulePcm24kChunk(part.inlineData.data);
      }
    }

    // 5. Turn completion -> persist spoken turn pair into chat history
    if (content.turnComplete) {
      this.flushPendingTurn();
      if (this.activeSources.size === 0 && !this.onHold) {
        this.callbacks.onPhaseChange?.('listening');
      }
    }
  }

  private appendTranscriptChunk(existing: string, incoming: string): string {
    if (!incoming) return existing;
    if (!existing) return incoming.trimStart();
    if (existing.endsWith(' ') || incoming.startsWith(' ') || /^[.,!?;:]/.test(incoming)) {
      return `${existing}${incoming}`;
    }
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
   * for driving the Apple Clear Liquid Glass bottom fluid waveform.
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
    this.inputSource = null;
    this.silentGain = null;

    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }

    if (this.session) {
      try {
        this.session.close();
      } catch {
        // ignore
      }
      this.session = null;
    } else if (this.sessionPromise) {
      void this.sessionPromise
        .then((s) => {
          try {
            s.close();
          } catch {
            // ignore
          }
        })
        .catch(() => {});
    }
    this.sessionPromise = null;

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
