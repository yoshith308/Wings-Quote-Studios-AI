import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Sparkles,
  X,
  Send,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Brain,
  Radio,
  Users,
  Package,
  Check,
  Search,
  Loader2,
  MousePointer2,
  FileText,
  Cpu,
  Square,
  Hand,
  ChevronDown,
  Languages,
  HelpCircle,
  ArrowRight,
} from 'lucide-react';
import { GlassCard, GlassBadge } from './liquid-glass';
import type {
  CatalogItem,
  CursorAction,
  Customer,
  NavTab,
  NoteDraftPayload,
  TemplatePreset,
} from '../types';
import { formatMoney } from '../utils/calculations';
import { authFetch, readJsonResponse } from '../utils/safeFetchJson';
import {
  AI_KEYS_CHANGED_EVENT,
  buildAvailableModelOptions,
  loadCustomAiKeys,
  loadSelectedAiModelId,
  resolveActiveCustomAiHeaders,
  saveSelectedAiModelId,
  type CustomAiProviderKey,
} from '../utils/aiProviderRegistry';

interface AiAssistantOverlayProps {
  open: boolean;
  onClose: () => void;
  activeTab: NavTab;
  customers: Customer[];
  catalogItems: CatalogItem[];
  presets: TemplatePreset[];
  onExecuteCursorAction: (action: CursorAction) => Promise<void> | void;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  noteDraft?: NoteDraftPayload | null;
  modelLabel?: string;
}

interface VirtualCursorState {
  visible: boolean;
  x: number;
  y: number;
  label: string;
  clicking: boolean;
}

type VoiceLanguageMode = 'auto' | 'si-LK' | 'en-US';
type LiveVoicePhase = 'idle' | 'listening' | 'recording_fallback' | 'thinking' | 'speaking' | 'muted';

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

function getTargetSelector(action: CursorAction): string | null {
  switch (action.type) {
    case 'navigate':
      return action.targetId ? `[data-cursor-target="nav-${action.targetId}"]` : null;
    case 'select_crm':
      return '[data-cursor-target="builder-crm-select"]';
    case 'add_item':
      return '[data-cursor-target="builder-add-item"]';
    case 'set_preset':
      return '[data-cursor-target="builder-preset-select"]';
    case 'toggle_theme':
      return '[data-cursor-target="theme-toggle"]';
    case 'save_quote':
      return '[data-cursor-target="builder-save"]';
    case 'open_export':
      return '[data-cursor-target="builder-export"]';
    case 'open_qr':
      return '[data-cursor-target="builder-qr"]';
    case 'create_formatted_note':
    case 'apply_note_draft':
    case 'new_quotation':
    case 'new_invoice':
      return '[data-cursor-target="nav-builder"]';
    default:
      return null;
  }
}

function renderFormattedDraftBody(body: string): React.ReactNode {
  const blocks = body
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  return blocks.map((block, bIdx) => {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const isBulletList = lines.every((l) => /^[-•*]\s+/.test(l));
    if (isBulletList) {
      return (
        <ul key={bIdx} className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-700 dark:text-slate-200">
          {lines.map((line, lIdx) => (
            <li key={lIdx}>{renderInlineBold(line.replace(/^[-•*]\s+/, ''))}</li>
          ))}
        </ul>
      );
    }
    return (
      <div key={bIdx} className="space-y-0.5">
        {lines.map((line, lIdx) => {
          const headingMatch = line.match(/^\*\*(.+?)\*\*:?$/);
          if (headingMatch) {
            return (
              <p
                key={lIdx}
                className="text-[11px] font-bold text-slate-900 dark:text-white tracking-tight pt-0.5"
              >
                {headingMatch[1]}
              </p>
            );
          }
          return (
            <p key={lIdx} className="text-[11px] leading-relaxed text-slate-700 dark:text-slate-200">
              {renderInlineBold(line)}
            </p>
          );
        })}
      </div>
    );
  });
}

