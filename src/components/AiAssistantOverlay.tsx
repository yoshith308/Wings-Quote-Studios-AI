import React, { useEffect, useMemo, useRef, useState } from 'react';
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
} from 'lucide-react';
import type {
  CatalogItem,
  CursorAction,
  Customer,
  NavTab,
  TemplatePreset,
} from '../types';
import { formatMoney } from '../utils/calculations';
import { authFetch, readJsonResponse } from '../utils/safeFetchJson';
import { auth } from '../services/firebase';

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
}

interface VirtualCursorState {
  visible: boolean;
  x: number;
  y: number;
  label: string;
  clicking: boolean;
}

function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToInt16(b64: string): Int16Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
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
    default:
      return null;
  }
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
      text: 'Wings AI Operations Agent is ready. Ask me to draft a quotation, auto-fill a CRM client, insert catalog items, or switch A4 presets using the visual virtual cursor.',
    },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [highThinking, setHighThinking] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);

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

  // Immediately present the glowing AI cursor at the TOP of the page when enabled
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

  // Voice dictation (MediaRecorder -> /api/ai/transcribe)
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Gemini Live Voice WebSocket (/api/live)
  const [liveActive, setLiveActive] = useState(false);
  const [liveStatus, setLiveStatus] = useState<string>('');
  const liveWsRef = useRef<WebSocket | null>(null);
  const liveMicStreamRef = useRef<MediaStream | null>(null);
  const liveInCtxRef = useRef<AudioContext | null>(null);
  const liveOutCtxRef = useRef<AudioContext | null>(null);
  const nextPlayTimeRef = useRef<number>(0);

  const feedEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, activePicker]);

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

  const speakReply = async (text: string) => {
    if (!autoSpeak || !text.trim()) return;
    try {
      const resp = await authFetch('/api/ai/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voiceName: 'Kore' }),
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as { audioDataUrl?: string };
      if (data.audioDataUrl) {
        const audio = new Audio(data.audioDataUrl);
        await audio.play().catch(() => {});
      }
    } catch {
      // Ignore audio playback errors
    }
  };

  const runVirtualCursorSequence = async (actions: CursorAction[]) => {
    if (!actions.length) return;
    const startX = typeof window !== 'undefined' ? window.innerWidth * 0.52 : 460;
    const startY = 88;
    setCursor({ visible: true, x: startX, y: startY, label: 'Initializing cursor…', clicking: false });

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

      await new Promise((r) => setTimeout(r, 420));

      setCursor((prev) => ({ ...prev, clicking: true }));
      await Promise.resolve(onExecuteCursorAction(action));
      await new Promise((r) => setTimeout(r, 260));
      setCursor((prev) => ({ ...prev, clicking: false }));
      await new Promise((r) => setTimeout(r, 180));
    }

    setTimeout(() => {
      setCursor((prev) => ({ ...prev, visible: false }));
    }, 650);
  };

  const sendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || busy) return;

    const userMsg: ChatMessage = { id: `u_${Date.now()}`, role: 'user', text };
    const nextMsgs = [...messages, userMsg];
    setMessages(nextMsgs);
    setInput('');
    setBusy(true);

    try {
      const resp = await authFetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextMsgs.slice(-12).map((m) => ({ role: m.role, text: m.text })),
          activeTab,
          highThinking,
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
        error?: string;
      }>(resp, 'AI assistant could not process your request');

      const replyText =
        data.reply ||
        data.error ||
        'I updated your request. You can also select a client or catalog items directly below.';

      setMessages((prev) => [
        ...prev,
        { id: `a_${Date.now()}`, role: 'assistant', text: replyText },
      ]);

      if (data.promptType === 'select_crm' || data.promptType === 'select_items') {
        setPickerSearch('');
        setActivePicker(data.promptType);
      }

      if (Array.isArray(data.cursorActions) && data.cursorActions.length > 0) {
        await runVirtualCursorSequence(data.cursorActions);
      }

      void speakReply(replyText);
    } catch (err) {
      const errDetail =
        err instanceof Error && err.message
          ? err.message
          : 'Could not reach the AI service right now.';
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: `${errDetail} You can still use the CRM & Catalog selectors below to build your quotation with the virtual cursor.`,
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handlePickCrmClient = async (customer: Customer) => {
    setMessages((prev) => [
      ...prev,
      {
        id: `a_${Date.now()}`,
        role: 'assistant',
        text: `Auto-filling ${customer.businessName} into the live Quotation Builder via the virtual cursor.`,
      },
    ]);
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

    setMessages((prev) => [
      ...prev,
      {
        id: `a_${Date.now()}`,
        role: 'assistant',
        text: `Inserting ${entries.length} catalog item(s) into the live A4 quotation using the virtual cursor.`,
      },
    ]);
    setSelectedItemQtys({});
    await runVirtualCursorSequence(actions);
  };

  // Voice Dictation (/api/ai/transcribe)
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
            const msg =
              err instanceof Error && err.message
                ? err.message
                : 'Could not transcribe voice audio right now.';
            setMessages((prev) => [
              ...prev,
              {
                id: `err_${Date.now()}`,
                role: 'assistant',
                text: `${msg} You can type your instruction directly below.`,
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

  // Real-time Gemini Live Voice WebSocket (/api/live) with automatic Voice Dictation fallback
  const stopLiveVoice = (preserveStatus = false) => {
    try {
      liveWsRef.current?.close();
    } catch {
      // ignore
    }
    liveWsRef.current = null;
    liveMicStreamRef.current?.getTracks().forEach((t) => t.stop());
    liveMicStreamRef.current = null;
    void liveInCtxRef.current?.close().catch(() => {});
    void liveOutCtxRef.current?.close().catch(() => {});
    liveInCtxRef.current = null;
    liveOutCtxRef.current = null;
    setLiveActive(false);
    if (!preserveStatus) {
      setLiveStatus('');
    }
  };

  useEffect(() => {
    return () => {
      stopLiveVoice();
    };
  }, []);

  const toggleLiveVoice = async () => {
    if (liveActive) {
      stopLiveVoice();
      return;
    }

    let wsReady = false;
    let fellBack = false;
    let connectTimer: number | null = null;

    const fallbackToDictation = () => {
      if (fellBack) return;
      fellBack = true;
      if (connectTimer !== null) {
        window.clearTimeout(connectTimer);
        connectTimer = null;
      }
      setLiveStatus('Live voice streaming unavailable on this host — switched to Voice Dictation');
      stopLiveVoice(true);
      if (!recording) {
        void toggleDictation();
      }
    };

    try {
      setLiveStatus('Connecting Gemini Live voice…');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      liveMicStreamRef.current = stream;

      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${proto}://${window.location.host}/api/live`);
      liveWsRef.current = ws;

      const outCtx = new AudioContext({ sampleRate: 24000 });
      liveOutCtxRef.current = outCtx;
      nextPlayTimeRef.current = outCtx.currentTime;

      connectTimer = window.setTimeout(() => {
        if (!wsReady) {
          fallbackToDictation();
        }
      }, 4500);

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            ready?: boolean;
            audio?: string;
            inputTranscript?: string;
            outputTranscript?: string;
            interrupted?: boolean;
            error?: string;
          };

          if (msg.ready) {
            wsReady = true;
            if (connectTimer !== null) {
              window.clearTimeout(connectTimer);
              connectTimer = null;
            }
            setLiveActive(true);
            setLiveStatus('Live voice active — speak naturally');
          }
          if (msg.error) {
            if (!wsReady) {
              fallbackToDictation();
              return;
            }
            setLiveStatus(msg.error);
            stopLiveVoice(true);
          }
          if (msg.interrupted && liveOutCtxRef.current) {
            nextPlayTimeRef.current = liveOutCtxRef.current.currentTime;
          }
          if (msg.audio && liveOutCtxRef.current) {
            const pcm = base64ToInt16(msg.audio);
            const buffer = liveOutCtxRef.current.createBuffer(1, pcm.length, 24000);
            const ch = buffer.getChannelData(0);
            for (let i = 0; i < pcm.length; i += 1) {
              ch[i] = pcm[i] / 32768;
            }
            const src = liveOutCtxRef.current.createBufferSource();
            src.buffer = buffer;
            src.connect(liveOutCtxRef.current.destination);
            const now = liveOutCtxRef.current.currentTime;
            const startAt = Math.max(now, nextPlayTimeRef.current);
            src.start(startAt);
            nextPlayTimeRef.current = startAt + buffer.duration;
          }
          if (msg.outputTranscript) {
            setLiveStatus(msg.outputTranscript.slice(0, 100));
          }
        } catch {
          // ignore
        }
      };

      ws.onopen = async () => {
        try {
          const idToken = await auth.currentUser?.getIdToken(false).catch(() => '');
          if (!idToken || ws.readyState !== WebSocket.OPEN) {
            fallbackToDictation();
            return;
          }
          ws.send(JSON.stringify({ type: 'auth', idToken }));
        } catch {
          fallbackToDictation();
          return;
        }

        const inCtx = new AudioContext({ sampleRate: 16000 });
        liveInCtxRef.current = inCtx;
        const source = inCtx.createMediaStreamSource(stream);
        const processor = inCtx.createScriptProcessor(4096, 1, 1);
        processor.onaudioprocess = (e) => {
          if (!wsReady || ws.readyState !== WebSocket.OPEN) return;
          const floatData = e.inputBuffer.getChannelData(0);
          const int16 = new Int16Array(floatData.length);
          for (let i = 0; i < floatData.length; i += 1) {
            const s = Math.max(-1, Math.min(1, floatData[i]));
            int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
          }
          ws.send(JSON.stringify({ audio: int16ToBase64(int16) }));
        };
        source.connect(processor);
        processor.connect(inCtx.destination);
      };

      ws.onerror = () => {
        if (!wsReady) {
          fallbackToDictation();
        }
      };

      ws.onclose = () => {
        if (connectTimer !== null) {
          window.clearTimeout(connectTimer);
          connectTimer = null;
        }
        if (!wsReady) {
          fallbackToDictation();
        } else {
          stopLiveVoice();
        }
      };
    } catch {
      setLiveStatus('Microphone permission required for Live Voice.');
      stopLiveVoice(true);
    }
  };

  return (
    <>
      {/* Animated Glowing Liquid Glass Virtual Cursor Overlay */}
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
              {/* Click ripple */}
              {cursor.clicking && (
                <motion.span
                  initial={{ scale: 0.5, opacity: 0.9 }}
                  animate={{ scale: 2.3, opacity: 0 }}
                  transition={{ duration: 0.35 }}
                  className="absolute -inset-2 rounded-full border-2 border-sky-400 bg-sky-400/25"
                />
              )}
              {/* Glowing Liquid Glass Pointer */}
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-sky-400/90 to-blue-700/90 border border-white/80 shadow-[0_0_24px_rgba(14,165,233,0.75)] flex items-center justify-center text-white">
                <MousePointer2 className="w-4 h-4 fill-white" />
              </div>
              {cursor.label && (
                <div className="mt-2 ml-4 px-3 py-1 rounded-[22px] bg-slate-900/90 text-white text-[11px] font-medium whitespace-nowrap shadow-lg border border-sky-400/40">
                  {cursor.label}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top-Anchored Floating Liquid Glass AI Operations Drawer (NEVER anchored to bottom) */}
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
            className="fixed top-[72px] right-4 left-4 sm:left-auto z-[70] sm:w-[440px] max-h-[min(520px,calc(100vh-112px))] liquid-glass-strong rounded-[28px] flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="px-4 py-3.5 border-b border-slate-900/10 dark:border-sky-200/15 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-sky-500 to-blue-700 text-white flex items-center justify-center shrink-0 shadow-sm">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white truncate">
                    Wings AI Agent
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Virtual Cursor · Voice · Quote Automation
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
                  onClick={toggleLiveVoice}
                  title="Real-time Gemini Live Voice"
                  className={`h-8 px-2.5 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                    liveActive
                      ? 'bg-emerald-600 text-white'
                      : 'liquid-btn-ghost text-sky-800 dark:text-sky-200'
                  }`}
                >
                  <Radio className="w-3.5 h-3.5" />
                  <span>{liveActive ? 'Live' : 'Voice'}</span>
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

            {liveStatus && (
              <div className="px-4 py-2 bg-emerald-500/12 border-b border-emerald-500/25 text-[11px] text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2 shrink-0">
                <span className="truncate">{liveStatus}</span>
                {liveActive ? (
                  <button
                    type="button"
                    onClick={() => stopLiveVoice()}
                    className="font-semibold underline shrink-0 cursor-pointer"
                  >
                    End
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setLiveStatus('')}
                    aria-label="Dismiss voice notice"
                    className="font-semibold underline shrink-0 cursor-pointer"
                  >
                    Dismiss
                  </button>
                )}
              </div>
            )}

            {/* Quick Cursor Triggers & Interactive Picker Toggles */}
            <div className="px-4 py-2.5 border-b border-slate-900/10 dark:border-sky-200/15 flex items-center gap-1.5 overflow-x-auto shrink-0">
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

            {/* Scrollable Messages + Always-Open Responsive CRM/Catalog Picker Box */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-0">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'bg-sky-600 text-white shadow-sm'
                        : 'bg-white/80 dark:bg-slate-900/75 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-sky-300/15'
                    }`}
                  >
                    {m.text}
                  </div>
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
                  <span>Planning autonomous cursor actions…</span>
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
              className="p-3.5 border-t border-slate-900/10 dark:border-sky-200/15 flex items-center gap-2 shrink-0"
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
                placeholder="Tell the AI cursor what to build…"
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
