import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Mic,
  Square,
  RotateCcw,
  Upload,
  Sparkles,
  CheckCircle2,
  X,
  AlertCircle,
  Loader2,
  Package,
  UserCheck,
  Tag,
  Volume2,
  Globe,
  FilePlus2,
} from 'lucide-react';
import type { AuditLogEntry, CatalogItem, Customer, Quotation, QuotationLineItem } from '../types';
import { createSafeId } from '../utils/calculations';
import {
  buildVoiceAuditEntry,
  formatRecordingDuration,
  normalizeAudioMimeType,
  validateAudioUpload,
  type VoiceMemoTarget,
} from '../utils/voiceAnnotations';
import { toLightweightAiCatalogItems } from '../utils/aiPayloadSanitizers';
import { authFetch, readJsonResponse } from '../utils/safeFetchJson';
import {
  LIQUID_BACKDROP_VARIANTS,
  LIQUID_MODAL_VARIANTS,
} from '../utils/liquidModalMotion';
import { LiquidSelect } from './LiquidSelect';

interface VoiceMemoModalProps {
  isOpen: boolean;
  initialTarget: VoiceMemoTarget;
  lineItems: QuotationLineItem[];
  catalogItems?: CatalogItem[];
  customers?: Customer[];
  customerName: string;
  documentNumber: string;
  actorName: string;
  onClose: () => void;
  onAttachVoiceMemo: (result: {
    entry: AuditLogEntry;
    appendToDocumentField: boolean;
  }) => void;
  onApplyStructuredVoiceQuote?: (patch: {
    customer?: Partial<Quotation['payload']>;
    customerId?: string;
    lineItems?: QuotationLineItem[];
    paymentTerms?: string;
    notes?: string;
    auditLabel: string;
  }) => void;
}

interface AudioClipState {
  blob: Blob;
  url: string;
  mimeType: string;
  durationSec: number;
  source: 'mic' | 'upload';
  fileName?: string;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read audio clip.'));
    reader.readAsDataURL(blob);
  });
}

function pickSupportedRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

