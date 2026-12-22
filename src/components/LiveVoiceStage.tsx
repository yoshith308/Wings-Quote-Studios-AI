import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Mic,
  Pause,
  Play,
  X,
  Subtitles,
  Radio,
  Loader2,
  Volume2,
  Check,
  PanelRightOpen,
  PanelRightClose,
  Square,
  ChevronDown,
  Minimize2,
  Maximize2,
  AudioLines,
} from 'lucide-react';
import { authFetch, readJsonResponse } from '../utils/safeFetchJson';
import {
  GeminiLiveVoiceSession,
  type LiveSearchResultPayload,
  type LiveTokenPayload,
  type LiveToolCallPayload,
  type LiveToolResponsePayload,
} from '../utils/geminiLiveClient';
import {
  AI_VOICE_OPTIONS,
  DEFAULT_AI_VOICE,
  DEFAULT_FEMALE_VOICE,
  DEFAULT_MALE_VOICE,
  formatVoiceSwitchConfirmation,
  getAiVoiceOption,
  type AiVoiceName,
} from '../utils/aiVoiceConfig';
import { LIQUID_DROPDOWN_VARIANTS, LIQUID_MODAL_SPRING } from '../utils/liquidModalMotion';
import {
  IOS27_SIRI_DROP_VARIANTS,
  IOS27_SIRI_MENISCUS_VARIANTS,
} from '../utils/siriOrbPhysics';
import { LiquidGlassVoiceOrb } from './LiquidGlassVoiceOrb';

export { IOS27_SIRI_DROP_VARIANTS };

const PATIENT_SILENCE_MS = 1800;
const SINHALA_SCRIPT_RE = /[\u0D80-\u0DFF]/;