function renderInlineBold(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900 dark:text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const AiAssistantOverlay: React.FC<AiAssistantOverlayProps> = ({
  open,
  onClose,
  activeTab,
  customers,
  catalogItems,
  presets,
  onExecuteCursorAction,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'init',
      role: 'assistant',
      text: 'Wings AI Operations Agent is ready. Speak hands-free in Sinhala or English via Live Voice, draft formal Official Notes, or let the virtual cursor build quotations and auto-fill CRM clients.',
    },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [highThinking, setHighThinking] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);

  // Dismissible quick onboarding tip card (persisted locally, reopenable via header Help icon)
  const ONBOARDING_TIP_STORAGE_KEY = 'wings_ai_onboarding_tip_dismissed_v1';
  const [showOnboardingTip, setShowOnboardingTip] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      return window.localStorage.getItem(ONBOARDING_TIP_STORAGE_KEY) !== '1';
    } catch {
      return true;
    }
  });

  const dismissOnboardingTip = useCallback(() => {
    setShowOnboardingTip(false);
    try {
      window.localStorage.setItem(ONBOARDING_TIP_STORAGE_KEY, '1');
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleOnboardingTip = useCallback(() => {
    setShowOnboardingTip((prev) => {
      const next = !prev;
      try {
        if (next) {
          window.localStorage.removeItem(ONBOARDING_TIP_STORAGE_KEY);
        } else {
          window.localStorage.setItem(ONBOARDING_TIP_STORAGE_KEY, '1');
        }
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  // BYOK Custom Model Switcher state (synced with SettingsView via localStorage + custom event)
  const [customAiKeys, setCustomAiKeys] = useState<CustomAiProviderKey[]>(() => loadCustomAiKeys());
  const [selectedModelId, setSelectedModelId] = useState<string>(() => loadSelectedAiModelId());
  const [modelMenuOpen, setModelMenuOpen] = useState(false);

  useEffect(() => {
    const refreshKeys = () => {
      const nextKeys = loadCustomAiKeys();
      setCustomAiKeys(nextKeys);
      const savedModel = loadSelectedAiModelId();
      const opts = buildAvailableModelOptions(nextKeys);
      if (opts.some((o) => o.id === savedModel)) {
        setSelectedModelId(savedModel);
      } else {
        setSelectedModelId('wings-default');
        saveSelectedAiModelId('wings-default');
      }
    };
    window.addEventListener(AI_KEYS_CHANGED_EVENT, refreshKeys);
    window.addEventListener('storage', refreshKeys);
    return () => {
      window.removeEventListener(AI_KEYS_CHANGED_EVENT, refreshKeys);
      window.removeEventListener('storage', refreshKeys);
    };
  }, []);

  const availableModels = useMemo(
    () => buildAvailableModelOptions(customAiKeys),
    [customAiKeys]
  );

  const activeModelOption = useMemo(
    () => availableModels.find((m) => m.id === selectedModelId) || availableModels[0],
    [availableModels, selectedModelId]
  );

  // Always-open interactive CRM / Catalog selector box inside chat
  const [activePicker, setActivePicker] = useState<'none' | 'select_crm' | 'select_items'>('none');
  const [pickerSearch, setPickerSearch] = useState('');
  const [selectedItemQtys, setSelectedItemQtys] = useState<Record<string, number>>({});

  // Virtual Cursor animation state — anchored at TOP of page when enabled
  const [cursor, setCursor] = useState<VirtualCursorState>({
    visible: false,
    x: 420,
    y: 88,
    label: '',
    clicking: false,
  });

  useEffect(() => {
    if (open) {
      const topX = typeof window !== 'undefined' ? Math.round(window.innerWidth * 0.5) : 480;
      setCursor({
        visible: true,
        x: topX,
        y: 86,
        label: 'AI Cursor Active · Ready',
        clicking: false,
      });
    } else {
      setCursor((prev) => ({ ...prev, visible: false, clicking: false }));
    }
  }, [open]);

  // Standard single-turn Voice Dictation (MediaRecorder -> /api/ai/transcribe)
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Hands-Free Gemini-Live-Style Continuous Voice Mode (works reliably on AI Studio AND Vercel)
  const [liveActive, setLiveActive] = useState(false);
  const [livePhase, setLivePhase] = useState<LiveVoicePhase>('idle');
  const [liveMuted, setLiveMuted] = useState(false);
  const [voiceLanguage, setVoiceLanguage] = useState<VoiceLanguageMode>('auto');
  const [liveUserCaption, setLiveUserCaption] = useState('');
  const [liveAiCaption, setLiveAiCaption] = useState('');
  const [liveNotice, setLiveNotice] = useState('');
  const [latestLiveNoteDraft, setLatestLiveNoteDraft] = useState<NoteDraftPayload | null>(null);
  const [fallbackMicActive, setFallbackMicActive] = useState(false);

  // Refs to keep async continuous voice loop free of stale closures
  const liveActiveRef = useRef(false);
  const liveMutedRef = useRef(false);
  const livePhaseRef = useRef<LiveVoicePhase>('idle');
  const voiceLanguageRef = useRef<VoiceLanguageMode>('auto');
  const messagesRef = useRef<ChatMessage[]>(messages);
  const selectedModelIdRef = useRef<string>(selectedModelId);
  const customAiKeysRef = useRef<CustomAiProviderKey[]>(customAiKeys);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const fallbackRecorderRef = useRef<MediaRecorder | null>(null);
  const fallbackStreamRef = useRef<MediaStream | null>(null);
  const fallbackChunksRef = useRef<Blob[]>([]);
  const restartTimerRef = useRef<number | null>(null);
  const speechFallbackOnlyRef = useRef(false);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => {
    selectedModelIdRef.current = selectedModelId;
  }, [selectedModelId]);
  useEffect(() => {
    customAiKeysRef.current = customAiKeys;
  }, [customAiKeys]);
  useEffect(() => {
    voiceLanguageRef.current = voiceLanguage;
  }, [voiceLanguage]);

  const setLivePhaseSynced = useCallback((next: LiveVoicePhase) => {
    livePhaseRef.current = next;
    setLivePhase(next);
  }, []);

  const feedEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, activePicker, liveActive]);

  const activeItems = useMemo(
    () => catalogItems.filter((item) => !item.deleted),
    [catalogItems]
  );

  const filteredCustomers = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.businessName.toLowerCase().includes(q) ||
        c.contactPerson.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q)
    );
  }, [customers, pickerSearch]);

  const filteredItems = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return activeItems;
    return activeItems.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
    );
  }, [activeItems, pickerSearch]);

  const stopAllTtsPlayback = useCallback(() => {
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
          const hasSinhala = /[\u0D80-\u0DFF]/.test(text);
          utterance.lang =
            voiceLanguageRef.current === 'si-LK' || hasSinhala ? 'si-LK' : 'en-US';
          utterance.rate = 1.02;
          utterance.onend = () => resolve();
          utterance.onerror = () => resolve();
          window.speechSynthesis.speak(utterance);
        } catch {
          resolve();
        }
      }),
    []
  );

  const speakTextAndWait = useCallback(
    async (text: string, forceSpeak = false): Promise<void> => {
      const clean = text.trim();
      if (!clean) return;
      if (!forceSpeak && !autoSpeak) return;
      stopAllTtsPlayback();
      try {
        const resp = await authFetch('/api/ai/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: clean.slice(0, 650),
            voiceName: 'Kore',
          }),
        });
        if (!resp.ok) {
          await speakWithBrowserSynthesis(clean);
          return;
        }
        const data = (await resp.json()) as { audioDataUrl?: string };
        if (!data.audioDataUrl) {
          await speakWithBrowserSynthesis(clean);
          return;
        }
        await new Promise<void>((resolve) => {
          const audio = new Audio(data.audioDataUrl);
          activeAudioRef.current = audio;
          const finish = () => {
            if (activeAudioRef.current === audio) {
              activeAudioRef.current = null;
            }
            resolve();
          };
          audio.onended = finish;
          audio.onerror = () => {
            finish();
            void speakWithBrowserSynthesis(clean);
          };
          audio.play().catch(() => {
            finish();
            void speakWithBrowserSynthesis(clean);
          });
        });
      } catch {
        await speakWithBrowserSynthesis(clean);
      }
    },
    [autoSpeak, speakWithBrowserSynthesis, stopAllTtsPlayback]
  );

  const runVirtualCursorSequence = useCallback(
    async (actions: CursorAction[]) => {
      if (!actions.length) return;
      const startX = typeof window !== 'undefined' ? window.innerWidth * 0.52 : 460;
      const startY = 88;
      setCursor({
        visible: true,
        x: startX,
        y: startY,
        label: 'Initializing cursor…',
        clicking: false,
      });

      for (const action of actions) {
        const selector = getTargetSelector(action);
        let targetX = typeof window !== 'undefined' ? window.innerWidth * 0.45 : 420;
        let targetY = typeof window !== 'undefined' ? window.innerHeight * 0.35 : 260;

        if (selector && typeof document !== 'undefined') {
          const el = document.querySelector(selector);
          if (el) {
            const rect = el.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
              targetX = rect.left + rect.width / 2;
              targetY = rect.top + rect.height / 2;
            }
          }
        }

        setCursor({
          visible: true,
          x: targetX,
          y: targetY,
          label: action.label || action.type,
          clicking: false,
        });

        await new Promise((r) => setTimeout(r, 380));

        setCursor((prev) => ({ ...prev, clicking: true }));
        await Promise.resolve(onExecuteCursorAction(action));
        await new Promise((r) => setTimeout(r, 240));
        setCursor((prev) => ({ ...prev, clicking: false }));
        await new Promise((r) => setTimeout(r, 150));
      }

      setTimeout(() => {
        setCursor((prev) => ({ ...prev, visible: false }));
      }, 650);
    },
    [onExecuteCursorAction]
  );

  const handlePasteNoteDraft = useCallback(
    async (draft: NoteDraftPayload) => {
      await runVirtualCursorSequence([
        {
          type: 'create_formatted_note',
          label: `Creating Official Note: ${draft.subject.slice(0, 32)}`,
          noteDraft: draft,
        },
      ]);
    },
    [runVirtualCursorSequence]
  );

  const sendMessage = useCallback(
    async (
      overrideText?: string,
      opts?: { fromLiveVoice?: boolean }
    ): Promise<{ replyText: string; noteDraft: NoteDraftPayload | null }> => {
      const text = (overrideText ?? input).trim();
      if (!text) return { replyText: '', noteDraft: null };
      if (busy && !opts?.fromLiveVoice) return { replyText: '', noteDraft: null };

      const userMsg: ChatMessage = { id: `u_${Date.now()}`, role: 'user', text };
      const nextMsgs = [...messagesRef.current, userMsg];
      messagesRef.current = nextMsgs;
      setMessages(nextMsgs);
      if (!opts?.fromLiveVoice) {
        setInput('');
      }
      setBusy(true);

      try {
        const customHeaders = resolveActiveCustomAiHeaders(
          selectedModelIdRef.current,
          customAiKeysRef.current
        );
        const resp = await authFetch('/api/ai/chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...customHeaders,
          },
          body: JSON.stringify({
            messages: nextMsgs.slice(-12).map((m) => ({ role: m.role, text: m.text })),
            activeTab,
            highThinking,
            voiceLanguage: voiceLanguageRef.current,
            liveVoiceMode: Boolean(opts?.fromLiveVoice),
            customers: customers.map((c) => ({
              id: c.id,
              businessName: c.businessName,
              contactPerson: c.contactPerson,
              email: c.email,
            })),
            items: activeItems.map((i) => ({
              id: i.id,
              name: i.name,
              sku: i.sku,
              unitPrice: i.unitPrice,
              unit: i.unit,
            })),
            presets: presets.map((p) => ({
              id: p.id,
              name: p.name,
              category: p.category,
            })),
          }),
        });

        const data = await readJsonResponse<{
          reply?: string;
          promptType?: 'none' | 'select_crm' | 'select_items';
          cursorActions?: CursorAction[];
          noteDraft?: NoteDraftPayload | null;
          provider?: string;
          model?: string;
          error?: string;
        }>(resp, 'AI assistant could not process your request');

        const replyText =
          data.reply ||
          data.error ||
          'I updated your request. You can also select a client or catalog items directly below.';

        const resolvedNoteDraft =
          data.noteDraft && typeof data.noteDraft === 'object' && data.noteDraft.body
            ? data.noteDraft
            : null;

        const modelBadge =
          data.provider && data.provider !== 'wings-default'
            ? `${data.provider.toUpperCase()} · ${data.model || ''}`
            : undefined;

        const assistantMsg: ChatMessage = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: replyText,
          noteDraft: resolvedNoteDraft,
          modelLabel: modelBadge,
        };
        messagesRef.current = [...messagesRef.current, assistantMsg];
        setMessages((prev) => [...prev, assistantMsg]);

        if (resolvedNoteDraft && opts?.fromLiveVoice) {
          setLatestLiveNoteDraft(resolvedNoteDraft);
        }

        if (data.promptType === 'select_crm' || data.promptType === 'select_items') {
          setPickerSearch('');
          setActivePicker(data.promptType);
        }

        if (Array.isArray(data.cursorActions) && data.cursorActions.length > 0) {
          const normalizedActions: CursorAction[] = data.cursorActions.map((act) => {
            if (
              (act.type === 'create_formatted_note' || act.type === 'apply_note_draft') &&
              !act.noteDraft &&
              resolvedNoteDraft
            ) {
              return { ...act, noteDraft: resolvedNoteDraft };
            }
            return act;
          });
          await runVirtualCursorSequence(normalizedActions);
        }

        if (!opts?.fromLiveVoice) {
          void speakTextAndWait(replyText, false);
        }

        return { replyText, noteDraft: resolvedNoteDraft };
      } catch (err) {
        const errDetail =
          err instanceof Error && err.message
            ? err.message
            : 'Could not reach the AI service right now.';
        const fallbackMsg = `${errDetail} You can still use the CRM & Catalog selectors below or switch AI providers in Settings.`;
        const assistantErr: ChatMessage = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: fallbackMsg,
        };
        messagesRef.current = [...messagesRef.current, assistantErr];
        setMessages((prev) => [...prev, assistantErr]);
        return { replyText: errDetail, noteDraft: null };
      } finally {
        setBusy(false);
      }
    },
    [
      activeItems,
      activeTab,
      busy,
      customers,
      highThinking,
      input,
      presets,
      runVirtualCursorSequence,
      speakTextAndWait,
    ]
  );

  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  const stopRecognitionInstance = useCallback(() => {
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
  }, []);

  const stopFallbackRecorder = useCallback(() => {
    if (fallbackRecorderRef.current && fallbackRecorderRef.current.state !== 'inactive') {
      try {
        fallbackRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    fallbackRecorderRef.current = null;
    fallbackStreamRef.current?.getTracks().forEach((t) => t.stop());
    fallbackStreamRef.current = null;
    setFallbackMicActive(false);
  }, []);

  const stopLiveVoice = useCallback(
    (preserveNotice = false) => {
      liveActiveRef.current = false;
      liveMutedRef.current = false;
      clearRestartTimer();
      stopRecognitionInstance();
      stopFallbackRecorder();
      stopAllTtsPlayback();
      setLiveActive(false);
      setLiveMuted(false);
      setLivePhaseSynced('idle');
      if (!preserveNotice) {
        setLiveNotice('');
      }
    },
    [
      clearRestartTimer,
      setLivePhaseSynced,
      stopAllTtsPlayback,
      stopFallbackRecorder,
      stopRecognitionInstance,
    ]
  );

  // Forward-declared ref to break mutual recursion cleanly between listening and turn execution
  const startListeningTurnRef = useRef<() => void>(() => {});

  const handleLiveUserTurn = useCallback(
    async (spokenText: string) => {
      const cleaned = spokenText.trim();
      if (!cleaned || !liveActiveRef.current) {
        if (liveActiveRef.current && !liveMutedRef.current) {
          startListeningTurnRef.current();
        }
        return;
      }

      stopRecognitionInstance();
      setLiveUserCaption(cleaned);
      setLivePhaseSynced('thinking');

      const { replyText } = await sendMessage(cleaned, { fromLiveVoice: true });
      if (!liveActiveRef.current) return;

      if (replyText) {
        setLiveAiCaption(replyText);
        setLivePhaseSynced('speaking');
        await speakTextAndWait(replyText, true);
      }

      if (!liveActiveRef.current) return;

      if (liveMutedRef.current) {
        setLivePhaseSynced('muted');
      } else if (!speechFallbackOnlyRef.current) {
        clearRestartTimer();
        restartTimerRef.current = window.setTimeout(() => {
          if (liveActiveRef.current && !liveMutedRef.current) {
            startListeningTurnRef.current();
          }
        }, 280);
      } else {
        setLivePhaseSynced('recording_fallback');
      }
    },
    [
      clearRestartTimer,
      sendMessage,
      setLivePhaseSynced,
      speakTextAndWait,
      stopRecognitionInstance,
    ]
  );

  const startListeningTurn = useCallback(() => {
    if (!liveActiveRef.current || liveMutedRef.current) {
      setLivePhaseSynced(liveMutedRef.current ? 'muted' : 'idle');
      return;
    }

    stopRecognitionInstance();
    const SpeechRecCtor = getSpeechRecognitionCtor();
    if (!SpeechRecCtor || speechFallbackOnlyRef.current) {
      speechFallbackOnlyRef.current = true;
      setLiveNotice('Tap the microphone orb to speak each turn (server transcription active).');
      setLivePhaseSynced('recording_fallback');
      return;
    }

    try {
      const recognition = new SpeechRecCtor();
      const browserLang =
        typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('si')
          ? 'si-LK'
          : 'en-US';
      recognition.lang =
        voiceLanguageRef.current === 'si-LK'
          ? 'si-LK'
          : voiceLanguageRef.current === 'en-US'
            ? 'en-US'
            : browserLang;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      let finalTranscript = '';
      let handledTurn = false;

      recognition.onstart = () => {
        if (!liveActiveRef.current) return;
        setLiveNotice('');
        setLivePhaseSynced('listening');
      };

      recognition.onresult = (ev) => {
        let interim = '';
        for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
          const res = ev.results[i];
          const text = res?.[0]?.transcript || '';
          if (res?.isFinal) {
            finalTranscript += `${text} `;
          } else {
            interim += text;
          }
        }
        const combined = `${finalTranscript}${interim}`.trim();
        if (combined) {
          setLiveUserCaption(combined);
        }
        if (finalTranscript.trim() && !handledTurn) {
          handledTurn = true;
          const utterance = finalTranscript.trim();
          void handleLiveUserTurn(utterance);
        }
      };

      recognition.onerror = (ev) => {
        const errCode = ev.error || '';
        if (errCode === 'no-speech' || errCode === 'aborted') {
          return;
        }
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          setLiveNotice('Microphone permission is required for Live Voice.');
          stopLiveVoice(true);
          return;
        }
        // Network or browser Speech API hiccup -> seamlessly switch to server MediaRecorder transcription
        speechFallbackOnlyRef.current = true;
        setLiveNotice('Switched to reliable server voice capture — tap the orb to speak.');
        setLivePhaseSynced('recording_fallback');
      };

      recognition.onend = () => {
        if (!liveActiveRef.current || liveMutedRef.current) return;
        if (handledTurn) return;
        if (finalTranscript.trim()) {
          handledTurn = true;
          void handleLiveUserTurn(finalTranscript.trim());
          return;
        }
        if (livePhaseRef.current === 'listening' && !speechFallbackOnlyRef.current) {
          clearRestartTimer();
          restartTimerRef.current = window.setTimeout(() => {
            if (liveActiveRef.current && !liveMutedRef.current && livePhaseRef.current === 'listening') {
              startListeningTurnRef.current();
            }
          }, 320);
        }
      };

      recognitionRef.current = recognition;
      setLivePhaseSynced('listening');
      recognition.start();
    } catch {
      speechFallbackOnlyRef.current = true;
      setLiveNotice('Tap the orb to record your voice turn.');
      setLivePhaseSynced('recording_fallback');
    }
  }, [
    clearRestartTimer,
    handleLiveUserTurn,
    setLivePhaseSynced,
    stopLiveVoice,
    stopRecognitionInstance,
  ]);

  useEffect(() => {
    startListeningTurnRef.current = startListeningTurn;
  }, [startListeningTurn]);

  const toggleFallbackCapture = useCallback(async () => {
    if (!liveActiveRef.current) return;

    if (fallbackMicActive && fallbackRecorderRef.current) {
      try {
        fallbackRecorderRef.current.stop();
      } catch {
        // ignore
      }
      setFallbackMicActive(false);
      return;
    }

    stopAllTtsPlayback();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      fallbackStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      fallbackChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) fallbackChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        fallbackStreamRef.current = null;
        setFallbackMicActive(false);
        const blob = new Blob(fallbackChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (blob.size < 400 || !liveActiveRef.current) return;
        setLivePhaseSynced('thinking');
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
              }),
            });
            const json = await readJsonResponse<{ text?: string }>(
              resp,
              'Voice transcription failed'
            );
            if (json.text && json.text.trim()) {
              await handleLiveUserTurn(json.text.trim());
            } else if (liveActiveRef.current) {
              setLivePhaseSynced('recording_fallback');
            }
          } catch {
            if (liveActiveRef.current) {
              setLiveNotice('Could not transcribe audio. Please try speaking again.');
              setLivePhaseSynced('recording_fallback');
            }
          }
        };
        reader.readAsDataURL(blob);
      };
      fallbackRecorderRef.current = recorder;
      recorder.start();
      setFallbackMicActive(true);
      setLivePhaseSynced('listening');
      setLiveNotice('Listening… tap the orb again when finished speaking.');
    } catch {
      setLiveNotice('Microphone access was denied. Enable mic permissions to use Live Voice.');
      stopLiveVoice(true);
    }
  }, [
    fallbackMicActive,
    handleLiveUserTurn,
    setLivePhaseSynced,
    stopAllTtsPlayback,
    stopLiveVoice,
  ]);

  const toggleLiveVoice = useCallback(() => {
    if (liveActiveRef.current) {
      stopLiveVoice();
      return;
    }
    speechFallbackOnlyRef.current = !getSpeechRecognitionCtor();
    liveActiveRef.current = true;
    liveMutedRef.current = false;
    setLiveActive(true);
    setLiveMuted(false);
    setLiveUserCaption('');
    setLiveAiCaption(
      voiceLanguageRef.current === 'si-LK'
        ? 'සවන් දෙමින් පවතී — සිංහලෙන් හෝ ඉංග්‍රීසියෙන් කතා කරන්න.'
        : 'Hands-free Live Voice ready — speak naturally in Sinhala or English.'
    );
    setLiveNotice('');
    setLatestLiveNoteDraft(null);
    startListeningTurn();
  }, [startListeningTurn, stopLiveVoice]);

  const handleToggleLiveMute = useCallback(() => {
    if (!liveActiveRef.current) return;
    const nextMuted = !liveMutedRef.current;
    liveMutedRef.current = nextMuted;
    setLiveMuted(nextMuted);
    if (nextMuted) {
      clearRestartTimer();
      stopRecognitionInstance();
      stopFallbackRecorder();
      setLivePhaseSynced('muted');
    } else {
      startListeningTurn();
    }
  }, [
    clearRestartTimer,
    setLivePhaseSynced,
    startListeningTurn,
    stopFallbackRecorder,
    stopRecognitionInstance,
  ]);

  const handleInterruptAndSpeak = useCallback(() => {
    if (!liveActiveRef.current) return;
    stopAllTtsPlayback();
    clearRestartTimer();
    liveMutedRef.current = false;
    setLiveMuted(false);
    setLiveUserCaption('');
    if (speechFallbackOnlyRef.current) {
      void toggleFallbackCapture();
    } else {
      startListeningTurn();
    }
  }, [clearRestartTimer, startListeningTurn, stopAllTtsPlayback, toggleFallbackCapture]);

  const handleChangeVoiceLanguage = useCallback(
    (lang: VoiceLanguageMode) => {
      setVoiceLanguage(lang);
      voiceLanguageRef.current = lang;
      if (liveActiveRef.current && !liveMutedRef.current && livePhaseRef.current === 'listening') {
        startListeningTurn();
      }
    },
    [startListeningTurn]
  );

  useEffect(() => {
    return () => {
      stopLiveVoice();
    };
  }, [stopLiveVoice]);

  const handlePickCrmClient = async (customer: Customer) => {
    const msg: ChatMessage = {
      id: `a_${Date.now()}`,
      role: 'assistant',
      text: `Auto-filling ${customer.businessName} into the live Quotation Builder via the virtual cursor.`,
    };
    messagesRef.current = [...messagesRef.current, msg];
    setMessages((prev) => [...prev, msg]);
    await runVirtualCursorSequence([
      { type: 'navigate', targetId: 'builder', label: 'Opening Quotation Builder' },
      {
        type: 'select_crm',
        targetId: customer.id,
        label: `Auto-filling ${customer.businessName}`,
      },
    ]);
    if (activeItems.length > 0) {
      setPickerSearch('');
      setActivePicker('select_items');
    }
  };

  const handleInsertPickedItems = async () => {
    const entries = Object.entries(selectedItemQtys).filter(([, qty]) => qty > 0);
    if (entries.length === 0) return;

    const actions: CursorAction[] = [
      { type: 'navigate', targetId: 'builder', label: 'Opening Quotation Builder' },
    ];
    for (const [itemId, qty] of entries) {
      const found = activeItems.find((i) => i.id === itemId);
      actions.push({
        type: 'add_item',
        targetId: itemId,
        quantity: qty,
        label: `Adding ${qty} × ${found?.name || 'Item'}`,
      });
    }

    const msg: ChatMessage = {
      id: `a_${Date.now()}`,
      role: 'assistant',
      text: `Inserting ${entries.length} catalog item(s) into the live A4 quotation using the virtual cursor.`,
    };
    messagesRef.current = [...messagesRef.current, msg];
    setMessages((prev) => [...prev, msg]);
    setSelectedItemQtys({});
    await runVirtualCursorSequence(actions);
  };

  // Single-turn Voice Dictation (/api/ai/transcribe)
  const toggleDictation = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = async () => {
          const dataUrl = String(reader.result || '');
          try {
            const resp = await authFetch('/api/ai/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ audioBase64: dataUrl, mimeType: blob.type || 'audio/webm' }),
            });
            const json = await readJsonResponse<{ text?: string }>(
              resp,
              'Voice transcription failed'
            );
            if (json.text) {
              setInput(json.text);
              void sendMessage(json.text);
            }
          } catch (err) {
            const errMsg =
              err instanceof Error && err.message
                ? err.message
                : 'Could not transcribe voice audio right now.';
            setMessages((prev) => [
              ...prev,
              {
                id: `err_${Date.now()}`,
                role: 'assistant',
                text: `${errMsg} You can type your instruction directly below.`,
              },
            ]);
          }
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          text: 'Microphone access was denied. Please enable microphone permissions to use voice commands.',
        },
      ]);
    }
  };

  const orbPhaseLabel =
    livePhase === 'listening'
      ? 'Listening…'
      : livePhase === 'thinking'
        ? 'Thinking & Drafting…'
        : livePhase === 'speaking'
          ? 'Speaking…'
          : livePhase === 'muted'
            ? 'Microphone Muted'
            : livePhase === 'recording_fallback'
              ? fallbackMicActive
                ? 'Listening… Tap to Send'
                : 'Tap Orb to Speak'
              : 'Live Voice Ready';

  return (
    <>
      {/* Animated Apple Liquid Glass Virtual Cursor Overlay */}
      <AnimatePresence>
        {cursor.visible && (
          <motion.div
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{
              opacity: 1,
              scale: cursor.clicking ? 0.88 : 1,
              x: cursor.x,
              y: cursor.y,
            }}
            exit={{ opacity: 0, scale: 0.6 }}
            transition={{
              type: 'spring',
              stiffness: 260,
              damping: 26,
              mass: 0.7,
            }}
            className="fixed top-0 left-0 z-[100] pointer-events-none select-none"
          >
            <div
              data-testid="ai-virtual-cursor"
              className="relative -translate-x-2 -translate-y-2"
            >
              {cursor.clicking && (
                <motion.span
                  initial={{ scale: 0.5, opacity: 0.85 }}
                  animate={{ scale: 2.2, opacity: 0 }}
                  transition={{ duration: 0.35 }}
                  className="absolute -inset-2 rounded-full border-2 border-sky-500/70 bg-sky-400/20"
                />
              )}
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-sky-500/95 to-blue-700/95 border border-white/85 shadow-lg flex items-center justify-center text-white">
                <MousePointer2 className="w-4 h-4 fill-white" />
              </div>
              {cursor.label && (
                <div className="mt-2 ml-4 px-3 py-1 rounded-[22px] bg-slate-900/90 text-white text-[11px] font-medium whitespace-nowrap shadow-lg border border-white/20">
                  {cursor.label}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top-Anchored Floating Apple Clear Liquid Glass AI Operations Drawer */}
      <AnimatePresence>
        {open && (
          <motion.aside
            data-testid="ai-cursor-drawer"
            initial={{ opacity: 0, y: -24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -24, scale: 0.98 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            aria-label="Autonomous AI Assistant"
            style={{ position: 'fixed' }}
            className="fixed top-[72px] right-4 left-4 sm:left-auto z-[70] sm:w-[456px] max-h-[min(620px,calc(100vh-104px))] liquid-glass-strong rounded-[28px] flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="px-4 py-3 border-b border-slate-900/10 dark:border-sky-200/15 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-sky-500 to-blue-700 text-white flex items-center justify-center shrink-0 shadow-sm">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white truncate">
                    Wings AI Agent
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Live Voice · Formal Notes · Virtual Cursor
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setHighThinking((v) => !v)}
                  title={highThinking ? 'High Thinking enabled' : 'Enable High Thinking'}
                  className={`h-8 px-2 rounded-full text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                    highThinking
                      ? 'bg-sky-600 text-white'
                      : 'liquid-btn-ghost text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Brain className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Think</span>
                </button>

                <button
                  type="button"
                  onClick={() => setAutoSpeak((v) => !v)}
                  title={autoSpeak ? 'TTS Voice Feedback On' : 'TTS Voice Feedback Off'}
                  aria-label="Toggle voice feedback"
                  className={`h-8 w-8 rounded-full flex items-center justify-center cursor-pointer ${
                    autoSpeak
                      ? 'bg-sky-600 text-white'
                      : 'liquid-btn-ghost text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {autoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                </button>

                <button
                  type="button"
                  data-testid="ai-live-voice-toggle"
                  onClick={toggleLiveVoice}
                  title="Hands-Free Live Voice Mode (Sinhala & English)"
                  className={`h-8 px-2.5 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                    liveActive
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-sky-600/12 dark:bg-sky-400/15 text-sky-800 dark:text-sky-200 border border-sky-500/25 hover:bg-sky-600/20'
                  }`}
                >
                  <Radio className="w-3.5 h-3.5" />
                  <span>{liveActive ? 'Live On' : 'Live Voice'}</span>
                </button>

                <button
                  type="button"
                  data-testid="ai-onboarding-tip-toggle"
                  onClick={toggleOnboardingTip}
                  title={showOnboardingTip ? 'Hide Voice & Note Quick Guide' : 'Show Voice & Note Quick Guide'}
                  aria-label="Toggle Voice and Note Quick Guide"
                  aria-expanded={showOnboardingTip}
                  className={`h-8 w-8 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                    showOnboardingTip
                      ? 'bg-sky-600 text-white'
                      : 'liquid-btn-ghost text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close AI Assistant"
                  className="liquid-btn-ghost h-8 w-8 rounded-full flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* 1-Click BYOK Model Selector Bar */}
            <div className="px-4 py-2 border-b border-slate-900/8 dark:border-sky-200/12 flex items-center justify-between gap-2 shrink-0 relative bg-white/40 dark:bg-slate-900/35">
              <div className="relative min-w-0 flex-1">
                <button
                  type="button"
                  data-testid="ai-model-selector-pill"
                  onClick={() => setModelMenuOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 rounded-full bg-white/80 dark:bg-slate-800/80 border border-slate-900/12 dark:border-sky-200/20 text-[11px] font-semibold text-slate-800 dark:text-slate-100 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <Cpu className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                  <span className="truncate">{activeModelOption?.label || 'Wings Default · Gemini'}</span>
                  <ChevronDown className="w-3 h-3 text-slate-500 shrink-0" />
                </button>

                {modelMenuOpen && (
                  <div
                    data-testid="ai-model-selector-menu"
                    className="absolute left-0 top-full mt-1.5 w-72 max-h-60 overflow-y-auto rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-900/12 dark:border-sky-200/20 shadow-xl p-1.5 z-30 space-y-0.5"
                  >
                    {availableModels.map((opt) => {
                      const selected = opt.id === selectedModelId;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setSelectedModelId(opt.id);
                            saveSelectedAiModelId(opt.id);
                            setModelMenuOpen(false);
                          }}
                          className={`w-full text-left px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                            selected
                              ? 'bg-sky-600/12 dark:bg-sky-400/15 text-sky-900 dark:text-sky-100 font-semibold'
                              : 'hover:bg-slate-100/90 dark:hover:bg-slate-800/80 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate text-[11.5px]">{opt.label}</p>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                              {opt.subtitle}
                            </p>
                          </div>
                          {selected && <Check className="w-3.5 h-3.5 text-sky-600 shrink-0" />}
                        </button>
                      );
                    })}
                    {customAiKeys.length === 0 && (
                      <p className="px-2.5 py-1.5 text-[10.5px] text-slate-500 dark:text-slate-400 border-t border-slate-200/70 dark:border-slate-800 mt-1">
                        Add Claude, OpenAI, Groq, Gemini, or OpenRouter keys in Settings → AI Providers.
                      </p>
                    )}
                  </div>
                )}
              </div>

              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                {customAiKeys.length > 0 ? `${customAiKeys.length} Custom Key${customAiKeys.length > 1 ? 's' : ''}` : 'Built-in AI'}
              </span>
            </div>

            {/* Hands-Free Live Voice Interactive Stage (Apple Clear Liquid Glass Orb) */}
            <AnimatePresence>
              {liveActive && (
                <motion.div
                  data-testid="ai-live-voice-panel"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                  className="border-b border-slate-900/10 dark:border-sky-200/15 bg-gradient-to-b from-white/75 via-sky-50/45 to-white/60 dark:from-slate-900/85 dark:via-slate-900/70 dark:to-slate-950/75 px-4 py-3.5 shrink-0 overflow-hidden"
                >
                  {/* Language Selector Row */}
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      <Languages className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                      Live Voice Language
                    </span>
                    <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-white/80 dark:bg-slate-800/80 border border-slate-900/10 dark:border-sky-200/15">
                      {(
                        [
                          { id: 'auto', label: 'Auto' },
                          { id: 'si-LK', label: 'සිංහල' },
                          { id: 'en-US', label: 'English' },
                        ] as const
                      ).map((langOpt) => (
                        <button
                          key={langOpt.id}
                          type="button"
                          onClick={() => handleChangeVoiceLanguage(langOpt.id)}
                          className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold transition-colors cursor-pointer ${
                            voiceLanguage === langOpt.id
                              ? 'bg-sky-600 text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {langOpt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Animated Frosted Apple Liquid Glass Voice Orb */}
                  <div className="flex flex-col items-center text-center">
                    <button
                      type="button"
                      onClick={() => {
                        if (speechFallbackOnlyRef.current) {
                          void toggleFallbackCapture();
                        } else if (livePhase === 'speaking') {
                          handleInterruptAndSpeak();
                        } else {
                          handleToggleLiveMute();
                        }
                      }}
                      aria-label={orbPhaseLabel}
                      className="relative w-24 h-24 flex items-center justify-center cursor-pointer focus:outline-none"
                    >
                      {/* Outer frosted glass refraction ring */}
                      <motion.span
                        animate={
                          livePhase === 'listening' || livePhase === 'speaking'
                            ? { scale: [1, 1.18, 1], opacity: [0.45, 0.14, 0.45] }
                            : livePhase === 'thinking'
                              ? { scale: [0.98, 1.08, 0.98], opacity: [0.35, 0.55, 0.35] }
                              : { scale: 1, opacity: 0.2 }
                        }
                        transition={{ duration: 2.1, repeat: Infinity, ease: 'easeInOut' }}
                        className={`absolute inset-0 rounded-full border ${
                          livePhase === 'speaking'
                            ? 'border-emerald-500/45 bg-emerald-400/10'
                            : livePhase === 'muted'
                              ? 'border-slate-400/35 bg-slate-300/10'
                              : 'border-sky-500/45 bg-sky-400/12'
                        }`}
                      />
                      {/* Middle glass sheen ring */}
                      <motion.span
                        animate={
                          livePhase === 'listening' || livePhase === 'speaking'
                            ? { scale: [1, 1.09, 1], opacity: [0.65, 0.25, 0.65] }
                            : { scale: 1, opacity: 0.3 }
                        }
                        transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
                        className={`absolute inset-2.5 rounded-full border backdrop-blur-md ${
                          livePhase === 'speaking'
                            ? 'border-emerald-500/50 bg-white/55 dark:bg-emerald-950/35'
                            : livePhase === 'muted'
                              ? 'border-slate-400/40 bg-white/50 dark:bg-slate-800/50'
                              : 'border-sky-500/45 bg-white/60 dark:bg-sky-950/35'
                        }`}
                      />
                      {/* Core frosted crystal sphere */}
                      <div
                        className={`relative w-14 h-14 rounded-full flex items-center justify-center border border-white/85 dark:border-white/25 shadow-md transition-colors ${
                          livePhase === 'speaking'
                            ? 'bg-gradient-to-br from-emerald-500 to-teal-700 text-white'
                            : livePhase === 'thinking'
                              ? 'bg-gradient-to-br from-slate-700 to-sky-700 text-white'
                              : livePhase === 'muted'
                                ? 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-300'
                                : 'bg-gradient-to-br from-sky-500 to-blue-700 text-white'
                        }`}
                      >
                        {livePhase === 'thinking' ? (
                          <Loader2 className="w-6 h-6 animate-spin" />
                        ) : livePhase === 'speaking' ? (
                          <Volume2 className="w-6 h-6" />
                        ) : livePhase === 'muted' ? (
                          <MicOff className="w-6 h-6" />
                        ) : (
                          <Mic className="w-6 h-6" />
                        )}
                      </div>
                    </button>

                    <span className="mt-1.5 text-xs font-display font-bold text-slate-900 dark:text-white">
                      {orbPhaseLabel}
                    </span>

                    {/* Live Spoken Transcript Bubbles */}
                    <div className="mt-2.5 w-full rounded-2xl bg-white/75 dark:bg-slate-900/70 border border-slate-900/10 dark:border-sky-200/15 p-2.5 space-y-1.5 text-left">
                      {liveUserCaption && (
                        <div className="flex justify-end">
                          <div className="max-w-[90%] rounded-2xl rounded-br-sm bg-sky-600/95 text-white px-2.5 py-1.5 text-[11px] leading-snug shadow-xs">
                            <span className="font-semibold opacity-90">You: </span>
                            {liveUserCaption}
                          </div>
                        </div>
                      )}
                      {liveAiCaption && (
                        <div className="flex justify-start">
                          <div className="max-w-[92%] rounded-2xl rounded-bl-sm bg-white/95 dark:bg-slate-800/90 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-sky-300/15 px-2.5 py-1.5 text-[11px] leading-snug">
                            <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                              Wings AI:{' '}
                            </span>
                            {liveAiCaption}
                          </div>
                        </div>
                      )}
                      {liveNotice && (
                        <p className="text-[10.5px] text-amber-700 dark:text-amber-300 px-1">{liveNotice}</p>
                      )}
                    </div>

                    {/* Quick 1-Tap Paste if a Formal Note was drafted in Live Voice */}
                    {latestLiveNoteDraft && (
                      <div className="mt-2 w-full rounded-2xl bg-white/90 dark:bg-slate-800/85 border border-sky-500/30 px-3 py-2 flex items-center justify-between gap-2 text-left">
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                            Formal Note Draft Ready
                          </p>
                          <p className="text-[11.5px] font-semibold text-slate-900 dark:text-white truncate">
                            {latestLiveNoteDraft.subject}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handlePasteNoteDraft(latestLiveNoteDraft)}
                          className="liquid-btn-primary px-3 py-1.5 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer flex items-center gap-1"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>Use as New Note</span>
                        </button>
                      </div>
                    )}

                    {/* Live Voice Action Pills: Mute / Pause Mic · Interrupt / Stop Speaking · End Live Session */}
                    <div className="mt-3 flex items-center justify-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={handleToggleLiveMute}
                        className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                          liveMuted
                            ? 'bg-amber-600 text-white'
                            : 'liquid-btn-ghost text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {liveMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                        <span>{liveMuted ? 'Resume Mic' : 'Mute Mic'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleInterruptAndSpeak}
                        className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-sky-600 text-white hover:bg-sky-700 flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Hand className="w-3.5 h-3.5" />
                        <span>{livePhase === 'speaking' ? 'Stop Speaking' : 'Speak Now'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => stopLiveVoice()}
                        className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-rose-600/12 text-rose-700 dark:text-rose-300 border border-rose-500/25 hover:bg-rose-600/20 flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        <span>End Live Session</span>
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {!liveActive && liveNotice && (
              <div className="px-4 py-2 bg-amber-500/10 border-b border-amber-500/25 text-[11px] text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2 shrink-0">
                <span className="truncate">{liveNotice}</span>
                <button
                  type="button"
                  onClick={() => setLiveNotice('')}
                  className="font-semibold underline shrink-0 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Quick Cursor Triggers & Interactive Picker Toggles */}
            <div className="px-4 py-2 border-b border-slate-900/10 dark:border-sky-200/15 flex items-center gap-1.5 overflow-x-auto shrink-0">
              <button
                type="button"
                onClick={() => {
                  setPickerSearch('');
                  setActivePicker((p) => (p === 'select_crm' ? 'none' : 'select_crm'));
                }}
                className={`px-2.5 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  activePicker === 'select_crm'
                    ? 'bg-sky-600 text-white'
                    : 'liquid-btn-ghost text-sky-800 dark:text-sky-200'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Select CRM ({customers.length})</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPickerSearch('');
                  setActivePicker((p) => (p === 'select_items' ? 'none' : 'select_items'));
                }}
                className={`px-2.5 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  activePicker === 'select_items'
                    ? 'bg-sky-600 text-white'
                    : 'liquid-btn-ghost text-sky-800 dark:text-sky-200'
                }`}
              >
                <Package className="w-3.5 h-3.5" />
                <span>Pick Items ({activeItems.length})</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void sendMessage(
                    'Help me draft a formal Official Business Note. Ask me the main points or outline a clean business notice structure.'
                  )
                }
                className="liquid-btn-ghost px-2.5 py-1.5 rounded-full text-[11px] font-medium whitespace-nowrap cursor-pointer flex items-center gap-1"
              >
                <FileText className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                <span>Draft Note</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  runVirtualCursorSequence([
                    { type: 'navigate', targetId: 'builder', label: 'Opening Builder' },
                    { type: 'save_quote', label: 'Saving Live Quotation' },
                  ])
                }
                className="liquid-btn-ghost px-2.5 py-1.5 rounded-full text-[11px] font-medium whitespace-nowrap cursor-pointer"
              >
                Save Quote
              </button>
              <button
                type="button"
                onClick={() =>
                  runVirtualCursorSequence([
                    { type: 'navigate', targetId: 'builder', label: 'Opening Builder' },
                    { type: 'open_qr', label: 'Opening Live QR Modal' },
                  ])
                }
                className="liquid-btn-ghost px-2.5 py-1.5 rounded-full text-[11px] font-medium whitespace-nowrap cursor-pointer"
              >
                Share QR
              </button>
            </div>

            {/* Scrollable Messages + Quick Onboarding Tip Card + Formal Note Draft Cards + Interactive Pickers */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-0">
              {/* Quick Onboarding Tip Card (Liquid Glass UI GlassCard + GlassBadge) */}
              <AnimatePresence initial={false}>
                {showOnboardingTip && (
                  <motion.div
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2 }}
                  >
                    <GlassCard
                      data-testid="ai-onboarding-tip-card"
                      role="region"
                      aria-label="Quick Guide: Voice-to-Voice Chat and Formal Note Drafting"
                      className="rounded-3xl p-4 border border-slate-900/10 dark:border-white/15 bg-white/80 dark:bg-slate-900/75"
                    >
                      <div className="flex items-start justify-between gap-2 mb-2.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <h3 className="font-display font-bold text-xs text-slate-900 dark:text-white tracking-tight">
                            Quick Start: Voice &amp; Note Drafting
                          </h3>
                          <GlassBadge
                            className="bg-sky-600 text-white"
                            dotColor="#bae6fd"
                            speed={0.3}
                          >
                            Guide
                          </GlassBadge>
                        </div>
                        <button
                          type="button"
                          onClick={dismissOnboardingTip}
                          aria-label="Dismiss quick guide tip card"
                          className="h-6 w-6 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-900/5 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="space-y-2 text-[11px] leading-relaxed text-slate-700 dark:text-slate-200">
                        <div className="flex items-start gap-2.5 rounded-2xl bg-slate-900/[0.03] dark:bg-white/[0.04] p-2.5">
                          <span className="w-6 h-6 rounded-full bg-sky-600/12 dark:bg-sky-400/15 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0 mt-0.5">
                            <Radio className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-white">
                              1. Hands-Free Voice-to-Voice Chat
                            </p>
                            <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                              Tap <strong>Live Voice</strong> above, pick <strong>Auto</strong>,{' '}
                              <strong>සිංහල</strong>, or <strong>English</strong>, and speak
                              naturally. Wings AI listens, replies aloud, and resumes listening
                              automatically—use <strong>Mute Mic</strong> or{' '}
                              <strong>Stop Speaking</strong> anytime.
                            </p>
                          </div>
                        </div>

                        <div className="flex items-start gap-2.5 rounded-2xl bg-slate-900/[0.03] dark:bg-white/[0.04] p-2.5">
                          <span className="w-6 h-6 rounded-full bg-emerald-600/12 dark:bg-emerald-400/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0 mt-0.5">
                            <FileText className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-white">
                              2. Brainstorm &amp; Paste Formal Notes
                            </p>
                            <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                              Share rough thoughts in Sinhala, English, or Singlish. The AI formats
                              clean headings and bullets, then click{' '}
                              <strong>Use as New Note in Note Workspace</strong> (or say{' '}
                              <em>&ldquo;use this for a new note&rdquo;</em>) to open a ready-to-print
                              A4 Official Note.
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (!liveActive) toggleLiveVoice();
                            }}
                            className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-sky-600 text-white hover:bg-sky-700 transition-colors inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Mic className="w-3 h-3" />
                            <span>Try Live Voice</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              dismissOnboardingTip();
                              void sendMessage(
                                'Help me draft a formal Official Business Note for a client update. Ask me the key points or propose a clean layout.'
                              );
                            }}
                            className="px-3 py-1.5 rounded-full text-[11px] font-semibold liquid-btn-ghost text-slate-800 dark:text-slate-100 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>Try Formal Note</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={dismissOnboardingTip}
                          className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 px-1.5 py-1 cursor-pointer"
                        >
                          Got it
                        </button>
                      </div>
                    </GlassCard>
                  </motion.div>
                )}
              </AnimatePresence>

              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col gap-1.5 ${
                    m.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'bg-sky-600 text-white shadow-sm'
                        : 'bg-white/85 dark:bg-slate-900/75 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-sky-300/15'
                    }`}
                  >
                    {m.text}
                    {m.modelLabel && (
                      <div className="mt-1.5 pt-1 border-t border-slate-200/60 dark:border-slate-700/60 text-[9.5px] font-medium text-slate-500 dark:text-slate-400">
                        Powered by {m.modelLabel}
                      </div>
                    )}
                  </div>

                  {/* Interactive Formal Note Draft Card with 1-Tap Auto-Paste */}
                  {m.noteDraft && (
                    <div
                      data-testid="ai-note-draft-card"
                      className="w-full max-w-[94%] rounded-2xl bg-white/92 dark:bg-slate-900/88 border border-sky-500/30 p-3 shadow-sm space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2 border-b border-slate-200/70 dark:border-slate-700/70 pb-2">
                        <div className="min-w-0">
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                            <FileText className="w-3 h-3" />
                            Formatted Official Note Draft
                          </span>
                          <h4 className="text-xs font-display font-bold text-slate-900 dark:text-white mt-0.5">
                            {m.noteDraft.subject}
                          </h4>
                          {m.noteDraft.recipientName && (
                            <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                              To: {m.noteDraft.recipientName}
                              {m.noteDraft.recipientContact ? ` (${m.noteDraft.recipientContact})` : ''}
                            </p>
                          )}
                        </div>
                      </div>

                      {m.noteDraft.salutation && (
                        <p className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                          {m.noteDraft.salutation}
                        </p>
                      )}

                      <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                        {renderFormattedDraftBody(m.noteDraft.body)}
                      </div>

                      {m.noteDraft.signOff && (
                        <p className="text-[11px] italic text-slate-600 dark:text-slate-300 pt-1">
                          {m.noteDraft.signOff}
                        </p>
                      )}

                      <button
                        type="button"
                        data-testid="ai-paste-note-btn"
                        onClick={() => void handlePasteNoteDraft(m.noteDraft!)}
                        className="w-full liquid-btn-primary py-2 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Use as New Note in Note Workspace</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}

              {/* Always-Open Responsive Scrollable CRM Selector Box */}
              {activePicker === 'select_crm' && (
                <div
                  data-testid="ai-crm-selector-box"
                  className="rounded-2xl bg-white/90 dark:bg-slate-900/85 border border-sky-500/35 p-3 shadow-sm"
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-display font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                      Choose CRM Client for Quotation
                    </span>
                    <button
                      type="button"
                      onClick={() => setActivePicker('none')}
                      className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                    >
                      Hide
                    </button>
                  </div>

                  <div className="relative mb-2">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={pickerSearch}
                      onChange={(e) => setPickerSearch(e.target.value)}
                      placeholder="Filter CRM clients…"
                      className="liquid-input w-full h-8 rounded-full pl-8 pr-3 text-xs"
                    />
                  </div>

                  <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                    {filteredCustomers.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400 py-3 text-center">
                        No CRM clients found yet. Add a client in the CRM tab first.
                      </p>
                    ) : (
                      filteredCustomers.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => handlePickCrmClient(c)}
                          className="w-full text-left p-2.5 rounded-full bg-sky-50/70 dark:bg-slate-800/75 hover:bg-sky-100/90 dark:hover:bg-sky-900/50 border border-sky-500/15 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                              {c.businessName}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {c.contactPerson || c.email || c.phone || 'Saved CRM Profile'}
                            </p>
                          </div>
                          <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 shrink-0">
                            Auto-Fill
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* Always-Open Responsive Scrollable Catalog Item Selector Box */}
              {activePicker === 'select_items' && (
                <div
                  data-testid="ai-items-selector-box"
                  className="rounded-2xl bg-white/90 dark:bg-slate-900/85 border border-sky-500/35 p-3 shadow-sm"
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-display font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Package className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                      Select Catalog Items &amp; Quantities
                    </span>
                    <button
                      type="button"
                      onClick={() => setActivePicker('none')}
                      className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                    >
                      Hide
                    </button>
                  </div>

                  <div className="relative mb-2">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={pickerSearch}
                      onChange={(e) => setPickerSearch(e.target.value)}
                      placeholder="Filter by product name or SKU…"
                      className="liquid-input w-full h-8 rounded-full pl-8 pr-3 text-xs"
                    />
                  </div>

                  <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                    {filteredItems.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400 py-3 text-center">
                        No catalog items yet. Add products in the Catalog tab first.
                      </p>
                    ) : (
                      filteredItems.map((item) => {
                        const qty = selectedItemQtys[item.id] || 0;
                        const checked = qty > 0;
                        return (
                          <div
                            key={item.id}
                            className={`p-2.5 rounded-[22px] border transition-colors flex items-center justify-between gap-2 ${
                              checked
                                ? 'bg-sky-500/15 border-sky-500/40'
                                : 'bg-sky-50/60 dark:bg-slate-800/70 border-sky-500/15'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedItemQtys((prev) => ({
                                  ...prev,
                                  [item.id]: checked ? 0 : 10,
                                }))
                              }
                              className="flex items-center gap-2 min-w-0 text-left flex-1 cursor-pointer"
                            >
                              <span
                                className={`w-4 h-4 rounded-[22px] border flex items-center justify-center shrink-0 ${
                                  checked
                                    ? 'bg-sky-600 border-sky-600 text-white'
                                    : 'border-slate-400 dark:border-slate-500'
                                }`}
                              >
                                {checked && <Check className="w-3 h-3" />}
                              </span>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                  {item.name}
                                </p>
                                <p className="text-[10.5px] font-mono-num text-slate-500 dark:text-slate-400 truncate">
                                  {item.sku} · {formatMoney(item.unitPrice, 'LKR')}/{item.unit}
                                </p>
                              </div>
                            </button>

                            {checked && (
                              <input
                                type="number"
                                min={1}
                                value={qty}
                                onChange={(e) =>
                                  setSelectedItemQtys((prev) => ({
                                    ...prev,
                                    [item.id]: Math.max(1, Number(e.target.value) || 1),
                                  }))
                                }
                                aria-label={`Quantity for ${item.name}`}
                                className="liquid-input w-16 h-7 rounded-full px-2 text-xs font-mono-num text-right shrink-0"
                              />
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  {Object.values(selectedItemQtys).some((v) => v > 0) && (
                    <button
                      type="button"
                      onClick={handleInsertPickedItems}
                      className="mt-2.5 w-full liquid-btn-primary py-2 rounded-full text-xs font-semibold cursor-pointer"
                    >
                      Insert Selected Items via Virtual Cursor
                    </button>
                  )}
                </div>
              )}

              {busy && (
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600" />
                  <span>Thinking &amp; planning actions…</span>
                </div>
              )}
              <div ref={feedEndRef} />
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage();
              }}
              className="p-3 border-t border-slate-900/10 dark:border-sky-200/15 flex items-center gap-2 shrink-0"
            >
              <button
                type="button"
                onClick={toggleDictation}
                aria-label={recording ? 'Stop voice recording' : 'Start voice dictation'}
                className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer ${
                  recording
                    ? 'bg-red-600 text-white animate-pulse'
                    : 'liquid-btn-ghost text-sky-800 dark:text-sky-200'
                }`}
              >
                {recording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Type in English or Sinhala, or start Live Voice…"
                className="liquid-input flex-1 h-10 rounded-full px-3.5 text-xs"
              />

              <button
                type="submit"
                disabled={busy || !input.trim()}
                aria-label="Send command to AI agent"
                className="liquid-btn-primary h-10 w-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
};