export const VoiceMemoModal: React.FC<VoiceMemoModalProps> = ({
  isOpen,
  initialTarget,
  lineItems,
  catalogItems = [],
  customers = [],
  customerName,
  documentNumber,
  actorName,
  onClose,
  onAttachVoiceMemo,
  onApplyStructuredVoiceQuote,
}) => {
  const [target, setTarget] = useState<VoiceMemoTarget>(initialTarget);
  const [voiceLanguage, setVoiceLanguage] = useState<'en-US' | 'si-LK' | 'singlish'>('en-US');
  const [convertingQuote, setConvertingQuote] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [audioLevels, setAudioLevels] = useState<number[]>(() => Array(18).fill(18));
  const [clip, setClip] = useState<AudioClipState | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [summary, setSummary] = useState('');
  const [actionItems, setActionItems] = useState<string[]>([]);
  const [modelUsed, setModelUsed] = useState<string>('gemini-3.5-transcribe');
  const [appendToField, setAppendToField] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const recordStartedAtRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopHardwareHandles = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setTarget(initialTarget);
    setErrorMsg(null);
    setTranscript('');
    setSummary('');
    setActionItems([]);
    setAppendToField(false);
    setElapsedSec(0);
    setAudioLevels(Array(18).fill(18));
    setClip((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return null;
    });
  }, [isOpen, initialTarget]);

  useEffect(() => {
    return () => {
      stopHardwareHandles();
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isRecording && !transcribing) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isRecording, transcribing, onClose]);

  const targetSelectValue = useMemo(() => {
    if (target.type === 'line_item' && target.targetId) {
      return `item:${target.targetId}`;
    }
    return 'customer_request';
  }, [target]);

  const handleChangeTarget = (value: string) => {
    if (value === 'customer_request') {
      setTarget({
        type: 'customer_request',
        targetLabel: customerName.trim() || 'Customer Request',
      });
      return;
    }
    const itemId = value.replace(/^item:/, '');
    const found = lineItems.find((li) => li.id === itemId);
    if (found) {
      setTarget({
        type: 'line_item',
        targetId: found.id,
        targetLabel: found.name || 'Unnamed Line Item',
        targetSku: found.sku || undefined,
      });
    }
  };

  const resetClip = () => {
    setClip((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return null;
    });
    setTranscript('');
    setSummary('');
    setActionItems([]);
    setElapsedSec(0);
    setErrorMsg(null);
  };

  const handleStartRecording = async () => {
    setErrorMsg(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setErrorMsg(
        'Microphone capture is not supported in this browser. Use "Upload Audio Clip" below instead.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const preferredMime = pickSupportedRecorderMimeType();
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const rawMime = recorder.mimeType || preferredMime || 'audio/webm';
        const normalizedMime = normalizeAudioMimeType(rawMime);
        const finalBlob = new Blob(chunksRef.current, { type: normalizedMime });
        const recordedDuration = Math.max(
          1,
          Math.round((Date.now() - recordStartedAtRef.current) / 1000)
        );
        stopHardwareHandles();
        setIsRecording(false);
        setAudioLevels(Array(18).fill(18));

        const check = validateAudioUpload(normalizedMime, finalBlob.size);
        if (!check.valid) {
          setErrorMsg(check.error || 'Recording was empty.');
          return;
        }
        const url = URL.createObjectURL(finalBlob);
        setClip((prev) => {
          if (prev?.url) URL.revokeObjectURL(prev.url);
          return {
            blob: finalBlob,
            url,
            mimeType: check.normalizedMimeType,
            durationSec: recordedDuration,
            source: 'mic',
          };
        });
        setElapsedSec(recordedDuration);
      };

      // Optional Web Audio visualizer for live level bars
      try {
        const AudioContextCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioContextCtor) {
          const ctx = new AudioContextCtor();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          src.connect(analyser);
          const bins = new Uint8Array(analyser.frequencyBinCount);
          const tickLevels = () => {
            analyser.getByteFrequencyData(bins);
            const bars: number[] = [];
            for (let i = 0; i < 18; i += 1) {
              const sample = bins[i % bins.length] || 0;
              bars.push(Math.max(16, Math.min(100, Math.round((sample / 255) * 100))));
            }
            setAudioLevels(bars);
            rafRef.current = window.requestAnimationFrame(tickLevels);
          };
          rafRef.current = window.requestAnimationFrame(tickLevels);
        }
      } catch {
        // Visualizer fallback is fine if AudioContext is restricted
      }

      resetClip();
      recordStartedAtRef.current = Date.now();
      setIsRecording(true);
      recorder.start(250);
      timerRef.current = window.setInterval(() => {
        const secs = Math.floor((Date.now() - recordStartedAtRef.current) / 1000);
        setElapsedSec(secs);
      }, 250);
    } catch (err) {
      stopHardwareHandles();
      setIsRecording(false);
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow microphone access or upload an audio clip below.'
          : err instanceof Error
            ? `Could not access microphone: ${err.message}`
            : 'Could not start microphone recording.';
      setErrorMsg(msg);
    }
  };

  const handleStopRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      stopHardwareHandles();
      setIsRecording(false);
    }
  };

  const handleUploadAudioFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const inferredMime =
      file.type ||
      (file.name.toLowerCase().endsWith('.wav')
        ? 'audio/wav'
        : file.name.toLowerCase().endsWith('.mp3')
          ? 'audio/mp3'
          : file.name.toLowerCase().endsWith('.m4a')
            ? 'audio/mp4'
            : file.name.toLowerCase().endsWith('.ogg')
              ? 'audio/ogg'
              : 'audio/webm');

    const check = validateAudioUpload(inferredMime, file.size);
    if (!check.valid) {
      setErrorMsg(check.error || 'Unsupported audio file.');
      return;
    }

    const url = URL.createObjectURL(file);
    setClip((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return {
        blob: file,
        url,
        mimeType: check.normalizedMimeType,
        durationSec: 0,
        source: 'upload',
        fileName: file.name,
      };
    });
    setTranscript('');
    setSummary('');
    setActionItems([]);

    // Probe audio duration asynchronously when playable
    const probe = new Audio();
    probe.src = url;
    probe.onloadedmetadata = () => {
      if (Number.isFinite(probe.duration) && probe.duration > 0) {
        const secs = Math.max(1, Math.round(probe.duration));
        setElapsedSec(secs);
        setClip((curr) => (curr && curr.url === url ? { ...curr, durationSec: secs } : curr));
      }
    };
  };

  const handleTranscribe = async () => {
    if (!clip) return;
    setErrorMsg(null);
    setTranscribing(true);
    try {
      const audioBase64 = await blobToBase64(clip.blob);
      const res = await authFetch('/api/ai/transcribe-voice-memo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64,
          mimeType: clip.mimeType,
          targetType: target.type,
          targetLabel: target.targetLabel,
          targetSku: target.targetSku || '',
          durationSec: clip.durationSec || elapsedSec,
          documentNumber,
          customerName,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        transcript?: string;
        summary?: string;
        actionItems?: string[];
        modelUsed?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `Transcription failed (HTTP ${res.status}).`);
      }
      if (!data.transcript || !data.transcript.trim()) {
        throw new Error('AI returned an empty transcript. Please record again.');
      }
      setTranscript(data.transcript.trim());
      setSummary((data.summary || '').trim());
      setActionItems(Array.isArray(data.actionItems) ? data.actionItems : []);
      setModelUsed(data.modelUsed || 'gemini-3.5-transcribe');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI transcription failed.');
    } finally {
      setTranscribing(false);
    }
  };

  const handleAttach = () => {
    if (!transcript.trim()) return;
    const entry = buildVoiceAuditEntry({
      target,
      transcript,
      summary,
      actionItems,
      durationSec: clip?.durationSec || elapsedSec,
      actor: actorName,
      modelUsed,
    });
    onAttachVoiceMemo({
      entry,
      appendToDocumentField: appendToField,
    });
    stopHardwareHandles();
    onClose();
  };

  const handleRequestClose = () => {
    if (isRecording) {
      handleStopRecording();
    }
    stopHardwareHandles();
    onClose();
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="voice-memo-backdrop"
          variants={LIQUID_BACKDROP_VARIANTS}
          initial="hidden"
          animate="visible"
          exit="exit"
          data-testid="voice-memo-modal"
          className="fixed inset-0 z-[9998] flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isRecording && !transcribing) {
              handleRequestClose();
            }
          }}
        >
          <motion.div
            key="voice-memo-panel"
            variants={LIQUID_MODAL_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="liquid-glass-strong bg-white/88 dark:bg-slate-900/90 w-full max-w-lg rounded-[32px] p-5 sm:p-6 flex flex-col max-h-[88vh] shadow-2xl overflow-hidden"
          >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-full bg-gradient-to-br from-sky-500 to-cyan-600 text-white flex items-center justify-center shadow-lg shrink-0">
              <Mic className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                AI Voice-to-Text Annotation
              </h3>
              <p className="text-xs text-slate-700 dark:text-slate-300 mt-0.5">
                Record a quick voice memo — AI transcribes and attaches it to the audit log.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleRequestClose}
            aria-label="Close voice memo recorder"
            className="liquid-btn-ghost p-2 rounded-full cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto space-y-4 pr-0.5">
          {/* Target Switcher */}
          <div className="p-3.5 rounded-[22px] bg-white/70 dark:bg-slate-900/55 border border-slate-900/10 dark:border-sky-200/15 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                {target.type === 'line_item' ? (
                  <Package className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                ) : (
                  <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                )}
                <span>Annotation Target</span>
              </span>
              <span
                data-testid="voice-memo-target-badge"
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${
                  target.type === 'line_item'
                    ? 'bg-sky-500/15 text-sky-800 dark:text-sky-200'
                    : 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
                }`}
              >
                {target.type === 'line_item' ? 'Line Item' : 'Customer Request'}
              </span>
            </div>
            <LiquidSelect
              ariaLabel="Select voice memo annotation target"
              testId="voice-memo-target-select"
              value={targetSelectValue}
              onChange={(nextVal) => handleChangeTarget(nextVal)}
              disabled={isRecording || transcribing}
              size="sm"
              minMenuWidth={280}
              options={[
                {
                  value: 'customer_request',
                  label: `Customer Request — ${customerName.trim() || 'General Client Instructions'}`,
                },
                ...lineItems.map((li, idx) => ({
                  value: `item:${li.id}`,
                  label: `Item #${idx + 1}: ${li.name || 'Unnamed Item'}${li.sku ? ` (${li.sku})` : ''}`,
                })),
              ]}
              className="w-full"
            />
          </div>

          {/* Recording Stage & Waveform */}
          <div className="p-4 rounded-[24px] bg-gradient-to-br from-sky-500/10 via-white/75 to-cyan-500/10 dark:from-sky-500/15 dark:via-slate-900/60 dark:to-cyan-500/10 border border-sky-400/25 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    isRecording
                      ? 'bg-rose-500 animate-pulse'
                      : clip
                        ? 'bg-emerald-500'
                        : 'bg-slate-400'
                  }`}
                />
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {isRecording
                    ? 'Recording live audio…'
                    : clip
                      ? clip.source === 'upload'
                        ? `Loaded: ${clip.fileName || 'Audio clip'}`
                        : 'Recording captured — ready to transcribe'
                      : 'Ready to record or upload audio'}
                </span>
              </div>
              <span
                data-testid="voice-memo-timer"
                className="font-mono-num text-sm font-bold text-sky-700 dark:text-sky-300"
              >
                {formatRecordingDuration(elapsedSec)}
              </span>
            </div>

            {/* Live Waveform Bars */}
            <div
              aria-hidden="true"
              className="h-10 flex items-center justify-center gap-1.5 px-2"
            >
              {audioLevels.map((lvl, idx) => (
                <span
                  key={idx}
                  style={{ height: `${isRecording ? lvl : clip ? 26 + ((idx * 13) % 34) : 18}%` }}
                  className={`w-1.5 rounded-full transition-all duration-150 ${
                    isRecording
                      ? 'bg-gradient-to-t from-rose-500 to-sky-400'
                      : clip
                        ? 'bg-gradient-to-t from-sky-600 to-cyan-400 opacity-85'
                        : 'bg-slate-400/45 dark:bg-slate-500/45'
                  }`}
                />
              ))}
            </div>

            {/* Recorder Controls */}
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {!isRecording ? (
                <button
                  type="button"
                  data-testid="voice-memo-record-btn"
                  onClick={() => void handleStartRecording()}
                  disabled={transcribing}
                  className="liquid-btn-primary px-5 py-2 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Mic className="w-4 h-4" />
                  <span>{clip ? 'Record New Memo' : 'Start Recording'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="voice-memo-stop-btn"
                  onClick={handleStopRecording}
                  className="px-5 py-2 rounded-full text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shadow-lg flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop Recording</span>
                </button>
              )}

              <button
                type="button"
                data-testid="voice-memo-upload-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={isRecording || transcribing}
                className="liquid-btn-ghost px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Audio Clip</span>
              </button>
              <input
                ref={fileInputRef}
                data-testid="voice-memo-file-input"
                type="file"
                accept="audio/*,.webm,.wav,.mp3,.m4a,.ogg,.flac"
                onChange={handleUploadAudioFile}
                className="hidden"
              />

              {clip && !isRecording && (
                <button
                  type="button"
                  onClick={resetClip}
                  disabled={transcribing}
                  className="liquid-btn-ghost px-3 py-2 rounded-full text-xs font-medium flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              )}
            </div>

            {/* Spoken Language Selector (English / Sinhala si-LK / Singlish) */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <Globe className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                <span>Language Mode:</span>
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['en-US', 'English (en-US)'],
                    ['si-LK', 'සිංහල (si-LK)'],
                    ['singlish', 'Singlish'],
                  ] as const
                ).map(([langId, label]) => (
                  <button
                    key={langId}
                    type="button"
                    data-testid={`voice-memo-lang-${langId}`}
                    onClick={() => setVoiceLanguage(langId)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                      voiceLanguage === langId ? 'liquid-btn-primary' : 'liquid-btn-ghost'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Local Audio Playback + Transcribe / Structured Quote CTAs */}
            {clip && !isRecording && (
              <div className="pt-2 border-t border-sky-400/20 space-y-2.5">
                <div className="flex items-center gap-2">
                  <Volume2 className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                  <audio
                    controls
                    src={clip.url}
                    className="w-full h-8"
                    aria-label="Recorded voice memo playback"
                  />
                </div>
                <div className="grid sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="voice-memo-transcribe-btn"
                    onClick={() => void handleTranscribe()}
                    disabled={transcribing || convertingQuote}
                    className="w-full liquid-btn-primary py-2.5 px-4 rounded-full text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {transcribing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Transcribing…</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>{transcript ? 'Re-Transcribe Memo' : 'Transcribe with AI'}</span>
                      </>
                    )}
                  </button>

                  {onApplyStructuredVoiceQuote && (
                    <button
                      type="button"
                      data-testid="voice-memo-to-quote-btn"
                      disabled={transcribing || convertingQuote}
                      onClick={async () => {
                        setConvertingQuote(true);
                        setErrorMsg(null);
                        try {
                          const audioBase64 = await blobToBase64(clip.blob);
                          const resp = await authFetch('/api/ai/voice-to-quote', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              audioBase64,
                              mimeType: clip.mimeType,
                              transcript: transcript.trim(),
                              language: voiceLanguage,
                              items: toLightweightAiCatalogItems(catalogItems),
                              customers,
                            }),
                          });
                          const data = await readJsonResponse<{
                            matchedCustomerId?: string;
                            customerName?: string;
                            paymentTerms?: string;
                            notes?: string;
                            lineItems?: Array<{
                              catalogItemId?: string;
                              name: string;
                              sku: string;
                              quantity: number;
                              unit: string;
                              unitPriceLkr: number;
                              discountPercent: number;
                            }>;
                            error?: string;
                          }>(resp, 'Voice-to-Quote conversion failed.');
                          if (data.error) throw new Error(data.error);

                          const matchedClient = data.matchedCustomerId
                            ? customers.find((c) => c.id === data.matchedCustomerId)
                            : data.customerName
                              ? customers.find((c) =>
                                  c.businessName
                                    .toLowerCase()
                                    .includes(data.customerName!.trim().toLowerCase())
                                )
                              : undefined;

                          const mappedItems: QuotationLineItem[] = (data.lineItems || []).map((li) => {
                            const cat = li.catalogItemId
                              ? catalogItems.find((c) => c.id === li.catalogItemId)
                              : undefined;
                            return {
                              id: createSafeId('li'),
                              catalogItemId: cat?.id || li.catalogItemId,
                              name: li.name,
                              sku: li.sku || cat?.sku || 'VOICE-ITEM',
                              description: cat?.description || '',
                              quantity: Math.max(1, Number(li.quantity) || 1),
                              unit: li.unit || cat?.unit || 'Pair',
                              unitMultiplier: 1,
                              unitPriceLkr: Math.max(
                                0,
                                Number(li.unitPriceLkr ?? cat?.unitPrice ?? 0)
                              ),
                              discountPercent: Math.max(
                                0,
                                Math.min(100, Number(li.discountPercent) || 0)
                              ),
                              imageDataUrl: cat?.imageDataUrl || '',
                            };
                          });

                          const langLabel =
                            voiceLanguage === 'si-LK'
                              ? 'Sinhala'
                              : voiceLanguage === 'singlish'
                                ? 'Singlish'
                                : 'English';

                          onApplyStructuredVoiceQuote({
                            customerId: matchedClient?.id,
                            customer: matchedClient
                              ? {
                                  customerName: matchedClient.businessName,
                                  customerContact: matchedClient.contactPerson,
                                  customerEmail: matchedClient.email,
                                  customerPhone: matchedClient.phone,
                                  customerAddress: matchedClient.address,
                                  customerTaxNumber: matchedClient.taxNumber,
                                }
                              : data.customerName
                                ? { customerName: data.customerName }
                                : undefined,
                            lineItems: mappedItems,
                            paymentTerms: data.paymentTerms,
                            notes: data.notes,
                            auditLabel: `${langLabel} Voice Audio converted into ${mappedItems.length} English quote item(s)`,
                          });
                          onClose();
                        } catch (err) {
                          setErrorMsg(
                            err instanceof Error
                              ? err.message
                              : 'Unable to convert audio into structured quotation items.'
                          );
                        } finally {
                          setConvertingQuote(false);
                        }
                      }}
                      className="w-full liquid-btn-ghost py-2.5 px-4 rounded-full text-xs font-semibold text-sky-700 dark:text-sky-300 border border-sky-500/30 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {convertingQuote ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Building Quote…</span>
                        </>
                      ) : (
                        <>
                          <FilePlus2 className="w-4 h-4" />
                          <span>Build English Quote Items</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Error Feedback */}
          {errorMsg && (
            <div
              data-testid="voice-memo-error"
              role="alert"
              className="p-3 rounded-[20px] bg-rose-500/12 border border-rose-500/30 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* AI Transcript Review & Edit */}
          {transcript && (
            <div
              data-testid="voice-memo-transcript-panel"
              className="p-4 rounded-[24px] bg-white/80 dark:bg-slate-900/65 border border-emerald-500/30 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>AI Transcript Ready</span>
                </span>
                <span className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400">
                  Editable before attaching
                </span>
              </div>

              {summary && (
                <div className="p-2.5 rounded-[16px] bg-sky-500/10 border border-sky-400/20 text-xs text-slate-800 dark:text-slate-100">
                  <span className="font-semibold text-sky-700 dark:text-sky-300">Summary: </span>
                  <span data-testid="voice-memo-summary">{summary}</span>
                </div>
              )}

              {actionItems.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {actionItems.map((tag, i) => (
                    <span
                      key={`${tag}-${i}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold bg-cyan-500/12 text-cyan-800 dark:text-cyan-200 border border-cyan-400/25"
                    >
                      <Tag className="w-2.5 h-2.5" />
                      <span>{tag}</span>
                    </span>
                  ))}
                </div>
              )}

              <div>
                <label
                  htmlFor="voice-memo-transcript-textarea"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  Transcript
                </label>
                <textarea
                  id="voice-memo-transcript-textarea"
                  data-testid="voice-memo-transcript-input"
                  rows={3}
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                  className="liquid-input w-full px-3.5 py-2.5 rounded-[20px] text-xs leading-relaxed"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  data-testid="voice-memo-append-checkbox"
                  checked={appendToField}
                  onChange={(e) => setAppendToField(e.target.checked)}
                  className="rounded accent-sky-600"
                />
                <span>
                  {target.type === 'line_item'
                    ? 'Also append transcript to this line item description'
                    : 'Also append transcript to Notes & Delivery Instructions'}
                </span>
              </label>
            </div>
          )}
        </div>

        {/* Pinned Footer Actions */}
        <div className="flex items-center justify-end gap-2.5 pt-4 mt-2 border-t border-slate-900/10 dark:border-sky-200/15 shrink-0">
          <button
            type="button"
            onClick={handleRequestClose}
            disabled={isRecording || transcribing}
            className="liquid-btn-ghost px-4 py-2 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="voice-memo-attach-btn"
            onClick={handleAttach}
            disabled={!transcript.trim() || isRecording || transcribing}
            className="liquid-btn-primary px-5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Attach to Audit Log</span>
          </button>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