export type LiveVoiceLanguage = 'auto' | 'si-LK' | 'en-US';
export type LiveVoicePhase =
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'on_hold'
  | 'fallback_idle';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0?: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionErrorEventLike {
  error?: string;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export interface LiveVoiceStageProps {
  open: boolean;
  mode: 'workspace' | 'public';
  presentation?: 'panel' | 'dynamic-island';
  title?: string;
  subtitle?: string;
  language: LiveVoiceLanguage;
  onChangeLanguage: (lang: LiveVoiceLanguage) => void;
  voiceName?: AiVoiceName;
  onChangeVoice?: (voice: AiVoiceName) => void;
  drawerExpanded?: boolean;
  onToggleDrawer?: () => void;
  onTogglePresentation?: () => void;
  agentBusy?: boolean;
  agentProgressLabel?: string;
  onStopAgent?: () => void;
  onSubmitTranscript: (
    spokenText: string,
    language: LiveVoiceLanguage
  ) => Promise<{ replyText: string }>;
  fetchLiveToken?: (
    language: LiveVoiceLanguage,
    voiceName?: AiVoiceName,
    recentContextSummary?: string
  ) => Promise<LiveTokenPayload>;
  onLiveTurnComplete?: (turn: { userText: string; assistantText: string }) => void;
  onLiveToolCall?: (
    call: LiveToolCallPayload
  ) => Promise<LiveToolResponsePayload> | LiveToolResponsePayload;
  onLiveSearchResult?: (result: LiveSearchResultPayload) => void;
  onEnd: () => void;
  floatingCard?: React.ReactNode;
  useServerTts?: boolean;
  ttsEndpoint?: string;
  useServerTranscribeFallback?: boolean;
}

export const LiveVoiceStage: React.FC<LiveVoiceStageProps> = ({
  open,
  mode,
  presentation = 'panel',
  title = 'Wings Live',
  subtitle,
  language,
  onChangeLanguage,
  voiceName = DEFAULT_AI_VOICE,
  onChangeVoice,
  drawerExpanded = false,
  onToggleDrawer,
  onTogglePresentation,
  agentBusy = false,
  agentProgressLabel = '',
  onStopAgent,
  onSubmitTranscript,
  fetchLiveToken,
  onLiveTurnComplete,
  onLiveToolCall,
  onLiveSearchResult,
  onEnd,
  floatingCard,
  useServerTts = false,
  ttsEndpoint = '/api/ai/tts',
  useServerTranscribeFallback = false,
}) => {
  const [phase, setPhase] = useState<LiveVoicePhase>('connecting');
  const [liveEngine, setLiveEngine] = useState<'connecting' | 'gemini-4-live' | 'fallback'>(
    'connecting'
  );
  const [reconnectNonce, setReconnectNonce] = useState(0);
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [userCaption, setUserCaption] = useState('');
  const [aiCaption, setAiCaption] = useState('');
  const [notice, setNotice] = useState('');
  const [fallbackRecording, setFallbackRecording] = useState(false);
  const [hasBufferedSpeech, setHasBufferedSpeech] = useState(false);
  const [islandExpanded, setIslandExpanded] = useState(false);
  const [islandPinned, setIslandPinned] = useState(false);
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false);

  const activeRef = useRef(false);
  const onHoldRef = useRef(false);
  const phaseRef = useRef<LiveVoicePhase>('connecting');
  const languageRef = useRef<LiveVoiceLanguage>(language);
  const voiceNameRef = useRef<AiVoiceName>(voiceName);
  const connectedVoiceRef = useRef<AiVoiceName>(voiceName);
  const pendingVoiceAnnouncementRef = useRef<AiVoiceName | null>(null);
  const recentContextRef = useRef<string>('');
  const userCaptionRef = useRef('');
  const aiCaptionRef = useRef('');
  const islandHoverTimerRef = useRef<number | null>(null);
  const lastDetectedLangRef = useRef<'si-LK' | 'en-US'>(
    typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('si')
      ? 'si-LK'
      : 'en-US'
  );
  const onSubmitRef = useRef(onSubmitTranscript);
  const fetchLiveTokenRef = useRef(fetchLiveToken);
  const onLiveTurnCompleteRef = useRef(onLiveTurnComplete);
  const onLiveToolCallRef = useRef(onLiveToolCall);
  const onLiveSearchResultRef = useRef(onLiveSearchResult);
  const liveSessionRef = useRef<GeminiLiveVoiceSession | null>(null);
  const liveActiveRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const finalBufferRef = useRef('');
  const interimBufferRef = useRef('');
  const speechFallbackRef = useRef(false);

  // Web Audio API real-time waveform, barge-in energy, and MediaRecorder silence auto-stop refs
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioLevelRef = useRef(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const bargeInFramesRef = useRef(0);

  // Fallback MediaRecorder refs (Workspace verbatim Sinhala & browsers without SpeechRecognition)
  const fallbackRecorderRef = useRef<MediaRecorder | null>(null);
  const fallbackChunksRef = useRef<Blob[]>([]);
  const fallbackRecordingRef = useRef(false);
  const recorderSpeechStartedRef = useRef(false);
  const recorderSilenceSinceRef = useRef<number | null>(null);

  useEffect(() => {
    languageRef.current = language;
    if (language === 'si-LK' || language === 'en-US') {
      lastDetectedLangRef.current = language;
    }
  }, [language]);

  useEffect(() => {
    userCaptionRef.current = userCaption;
  }, [userCaption]);

  useEffect(() => {
    aiCaptionRef.current = aiCaption;
  }, [aiCaption]);

  useEffect(() => {
    voiceNameRef.current = voiceName;
  }, [voiceName]);

  useEffect(() => {
    onSubmitRef.current = onSubmitTranscript;
  }, [onSubmitTranscript]);

  useEffect(() => {
    fetchLiveTokenRef.current = fetchLiveToken;
  }, [fetchLiveToken]);

  useEffect(() => {
    onLiveTurnCompleteRef.current = onLiveTurnComplete;
  }, [onLiveTurnComplete]);

  useEffect(() => {
    onLiveToolCallRef.current = onLiveToolCall;
  }, [onLiveToolCall]);

  useEffect(() => {
    onLiveSearchResultRef.current = onLiveSearchResult;
  }, [onLiveSearchResult]);

  const setPhaseSynced = useCallback((next: LiveVoicePhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const resetUtteranceBuffer = useCallback(() => {
    clearSilenceTimer();
    finalBufferRef.current = '';
    interimBufferRef.current = '';
    setHasBufferedSpeech(false);
  }, [clearSilenceTimer]);

  const stopRecognition = useCallback(
    (opts?: { preserveSilenceTimer?: boolean }) => {
      if (!opts?.preserveSilenceTimer) {
        clearSilenceTimer();
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onresult = null;
          recognitionRef.current.onerror = null;
          recognitionRef.current.onend = null;
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    },
    [clearSilenceTimer]
  );

  const stopTts = useCallback(() => {
    if (activeAudioRef.current) {
      try {
        activeAudioRef.current.pause();
        activeAudioRef.current.src = '';
      } catch {
        // ignore
      }
      activeAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }, []);

  const stopFallbackRecorder = useCallback((discard = false) => {
    recorderSpeechStartedRef.current = false;
    recorderSilenceSinceRef.current = null;
    fallbackRecordingRef.current = false;
    const rec = fallbackRecorderRef.current;
    if (rec) {
      if (discard) {
        rec.onstop = null;
      }
      if (rec.state !== 'inactive') {
        try {
          rec.stop();
        } catch {
          // ignore
        }
      }
    }
    fallbackRecorderRef.current = null;
    setFallbackRecording(false);
  }, []);

  const stopMicAnalyser = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    analyserRef.current = null;
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    audioLevelRef.current = 0;
  }, []);

  const speakWithBrowserSynthesis = useCallback(
    (text: string): Promise<void> =>
      new Promise((resolve) => {
        if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) {
          resolve();
          return;
        }
        try {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(text);
          const hasSinhala = SINHALA_SCRIPT_RE.test(text);
          utterance.lang =
            languageRef.current === 'si-LK' ||
            hasSinhala ||
            (languageRef.current === 'auto' && lastDetectedLangRef.current === 'si-LK')
              ? 'si-LK'
              : 'en-US';
          utterance.rate = 0.92;
          utterance.onend = () => resolve();
          utterance.onerror = () => resolve();
          window.speechSynthesis.speak(utterance);
        } catch {
          resolve();
        }
      }),
    []
  );

  const speakReplyAloud = useCallback(
    async (text: string): Promise<void> => {
      const clean = text.trim();
      if (!clean || !activeRef.current) return;
      stopTts();

      if (!useServerTts) {
        await speakWithBrowserSynthesis(clean);
        return;
      }

      const isPublicEndpoint = ttsEndpoint.includes('public-tts') || mode === 'public';
      const maxChars = isPublicEndpoint ? 500 : 1200;
      const effectiveLanguage =
        languageRef.current === 'auto'
          ? SINHALA_SCRIPT_RE.test(clean)
            ? 'si-LK'
            : lastDetectedLangRef.current
          : languageRef.current;

      try {
        const fetcher = isPublicEndpoint ? fetch : authFetch;
        const resp = await fetcher(ttsEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: clean.slice(0, maxChars),
            voiceName: voiceNameRef.current || DEFAULT_AI_VOICE,
            language: effectiveLanguage,
          }),
        });
        if (!resp.ok || !activeRef.current) {
          if (activeRef.current) await speakWithBrowserSynthesis(clean);
          return;
        }
        const data = (await resp.json()) as { audioDataUrl?: string };
        if (!data.audioDataUrl || !activeRef.current) {
          if (activeRef.current) await speakWithBrowserSynthesis(clean);
          return;
        }
        await new Promise<void>((resolve) => {
          const audio = new Audio(data.audioDataUrl);
          activeAudioRef.current = audio;
          const done = () => {
            if (activeAudioRef.current === audio) activeAudioRef.current = null;
            resolve();
          };
          audio.onended = done;
          audio.onerror = () => {
            done();
            if (activeRef.current) void speakWithBrowserSynthesis(clean);
          };
          audio.play().catch(() => {
            done();
            if (activeRef.current) void speakWithBrowserSynthesis(clean);
          });
        });
      } catch {
        if (activeRef.current) {
          await speakWithBrowserSynthesis(clean);
        }
      }
    },
    [mode, speakWithBrowserSynthesis, stopTts, ttsEndpoint, useServerTts]
  );

  // Forward ref to cleanly loop listening -> thinking -> speaking -> listening
  const startListeningRef = useRef<(opts?: { preserveSilenceTimer?: boolean }) => void>(() => {});
  const startServerTranscribeRecordingRef = useRef<() => Promise<void>>(async () => {});

  const handleUserTurn = useCallback(
    async (spokenText: string) => {
      const cleaned = spokenText.replace(/\s+/g, ' ').trim();
      resetUtteranceBuffer();
      if (!cleaned || !activeRef.current) {
        if (activeRef.current && !onHoldRef.current) {
          startListeningRef.current();
        }
        return;
      }

      if (SINHALA_SCRIPT_RE.test(cleaned)) {
        lastDetectedLangRef.current = 'si-LK';
      } else if (/[A-Za-z]{4,}/.test(cleaned) && languageRef.current === 'auto') {
        lastDetectedLangRef.current = 'en-US';
      }

      stopRecognition();
      setUserCaption(cleaned);
      setPhaseSynced('thinking');

      try {
        const { replyText } = await onSubmitRef.current(cleaned, languageRef.current);
        if (!activeRef.current) return;

        if (replyText) {
          if (SINHALA_SCRIPT_RE.test(replyText)) {
            lastDetectedLangRef.current = 'si-LK';
          }
          setAiCaption(replyText);
          setPhaseSynced('speaking');
          bargeInFramesRef.current = 0;
          await speakReplyAloud(replyText);
        }
      } catch {
        if (activeRef.current) {
          setNotice('Connection paused briefly — tap the mic to try again.');
        }
      }

      if (!activeRef.current) return;

      if (onHoldRef.current) {
        setPhaseSynced('on_hold');
      } else if (!speechFallbackRef.current) {
        clearRestartTimer();
        restartTimerRef.current = window.setTimeout(() => {
          if (activeRef.current && !onHoldRef.current) {
            startListeningRef.current();
          }
        }, 280);
      } else if (useServerTranscribeFallback && languageRef.current === 'si-LK') {
        // Automatically resume patient Sinhala recording after AI finishes speaking
        clearRestartTimer();
        restartTimerRef.current = window.setTimeout(() => {
          if (activeRef.current && !onHoldRef.current) {
            void startServerTranscribeRecordingRef.current();
          }
        }, 320);
      } else {
        setPhaseSynced('fallback_idle');
      }
    },
    [
      clearRestartTimer,
      resetUtteranceBuffer,
      setPhaseSynced,
      speakReplyAloud,
      stopRecognition,
      useServerTranscribeFallback,
    ]
  );

  const flushBufferedUtterance = useCallback(() => {
    clearSilenceTimer();
    const combined = `${finalBufferRef.current} ${interimBufferRef.current}`
      .replace(/\s+/g, ' ')
      .trim();
    if (!combined) {
      setHasBufferedSpeech(false);
      return;
    }
    stopRecognition();
    void handleUserTurn(combined);
  }, [clearSilenceTimer, handleUserTurn, stopRecognition]);

  const startServerTranscribeRecording = useCallback(async () => {
    if (!activeRef.current || !useServerTranscribeFallback || onHoldRef.current) return;

    stopRecognition();
    stopTts();
    resetUtteranceBuffer();

    try {
      const stream =
        micStreamRef.current || (await navigator.mediaDevices.getUserMedia({ audio: true }));
      if (!activeRef.current || onHoldRef.current) return;
      micStreamRef.current = stream;

      if (!analyserRef.current) {
        const AudioCtxCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtxCtor) {
          const ctx = audioCtxRef.current || new AudioCtxCtor();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.82;
          source.connect(analyser);
          analyserRef.current = analyser;
        }
      }

      const recorder = new MediaRecorder(stream);
      fallbackChunksRef.current = [];
      recorderSpeechStartedRef.current = false;
      recorderSilenceSinceRef.current = null;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) fallbackChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        fallbackRecordingRef.current = false;
        recorderSpeechStartedRef.current = false;
        recorderSilenceSinceRef.current = null;
        setFallbackRecording(false);

        const blob = new Blob(fallbackChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (blob.size < 400 || !activeRef.current || onHoldRef.current) {
          if (activeRef.current && !onHoldRef.current) {
            setPhaseSynced('fallback_idle');
          }
          return;
        }
        setPhaseSynced('thinking');
        const reader = new FileReader();
        reader.onloadend = async () => {
          const dataUrl = String(reader.result || '');
          try {
            const resp = await authFetch('/api/ai/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                audioBase64: dataUrl,
                mimeType: blob.type || 'audio/webm',
                language: languageRef.current,
              }),
            });
            const json = await readJsonResponse<{ text?: string }>(
              resp,
              'Voice transcription failed'
            );
            if (json.text && json.text.trim()) {
              await handleUserTurn(json.text.trim());
            } else if (activeRef.current) {
              setNotice('Did not catch that clearly — tap the mic to speak again.');
              setPhaseSynced('fallback_idle');
            }
          } catch {
            if (activeRef.current) {
              setNotice('Could not transcribe audio. Tap the mic to try again.');
              setPhaseSynced('fallback_idle');
            }
          }
        };
        reader.readAsDataURL(blob);
      };

      fallbackRecorderRef.current = recorder;
      fallbackRecordingRef.current = true;
      recorder.start();
      setFallbackRecording(true);
      setPhaseSynced('listening');
      setNotice(
        languageRef.current === 'si-LK'
          ? 'සිංහලෙන් සම්පූර්ණ වාක්‍යය කතා කරන්න — 1.8s නිහඬතාවයෙන් හෝ Done / Send මගින් යැවේ.'
          : 'Listening — speak your full sentence; auto-sends after 1.8s pause or tap Done / Send.'
      );
    } catch {
      setNotice('Microphone permission is required for Live Voice.');
      setPhaseSynced('fallback_idle');
    }
  }, [
    handleUserTurn,
    resetUtteranceBuffer,
    setPhaseSynced,
    stopRecognition,
    stopTts,
    useServerTranscribeFallback,
  ]);

  useEffect(() => {
    startServerTranscribeRecordingRef.current = startServerTranscribeRecording;
  }, [startServerTranscribeRecording]);

  const startListening = useCallback(
    (opts?: { preserveSilenceTimer?: boolean }) => {
      if (!activeRef.current || onHoldRef.current) {
        setPhaseSynced(onHoldRef.current ? 'on_hold' : 'listening');
        return;
      }

      stopRecognition({ preserveSilenceTimer: opts?.preserveSilenceTimer });

    // When Sinhala (si-LK) is active in Workspace fallback mode, prefer high-accuracy MediaRecorder -> /api/ai/transcribe
    // with 1.8s silence auto-stop + tap-to-finish Done / Send pill so long Sinhala sentences are never dropped
    if (useServerTranscribeFallback && languageRef.current === 'si-LK') {
      speechFallbackRef.current = true;
      void startServerTranscribeRecording();
      return;
    }

    const SpeechRecCtor = getSpeechRecognitionCtor();
    if (!SpeechRecCtor || speechFallbackRef.current) {
      speechFallbackRef.current = true;
      if (useServerTranscribeFallback) {
        void startServerTranscribeRecording();
        return;
      }
      setNotice(
        'Live speech recognition is unavailable in this browser. Switch to Chrome or Safari, or type below.'
      );
      setPhaseSynced('fallback_idle');
      return;
    }

    try {
      const recognition = new SpeechRecCtor();
      recognition.lang =
        languageRef.current === 'si-LK'
          ? 'si-LK'
          : languageRef.current === 'en-US'
            ? 'en-US'
            : lastDetectedLangRef.current;
      // Patient continuous mode: accumulate ALL final + interim clauses until 1.8s genuine silence or Done/Send tap
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        if (!activeRef.current) return;
        setNotice('');
        setPhaseSynced('listening');
      };

      recognition.onresult = (ev) => {
        if (!activeRef.current || onHoldRef.current) return;
        let interim = '';
        for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
          const res = ev.results[i];
          const text = res?.[0]?.transcript || '';
          if (res?.isFinal) {
            finalBufferRef.current = `${finalBufferRef.current} ${text}`.replace(/\s+/g, ' ').trim();
          } else {
            interim += text;
          }
        }
        interimBufferRef.current = interim.trim();
        const combined = `${finalBufferRef.current} ${interimBufferRef.current}`
          .replace(/\s+/g, ' ')
          .trim();

        if (combined) {
          setUserCaption(combined);
          setHasBufferedSpeech(true);
          if (SINHALA_SCRIPT_RE.test(combined)) {
            lastDetectedLangRef.current = 'si-LK';
          }
          clearSilenceTimer();
          silenceTimerRef.current = window.setTimeout(() => {
            if (activeRef.current && !onHoldRef.current && phaseRef.current === 'listening') {
              flushBufferedUtterance();
            }
          }, PATIENT_SILENCE_MS);
        }
      };

      recognition.onerror = (ev) => {
        const err = ev.error || '';
        if (err === 'no-speech' || err === 'aborted') return;
        if (err === 'not-allowed' || err === 'service-not-allowed') {
          setNotice('Microphone access is needed for Live Voice.');
          onHoldRef.current = true;
          setPhaseSynced('on_hold');
          return;
        }
        speechFallbackRef.current = true;
        if (useServerTranscribeFallback) {
          void startServerTranscribeRecording();
          return;
        }
        setNotice('Voice service paused — tap the mic button to retry.');
        setPhaseSynced('fallback_idle');
      };

      recognition.onend = () => {
        if (!activeRef.current || onHoldRef.current) return;
        if (phaseRef.current !== 'listening' || speechFallbackRef.current) return;
        // If browser ended continuous recognition while user was pausing mid-sentence,
        // keep buffered clauses AND the active 1.8s silenceTimerRef intact while reopening listening
        const hasBuffered = Boolean(
          finalBufferRef.current.trim() || interimBufferRef.current.trim()
        );
        if (hasBuffered && silenceTimerRef.current === null) {
          silenceTimerRef.current = window.setTimeout(() => {
            if (activeRef.current && !onHoldRef.current && phaseRef.current === 'listening') {
              flushBufferedUtterance();
            }
          }, PATIENT_SILENCE_MS);
        }
        clearRestartTimer();
        restartTimerRef.current = window.setTimeout(() => {
          if (activeRef.current && !onHoldRef.current && phaseRef.current === 'listening') {
            startListeningRef.current({ preserveSilenceTimer: hasBuffered });
          }
        }, 220);
      };

      recognitionRef.current = recognition;
      setPhaseSynced('listening');
      recognition.start();
    } catch {
      speechFallbackRef.current = true;
      if (useServerTranscribeFallback) {
        void startServerTranscribeRecording();
      } else {
        setPhaseSynced('fallback_idle');
      }
    }
  }, [
    clearRestartTimer,
    clearSilenceTimer,
    flushBufferedUtterance,
    setPhaseSynced,
    startServerTranscribeRecording,
    stopRecognition,
    useServerTranscribeFallback,
  ]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  const toggleFallbackCapture = useCallback(async () => {
    if (!activeRef.current || !useServerTranscribeFallback) return;

    if (fallbackRecordingRef.current && fallbackRecorderRef.current) {
      try {
        fallbackRecorderRef.current.stop();
      } catch {
        // ignore
      }
      fallbackRecordingRef.current = false;
      setFallbackRecording(false);
      return;
    }

    await startServerTranscribeRecording();
  }, [startServerTranscribeRecording, useServerTranscribeFallback]);

  const handleDoneSendNow = useCallback(() => {
    if (!activeRef.current) return;
    if (fallbackRecordingRef.current && fallbackRecorderRef.current) {
      try {
        fallbackRecorderRef.current.stop();
      } catch {
        // ignore
      }
      fallbackRecordingRef.current = false;
      setFallbackRecording(false);
      return;
    }
    flushBufferedUtterance();
  }, [flushBufferedUtterance]);

  const stopLiveSession = useCallback(() => {
    liveActiveRef.current = false;
    if (liveSessionRef.current) {
      try {
        liveSessionRef.current.close();
      } catch {
        // ignore
      }
      liveSessionRef.current = null;
    }
  }, []);

  const handleInterruptOrTapMic = useCallback(() => {
    if (!activeRef.current) return;
    if (liveActiveRef.current && liveSessionRef.current) {
      liveSessionRef.current.interruptPlayback();
      if (onHoldRef.current) {
        onHoldRef.current = false;
        liveSessionRef.current.setHold(false);
      }
      setNotice('');
      setPhaseSynced('listening');
      return;
    }
    onHoldRef.current = false;
    clearRestartTimer();
    stopTts();
    setNotice('');
    if (speechFallbackRef.current) {
      if (useServerTranscribeFallback) {
        void toggleFallbackCapture();
      } else {
        speechFallbackRef.current = false;
        startListening();
      }
    } else {
      startListening();
    }
  }, [
    clearRestartTimer,
    setPhaseSynced,
    startListening,
    stopTts,
    toggleFallbackCapture,
    useServerTranscribeFallback,
  ]);

  const handleToggleHold = useCallback(() => {
    if (!activeRef.current) return;
    const nextHold = !onHoldRef.current;
    onHoldRef.current = nextHold;
    if (liveActiveRef.current && liveSessionRef.current) {
      liveSessionRef.current.setHold(nextHold);
      if (!nextHold) setNotice('');
      return;
    }
    if (nextHold) {
      clearRestartTimer();
      resetUtteranceBuffer();
      stopRecognition();
      stopFallbackRecorder(true);
      stopTts();
      setPhaseSynced('on_hold');
    } else {
      setNotice('');
      startListening();
    }
  }, [
    clearRestartTimer,
    resetUtteranceBuffer,
    setPhaseSynced,
    startListening,
    stopFallbackRecorder,
    stopRecognition,
    stopTts,
  ]);

  const handleEndClick = useCallback(() => {
    stopLiveSession();
    onEnd();
  }, [onEnd, stopLiveSession]);

  // Mount/unmount Live Voice lifecycle:
  // 1) Primary: Real Gemini 4 Live API (`gemini-4-live`, `v1beta`) via server-minted ephemeral token
  // 2) Graceful fallback: Continuous SpeechRecognition (1.8s silence debounce) / Verbatim Sinhala MediaRecorder + TTS
  useEffect(() => {
    if (!open) {
      activeRef.current = false;
      onHoldRef.current = false;
      stopLiveSession();
      clearRestartTimer();
      resetUtteranceBuffer();
      stopRecognition();
      stopFallbackRecorder(true);
      stopTts();
      stopMicAnalyser();
      return;
    }

    activeRef.current = true;
    onHoldRef.current = false;
    resetUtteranceBuffer();
    speechFallbackRef.current =
      !getSpeechRecognitionCtor() || (useServerTranscribeFallback && languageRef.current === 'si-LK');
    setUserCaption('');
    setNotice('');
    setLiveEngine(fetchLiveTokenRef.current ? 'connecting' : 'fallback');
    setPhaseSynced(fetchLiveTokenRef.current ? 'connecting' : 'listening');
    setAiCaption(
      fetchLiveTokenRef.current
        ? languageRef.current === 'si-LK'
          ? 'Gemini 4 Live වෙත සම්බන්ධ වෙමින් පවතී…'
          : 'Connecting to Gemini 4 Live voice…'
        : languageRef.current === 'si-LK'
          ? 'සවන් දෙමින් පවතී — සිංහලෙන් හෝ ඉංග්‍රීසියෙන් කතා කරන්න.'
          : mode === 'public'
            ? 'Listening — ask any question about this verified document in Sinhala or English.'
            : 'Listening — speak naturally in Sinhala or English to build quotes or draft formal Notes.'
    );

    // Fallback Web Audio API AnalyserNode (only launched if Live WebSocket falls back)
    const startFallbackVoiceLoop = () => {
      if (!activeRef.current) return;
      liveActiveRef.current = false;
      setLiveEngine('fallback');
      setAiCaption(
        languageRef.current === 'si-LK'
          ? 'සවන් දෙමින් පවතී — සිංහලෙන් හෝ ඉංග්‍රීසියෙන් කතා කරන්න.'
          : mode === 'public'
            ? 'Listening — ask any question about this verified document in Sinhala or English.'
            : 'Listening — speak naturally in Sinhala or English to build quotes or draft formal Notes.'
      );

      const initFallbackAudioVisuals = async () => {
        try {
          if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            if (!activeRef.current || liveActiveRef.current) {
              stream.getTracks().forEach((t) => t.stop());
              return;
            }
            micStreamRef.current = stream;
            const AudioCtxCtor =
              window.AudioContext ||
              (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
            if (AudioCtxCtor) {
              const ctx = new AudioCtxCtor();
              audioCtxRef.current = ctx;
              const source = ctx.createMediaStreamSource(stream);
              const highPass = ctx.createBiquadFilter();
              highPass.type = 'highpass';
              highPass.frequency.value = 100;
              highPass.Q.value = 0.707;
              const analyser = ctx.createAnalyser();
              analyser.fftSize = 256;
              analyser.smoothingTimeConstant = 0.82;
              source.connect(highPass);
              highPass.connect(analyser);
              analyserRef.current = analyser;
            }
          }
        } catch {
          // Proceed gracefully with synthetic fluid wave if mic analyser cannot attach
        }
      };
      void initFallbackAudioVisuals();
      startListening();
    };

    // Attempt real Gemini 4 Live API bidirectional connection first
    const connectGeminiLive = async () => {
      const fetcher = fetchLiveTokenRef.current;
      if (!fetcher) {
        startFallbackVoiceLoop();
        return;
      }

      let liveSession: GeminiLiveVoiceSession | null = null;
      let opened = false;
      try {
        const requestedVoice = voiceNameRef.current || DEFAULT_AI_VOICE;
        connectedVoiceRef.current = requestedVoice;
        const tokenPayload = await fetcher(
          languageRef.current,
          requestedVoice,
          recentContextRef.current || undefined
        );
        if (!activeRef.current) return;

        liveSession = new GeminiLiveVoiceSession(tokenPayload, {
          onOpen: () => {
            if (!activeRef.current) return;
            opened = true;
            liveActiveRef.current = true;
            setLiveEngine('gemini-4-live');
            setNotice('');
            setPhaseSynced('listening');

            const switchedTo = pendingVoiceAnnouncementRef.current;
            pendingVoiceAnnouncementRef.current = null;
            if (switchedTo) {
              const confirmLine = formatVoiceSwitchConfirmation(
                switchedTo,
                languageRef.current === 'si-LK' || SINHALA_SCRIPT_RE.test(userCaptionRef.current)
                  ? 'si-LK'
                  : 'en-US'
              );
              setAiCaption(confirmLine);
              const switchedLabel = getAiVoiceOption(switchedTo).label;
              // Prompt the newly connected Gemini 4 Live voice to greet/confirm naturally in the new voice
              liveSession?.sendText(
                languageRef.current === 'si-LK' || SINHALA_SCRIPT_RE.test(userCaptionRef.current)
                  ? `[System: Voice switched to ${switchedLabel}. Briefly confirm in 1 warm Sinhala sentence using your new voice that you switched to ${switchedLabel}, and ask how to continue.]`
                  : `[System: Voice switched to ${switchedLabel}. Briefly confirm in 1 warm sentence using your new voice that you switched to ${switchedLabel}, and ask how to continue.]`
              );
            } else {
              setAiCaption(
                languageRef.current === 'si-LK'
                  ? 'Gemini 4 Live සක්‍රීයයි — සිංහලෙන් හෝ ඉංග්‍රීසියෙන් ස්වභාවිකව කතා කරන්න.'
                  : mode === 'public'
                    ? 'Gemini 4 Live connected — ask anything about this verified document.'
                    : 'Gemini 4 Live connected — speak naturally in Sinhala or English.'
              );
            }
          },
          onPhaseChange: (nextPhase) => {
            if (!activeRef.current) return;
            setPhaseSynced(nextPhase);
          },
          onInputTranscript: (text) => {
            if (!activeRef.current) return;
            setUserCaption(text);
          },
          onOutputTranscript: (text) => {
            if (!activeRef.current) return;
            setAiCaption(text);
          },
          onTurnComplete: (turn) => {
            if (!activeRef.current) return;
            if (turn.userText || turn.assistantText) {
              recentContextRef.current = [
                turn.userText ? `User: ${turn.userText}` : '',
                turn.assistantText ? `Assistant: ${turn.assistantText}` : '',
              ]
                .filter(Boolean)
                .join('\n')
                .slice(0, 900);
            }
            onLiveTurnCompleteRef.current?.(turn);
          },
          onToolCall: async (call) => {
            if (!activeRef.current || !onLiveToolCallRef.current) {
              return { ok: false, appliedSummary: 'Workspace tool handler inactive.' };
            }
            const actionLabels = Array.isArray(call.actions)
              ? call.actions.map((a) => a.label).filter(Boolean)
              : [];
            const stepLabels = Array.isArray(call.steps)
              ? call.steps.map((s) => s.label || s.action).filter(Boolean)
              : [];
            const previewLabel =
              [...actionLabels, ...stepLabels].slice(0, 2).join(' · ') ||
              'Updating workspace…';
            setNotice(`Virtual Cursor: ${previewLabel}`);
            const result = await Promise.resolve(onLiveToolCallRef.current(call));
            if (activeRef.current) {
              setNotice(result.appliedSummary || previewLabel);
            }
            return result;
          },
          onSearchResult: (result) => {
            if (!activeRef.current) return;
            const count = result.citations?.length || 0;
            setNotice(
              count > 0
                ? `Web Search: "${result.query}" (${count} source${count === 1 ? '' : 's'} saved to chat)`
                : `Web Search: "${result.query}"`
            );
            onLiveSearchResultRef.current?.(result);
          },
          onInterrupted: () => {
            if (!activeRef.current) return;
            setPhaseSynced('listening');
          },
          onError: () => {
            if (!activeRef.current) return;
            if (!opened) {
              stopLiveSession();
              startFallbackVoiceLoop();
            } else {
              setNotice('Live voice connection interrupted — switching to standard voice mode.');
              stopLiveSession();
              startFallbackVoiceLoop();
            }
          },
          onClose: () => {
            if (!activeRef.current) return;
            if (liveActiveRef.current) {
              liveActiveRef.current = false;
              liveSessionRef.current = null;
              startFallbackVoiceLoop();
            }
          },
        });

        liveSessionRef.current = liveSession;
        await liveSession.connect();
      } catch {
        if (!activeRef.current) return;
        if (liveSession) {
          try {
            liveSession.close();
          } catch {
            // ignore
          }
        }
        liveSessionRef.current = null;
        liveActiveRef.current = false;
        startFallbackVoiceLoop();
      }
    };

    void connectGeminiLive();

    // Real-time fluid bottom waveform canvas renderer (calm ocean-blue & indigo Apple Liquid Glass)
    let t = 0;
    const dataBuf = new Uint8Array(128);
    const drawWave = () => {
      if (!activeRef.current) return;
      t += 0.032;

      let targetAmp = 0.06;
      const curPhase = phaseRef.current;

      if (liveActiveRef.current && liveSessionRef.current && curPhase !== 'on_hold') {
        const energy = liveSessionRef.current.getAudioEnergy();
        targetAmp = Math.min(
          1,
          Math.max(curPhase === 'speaking' ? 0.24 : 0.14, energy * 1.15)
        );
      } else if (analyserRef.current && curPhase !== 'on_hold') {
        analyserRef.current.getByteTimeDomainData(dataBuf);
        let sumSq = 0;
        for (let i = 0; i < dataBuf.length; i += 1) {
          const norm = (dataBuf[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / dataBuf.length);

        if (curPhase === 'listening') {
          targetAmp = Math.min(1, Math.max(0.14, rms * 5.2));
          // Auto-stop MediaRecorder after 1.8s of genuine silence once user has spoken (verbatim Sinhala dictation)
          if (fallbackRecordingRef.current && fallbackRecorderRef.current?.state === 'recording') {
            if (rms > 0.038) {
              recorderSpeechStartedRef.current = true;
              recorderSilenceSinceRef.current = null;
            } else if (recorderSpeechStartedRef.current) {
              const nowMs = Date.now();
              if (recorderSilenceSinceRef.current === null) {
                recorderSilenceSinceRef.current = nowMs;
              } else if (nowMs - recorderSilenceSinceRef.current >= PATIENT_SILENCE_MS) {
                recorderSpeechStartedRef.current = false;
                recorderSilenceSinceRef.current = null;
                try {
                  fallbackRecorderRef.current.stop();
                } catch {
                  // ignore
                }
              }
            }
          }
        } else if (curPhase === 'speaking') {
          targetAmp = 0.34 + 0.16 * Math.sin(t * 2.4);
          // Natural barge-in: sustained strong voice energy interrupts fallback TTS cleanly
          if (rms > 0.115 && !onHoldRef.current) {
            bargeInFramesRef.current += 1;
            if (bargeInFramesRef.current > 14) {
              bargeInFramesRef.current = 0;
              handleInterruptOrTapMic();
            }
          } else {
            bargeInFramesRef.current = Math.max(0, bargeInFramesRef.current - 1);
          }
        } else if (curPhase === 'thinking' || curPhase === 'connecting') {
          targetAmp = 0.24 + 0.08 * Math.sin(t * 1.9);
        }
      } else {
        if (curPhase === 'listening') {
          targetAmp = 0.22 + 0.08 * Math.sin(t * 2.1);
        } else if (curPhase === 'speaking') {
          targetAmp = 0.36 + 0.14 * Math.sin(t * 2.8);
        } else if (curPhase === 'thinking' || curPhase === 'connecting') {
          targetAmp = 0.22 + 0.07 * Math.sin(t * 1.7);
        } else {
          targetAmp = 0.05;
        }
      }

      audioLevelRef.current += (targetAmp - audioLevelRef.current) * 0.16;
      const amp = audioLevelRef.current;

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const rect = canvas.getBoundingClientRect();
          const w = Math.max(100, Math.round(rect.width * dpr));
          const h = Math.max(60, Math.round(rect.height * dpr));
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
          }

          ctx.clearRect(0, 0, w, h);

          // Soft ambient ocean-blue / indigo radial glow at the bottom edge (zero harsh neon)
          const glow = ctx.createRadialGradient(
            w * 0.5,
            h * 1.05,
            w * 0.04,
            w * 0.5,
            h * 1.05,
            w * 0.62
          );
          if (curPhase === 'on_hold') {
            glow.addColorStop(0, 'rgba(148, 163, 184, 0.22)');
            glow.addColorStop(1, 'rgba(148, 163, 184, 0)');
          } else if (curPhase === 'speaking') {
            glow.addColorStop(0, `rgba(14, 165, 233, ${0.28 + amp * 0.22})`);
            glow.addColorStop(0.55, `rgba(99, 102, 241, ${0.14 + amp * 0.12})`);
            glow.addColorStop(1, 'rgba(99, 102, 241, 0)');
          } else {
            glow.addColorStop(0, `rgba(2, 132, 199, ${0.24 + amp * 0.26})`);
            glow.addColorStop(0.55, `rgba(79, 70, 229, ${0.12 + amp * 0.14})`);
            glow.addColorStop(1, 'rgba(79, 70, 229, 0)');
          }
          ctx.fillStyle = glow;
          ctx.fillRect(0, 0, w, h);

          // Draw 3 smooth layered fluid wave ribbons
          const layers = [
            {
              freq: 1.8,
              speed: 1.0,
              heightScale: 0.34,
              color:
                curPhase === 'on_hold'
                  ? 'rgba(148, 163, 184, 0.22)'
                  : 'rgba(14, 165, 233, 0.26)',
            },
            {
              freq: 2.5,
              speed: -1.35,
              heightScale: 0.26,
              color:
                curPhase === 'on_hold'
                  ? 'rgba(148, 163, 184, 0.16)'
                  : 'rgba(79, 70, 229, 0.22)',
            },
            {
              freq: 3.2,
              speed: 1.75,
              heightScale: 0.18,
              color:
                curPhase === 'on_hold'
                  ? 'rgba(255, 255, 255, 0.18)'
                  : 'rgba(56, 189, 248, 0.34)',
            },
          ];

          for (const layer of layers) {
            ctx.beginPath();
            ctx.moveTo(0, h);
            const steps = 48;
            for (let s = 0; s <= steps; s += 1) {
              const ratio = s / steps;
              const x = ratio * w;
              // Taper amplitude at left/right edges so wave cradles the center organically
              const edgeEnvelope = Math.sin(ratio * Math.PI);
              const waveY =
                Math.sin(ratio * Math.PI * layer.freq + t * layer.speed) *
                h *
                layer.heightScale *
                (0.32 + amp * 1.25) *
                edgeEnvelope;
              const baseY = h * 0.72 - amp * h * 0.12 * edgeEnvelope;
              ctx.lineTo(x, baseY - waveY);
            }
            ctx.lineTo(w, h);
            ctx.closePath();
            ctx.fillStyle = layer.color;
            ctx.fill();
          }
        }
      }

      rafRef.current = window.requestAnimationFrame(drawWave);
    };

    rafRef.current = window.requestAnimationFrame(drawWave);

    return () => {
      activeRef.current = false;
      onHoldRef.current = false;
      stopLiveSession();
      clearRestartTimer();
      resetUtteranceBuffer();
      stopRecognition();
      stopFallbackRecorder(true);
      stopTts();
      stopMicAnalyser();
    };
  }, [
    clearRestartTimer,
    handleInterruptOrTapMic,
    mode,
    open,
    reconnectNonce,
    resetUtteranceBuffer,
    setPhaseSynced,
    startListening,
    stopFallbackRecorder,
    stopLiveSession,
    stopMicAnalyser,
    stopRecognition,
    stopTts,
    useServerTranscribeFallback,
  ]);

  // Reconnect Gemini 4 Live seamlessly whenever the selected voice changes mid-session
  useEffect(() => {
    if (!open || !activeRef.current) return;
    if (voiceName === connectedVoiceRef.current) return;

    const prevContext = [
      userCaptionRef.current ? `Last user request: ${userCaptionRef.current}` : '',
      aiCaptionRef.current ? `Last assistant reply: ${aiCaptionRef.current}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    if (prevContext) {
      recentContextRef.current = prevContext.slice(0, 900);
    }

    connectedVoiceRef.current = voiceName;
    pendingVoiceAnnouncementRef.current = voiceName;
    const opt = getAiVoiceOption(voiceName);
    setNotice(`Switching voice to ${opt.label} (${opt.gender})…`);

    if (liveActiveRef.current) {
      stopLiveSession();
      setReconnectNonce((n) => n + 1);
    } else {
      const confirmLine = formatVoiceSwitchConfirmation(
        voiceName,
        languageRef.current === 'si-LK' || SINHALA_SCRIPT_RE.test(userCaptionRef.current)
          ? 'si-LK'
          : 'en-US'
      );
      setAiCaption(confirmLine);
      void speakReplyAloud(confirmLine);
    }
  }, [open, speakReplyAloud, stopLiveSession, voiceName]);

  // Switch language smoothly (reconnects Gemini 4 Live with updated language prompt, or switches fallback recognition / Sinhala verbatim capture)
  const handleSelectLanguage = (nextLang: LiveVoiceLanguage) => {
    onChangeLanguage(nextLang);
    languageRef.current = nextLang;
    if (nextLang === 'si-LK' || nextLang === 'en-US') {
      lastDetectedLangRef.current = nextLang;
    }
    if (!activeRef.current) return;
    if (liveActiveRef.current) {
      stopLiveSession();
      setReconnectNonce((n) => n + 1);
    } else if (!onHoldRef.current) {
      resetUtteranceBuffer();
      stopFallbackRecorder(true);
      speechFallbackRef.current =
        !getSpeechRecognitionCtor() || (useServerTranscribeFallback && nextLang === 'si-LK');
      startListening();
    }
  };

  const handleSelectVoice = (nextVoice: AiVoiceName) => {
    voiceNameRef.current = nextVoice;
    onChangeVoice?.(nextVoice);
    setVoiceMenuOpen(false);
  };

  const handleIslandMouseEnter = () => {
    if (islandHoverTimerRef.current) {
      window.clearTimeout(islandHoverTimerRef.current);
      islandHoverTimerRef.current = null;
    }
    setIslandExpanded(true);
  };

  const handleIslandMouseLeave = () => {
    if (islandPinned) return;
    if (islandHoverTimerRef.current) {
      window.clearTimeout(islandHoverTimerRef.current);
    }
    islandHoverTimerRef.current = window.setTimeout(() => {
      setIslandExpanded(false);
      setVoiceMenuOpen(false);
    }, 260);
  };

  useEffect(() => {
    return () => {
      if (islandHoverTimerRef.current) {
        window.clearTimeout(islandHoverTimerRef.current);
      }
    };
  }, []);

  const currentVoiceOption = getAiVoiceOption(voiceName);
  const phaseText =
    phase === 'connecting'
      ? 'Connecting…'
      : phase === 'listening'
        ? 'Listening…'
        : phase === 'thinking'
          ? 'Thinking…'
          : phase === 'speaking'
            ? 'Speaking…'
            : phase === 'on_hold'
              ? 'On Hold'
              : fallbackRecording
                ? 'Listening…'
                : 'Tap Mic';

  const islandStatusLine =
    (agentBusy && agentProgressLabel) ||
    notice ||
    (phase === 'speaking' && aiCaption) ||
    (phase === 'listening' && userCaption) ||
    phaseText;

  // True Apple iOS 27 Top-Bezel Liquid Drop Pour & Refracting Siri Orb (ZERO outer pill, ZERO text clutter!)
  if (presentation === 'dynamic-island') {
    const canSwitchVoice = mode === 'workspace' && Boolean(onChangeVoice);
    return (
      <AnimatePresence>
        {open && (
          <motion.div
            key="live-dynamic-island-root"
            data-ai-overlay-root="true"
            data-testid="live-dynamic-island-orb"
            initial="initial"
            animate="animate"
            exit="exit"
            variants={{
              initial: { opacity: 1 },
              animate: { opacity: 1 },
              exit: { opacity: 1, transition: { duration: 0.3 } },
            }}
            onMouseEnter={handleIslandMouseEnter}
            onMouseLeave={handleIslandMouseLeave}
            className="fixed top-0 left-1/2 -translate-x-1/2 z-[90] flex flex-col items-center pointer-events-auto"
          >
            {/* Top-Bezel Obsidian Meniscus Bridge — stretches during liquid pour/retract */}
            <motion.div
              aria-hidden="true"
              data-testid="ios27-siri-meniscus-bridge"
              variants={IOS27_SIRI_MENISCUS_VARIANTS}
              style={{ transformOrigin: 'top center' }}
              className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[92px] h-[22px] z-0"
            >
              <svg
                viewBox="0 0 92 22"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="w-full h-full block"
              >
                <defs>
                  <linearGradient id="ios27-meniscus-fill" x1="46" y1="0" x2="46" y2="22" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#000000" stopOpacity="0.98" />
                    <stop offset="68%" stopColor="#02040a" stopOpacity="0.88" />
                    <stop offset="100%" stopColor="#02040a" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path
                  d="M0 0 H92 C76 2 68 8 64 22 H28 C24 8 16 2 0 0 Z"
                  fill="url(#ios27-meniscus-fill)"
                />
              </svg>
            </motion.div>

            {/* Exact Top-Bezel Liquid Glass Drop Pour & Elastic Retract Container */}
            <motion.div
              data-testid="ios27-siri-drop-shell"
              variants={IOS27_SIRI_DROP_VARIANTS}
              style={{ transformOrigin: 'top center' }}
              className="relative z-10 overflow-hidden"
            >
              {/* Pure Three-Zone Optical iOS 27 Siri Orb (114x86px — ZERO outer white pill, ZERO text clutter) */}
              <motion.button
                type="button"
                data-testid="ios27-siri-orb-trigger"
                aria-label={`Wings AI Live Voice (${phaseText}) — Tap or hover for controls`}
                aria-expanded={islandExpanded || islandPinned}
                whileHover={{ scale: 1.045 }}
                whileTap={{ scaleX: 1.09, scaleY: 0.92 }}
                transition={{ type: 'spring', stiffness: 420, damping: 22, mass: 0.72 }}
                onClick={() => {
                  setIslandPinned((prev) => {
                    const next = !prev;
                    setIslandExpanded(next);
                    return next;
                  });
                }}
                className="relative block p-0 bg-transparent border-0 outline-none cursor-pointer select-none focus-visible:ring-2 focus-visible:ring-sky-400/70"
                style={{ borderRadius: 'inherit' }}
              >
                <LiquidGlassVoiceOrb
                  size="ios27-island"
                  variant="ios27-belly"
                  phase={phase}
                  audioLevelRef={audioLevelRef}
                />
              </motion.button>
            </motion.div>

            {/* Compact Translucent iOS 27 Liquid Glass Control Pill — Unfurls ONLY on Hover or Tap */}
            <AnimatePresence>
              {(islandExpanded || islandPinned) && (
                <motion.div
                  key="live-island-expanded-pill"
                  data-testid="live-dynamic-island-controls"
                  variants={LIQUID_DROPDOWN_VARIANTS}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                  className="ios27-panel-refract mt-3.5 w-[min(92vw,408px)] rounded-[24px] p-3 border border-slate-900/14 dark:border-white/24 shadow-[0_20px_50px_-12px_rgba(15,23,42,0.22),inset_0_1.5px_1px_rgba(255,255,255,0.94),inset_0_-1.5px_1.5px_rgba(255,255,255,0.38)] dark:shadow-[0_22px_56px_-10px_rgba(0,0,0,0.74),inset_0_1.5px_1px_rgba(255,255,255,0.4),inset_0_-1.5px_1.5px_rgba(255,255,255,0.16)] space-y-2.5 origin-top"
                  style={{ backgroundColor: 'var(--glass-fill)' }}
                >
                  {/* Live Status / Caption / Multi-Step Progress Line */}
                  <div className="rounded-2xl px-3 py-2 bg-white/55 dark:bg-slate-950/45 border border-slate-900/10 dark:border-white/12 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <Radio className="w-3 h-3 text-sky-600 dark:text-sky-400 shrink-0" />
                        <span className="truncate">
                          {liveEngine === 'gemini-4-live' ? 'Gemini 4 Live' : 'Live Voice'} ·{' '}
                          {phaseText}
                        </span>
                      </span>
                      <div className="inline-flex items-center gap-0.5 rounded-full bg-slate-900/[0.06] dark:bg-white/[0.08] p-0.5 shrink-0">
                        {(
                          [
                            { id: 'auto', label: 'Auto' },
                            { id: 'si-LK', label: 'සිංහල' },
                            { id: 'en-US', label: 'EN' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleSelectLanguage(opt.id)}
                            className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold cursor-pointer transition-colors ${
                              language === opt.id
                                ? 'bg-sky-600 text-white'
                                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {agentBusy && agentProgressLabel && (
                      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-sky-800 dark:text-sky-200">
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                          <span className="truncate">{agentProgressLabel}</span>
                        </span>
                        {onStopAgent && (
                          <button
                            type="button"
                            data-testid="live-island-stop-agent-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              onStopAgent();
                            }}
                            className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                          >
                            <Square className="w-2.5 h-2.5 fill-current" />
                            <span>Stop</span>
                          </button>
                        )}
                      </div>
                    )}

                    {captionsEnabled && (userCaption || aiCaption || notice) && (
                      <div className="space-y-1 pt-0.5">
                        {userCaption && (
                          <p className="text-[11px] text-sky-800 dark:text-sky-200 line-clamp-2">
                            <span className="font-semibold">You:</span> {userCaption}
                          </p>
                        )}
                        {aiCaption && (
                          <p className="text-[11px] text-slate-700 dark:text-slate-200 line-clamp-2">
                            {aiCaption}
                          </p>
                        )}
                        {notice && (
                          <p className="text-[10.5px] font-medium text-amber-700 dark:text-amber-300 truncate">
                            {notice}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Quick Voice Switcher — STRICTLY Workspace Only (never rendered on Public QR Portal) */}
                  {canSwitchVoice && (
                    <div className="space-y-1.5" data-testid="live-island-voice-switcher">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">
                          <AudioLines className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                          <span>
                            Voice: {currentVoiceOption.label} ({currentVoiceOption.gender})
                          </span>
                        </span>
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            data-testid="live-voice-female-btn"
                            onClick={() => handleSelectVoice(DEFAULT_FEMALE_VOICE)}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer transition-colors ${
                              currentVoiceOption.gender === 'female'
                                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                                : 'bg-white/75 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border border-slate-900/12 dark:border-white/16'
                            }`}
                          >
                            Female
                          </button>
                          <button
                            type="button"
                            data-testid="live-voice-male-btn"
                            onClick={() => handleSelectVoice(DEFAULT_MALE_VOICE)}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer transition-colors ${
                              currentVoiceOption.gender === 'male'
                                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                                : 'bg-white/75 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border border-slate-900/12 dark:border-white/16'
                            }`}
                          >
                            Male
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 flex-wrap">
                        {AI_VOICE_OPTIONS.map((v) => {
                          const selected = v.name === voiceName;
                          return (
                            <button
                              key={v.name}
                              type="button"
                              onClick={() => handleSelectVoice(v.name)}
                              title={`${v.label} (${v.gender} · ${v.description})`}
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer transition-colors ${
                                selected
                                  ? 'bg-sky-600 text-white shadow-2xs'
                                  : 'bg-white/70 dark:bg-slate-800/75 text-slate-700 dark:text-slate-200 border border-slate-900/12 dark:border-white/14 hover:bg-white dark:hover:bg-slate-800'
                              }`}
                            >
                              {v.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Compact Control Bar: Mute · Mic · Stop Action · Chat Drawer · Full Stage · End Live */}
                  <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-900/10 dark:border-white/12">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid="live-voice-hold-btn"
                        onClick={handleToggleHold}
                        className={`h-8 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                          phase === 'on_hold'
                            ? 'bg-amber-500 text-white'
                            : 'bg-white/85 dark:bg-slate-800/85 text-slate-700 dark:text-slate-200 border border-slate-900/12 dark:border-white/16 hover:bg-white dark:hover:bg-slate-800'
                        }`}
                      >
                        {phase === 'on_hold' ? (
                          <Play className="w-3.5 h-3.5" />
                        ) : (
                          <Pause className="w-3.5 h-3.5" />
                        )}
                        <span>{phase === 'on_hold' ? 'Resume' : 'Mute'}</span>
                      </button>

                      <button
                        type="button"
                        data-testid="live-voice-mic-btn"
                        onClick={handleInterruptOrTapMic}
                        title={phase === 'speaking' ? 'Interrupt & Speak' : 'Tap to Speak'}
                        className={`h-8 w-8 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                          phase === 'listening' || fallbackRecording
                            ? 'bg-sky-600 text-white'
                            : 'bg-white/85 dark:bg-slate-800/85 text-sky-700 dark:text-sky-300 border border-sky-500/30'
                        }`}
                      >
                        <Mic className="w-3.5 h-3.5" />
                      </button>

                      {liveEngine === 'fallback' &&
                        phase === 'listening' &&
                        (hasBufferedSpeech || fallbackRecording) && (
                          <button
                            type="button"
                            data-testid="live-voice-done-send-btn"
                            onClick={handleDoneSendNow}
                            className="h-8 px-2.5 rounded-full text-[11px] font-semibold bg-slate-900 dark:bg-white text-white dark:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                            <span>Send</span>
                          </button>
                        )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {onToggleDrawer && (
                        <button
                          type="button"
                          data-testid="live-island-expand-drawer-btn"
                          onClick={onToggleDrawer}
                          className="h-8 px-2.5 rounded-full text-[11px] font-semibold bg-white/85 dark:bg-slate-800/85 text-slate-800 dark:text-slate-100 border border-slate-900/12 dark:border-white/16 hover:bg-white dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          {drawerExpanded ? (
                            <PanelRightClose className="w-3.5 h-3.5" />
                          ) : (
                            <PanelRightOpen className="w-3.5 h-3.5" />
                          )}
                          <span>{drawerExpanded ? 'Hide Chat' : 'Chat'}</span>
                        </button>
                      )}

                      {onTogglePresentation && (
                        <button
                          type="button"
                          data-testid="live-island-full-stage-btn"
                          onClick={onTogglePresentation}
                          title="Open Full Voice Stage"
                          aria-label="Open Full Voice Stage"
                          className="h-8 w-8 rounded-full flex items-center justify-center bg-white/85 dark:bg-slate-800/85 text-slate-700 dark:text-slate-200 border border-slate-900/12 dark:border-white/16 hover:bg-white dark:hover:bg-slate-800 cursor-pointer transition-colors"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      <button
                        type="button"
                        data-testid="live-voice-end-btn"
                        onClick={handleEndClick}
                        className="h-8 px-2.5 rounded-full text-[11px] font-semibold bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>End</span>
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    );
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          data-ai-overlay-root="true"
          data-testid={`live-voice-stage-${mode}`}
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.98 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className={
            mode === 'workspace' && onTogglePresentation
              ? 'fixed top-[72px] right-4 left-4 sm:left-auto z-[85] sm:w-[448px] h-[min(640px,calc(100vh-100px))] rounded-[28px] border border-white/80 dark:border-white/20 shadow-2xl flex flex-col justify-between overflow-hidden bg-gradient-to-b from-white/[0.96] via-[#f4f9ff]/[0.95] to-[#eef4ff]/[0.95] dark:from-slate-950/[0.97] dark:via-slate-900/[0.96] dark:to-slate-950/[0.97] backdrop-blur-2xl'
              : 'absolute inset-0 z-40 flex flex-col justify-between overflow-hidden rounded-[inherit] bg-gradient-to-b from-white/[0.98] via-[#f4f9ff]/[0.97] to-[#eef4ff]/[0.97] dark:from-slate-950/[0.98] dark:via-slate-900/[0.97] dark:to-slate-950/[0.98] backdrop-blur-2xl'
          }
        >
          {/* Minimal Gemini-Live Top Bar */}
          <div className="px-4 pt-3.5 pb-2 flex items-center justify-between gap-2 relative z-20 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border backdrop-blur-md ${
                  phase === 'on_hold'
                    ? 'bg-slate-200/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-400/25'
                    : phase === 'speaking'
                      ? 'bg-sky-600/12 dark:bg-sky-400/15 text-sky-800 dark:text-sky-200 border-sky-500/25'
                      : 'bg-white/85 dark:bg-slate-900/80 text-slate-900 dark:text-white border-slate-900/10 dark:border-white/15'
                }`}
              >
                {phase === 'thinking' || phase === 'connecting' ? (
                  <Loader2 className="w-3 h-3 animate-spin text-sky-600 dark:text-sky-400" />
                ) : phase === 'speaking' ? (
                  <Volume2 className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                ) : (
                  <Radio
                    className={`w-3 h-3 ${
                      phase === 'on_hold'
                        ? 'text-slate-400'
                        : 'text-sky-600 dark:text-sky-400'
                    }`}
                  />
                )}
                <span className="truncate">
                  {liveEngine === 'gemini-4-live' ? 'Gemini 4 Live' : 'Live'} · {phaseText}
                </span>
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Compact Voice Switcher Dropdown — STRICTLY Workspace Mode Only */}
              {mode === 'workspace' && onChangeVoice && (
                <div className="relative">
                  <button
                    type="button"
                    data-testid="live-panel-voice-trigger"
                    onClick={() => setVoiceMenuOpen((v) => !v)}
                    className="h-7 px-2 rounded-full text-[10.5px] font-semibold inline-flex items-center gap-1 bg-white/85 dark:bg-slate-800/85 text-slate-800 dark:text-slate-100 border border-slate-900/10 dark:border-white/15 cursor-pointer"
                  >
                    <AudioLines className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                    <span>{currentVoiceOption.label}</span>
                    <ChevronDown className="w-2.5 h-2.5 opacity-60" />
                  </button>
                  <AnimatePresence>
                    {voiceMenuOpen && (
                      <motion.div
                        variants={LIQUID_DROPDOWN_VARIANTS}
                        initial="hidden"
                        animate="visible"
                        exit="exit"
                        className="absolute right-0 top-full mt-1.5 w-48 rounded-2xl p-1.5 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-900/12 dark:border-white/15 shadow-xl z-40 space-y-0.5 origin-top-right"
                      >
                        {(['female', 'male'] as const).map((g) => (
                          <div key={g} className="space-y-0.5">
                            <p className="px-2 pt-1 text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                              {g === 'female' ? 'Female Voices' : 'Male Voices'}
                            </p>
                            {AI_VOICE_OPTIONS.filter((v) => v.gender === g).map((v) => (
                              <button
                                key={v.name}
                                type="button"
                                onClick={() => handleSelectVoice(v.name)}
                                className={`w-full text-left px-2 py-1.5 rounded-xl text-[11px] flex items-center justify-between gap-2 cursor-pointer ${
                                  v.name === voiceName
                                    ? 'bg-sky-600/12 text-sky-900 dark:text-sky-100 font-semibold'
                                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                              >
                                <span>
                                  {v.label}{' '}
                                  <span className="text-[10px] opacity-65">· {v.description}</span>
                                </span>
                                {v.name === voiceName && <Check className="w-3 h-3 text-sky-600" />}
                              </button>
                            ))}
                          </div>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}

              {/* Compact Language Pill (Auto · සිංහල · EN) */}
              <div
                role="group"
                aria-label="Live Voice Language"
                className="inline-flex items-center p-0.5 rounded-full bg-white/85 dark:bg-slate-800/85 border border-slate-900/10 dark:border-white/15"
              >
                {(
                  [
                    { id: 'auto', label: 'Auto' },
                    { id: 'si-LK', label: 'සිංහල' },
                    { id: 'en-US', label: 'EN' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectLanguage(opt.id)}
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold transition-colors cursor-pointer ${
                      language === opt.id
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* CC (Live Captions) Toggle */}
              <button
                type="button"
                onClick={() => setCaptionsEnabled((v) => !v)}
                aria-label={captionsEnabled ? 'Hide live captions' : 'Show live captions'}
                aria-pressed={captionsEnabled}
                title={captionsEnabled ? 'Captions On' : 'Captions Off'}
                className={`h-7 px-2 rounded-full text-[10.5px] font-bold inline-flex items-center gap-1 border transition-colors cursor-pointer ${
                  captionsEnabled
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent'
                    : 'bg-white/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-900/10 dark:border-white/15'
                }`}
              >
                <Subtitles className="w-3 h-3" />
                <span>CC</span>
              </button>

              {/* Minimize to Top-Center Dynamic Island Orb (Workspace mode) */}
              {onTogglePresentation && (
                <button
                  type="button"
                  data-testid="live-panel-minimize-island-btn"
                  onClick={onTogglePresentation}
                  title="Collapse to Top-Center Dynamic Island Orb"
                  aria-label="Collapse to Dynamic Island Orb"
                  className="h-7 w-7 rounded-full flex items-center justify-center bg-white/85 dark:bg-slate-800/85 text-slate-700 dark:text-slate-200 border border-slate-900/10 dark:border-white/15 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Center Open Breathing Space: Apple Liquid Glass Siri Internal-Wave Orb + Live Captions */}
          <div className="flex-1 flex flex-col items-center justify-center px-5 py-3 text-center relative z-20 overflow-y-auto min-h-0">
            <div className="mb-3.5 flex flex-col items-center">
              <LiquidGlassVoiceOrb
                size="lg"
                phase={phase}
                audioLevelRef={audioLevelRef}
                className="mb-3"
              />
              <p className="font-display font-bold text-base text-slate-900 dark:text-white tracking-tight">
                {title}
              </p>
              {subtitle && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
              )}
            </div>

            {captionsEnabled ? (
              <div className="w-full max-w-sm space-y-2.5">
                {userCaption && (
                  <div className="flex justify-end">
                    <div className="max-w-[88%] rounded-2xl rounded-br-sm bg-sky-600/95 text-white px-3.5 py-2 text-xs leading-relaxed shadow-sm text-left">
                      {userCaption}
                    </div>
                  </div>
                )}
                {aiCaption && (
                  <div className="flex justify-start">
                    <div className="max-w-[92%] rounded-2xl rounded-bl-sm bg-white/90 dark:bg-slate-900/85 text-slate-800 dark:text-slate-100 border border-slate-900/10 dark:border-white/15 px-3.5 py-2.5 text-xs leading-relaxed shadow-sm text-left">
                      {aiCaption}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs">
                Captions hidden — tap <strong>CC</strong> above to show live transcripts.
              </p>
            )}

            {/* Instant Done / Send Pill whenever patient fallback speech buffer or Sinhala recorder is active */}
            {liveEngine === 'fallback' &&
              phase === 'listening' &&
              (hasBufferedSpeech || fallbackRecording) && (
                <button
                  type="button"
                  data-testid="live-voice-done-send-btn"
                  onClick={handleDoneSendNow}
                  className="mt-3 px-4 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Done / Send</span>
                </button>
              )}

            {notice && (
              <p className="mt-3 px-3 py-1.5 rounded-full bg-amber-500/12 border border-amber-500/25 text-[11px] text-amber-800 dark:text-amber-200 max-w-sm">
                {notice}
              </p>
            )}

            {/* Workspace-only floating card (e.g., Formal Note Draft or Step-by-Step Quote action) */}
            {floatingCard && <div className="mt-3 w-full max-w-sm text-left">{floatingCard}</div>}
          </div>

          {/* Bottom Real-Time Fluid Audio Waveform + Gemini-Live Minimal Circular Controls */}
          <div className="relative pt-4 pb-5 px-6 shrink-0">
            {/* Ambient Real-Time Web Audio Waveform Canvas */}
            <canvas
              ref={canvasRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 w-full h-28 z-10"
            />

            <div className="relative z-20 flex items-center justify-center gap-5">
              {/* 1. Hold / Pause */}
              <button
                type="button"
                data-testid="live-voice-hold-btn"
                onClick={handleToggleHold}
                aria-label={phase === 'on_hold' ? 'Resume live voice' : 'Pause live voice'}
                title={phase === 'on_hold' ? 'Resume' : 'Hold / Pause'}
                className={`w-12 h-12 rounded-full flex items-center justify-center backdrop-blur-xl border shadow-sm transition-transform hover:scale-105 active:scale-95 cursor-pointer ${
                  phase === 'on_hold'
                    ? 'bg-amber-500/90 text-white border-amber-400/50'
                    : 'bg-white/88 dark:bg-slate-900/85 text-slate-700 dark:text-slate-200 border-slate-900/12 dark:border-white/20'
                }`}
              >
                {phase === 'on_hold' ? (
                  <Play className="w-5 h-5 ml-0.5" />
                ) : (
                  <Pause className="w-5 h-5" />
                )}
              </button>

              {/* 2. Interrupt / Tap-to-Speak Mic */}
              <button
                type="button"
                data-testid="live-voice-mic-btn"
                onClick={handleInterruptOrTapMic}
                aria-label={phase === 'speaking' ? 'Interrupt and speak' : 'Tap to speak'}
                title={phase === 'speaking' ? 'Interrupt & Speak' : 'Tap to Speak'}
                className={`w-14 h-14 rounded-full flex items-center justify-center backdrop-blur-xl border shadow-md transition-transform hover:scale-105 active:scale-95 cursor-pointer ${
                  phase === 'listening' || fallbackRecording
                    ? 'bg-gradient-to-br from-sky-500 to-indigo-600 text-white border-white/60'
                    : 'bg-white/92 dark:bg-slate-900/90 text-sky-700 dark:text-sky-300 border-sky-500/35'
                }`}
              >
                <Mic className="w-6 h-6" />
              </button>

              {/* 3. End Live Session (soft crimson glass) */}
              <button
                type="button"
                data-testid="live-voice-end-btn"
                onClick={handleEndClick}
                aria-label="End live voice session"
                title="End Live"
                className="w-12 h-12 rounded-full flex items-center justify-center backdrop-blur-xl bg-rose-600/90 hover:bg-rose-600 text-white border border-rose-400/45 shadow-sm transition-transform hover:scale-105 active:scale-95 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
