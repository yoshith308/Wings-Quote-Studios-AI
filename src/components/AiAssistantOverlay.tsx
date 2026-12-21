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
  ChevronDown,
  HelpCircle,
  ArrowRight,
  History,
  Plus,
  Trash2,
  Minus,
  Save,
  Download,
  QrCode,
  MessageSquare,
  Globe,
  Youtube,
  Mail,
  MessageCircle,
  ExternalLink,
  AlertTriangle,
  Layers,
  Tag,
  Move,
  Square,
  AudioLines,
} from 'lucide-react';
import type {
  CatalogItem,
  CursorAction,
  Customer,
  NavTab,
  NoteDraftPayload,
  Quotation,
  TemplatePreset,
  UserPointerContext,
  WebSearchCitation,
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
import {
  appendMessageToSession,
  createNewChatSession,
  deleteChatSession,
  formatFriendlyModelBadge,
  loadChatSessions,
  saveChatSessions,
  upsertChatSession,
  type AiChatMessage,
  type AiChatSession,
  type AiInlinePickerType,
} from '../utils/aiChatHistory';
import {
  captureLiveScreenSnapshot,
  executeUniversalUiSteps,
  type UniversalExecutionResult,
  type UniversalUiStep,
} from '../utils/universalDomAgent';
import {
  AI_VOICE_OPTIONS,
  DEFAULT_FEMALE_VOICE,
  DEFAULT_MALE_VOICE,
  detectVoiceSwitchIntent,
  formatVoiceSwitchConfirmation,
  getAiVoiceOption,
  loadSavedAiVoice,
  resolveRequestedAiVoice,
  saveAiVoice,
  type AiVoiceName,
} from '../utils/aiVoiceConfig';
import { LiveVoiceStage, type LiveVoiceLanguage } from './LiveVoiceStage';
import { LiquidGlassVoiceOrb } from './LiquidGlassVoiceOrb';
import {
  LIQUID_BUTTON_SPRING,
  LIQUID_DROPDOWN_VARIANTS,
  LIQUID_MODAL_SPRING,
} from '../utils/liquidModalMotion';

interface AiAssistantOverlayProps {
  open: boolean;
  onClose: () => void;
  activeTab: NavTab;
  activeQuotation?: Quotation;
  quotations?: Quotation[];
  customers: Customer[];
  catalogItems: CatalogItem[];
  presets: TemplatePreset[];
  onExecuteCursorAction: (action: CursorAction) => Promise<string | void> | string | void;
}

interface VirtualCursorState {
  visible: boolean;
  x: number;
  y: number;
  label: string;
  clicking: boolean;
}

const ONBOARDING_TIP_STORAGE_KEY = 'wings_ai_onboarding_tip_dismissed_v1';

const SALUTATION_QUICK_CHIPS = [
  { label: 'Dear Sir, (Default)', value: 'Dear Sir,' },
  { label: 'Dear Madam,', value: 'Dear Madam,' },
  { label: 'Dear Sir / Madam,', value: 'Dear Sir / Madam,' },
  { label: 'Dear Valued Partner,', value: 'Dear Valued Partner,' },
] as const;

const CATALOG_CATEGORY_CHIPS = [
  'Industrial Gloves',
  'Safety Gear',
  'Cotton & Knitted',
  'Nitrile & Coated',
  'Raw Materials',
  'Packaging',
  'General',
] as const;

const CATALOG_UNIT_CHIPS = [
  'Pair',
  'Dozen',
  'Box',
  'Pack',
  'Carton',
  'Kg',
  'Piece',
  'Set',
] as const;

function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function getRequiredBuilderSubTab(action: CursorAction): 'details' | 'items' | null {
  switch (action.type) {
    case 'select_crm':
    case 'set_manual_customer':
    case 'set_note_salutation':
    case 'set_note_subject':
    case 'set_note_body':
    case 'set_note_signoff':
    case 'set_commercial_terms':
    case 'create_formatted_note':
    case 'apply_note_draft':
      return 'details';
    case 'add_item':
    case 'remove_item':
    case 'toggle_item_prices':
      return 'items';
    default:
      return null;
  }
}

function getTargetSelector(action: CursorAction): string | null {
  switch (action.type) {
    case 'navigate': {
      const target = action.targetId === 'quotes' ? 'quotations' : action.targetId;
      return target ? `[data-cursor-target="nav-${target}"]` : null;
    }
    case 'switch_workspace_mode': {
      const m = (action.documentMode || action.targetId || 'quotation').toLowerCase();
      if (m === 'invoice') return '[data-ai-target="workspace-mode-invoice"]';
      if (m === 'note' || m === 'notice') return '[data-ai-target="workspace-mode-note"]';
      return '[data-ai-target="workspace-mode-quotation"]';
    }
    case 'select_crm':
      return '[data-cursor-target="builder-crm-select"], [data-ai-target="field-customer-name"]';
    case 'set_manual_customer':
      return '[data-ai-target="field-customer-name"]';
    case 'create_crm_client':
    case 'update_crm_client':
      return '[data-cursor-target="nav-crm"], [data-ai-target="crm-list"]';
    case 'create_catalog_item':
    case 'update_catalog_item':
      return '[data-cursor-target="nav-catalog"], [data-ai-target="catalog-list"]';
    case 'set_note_salutation':
      return '[data-ai-target="field-note-salutation"]';
    case 'set_note_subject':
      return '[data-ai-target="field-note-subject"]';
    case 'set_note_body':
      return '[data-ai-target="field-note-body"]';
    case 'set_note_signoff':
      return '[data-ai-target="field-note-signoff"]';
    case 'add_item':
    case 'remove_item':
    case 'toggle_item_prices':
      return '[data-ai-target="field-line-items"], [data-ai-target="tab-line-items"], [data-cursor-target="builder-add-item"]';
    case 'set_commercial_terms':
      if (action.commercialTerms?.validUntil) return '[data-ai-target="field-valid-until"]';
      return '[data-ai-target="field-payment-terms"], [data-ai-target="field-valid-until"]';
    case 'set_preset':
      return '[data-cursor-target="builder-preset-select"]';
    case 'toggle_drag_position_mode':
      return '[data-ai-target="btn-drag-position"], [data-testid="toggle-canvas-drag-mode"]';
    case 'reorder_a4_section': {
      const move = action.sectionMove || action.reorderSection;
      return move?.sourceSection
        ? `[data-ai-target="a4-section-${move.sourceSection}"], [data-ai-target="a4-live-preview"]`
        : '[data-ai-target="a4-live-preview"]';
    }
    case 'toggle_theme':
      return '[data-cursor-target="theme-toggle"]';
    case 'save_quote':
      return '[data-ai-target="btn-save-quote"], [data-cursor-target="builder-save"]';
    case 'open_export':
      return '[data-ai-target="btn-export-pdf"], [data-cursor-target="builder-export"]';
    case 'open_qr':
    case 'publish_qr_link':
      return '[data-ai-target="btn-share-qr"], [data-cursor-target="builder-qr"]';
    case 'open_saved_document':
    case 'delete_saved_document':
      return action.targetId
        ? `[data-quote-id="${action.targetId}"], [data-testid="saved-doc-row-${action.targetId}"], [data-cursor-target="nav-quotations"]`
        : '[data-cursor-target="nav-quotations"]';
    case 'create_formatted_note':
    case 'apply_note_draft':
      return '[data-ai-target="field-note-subject"], [data-ai-target="workspace-mode-note"], [data-cursor-target="nav-builder"]';
    case 'new_quotation':
      return '[data-ai-target="workspace-mode-quotation"], [data-cursor-target="nav-builder"]';
    case 'new_invoice':
      return '[data-ai-target="workspace-mode-invoice"], [data-cursor-target="nav-builder"]';
    default:
      return null;
  }
}

function findUiElementByTargetOrLabel(
  targetId?: string,
  uiLabel?: string
): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const drawer = document.querySelector('[data-testid="ai-cursor-drawer"]');
  const isOutsideDrawer = (el: Element | null): el is HTMLElement =>
    Boolean(el && el instanceof HTMLElement && (!drawer || !drawer.contains(el)));

  const cleanTarget = (targetId || '').trim();
  if (cleanTarget) {
    const safeAttr = cleanTarget.replace(/"/g, '');
    const directSelectors = [
      `[data-ai-target="${safeAttr}"]`,
      `[data-cursor-target="${safeAttr}"]`,
      `[data-testid="${safeAttr}"]`,
      `[data-quote-id="${safeAttr}"]`,
      `[data-crm-id="${safeAttr}"]`,
      `[data-catalog-id="${safeAttr}"]`,
    ];
    for (const sel of directSelectors) {
      const hit = document.querySelector(sel);
      if (isOutsideDrawer(hit)) return hit;
    }
  }

  const needle = (uiLabel || cleanTarget).trim().toLowerCase();
  if (!needle) return null;

  const candidates = Array.from(
    document.querySelectorAll('button, a, [role="tab"], [role="button"], select, input, label')
  );
  let partialMatch: HTMLElement | null = null;
  for (const el of candidates) {
    if (!isOutsideDrawer(el)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    const aria = (el.getAttribute('aria-label') || '').trim().toLowerCase();
    const title = (el.getAttribute('title') || '').trim().toLowerCase();
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (aria === needle || title === needle || text === needle) {
      return el;
    }
    if (!partialMatch && (aria.includes(needle) || title.includes(needle) || text.includes(needle))) {
      partialMatch = el;
    }
  }
  return partialMatch;
}

function flashHighlightElement(el: Element | null) {
  if (!el || !(el instanceof HTMLElement)) return;
  el.classList.add('ring-2', 'ring-sky-500/60', 'ring-offset-1');
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    try {
      el.focus({ preventScroll: true });
    } catch {
      // ignore
    }
  }
  window.setTimeout(() => {
    el.classList.remove('ring-2', 'ring-sky-500/60', 'ring-offset-1');
  }, 950);
}

function formatRelativeTimestamp(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.round(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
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

function renderFormattedDraftBody(body: string): React.ReactNode {
  const blocks = body
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  return blocks.map((block, bIdx) => {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const isBulletList = lines.every((l) => /^[-•*]\s+/.test(l));
    if (isBulletList) {
      return (
        <ul
          key={bIdx}
          className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-700 dark:text-slate-200"
        >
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
            <p
              key={lIdx}
              className="text-[11px] leading-relaxed text-slate-700 dark:text-slate-200"
            >
              {renderInlineBold(line)}
            </p>
          );
        })}
      </div>
    );
  });
}

export const AiAssistantOverlay: React.FC<AiAssistantOverlayProps> = ({
  open,
  onClose,
  activeTab,
  activeQuotation,
  quotations = [],
  customers,
  catalogItems,
  presets,
  onExecuteCursorAction,
}) => {
  // Persistent Multi-Thread Chat History (localStorage: wings_ai_chat_sessions_v1)
  const [sessions, setSessions] = useState<AiChatSession[]>(() => {
    const stored = loadChatSessions();
    if (stored.length > 0) return stored;
    const initial = createNewChatSession();
    saveChatSessions([initial]);
    return [initial];
  });
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    const stored = loadChatSessions();
    return stored[0]?.id || '';
  });
  const [historyOpen, setHistoryOpen] = useState(false);

  const activeSession = useMemo(() => {
    const found = sessions.find((s) => s.id === activeSessionId);
    return found || sessions[0] || createNewChatSession();
  }, [activeSessionId, sessions]);

  useEffect(() => {
    if (!activeSessionId && sessions[0]) {
      setActiveSessionId(sessions[0].id);
    }
  }, [activeSessionId, sessions]);

  const messages = activeSession.messages;

  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [highThinking, setHighThinking] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);

  // Clean high-contrast native CSS Apple Clear Liquid Glass Quick Guide popover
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
      // ignore
    }
  }, []);

  const toggleOnboardingTip = useCallback(() => {
    setShowOnboardingTip((prev) => {
      const next = !prev;
      try {
        if (next) window.localStorage.removeItem(ONBOARDING_TIP_STORAGE_KEY);
        else window.localStorage.setItem(ONBOARDING_TIP_STORAGE_KEY, '1');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  // BYOK Custom Model Switcher (synced with SettingsView via localStorage + custom event)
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

  // Inline conversational picker state (ONLY shown inside triggered assistant messages)
  const [crmSearch, setCrmSearch] = useState('');
  const [showNewClientInline, setShowNewClientInline] = useState(false);
  const [newClientName, setNewClientName] = useState('');
  const [newClientContact, setNewClientContact] = useState('');
  const [newClientAddress, setNewClientAddress] = useState('');
  const [newClientSaveCrm, setNewClientSaveCrm] = useState(false);
  const [customSalutation, setCustomSalutation] = useState('');
  const [customCategoryInput, setCustomCategoryInput] = useState('');
  const [customUnitInput, setCustomUnitInput] = useState('');
  const [optionalItemsExpanded, setOptionalItemsExpanded] = useState(false);
  const [itemSearch, setItemSearch] = useState('');
  const [selectedItemQtys, setSelectedItemQtys] = useState<Record<string, number>>({});
  const [webSearchMode, setWebSearchMode] = useState(false);

  // Real-time user pointer awareness & smooth continuous scroll refs
  const [userPointingBadge, setUserPointingBadge] = useState<UserPointerContext | null>(null);
  const userPointingAtRef = useRef<UserPointerContext | null>(null);
  const lastHoveredElRef = useRef<Element | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const scrollActiveRef = useRef(false);

  // Universal Screen-Aware Agent loop abort & live multi-step progress
  const agentLoopAbortRef = useRef(false);
  const [agentLoopStatus, setAgentLoopStatus] = useState<string>('');
  const [agentStepProgress, setAgentStepProgress] = useState<{
    current: number;
    total: number;
    label: string;
    completedCount: number;
  } | null>(null);

  // Dynamic AI Voice state (persisted in localStorage: wings_ai_voice_name)
  const [aiVoiceName, setAiVoiceName] = useState<AiVoiceName>(() => loadSavedAiVoice());
  const aiVoiceNameRef = useRef<AiVoiceName>(aiVoiceName);
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false);

  const handleSelectAiVoice = useCallback((nextVoice: AiVoiceName) => {
    setAiVoiceName(nextVoice);
    aiVoiceNameRef.current = nextVoice;
    saveAiVoice(nextVoice);
    setVoiceMenuOpen(false);
  }, []);

  // Live Voice Stage state (morphs cleanly between iOS 27 Top-Center Dynamic Island Orb & Full Stage without dropping session)
  const [liveOpen, setLiveOpen] = useState(false);
  const [livePresentation, setLivePresentation] = useState<'dynamic-island' | 'panel'>(
    'dynamic-island'
  );
  const [drawerCollapsedForLive, setDrawerCollapsedForLive] = useState(false);
  const [voiceLanguage, setVoiceLanguage] = useState<LiveVoiceLanguage>('auto');
  const [latestLiveNoteDraft, setLatestLiveNoteDraft] = useState<NoteDraftPayload | null>(null);
  const [latestLiveActions, setLatestLiveActions] = useState<CursorAction[]>([]);

  // Single-turn voice dictation in chat composer
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Virtual Cursor animation state
  const [cursor, setCursor] = useState<VirtualCursorState>({
    visible: false,
    x: 420,
    y: 88,
    label: '',
    clicking: false,
  });

  const stopContinuousScroll = useCallback(() => {
    scrollActiveRef.current = false;
    if (scrollRafRef.current !== null) {
      window.cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
  }, []);

  const startContinuousScroll = useCallback(
    (direction: 'down' | 'up', speed: 'slow' | 'normal' = 'slow') => {
      if (typeof window === 'undefined') return;
      stopContinuousScroll();
      scrollActiveRef.current = true;
      const pxPerSec = speed === 'normal' ? 135 : 46;
      const dirSign = direction === 'up' ? -1 : 1;
      let lastTs = performance.now();

      const step = (now: number) => {
        if (!scrollActiveRef.current) return;
        const dtSec = Math.min(0.1, Math.max(0.008, (now - lastTs) / 1000));
        lastTs = now;
        const deltaY = dirSign * pxPerSec * dtSec;
        const maxScroll = Math.max(
          0,
          document.documentElement.scrollHeight - window.innerHeight
        );
        const before = window.scrollY;
        window.scrollBy({ top: deltaY, behavior: 'auto' });
        const after = window.scrollY;
        if (
          (dirSign > 0 && after >= maxScroll - 2) ||
          (dirSign < 0 && after <= 2) ||
          (Math.abs(deltaY) >= 1 && Math.abs(after - before) < 0.1 && (after <= 1 || after >= maxScroll - 1))
        ) {
          stopContinuousScroll();
          return;
        }
        scrollRafRef.current = window.requestAnimationFrame(step);
      };
      scrollRafRef.current = window.requestAnimationFrame(step);
    },
    [stopContinuousScroll]
  );

  // Cancel continuous AI scrolling immediately on any manual user wheel/touch/key/click interaction
  useEffect(() => {
    if (!open) {
      stopContinuousScroll();
      return;
    }
    const cancelOnManual = () => {
      if (scrollActiveRef.current) stopContinuousScroll();
    };
    window.addEventListener('wheel', cancelOnManual, { passive: true });
    window.addEventListener('touchstart', cancelOnManual, { passive: true });
    window.addEventListener('keydown', cancelOnManual);
    return () => {
      window.removeEventListener('wheel', cancelOnManual);
      window.removeEventListener('touchstart', cancelOnManual);
      window.removeEventListener('keydown', cancelOnManual);
      stopContinuousScroll();
    };
  }, [open, stopContinuousScroll]);

  // Real-time throttled user pointer awareness (dwell > 600ms or wiggle/circle gesture)
  useEffect(() => {
    if (!open || typeof window === 'undefined') {
      userPointingAtRef.current = null;
      setUserPointingBadge(null);
      return;
    }
    let lastSampleAt = 0;
    let currentKey = '';
    let dwellStart = Date.now();
    let lastX = 0;
    let lastDxSign = 0;
    let flips: number[] = [];
    let highlightedEl: HTMLElement | null = null;

    const clearRing = () => {
      if (highlightedEl) {
        highlightedEl.classList.remove('ring-1', 'ring-sky-500/45');
        highlightedEl = null;
      }
    };

    const onPointerMove = (ev: PointerEvent) => {
      const now = Date.now();
      if (now - lastSampleAt < 150) return;
      lastSampleAt = now;

      const drawer = document.querySelector('[data-testid="ai-cursor-drawer"]');
      const rawTarget = document.elementFromPoint(ev.clientX, ev.clientY);
      if (
        !rawTarget ||
        (drawer && drawer.contains(rawTarget)) ||
        rawTarget.closest?.('[data-ai-overlay-root="true"]')
      ) {
        return;
      }
      lastHoveredElRef.current = rawTarget;

      const dx = ev.clientX - lastX;
      lastX = ev.clientX;
      const dxSign = dx > 5 ? 1 : dx < -5 ? -1 : 0;
      if (dxSign !== 0 && lastDxSign !== 0 && dxSign !== lastDxSign) {
        flips = [...flips.filter((t) => now - t < 1200), now];
      }
      if (dxSign !== 0) lastDxSign = dxSign;

      const quoteEl = rawTarget.closest('[data-quote-id]') as HTMLElement | null;
      const crmEl = rawTarget.closest('[data-crm-id]') as HTMLElement | null;
      const catalogEl = rawTarget.closest('[data-catalog-id]') as HTMLElement | null;
      const targetEl = rawTarget.closest('[data-ai-target], [data-cursor-target]') as HTMLElement | null;

      let nextCtx: UserPointerContext | null = null;
      let matchEl: HTMLElement | null = null;
      if (quoteEl) {
        matchEl = quoteEl;
        nextCtx = {
          type: 'quote',
          id: quoteEl.getAttribute('data-quote-id') || '',
          label: quoteEl.getAttribute('data-quote-label') || 'Saved Document',
        };
      } else if (crmEl) {
        matchEl = crmEl;
        nextCtx = {
          type: 'crm',
          id: crmEl.getAttribute('data-crm-id') || '',
          label: crmEl.getAttribute('data-crm-label') || 'CRM Client',
        };
      } else if (catalogEl) {
        matchEl = catalogEl;
        nextCtx = {
          type: 'catalog',
          id: catalogEl.getAttribute('data-catalog-id') || '',
          label: catalogEl.getAttribute('data-catalog-label') || 'Catalog Item',
        };
      } else if (targetEl) {
        matchEl = targetEl;
        const tid =
          targetEl.getAttribute('data-ai-target') ||
          targetEl.getAttribute('data-cursor-target') ||
          '';
        nextCtx = {
          type: 'section',
          id: tid,
          label:
            targetEl.getAttribute('aria-label') ||
            (targetEl.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60) ||
            tid,
        };
      }

      if (!nextCtx) return;
      const key = `${nextCtx.type}:${nextCtx.id}`;
      if (key !== currentKey) {
        currentKey = key;
        dwellStart = now;
        flips = [];
        clearRing();
      }
      const dwellMs = now - dwellStart;
      const gesture: 'hover' | 'dwell' | 'wiggle' =
        flips.length >= 3 ? 'wiggle' : dwellMs >= 600 ? 'dwell' : 'hover';

      const enriched: UserPointerContext = {
        ...nextCtx,
        dwellMs,
        gesture,
      };
      userPointingAtRef.current = enriched;

      if (
        (nextCtx.type === 'quote' || nextCtx.type === 'crm' || nextCtx.type === 'catalog') &&
        (gesture === 'dwell' || gesture === 'wiggle')
      ) {
        if (highlightedEl !== matchEl) {
          clearRing();
          highlightedEl = matchEl;
          highlightedEl?.classList.add('ring-1', 'ring-sky-500/45');
        }
        setUserPointingBadge(enriched);
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      clearRing();
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      const topX = typeof window !== 'undefined' ? Math.round(window.innerWidth * 0.5) : 480;
      setCursor({
        visible: true,
        x: topX,
        y: 86,
        label: 'AI Cursor Ready',
        clicking: false,
      });
    } else {
      setCursor((prev) => ({ ...prev, visible: false, clicking: false }));
      setLiveOpen(false);
    }
  }, [open]);

  // Keep refs synchronized for async multi-turn Live Voice calls
  const activeSessionRef = useRef<AiChatSession>(activeSession);
  const sessionsRef = useRef<AiChatSession[]>(sessions);
  const selectedModelIdRef = useRef<string>(selectedModelId);
  const customAiKeysRef = useRef<CustomAiProviderKey[]>(customAiKeys);
  const activeModelOptionRef = useRef(activeModelOption);
  const voiceLanguageRef = useRef<LiveVoiceLanguage>(voiceLanguage);
  const activeQuotationRef = useRef<Quotation | undefined>(activeQuotation);

  useEffect(() => {
    activeSessionRef.current = activeSession;
  }, [activeSession]);
  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);
  useEffect(() => {
    activeQuotationRef.current = activeQuotation;
  }, [activeQuotation]);
  useEffect(() => {
    selectedModelIdRef.current = selectedModelId;
  }, [selectedModelId]);
  useEffect(() => {
    customAiKeysRef.current = customAiKeys;
  }, [customAiKeys]);
  useEffect(() => {
    activeModelOptionRef.current = activeModelOption;
  }, [activeModelOption]);
  useEffect(() => {
    voiceLanguageRef.current = voiceLanguage;
  }, [voiceLanguage]);

  const feedEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, busy]);

  const activeItems = useMemo(
    () => catalogItems.filter((item) => !item.deleted),
    [catalogItems]
  );

  const filteredCustomers = useMemo(() => {
    const q = crmSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.businessName.toLowerCase().includes(q) ||
        c.contactPerson.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q)
    );
  }, [customers, crmSearch]);

  const filteredItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    if (!q) return activeItems;
    return activeItems.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
    );
  }, [activeItems, itemSearch]);

  const commitMessage = useCallback((msg: AiChatMessage) => {
    const updatedSession = appendMessageToSession(activeSessionRef.current, msg);
    const nextSessions = upsertChatSession(sessionsRef.current, updatedSession);
    activeSessionRef.current = updatedSession;
    sessionsRef.current = nextSessions;
    setSessions(nextSessions);
    setActiveSessionId(updatedSession.id);
    saveChatSessions(nextSessions);
    return updatedSession;
  }, []);

  const handleStartNewChat = useCallback(() => {
    const fresh = createNewChatSession(
      activeModelOption?.label || 'Wings Gemini',
      activeModelOption?.providerLabel || 'Wings Built-In'
    );
    const nextSessions = upsertChatSession(sessionsRef.current, fresh);
    activeSessionRef.current = fresh;
    sessionsRef.current = nextSessions;
    setSessions(nextSessions);
    setActiveSessionId(fresh.id);
    saveChatSessions(nextSessions);
    setHistoryOpen(false);
    setCrmSearch('');
    setItemSearch('');
    setSelectedItemQtys({});
    setLatestLiveNoteDraft(null);
    setLatestLiveActions([]);
  }, [activeModelOption]);

  const handleSelectSession = useCallback((sessionId: string) => {
    const found = sessionsRef.current.find((s) => s.id === sessionId);
    if (!found) return;
    activeSessionRef.current = found;
    setActiveSessionId(found.id);
    setHistoryOpen(false);
    setCrmSearch('');
    setItemSearch('');
    setSelectedItemQtys({});
  }, []);

  const handleDeleteSession = useCallback(
    (sessionId: string) => {
      const remaining = deleteChatSession(sessionsRef.current, sessionId);
      if (remaining.length === 0) {
        const fresh = createNewChatSession(
          activeModelOption?.label || 'Wings Gemini',
          activeModelOption?.providerLabel || 'Wings Built-In'
        );
        sessionsRef.current = [fresh];
        activeSessionRef.current = fresh;
        setSessions([fresh]);
        setActiveSessionId(fresh.id);
        saveChatSessions([fresh]);
        return;
      }
      sessionsRef.current = remaining;
      setSessions(remaining);
      saveChatSessions(remaining);
      if (activeSessionRef.current.id === sessionId) {
        activeSessionRef.current = remaining[0];
        setActiveSessionId(remaining[0].id);
      }
    },
    [activeModelOption]
  );

  const speakOptionalChatReply = useCallback(
    async (text: string, overrideVoice?: AiVoiceName) => {
      if (!autoSpeak || !text.trim()) return;
      try {
        const resp = await authFetch('/api/ai/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: text.slice(0, 1200),
            voiceName: overrideVoice || aiVoiceNameRef.current,
            language: voiceLanguage,
          }),
        });
        if (!resp.ok) return;
        const data = (await resp.json()) as { audioDataUrl?: string };
        if (data.audioDataUrl) {
          const audio = new Audio(data.audioDataUrl);
          await audio.play().catch(() => {});
        }
      } catch {
        // Ignore audio errors
      }
    },
    [autoSpeak, voiceLanguage]
  );

  const buildActiveDocumentContext = useCallback(() => {
    const q = activeQuotationRef.current;
    if (!q) return null;
    const mode = q.payload.documentMode || 'quotation';
    return {
      documentMode: mode,
      quoteNumber: q.quoteNumber,
      customerName: q.payload.customerName || '',
      customerId: q.customerId || '',
      lineItemsCount: q.payload.lineItems.length,
      lineItemsSummary: q.payload.lineItems.slice(0, 10).map((li) => ({
        name: li.name,
        sku: li.sku,
        quantity: li.quantity,
      })),
      noteSalutation: q.payload.noteSalutation || '',
      noteSubject: q.payload.noteSubject || '',
      hasNoteBody: Boolean(q.payload.noteBody?.trim()),
      noteSignOff: q.payload.noteSignOff || '',
      showItemPrices: q.payload.presetOverrides?.showItemUnitPrice !== false,
      validUntil: q.payload.validUntil || '',
      vatEnabled: q.payload.vatEnabled,
      taxRatePercent: q.payload.taxRatePercent,
      globalDiscountPercent: q.payload.globalDiscountPercent,
    };
  }, []);

  const runVirtualCursorSequence = useCallback(
    async (actions: CursorAction[]): Promise<{ appliedSummary: string }> => {
      if (!actions.length) return { appliedSummary: 'No actions executed.' };
      const startX = typeof window !== 'undefined' ? window.innerWidth * 0.52 : 460;
      const startY = 88;
      setCursor({
        visible: true,
        x: startX,
        y: startY,
        label: 'Initializing cursor…',
        clicking: false,
      });

      const scrollAndMeasureCenter = async (
        el: Element | null
      ): Promise<{ x: number; y: number } | null> => {
        if (!el || typeof window === 'undefined') return null;
        try {
          el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        } catch {
          // ignore
        }
        await new Promise((r) => setTimeout(r, 220));
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        return {
          x: Math.max(18, Math.min(window.innerWidth - 36, rect.left + rect.width / 2)),
          y: Math.max(18, Math.min(window.innerHeight - 36, rect.top + rect.height / 2)),
        };
      };

      const glideAndClickSelector = async (selector: string | null, label: string) => {
        let targetX = typeof window !== 'undefined' ? window.innerWidth * 0.42 : 420;
        let targetY = typeof window !== 'undefined' ? window.innerHeight * 0.34 : 260;
        let foundEl: Element | null = null;

        if (selector && typeof document !== 'undefined') {
          foundEl = document.querySelector(selector);
          const center = await scrollAndMeasureCenter(foundEl);
          if (center) {
            targetX = center.x;
            targetY = center.y;
          }
        }

        setCursor({
          visible: true,
          x: targetX,
          y: targetY,
          label,
          clicking: false,
        });

        await new Promise((r) => setTimeout(r, 260));
        setCursor((prev) => ({ ...prev, clicking: true }));
        flashHighlightElement(foundEl);
        await new Promise((r) => setTimeout(r, 170));
        setCursor((prev) => ({ ...prev, clicking: false }));
      };

      const summaries: string[] = [];

      for (const action of actions) {
        // 1. Smooth continuous page scrolling (down | up | stop | to_top | to_bottom)
        if (action.type === 'scroll_page') {
          const dir = action.scrollConfig?.direction || action.direction || 'down';
          const rawSpd = action.scrollConfig?.speed || action.speed;
          const spd = rawSpd === 'normal' ? 'normal' : 'slow';
          if (dir === 'stop') {
            stopContinuousScroll();
            summaries.push('Stopped scrolling');
          } else if (dir === 'to_top') {
            stopContinuousScroll();
            window.scrollTo({ top: 0, behavior: 'smooth' });
            summaries.push('Scrolled to top');
          } else if (dir === 'to_bottom') {
            stopContinuousScroll();
            window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
            summaries.push('Scrolled to bottom');
          } else {
            startContinuousScroll(dir === 'up' ? 'up' : 'down', spd);
            summaries.push(`Scrolling ${dir} (${spd})`);
          }
          continue;
        }

        // 2. Universal DOM button / control clicker
        if (action.type === 'click_ui_element') {
          const foundEl = findUiElementByTargetOrLabel(action.targetId, action.uiLabel);
          if (foundEl) {
            const center = await scrollAndMeasureCenter(foundEl);
            if (center) {
              setCursor({
                visible: true,
                x: center.x,
                y: center.y,
                label: action.label || `Clicking ${action.uiLabel || action.targetId || 'control'}`,
                clicking: false,
              });
              await new Promise((r) => setTimeout(r, 260));
              setCursor((prev) => ({ ...prev, clicking: true }));
              flashHighlightElement(foundEl);
              foundEl.click();
              await new Promise((r) => setTimeout(r, 190));
              setCursor((prev) => ({ ...prev, clicking: false }));
              summaries.push(action.label || `Clicked ${action.uiLabel || action.targetId}`);
            }
          } else {
            summaries.push(`Control "${action.uiLabel || action.targetId || ''}" not currently visible`);
          }
          continue;
        }

        // 3. Visual Drag & Position section reordering animation on A4 Preview
        const reorderPayload = action.sectionMove || action.reorderSection;
        if (action.type === 'reorder_a4_section' && reorderPayload?.sourceSection) {
          const srcEl = document.querySelector(
            `[data-ai-target="a4-section-${reorderPayload.sourceSection}"]`
          );
          const dstEl = reorderPayload.targetSection
            ? document.querySelector(
                `[data-ai-target="a4-section-${reorderPayload.targetSection}"]`
              )
            : document.querySelector('[data-ai-target="a4-live-preview"]');

          const srcCenter = await scrollAndMeasureCenter(srcEl);
          if (srcCenter) {
            setCursor({
              visible: true,
              x: srcCenter.x,
              y: srcCenter.y,
              label: `Grabbing ${reorderPayload.sourceSection}…`,
              clicking: false,
            });
            await new Promise((r) => setTimeout(r, 240));
            setCursor((prev) => ({ ...prev, clicking: true }));
            flashHighlightElement(srcEl);
            await new Promise((r) => setTimeout(r, 160));
          }

          const dstCenter = await scrollAndMeasureCenter(dstEl);
          if (dstCenter) {
            setCursor({
              visible: true,
              x: dstCenter.x,
              y: dstCenter.y,
              label: action.label || `Moving ${reorderPayload.sourceSection}`,
              clicking: true,
            });
            await new Promise((r) => setTimeout(r, 340));
          }

          const execRes = await Promise.resolve(onExecuteCursorAction(action));
          summaries.push(
            typeof execRes === 'string' && execRes.trim()
              ? execRes.trim()
              : action.label || 'Reordered A4 layout section'
          );
          flashHighlightElement(dstEl);
          await new Promise((r) => setTimeout(r, 160));
          setCursor((prev) => ({ ...prev, clicking: false }));
          continue;
        }

        if (action.type === 'set_ai_voice') {
          const resolvedVoice = resolveRequestedAiVoice({
            voiceName: action.voiceName || action.value || action.targetId,
            gender: action.voiceGender,
          });
          if (resolvedVoice) {
            handleSelectAiVoice(resolvedVoice);
            summaries.push(formatVoiceSwitchConfirmation(resolvedVoice, voiceLanguageRef.current));
          } else {
            summaries.push('Requested AI voice was not recognized.');
          }
          continue;
        }

        const subTabNeeded = getRequiredBuilderSubTab(action);
        if (subTabNeeded && typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('wings:builder-subtab', { detail: { subTab: subTabNeeded } })
          );
          await new Promise((r) => setTimeout(r, 90));
        }

        const isFullNoteApply =
          action.type === 'create_formatted_note' || action.type === 'apply_note_draft';

        if (isFullNoteApply) {
          const execRes = await Promise.resolve(onExecuteCursorAction(action));
          if (typeof execRes === 'string' && execRes.trim()) {
            summaries.push(execRes.trim());
          } else {
            summaries.push(action.label || 'Applied Official Note');
          }
          await new Promise((r) => setTimeout(r, 140));
          await glideAndClickSelector('[data-ai-target="field-note-subject"]', 'Setting Note Subject');
          await glideAndClickSelector(
            '[data-ai-target="field-note-salutation"]',
            'Setting Salutation'
          );
          await glideAndClickSelector('[data-ai-target="field-note-body"]', 'Pasting Formal English Body');
          await glideAndClickSelector('[data-ai-target="field-note-signoff"]', 'Setting Sign-Off');
          await glideAndClickSelector('[data-ai-target="a4-live-preview"]', 'Updated Live A4 Note');
          continue;
        }

        const selector = getTargetSelector(action);
        let targetX = typeof window !== 'undefined' ? window.innerWidth * 0.44 : 420;
        let targetY = typeof window !== 'undefined' ? window.innerHeight * 0.35 : 260;
        let foundEl: Element | null = null;

        if (selector && typeof document !== 'undefined') {
          foundEl = document.querySelector(selector);
          const center = await scrollAndMeasureCenter(foundEl);
          if (center) {
            targetX = center.x;
            targetY = center.y;
          }
        }

        setCursor({
          visible: true,
          x: targetX,
          y: targetY,
          label: action.label || action.type,
          clicking: false,
        });

        await new Promise((r) => setTimeout(r, 270));
        setCursor((prev) => ({ ...prev, clicking: true }));
        const execRes = await Promise.resolve(onExecuteCursorAction(action));
        if (typeof execRes === 'string' && execRes.trim()) {
          summaries.push(execRes.trim());
        } else {
          summaries.push(action.label || action.type);
        }
        flashHighlightElement(foundEl);
        await new Promise((r) => setTimeout(r, 180));
        setCursor((prev) => ({ ...prev, clicking: false }));
        await new Promise((r) => setTimeout(r, 90));
      }

      setTimeout(() => {
        setCursor((prev) => ({ ...prev, visible: false }));
      }, 650);

      return { appliedSummary: summaries.join('; ') || 'Workspace updated.' };
    },
    [handleSelectAiVoice, onExecuteCursorAction, startContinuousScroll, stopContinuousScroll]
  );

  const handleStopAgent = useCallback(() => {
    agentLoopAbortRef.current = true;
    stopContinuousScroll();
    setAgentLoopStatus('Stopping…');
    setAgentStepProgress(null);
    setCursor((prev) => ({ ...prev, visible: false, clicking: false }));
  }, [stopContinuousScroll]);

  const runUniversalControlSteps = useCallback(
    async (steps: UniversalUiStep[]): Promise<UniversalExecutionResult> => {
      const execResult = await executeUniversalUiSteps(steps, {
        hoveredElement: lastHoveredElRef.current,
        shouldAbort: () => agentLoopAbortRef.current,
        onCursorMove: ({ x, y, label, clicking }) => {
          setCursor({
            visible: true,
            x,
            y,
            label,
            clicking: Boolean(clicking),
          });
        },
        onStepStart: (step, idx) => {
          const stepTitle =
            step.label ||
            `${step.action}${'elementId' in step && step.elementId ? ` [${step.elementId}]` : ''}`;
          setAgentLoopStatus(`Step ${idx + 1} of ${steps.length} · ${stepTitle}`);
          setAgentStepProgress({
            current: idx + 1,
            total: steps.length,
            label: stepTitle,
            completedCount: idx,
          });
        },
      });
      if (execResult.ok && steps.length > 0) {
        const lastStep = steps[steps.length - 1];
        const lastTitle = lastStep?.label || lastStep?.action || 'Completed';
        setAgentStepProgress({
          current: steps.length,
          total: steps.length,
          label: `${lastTitle} ✓`,
          completedCount: steps.length,
        });
      }
      window.setTimeout(() => {
        setCursor((prev) => ({ ...prev, visible: false, clicking: false }));
      }, 650);
      return execResult;
    },
    []
  );

  const sendMessage = useCallback(
    async (
      overrideText?: string,
      opts?: { fromLiveVoice?: boolean; liveLanguage?: LiveVoiceLanguage }
    ): Promise<{ replyText: string }> => {
      const text = (overrideText ?? input).trim();
      if (!text) return { replyText: '' };
      if (busy && !opts?.fromLiveVoice) return { replyText: '' };

      const userMsg: AiChatMessage = {
        id: `u_${Date.now()}`,
        role: 'user',
        text,
        createdAt: new Date().toISOString(),
        viaLiveVoice: Boolean(opts?.fromLiveVoice),
      };
      const updatedAfterUser = commitMessage(userMsg);
      if (!opts?.fromLiveVoice) {
        setInput('');
      }

      // Instant deterministic voice-switch command handler (Sinhala / Singlish / English)
      const directVoiceIntent = detectVoiceSwitchIntent(text);
      if (directVoiceIntent && text.length <= 120) {
        handleSelectAiVoice(directVoiceIntent.voiceName);
        const replyText = formatVoiceSwitchConfirmation(
          directVoiceIntent.voiceName,
          /[\u0D80-\u0DFF]/.test(text) ? 'si-LK' : opts?.liveLanguage || voiceLanguageRef.current
        );
        commitMessage({
          id: `a_voice_${Date.now()}`,
          role: 'assistant',
          text: replyText,
          createdAt: new Date().toISOString(),
          viaLiveVoice: Boolean(opts?.fromLiveVoice),
          modelLabel: `Voice · ${directVoiceIntent.voiceName}`,
        });
        if (!opts?.fromLiveVoice) {
          void speakOptionalChatReply(replyText, directVoiceIntent.voiceName);
        }
        return { replyText };
      }

      agentLoopAbortRef.current = false;
      setBusy(true);
      setAgentLoopStatus('Inspecting live screen…');
      setAgentStepProgress({
        current: 1,
        total: 1,
        label: 'Inspecting live screen…',
        completedCount: 0,
      });

      const MAX_AGENT_ITERATIONS = 15;
      const validPickers: AiInlinePickerType[] = [
        'select_crm',
        'select_salutation',
        'select_items',
        'select_optional_items',
        'select_category',
        'select_unit',
        'select_preset',
        'finish_document',
        'confirm_email_send',
        'confirm_whatsapp_share',
        'confirm_delete_document',
      ];

      try {
        const customHeaders = resolveActiveCustomAiHeaders(
          selectedModelIdRef.current,
          customAiKeysRef.current
        );

        let iteration = 0;
        let currentSnapshot = captureLiveScreenSnapshot({
          hoveredElement: lastHoveredElRef.current,
        });
        let agentLoopFeedback: {
          iteration: number;
          maxIterations: number;
          ok: boolean;
          summary: string;
          results: unknown[];
        } | null = null;
        const failedStepSignatureCounts = new Map<string, number>();
        let stalledBlockerReason = '';

        let finalReplyText =
          'I updated your request. Let me know the next step you would like to take.';
        let finalNoteDraft: NoteDraftPayload | null = null;
        let finalPendingAction: CursorAction | null = null;
        let finalCitations: WebSearchCitation[] = [];
        let finalInlinePicker: AiInlinePickerType | undefined = undefined;
        let finalFollowUpActions: CursorAction[] = [];
        let finalProviderUsed = 'wings-default';
        let finalModelUsed = activeModelOptionRef.current?.model;
        let finalFriendlyBadge = activeModelOptionRef.current?.label || 'Wings Gemini';
        let lastControlExecResult: UniversalExecutionResult | null = null;

        while (iteration < MAX_AGENT_ITERATIONS) {
          if (agentLoopAbortRef.current) break;
          iteration += 1;

          const passLabel =
            iteration === 1
              ? 'Planning autonomous workflow…'
              : `Pass ${iteration} of ${MAX_AGENT_ITERATIONS} · Re-observing screen…`;
          setAgentLoopStatus(passLabel);
          setAgentStepProgress({
            current: iteration,
            total: Math.max(iteration, 2),
            label: passLabel,
            completedCount: Math.max(0, iteration - 1),
          });

          const resp = await authFetch('/api/ai/chat', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...customHeaders,
            },
            body: JSON.stringify({
              messages: updatedAfterUser.messages
                .slice(-18)
                .map((m) => ({ role: m.role, text: m.text })),
              activeTab,
              activeDocumentContext: buildActiveDocumentContext(),
              liveScreenSnapshot: currentSnapshot.text,
              ...(agentLoopFeedback ? { agentLoopFeedback } : {}),
              userPointingAt: userPointingAtRef.current,
              webSearchMode: Boolean(webSearchMode && !opts?.fromLiveVoice),
              highThinking,
              voiceLanguage: opts?.liveLanguage || voiceLanguageRef.current,
              liveVoiceMode: Boolean(opts?.fromLiveVoice),
              savedQuotations: quotations.slice(0, 20).map((q) => ({
                id: q.id,
                quoteNumber: q.quoteNumber,
                documentMode: q.payload.documentMode || 'quotation',
                customerName: q.payload.customerName,
                total: q.grandTotal,
                currency: q.currency,
                publicShareId: q.publicShareId,
              })),
              customers: customers.map((c) => ({
                id: c.id,
                businessName: c.businessName,
                contactPerson: c.contactPerson,
                email: c.email,
                phone: c.phone,
                address: c.address,
              })),
              items: activeItems.map((i) => ({
                id: i.id,
                name: i.name,
                sku: i.sku,
                category: i.category,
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

          if (agentLoopAbortRef.current) break;

          const data = await readJsonResponse<{
            reply?: string;
            promptType?: 'none' | AiInlinePickerType;
            cursorActions?: CursorAction[];
            controlUiSteps?: UniversalUiStep[];
            needsFollowUp?: boolean;
            noteDraft?: NoteDraftPayload | null;
            pendingAction?: CursorAction | null;
            citations?: WebSearchCitation[];
            providerUsed?: string;
            modelUsed?: string;
            provider?: string;
            model?: string;
            error?: string;
          }>(resp, 'AI assistant could not process your request');

          finalReplyText =
            data.reply ||
            data.error ||
            'I updated your request. Let me know the next step you would like to take.';

          finalNoteDraft =
            data.noteDraft && typeof data.noteDraft === 'object' && data.noteDraft.body
              ? data.noteDraft
              : finalNoteDraft;
          finalPendingAction =
            data.pendingAction && typeof data.pendingAction === 'object' && data.pendingAction.type
              ? data.pendingAction
              : null;
          finalCitations = Array.isArray(data.citations)
            ? data.citations.filter((c) => c && typeof c.url === 'string' && isSafeExternalUrl(c.url))
            : [];

          finalProviderUsed = data.providerUsed || data.provider || 'wings-default';
          finalModelUsed = data.modelUsed || data.model || activeModelOptionRef.current?.model;
          finalFriendlyBadge = formatFriendlyModelBadge(
            finalProviderUsed,
            finalModelUsed,
            activeModelOptionRef.current?.label
          );

          const rawActions = Array.isArray(data.cursorActions) ? data.cursorActions : [];
          const normalizedActions: CursorAction[] = rawActions.map((act) => {
            if (
              (act.type === 'create_formatted_note' || act.type === 'apply_note_draft') &&
              !act.noteDraft &&
              finalNoteDraft
            ) {
              return { ...act, noteDraft: finalNoteDraft };
            }
            return act;
          });
          const controlUiSteps = Array.isArray(data.controlUiSteps) ? data.controlUiSteps : [];

          finalInlinePicker =
            data.promptType && validPickers.includes(data.promptType as AiInlinePickerType)
              ? (data.promptType as AiInlinePickerType)
              : undefined;

          if (finalInlinePicker === 'select_crm') {
            setCrmSearch('');
            setShowNewClientInline(false);
          }
          if (finalInlinePicker === 'select_items' || finalInlinePicker === 'select_optional_items') {
            setItemSearch('');
            setOptionalItemsExpanded(finalInlinePicker === 'select_items');
          }
          if (finalInlinePicker === 'select_salutation') {
            setCustomSalutation('');
          }
          if (finalInlinePicker === 'select_category') {
            setCustomCategoryInput('');
          }
          if (finalInlinePicker === 'select_unit') {
            setCustomUnitInput('');
          }

          const currentMode = activeQuotationRef.current?.payload.documentMode || 'quotation';
          const saveLabel =
            currentMode === 'note'
              ? 'Save Note'
              : currentMode === 'invoice'
                ? 'Save Invoice'
                : 'Save Quotation';

          finalFollowUpActions = [];
          if (
            finalInlinePicker === 'finish_document' ||
            (normalizedActions.some(
              (a) =>
                a.type === 'add_item' ||
                a.type === 'set_commercial_terms' ||
                a.type === 'set_note_signoff'
            ) &&
              !finalInlinePicker)
          ) {
            finalFollowUpActions.push(
              { type: 'save_quote', label: saveLabel },
              { type: 'open_export', label: 'Export PDF' },
              { type: 'publish_qr_link', label: 'Publish Live QR' }
            );
          }

          let cursorSummary = '';
          if (normalizedActions.length > 0 && !agentLoopAbortRef.current) {
            const firstLabel = normalizedActions[0]?.label || normalizedActions[0]?.type || 'Updating workspace';
            setAgentLoopStatus(
              `Step ${iteration} · ${firstLabel}${normalizedActions.length > 1 ? ` (+${normalizedActions.length - 1})` : ''}`
            );
            setAgentStepProgress({
              current: iteration,
              total: Math.max(iteration, normalizedActions.length),
              label: firstLabel,
              completedCount: Math.max(0, iteration - 1),
            });
            const res = await runVirtualCursorSequence(normalizedActions);
            cursorSummary = res.appliedSummary;
          }

          let stepExecResult: UniversalExecutionResult | null = null;
          if (controlUiSteps.length > 0 && !agentLoopAbortRef.current) {
            stepExecResult = await runUniversalControlSteps(controlUiSteps);
            lastControlExecResult = stepExecResult;
          }

          // Smart stall/loop detection: stop cleanly if the exact same failing step signature repeats twice
          if (stepExecResult && !stepExecResult.ok && !stepExecResult.aborted) {
            for (const r of stepExecResult.results) {
              if (!r.ok) {
                const sig = `${r.action}|${r.elementId || ''}|${(r.error || '').slice(0, 80)}`;
                const nextCount = (failedStepSignatureCounts.get(sig) || 0) + 1;
                failedStepSignatureCounts.set(sig, nextCount);
                if (nextCount >= 2) {
                  stalledBlockerReason = r.error || `${r.action} failed repeatedly`;
                  break;
                }
              }
            }
          }

          if (stalledBlockerReason) {
            break;
          }

          const didAct = normalizedActions.length > 0 || controlUiSteps.length > 0;
          const hadStepFailure = Boolean(stepExecResult && !stepExecResult.ok && !stepExecResult.aborted);
          const wantsFollowUp = Boolean(data.needsFollowUp || hadStepFailure);
          const canContinue =
            !agentLoopAbortRef.current &&
            didAct &&
            wantsFollowUp &&
            iteration < MAX_AGENT_ITERATIONS &&
            !finalInlinePicker &&
            !finalPendingAction;

          if (!canContinue) {
            break;
          }

          // Re-observe fresh DOM state after action execution and loop back for the next step
          currentSnapshot = stepExecResult
            ? stepExecResult.updatedScreen
            : captureLiveScreenSnapshot({ hoveredElement: lastHoveredElRef.current });

          agentLoopFeedback = {
            iteration,
            maxIterations: MAX_AGENT_ITERATIONS,
            ok: stepExecResult ? stepExecResult.ok : true,
            summary: [cursorSummary, stepExecResult?.summary].filter(Boolean).join(' | '),
            results: stepExecResult?.results || [],
          };
        }

        // Strict honesty safeguard: never claim silent success if a DOM step failed, stalled, or user stopped
        if (agentLoopAbortRef.current) {
          finalReplyText = 'Stopped at your request before completing further UI steps.';
        } else if (stalledBlockerReason) {
          finalReplyText = `${finalReplyText}\n\nPaused automatically to avoid repeating a blocked step (${stalledBlockerReason}).`;
        } else if (lastControlExecResult && !lastControlExecResult.ok) {
          const failedNotes = lastControlExecResult.results
            .filter((r) => !r.ok)
            .map((r) => r.error || `${r.action} failed`)
            .join('; ');
          if (
            failedNotes &&
            !finalReplyText.toLowerCase().includes('could not') &&
            !finalReplyText.toLowerCase().includes('failed')
          ) {
            finalReplyText = `${finalReplyText}\n\nNote: One or more screen steps could not be verified (${failedNotes}).`;
          }
        }

        const assistantMsg: AiChatMessage = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: finalReplyText,
          createdAt: new Date().toISOString(),
          viaLiveVoice: Boolean(opts?.fromLiveVoice),
          noteDraft: finalNoteDraft,
          pendingAction: finalPendingAction,
          citations: finalCitations.length > 0 ? finalCitations : undefined,
          inlinePicker: finalInlinePicker,
          inlineActions: finalFollowUpActions.length > 0 ? finalFollowUpActions : undefined,
          providerUsed: finalProviderUsed,
          modelUsed: finalModelUsed,
          modelLabel: finalFriendlyBadge,
        };
        commitMessage(assistantMsg);

        if (opts?.fromLiveVoice) {
          if (finalNoteDraft) setLatestLiveNoteDraft(finalNoteDraft);
          if (finalFollowUpActions.length > 0) setLatestLiveActions(finalFollowUpActions);
        }

        if (!opts?.fromLiveVoice) {
          void speakOptionalChatReply(finalReplyText);
        }

        return { replyText: finalReplyText };
      } catch (err) {
        const errDetail =
          err instanceof Error && err.message
            ? err.message
            : 'Could not reach the AI service right now.';
        const assistantErr: AiChatMessage = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: `${errDetail} You can retry or switch models using the selector above.`,
          createdAt: new Date().toISOString(),
          viaLiveVoice: Boolean(opts?.fromLiveVoice),
          modelLabel: activeModelOptionRef.current?.label || 'Wings Gemini',
        };
        commitMessage(assistantErr);
        return { replyText: errDetail };
      } finally {
        setBusy(false);
        setAgentLoopStatus('');
        setAgentStepProgress(null);
      }
    },
    [
      activeItems,
      activeTab,
      buildActiveDocumentContext,
      busy,
      commitMessage,
      customers,
      handleSelectAiVoice,
      highThinking,
      input,
      presets,
      quotations,
      runUniversalControlSteps,
      runVirtualCursorSequence,
      speakOptionalChatReply,
      webSearchMode,
    ]
  );

  const handlePasteNoteDraft = useCallback(
    async (draft: NoteDraftPayload) => {
      await runVirtualCursorSequence([
        {
          type: 'apply_note_draft',
          label: `Applying Official Note: ${draft.subject.slice(0, 32)}`,
          fresh: false,
          noteDraft: draft,
        },
      ]);
      setLiveOpen(false);
      void sendMessage(
        `I applied the Note draft "${draft.subject}" to the Note Workspace. Please continue to the next step.`
      );
    },
    [runVirtualCursorSequence, sendMessage]
  );

  // Step 1 -> Step 2 conversational handoff when selecting a CRM client inline
  const handlePickCrmClient = async (customer: Customer) => {
    await runVirtualCursorSequence([
      { type: 'navigate', targetId: 'builder', label: 'Opening Builder' },
      {
        type: 'select_crm',
        targetId: customer.id,
        label: `Selecting ${customer.businessName}`,
      },
    ]);
    await sendMessage(
      `I selected CRM client "${customer.businessName}" (ID: ${customer.id}). Please proceed to the next step.`
    );
  };

  // Step 1 -> Step 2 conversational handoff when adding a new manual recipient inline
  const handleSubmitManualClient = async () => {
    const cleanName = newClientName.trim();
    if (!cleanName) return;
    const cleanAddr = newClientAddress.trim();
    await runVirtualCursorSequence([
      { type: 'navigate', targetId: 'builder', label: 'Opening Builder' },
      {
        type: 'set_manual_customer',
        label: `Setting client: ${cleanName}`,
        customerData: {
          customerName: cleanName,
          customerContact: newClientContact.trim() || undefined,
          customerAddress: cleanAddr || undefined,
          saveToCrm: newClientSaveCrm,
        },
      },
    ]);
    setNewClientName('');
    setNewClientContact('');
    setNewClientAddress('');
    setNewClientSaveCrm(false);
    setShowNewClientInline(false);
    await sendMessage(
      `I entered new recipient "${cleanName}"${newClientContact.trim() ? ` (${newClientContact.trim()})` : ''}${cleanAddr ? ` at ${cleanAddr}` : ''}. Please proceed to the next step.`
    );
  };

  // Note Step 2 -> Step 3 conversational handoff when picking a Salutation chip or custom value
  const handlePickSalutation = async (salutationValue: string) => {
    const clean = salutationValue.trim() || 'Dear Sir,';
    await runVirtualCursorSequence([
      {
        type: 'set_note_salutation',
        value: clean,
        label: `Setting salutation: ${clean}`,
      },
    ]);
    setCustomSalutation('');
    await sendMessage(`I chose the salutation "${clean}". Please guide me to the next step.`);
  };

  // Step 2 / Step 4 -> Next step conversational handoff when adding selected catalog items inline
  const handleInsertPickedItems = async () => {
    const entries = Object.entries(selectedItemQtys).filter(([, qty]) => qty > 0);
    if (entries.length === 0) return;

    const actions: CursorAction[] = [
      { type: 'navigate', targetId: 'builder', label: 'Opening Builder' },
    ];
    const summaryParts: string[] = [];
    for (const [itemId, qty] of entries) {
      const found = activeItems.find((i) => i.id === itemId);
      const name = found?.name || 'Item';
      summaryParts.push(`${qty} × ${name}`);
      actions.push({
        type: 'add_item',
        targetId: itemId,
        quantity: qty,
        label: `Adding ${qty} × ${name}`,
      });
    }

    setSelectedItemQtys({});
    setOptionalItemsExpanded(false);
    await runVirtualCursorSequence(actions);
    await sendMessage(
      `I added these catalog items: ${summaryParts.join(', ')}. Please proceed to the next step.`
    );
  };

  // Note Step 4 -> Step 5 handoff when skipping optional items
  const handleSkipOptionalItems = async () => {
    setOptionalItemsExpanded(false);
    await sendMessage('No catalog items needed—skip items and move to sign-off and finishing.');
  };

  // Toggle prices visibility live on Note / Delivery Note
  const handleToggleItemPrices = async (showPrices: boolean) => {
    await runVirtualCursorSequence([
      {
        type: 'toggle_item_prices',
        showPrices,
        label: showPrices ? 'Showing item prices' : 'Hiding item prices',
      },
    ]);
  };

  // Single-turn Voice Dictation in composer (/api/ai/transcribe)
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
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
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
                language: voiceLanguage,
              }),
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
            commitMessage({
              id: `err_${Date.now()}`,
              role: 'assistant',
              text: `${errMsg} You can type your instruction directly below.`,
              createdAt: new Date().toISOString(),
              modelLabel: activeModelOption?.label || 'Wings Gemini',
            });
          }
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      commitMessage({
        id: `err_${Date.now()}`,
        role: 'assistant',
        text: 'Microphone access was denied. Enable microphone permissions to use voice commands.',
        createdAt: new Date().toISOString(),
        modelLabel: activeModelOption?.label || 'Wings Gemini',
      });
    }
  };

  // Floating Workspace card rendered inside LiveVoiceStage whenever a Formal Note Draft or Quote action is ready
  const liveFloatingCard = useMemo(() => {
    if (latestLiveNoteDraft) {
      return (
        <div className="rounded-2xl bg-white/92 dark:bg-slate-900/90 border border-sky-500/30 p-3 shadow-sm flex items-center justify-between gap-2.5">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300">
              Formal Note Ready
            </p>
            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
              {latestLiveNoteDraft.subject}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handlePasteNoteDraft(latestLiveNoteDraft)}
            className="liquid-btn-primary px-3 py-1.5 rounded-full text-[11px] font-semibold shrink-0 cursor-pointer inline-flex items-center gap-1"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Use as New Note</span>
          </button>
        </div>
      );
    }
    if (latestLiveActions.length > 0) {
      return (
        <div className="rounded-2xl bg-white/92 dark:bg-slate-900/90 border border-slate-900/10 dark:border-white/15 p-2.5 shadow-sm flex items-center justify-center gap-1.5 flex-wrap">
          {latestLiveActions.map((act, idx) => (
            <button
              key={`${act.type}_${idx}`}
              type="button"
              onClick={() => {
                setLiveOpen(false);
                void runVirtualCursorSequence([
                  { type: 'navigate', targetId: 'builder', label: 'Opening Builder' },
                  act,
                ]);
              }}
              className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-sky-600/12 text-sky-800 dark:text-sky-200 border border-sky-500/25 hover:bg-sky-600/20 cursor-pointer"
            >
              {act.label}
            </button>
          ))}
        </div>
      );
    }
    return undefined;
  }, [handlePasteNoteDraft, latestLiveActions, latestLiveNoteDraft, runVirtualCursorSequence]);

  const totalPickedCount = useMemo(
    () => Object.values(selectedItemQtys).filter((v) => v > 0).length,
    [selectedItemQtys]
  );

  return (
    <>
      {/* Pinpoint-Accurate Apple Clear Liquid Glass Virtual Cursor Overlay (MousePointer2 tip at 4px, 4px) */}
      <AnimatePresence>
        {cursor.visible && (
          <motion.div
            data-ai-overlay-root="true"
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{
              opacity: 1,
              scale: cursor.clicking ? 0.9 : 1,
              x: cursor.x,
              y: cursor.y,
            }}
            exit={{ opacity: 0, scale: 0.7 }}
            transition={{
              type: 'spring',
              stiffness: 290,
              damping: 26,
              mass: 0.65,
            }}
            className="fixed top-0 left-0 z-[100] pointer-events-none select-none"
          >
            <div
              data-testid="ai-virtual-cursor"
              className="relative -translate-x-[4px] -translate-y-[4px]"
            >
              {cursor.clicking && (
                <motion.span
                  initial={{ scale: 0.4, opacity: 0.85 }}
                  animate={{ scale: 2.3, opacity: 0 }}
                  transition={{ duration: 0.35 }}
                  className="absolute left-1 top-1 -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full border-2 border-sky-500/75 bg-sky-400/20"
                />
              )}
              <MousePointer2
                className="w-6 h-6 text-slate-900 dark:text-white fill-sky-500 drop-shadow-[0_3px_8px_rgba(15,23,42,0.35)]"
                strokeWidth={1.9}
              />
              {cursor.label && (
                <div className="mt-1 ml-4 px-3 py-1 rounded-[22px] bg-white/92 dark:bg-slate-900/92 backdrop-blur-md text-slate-900 dark:text-white text-[11px] font-semibold whitespace-nowrap shadow-lg border border-slate-900/12 dark:border-white/20">
                  {cursor.label}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Persistent Mounted Gemini 4 Live Voice Stage — morphs cleanly between Top-Center Dynamic Island Orb & Full Stage without ever dropping audio! */}
      <LiveVoiceStage
        open={liveOpen}
        mode="workspace"
        presentation={livePresentation}
        title="Wings AI Live"
        subtitle="Gemini 4 Live · Virtual Cursor Control"
        language={voiceLanguage}
        onChangeLanguage={setVoiceLanguage}
        voiceName={aiVoiceName}
        onChangeVoice={handleSelectAiVoice}
        drawerExpanded={open && !drawerCollapsedForLive}
        onToggleDrawer={() => {
          setLivePresentation('dynamic-island');
          setDrawerCollapsedForLive((prev) => !prev);
        }}
        onTogglePresentation={() => {
          setLivePresentation((prev) =>
            prev === 'dynamic-island' ? 'panel' : 'dynamic-island'
          );
          setDrawerCollapsedForLive(true);
        }}
        agentBusy={busy}
        agentProgressLabel={
          agentStepProgress
            ? `Step ${agentStepProgress.current} of ${agentStepProgress.total} · ${agentStepProgress.label}`
            : agentLoopStatus
        }
        onStopAgent={handleStopAgent}
        fetchLiveToken={async (lang, requestedVoice, recentContextSummary) => {
          const byokHeaders = resolveActiveCustomAiHeaders(selectedModelId, customAiKeys);
          const liveScreen = captureLiveScreenSnapshot({
            hoveredElement: lastHoveredElRef.current,
          });
          const resp = await authFetch('/api/ai/live-token', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(byokHeaders['x-byok-provider'] === 'gemini' ? byokHeaders : {}),
            },
            body: JSON.stringify({
              language: lang,
              voiceName: requestedVoice || aiVoiceNameRef.current,
              recentContextSummary,
              activeTab,
              activeDocumentContext: buildActiveDocumentContext(),
              liveScreenSnapshot: liveScreen.text,
              userPointingAt: userPointingAtRef.current,
              savedQuotations: quotations.slice(0, 15).map((q) => ({
                id: q.id,
                quoteNumber: q.quoteNumber,
                documentMode: q.payload.documentMode || 'quotation',
                customerName: q.payload.customerName,
                total: q.grandTotal,
              })),
              customers: customers.slice(0, 25).map((c) => ({
                id: c.id,
                businessName: c.businessName,
                contactPerson: c.contactPerson,
                email: c.email,
                phone: c.phone,
                address: c.address,
              })),
              items: activeItems.slice(0, 30).map((i) => ({
                id: i.id,
                name: i.name,
                sku: i.sku,
                category: i.category,
                unitPrice: i.unitPrice,
                unit: i.unit,
              })),
              presets: presets.slice(0, 15).map((p) => ({
                id: p.id,
                name: p.name,
                category: p.category,
              })),
            }),
          });
          return await readJsonResponse<{
            ephemeralToken: string;
            liveTicket?: string;
            wsPath?: string;
            model: string;
            apiVersion: string;
          }>(resp, 'Unable to initialize Gemini 4 Live token');
        }}
        onLiveToolCall={async (call) => {
          if (call.name === 'set_ai_voice') {
            const resolved = resolveRequestedAiVoice({
              voiceName: call.voiceName,
              gender: call.voiceGender,
            });
            if (resolved) {
              handleSelectAiVoice(resolved);
              return {
                ok: true,
                appliedSummary: formatVoiceSwitchConfirmation(resolved, voiceLanguageRef.current),
              };
            }
            return {
              ok: false,
              appliedSummary: 'Requested AI voice was not recognized.',
            };
          }

          if (call.name === 'control_ui') {
            agentLoopAbortRef.current = false;
            const steps = Array.isArray(call.steps) ? call.steps : [];
            if (steps.length === 0) {
              const snap = captureLiveScreenSnapshot({
                hoveredElement: lastHoveredElRef.current,
              });
              return {
                ok: true,
                appliedSummary: `Inspected screen (${snap.elementCount} controls visible).`,
                updatedScreen: snap.text.slice(0, 8000),
              };
            }
            setBusy(true);
            try {
              const execRes = await runUniversalControlSteps(steps);
              return {
                ok: execRes.ok,
                appliedSummary: execRes.summary,
                results: execRes.results,
                updatedScreen: execRes.updatedScreen.text.slice(0, 8000),
              };
            } finally {
              setBusy(false);
              setAgentLoopStatus('');
              setAgentStepProgress(null);
            }
          }

          if (!call.actions || call.actions.length === 0) {
            const snap = captureLiveScreenSnapshot({
              hoveredElement: lastHoveredElRef.current,
            });
            return {
              ok: true,
              appliedSummary: 'No workspace actions requested.',
              updatedScreen: snap.text.slice(0, 6000),
            };
          }
          setBusy(true);
          try {
            const { appliedSummary } = await runVirtualCursorSequence(call.actions);
            const noteAction = call.actions.find((a) => a.noteDraft?.body);
            if (noteAction?.noteDraft) {
              setLatestLiveNoteDraft(noteAction.noteDraft);
            }
            const postSnap = captureLiveScreenSnapshot({
              hoveredElement: lastHoveredElRef.current,
            });
            return {
              ok: true,
              appliedSummary,
              updatedScreen: postSnap.text.slice(0, 6000),
            };
          } finally {
            setBusy(false);
            setAgentLoopStatus('');
            setAgentStepProgress(null);
          }
        }}
        onLiveSearchResult={(result) => {
          const safeCites = (result.citations || []).filter(
            (c) => c && typeof c.url === 'string' && isSafeExternalUrl(c.url)
          );
          commitMessage({
            id: `a_live_search_${Date.now()}`,
            role: 'assistant',
            text: result.answer || `Web search results for "${result.query}"`,
            createdAt: new Date().toISOString(),
            viaLiveVoice: true,
            citations: safeCites.length > 0 ? safeCites : undefined,
            providerUsed: 'wings-default',
            modelUsed: 'gemini-4-hydrogen',
            modelLabel: 'Google Search · Gemini 4',
          });
        }}
        onLiveTurnComplete={({ userText, assistantText }) => {
          const nowIso = new Date().toISOString();
          if (userText) {
            commitMessage({
              id: `u_live_${Date.now()}`,
              role: 'user',
              text: userText,
              createdAt: nowIso,
              viaLiveVoice: true,
            });
            // Safeguard: if the user asked to switch voice in Sinhala/Singlish/English and the model didn't emit set_ai_voice, honor it seamlessly
            const voiceIntent = detectVoiceSwitchIntent(userText);
            if (voiceIntent && voiceIntent.voiceName !== aiVoiceNameRef.current) {
              handleSelectAiVoice(voiceIntent.voiceName);
            }
          }
          if (assistantText) {
            commitMessage({
              id: `a_live_${Date.now() + 1}`,
              role: 'assistant',
              text: assistantText,
              createdAt: new Date().toISOString(),
              viaLiveVoice: true,
              providerUsed: 'wings-default',
              modelUsed: 'gemini-4-live',
              modelLabel: 'Gemini 4 Live',
            });
          }
        }}
        onSubmitTranscript={(spoken, lang) =>
          sendMessage(spoken, { fromLiveVoice: true, liveLanguage: lang })
        }
        onEnd={() => {
          setLiveOpen(false);
          setDrawerCollapsedForLive(false);
          setLivePresentation('dynamic-island');
        }}
        floatingCard={liveFloatingCard}
        useServerTts
        useServerTranscribeFallback
      />

      {/* Top-Anchored Floating Apple Clear Liquid Glass AI Assistant Drawer (auto-collapses cleanly when Live Voice activates!) */}
      <AnimatePresence>
        {open && !(liveOpen && (drawerCollapsedForLive || livePresentation === 'panel')) && (
          <motion.aside
            data-ai-overlay-root="true"
            data-testid="ai-cursor-drawer"
            initial={{ opacity: 0, y: -24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -24, scale: 0.98 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            aria-label="Wings AI Assistant"
            style={{ position: 'fixed' }}
            className="fixed top-[72px] right-4 left-4 sm:left-auto z-[70] sm:w-[448px] h-[min(640px,calc(100vh-100px))] liquid-glass-strong rounded-[28px] flex flex-col overflow-hidden"
          >

            {/* Slide-Over Persistent Multi-Thread Chat History Drawer */}
            <AnimatePresence>
              {historyOpen && (
                <motion.div
                  data-testid="ai-chat-history-drawer"
                  initial={{ x: '-100%', opacity: 0.85 }}
                  animate={{ x: 0, opacity: 1 }}
                  exit={{ x: '-100%', opacity: 0.85 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  className="absolute inset-0 z-30 flex flex-col bg-white/95 dark:bg-slate-950/95 backdrop-blur-2xl"
                >
                  <div className="px-4 py-3.5 border-b border-slate-900/10 dark:border-white/12 flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2">
                      <History className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                      <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                        Chat History
                      </h3>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid="ai-new-chat-btn"
                        onClick={handleStartNewChat}
                        className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-sky-600 text-white hover:bg-sky-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>New Chat</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setHistoryOpen(false)}
                        aria-label="Close chat history"
                        className="liquid-btn-ghost h-8 w-8 rounded-full flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto p-3 space-y-2">
                    {sessions.map((sess) => {
                      const isCurrent = sess.id === activeSession.id;
                      const userTurnCount = sess.messages.filter((m) => m.role === 'user').length;
                      return (
                        <div
                          key={sess.id}
                          className={`rounded-2xl p-3 border transition-colors flex items-start justify-between gap-2 ${
                            isCurrent
                              ? 'bg-sky-500/10 border-sky-500/35'
                              : 'bg-white/80 dark:bg-slate-900/70 border-slate-900/10 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-slate-900'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleSelectSession(sess.id)}
                            className="flex-1 min-w-0 text-left cursor-pointer"
                          >
                            <div className="flex items-center gap-1.5">
                              <MessageSquare className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                {sess.title}
                              </p>
                            </div>
                            <div className="mt-1.5 flex items-center gap-2 flex-wrap text-[10.5px] text-slate-500 dark:text-slate-400">
                              <span className="px-2 py-0.5 rounded-full bg-slate-900/[0.05] dark:bg-white/[0.08] text-slate-700 dark:text-slate-200 font-semibold">
                                {sess.lastModelLabel || 'Wings Gemini'}
                              </span>
                              <span>
                                {userTurnCount} {userTurnCount === 1 ? 'prompt' : 'prompts'} ·{' '}
                                {sess.messages.length} msgs
                              </span>
                              <span>· {formatRelativeTimestamp(sess.updatedAt)}</span>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSession(sess.id)}
                            aria-label={`Delete conversation ${sess.title}`}
                            className="p-1.5 rounded-full text-slate-400 hover:text-rose-600 hover:bg-rose-500/10 transition-colors cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Clean Decluttered Header (Brand Title · History · Live · Close ONLY) */}
            <div className="px-4 py-3 border-b border-slate-900/10 dark:border-sky-200/15 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <LiquidGlassVoiceOrb
                  size="sm"
                  phase={liveOpen ? 'listening' : busy ? 'thinking' : 'idle'}
                />
                <div className="min-w-0">
                  <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white whitespace-nowrap">
                    Wings AI
                  </h2>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  data-testid="ai-history-toggle"
                  onClick={() => setHistoryOpen(true)}
                  title="Chat History & New Chat"
                  aria-label="Open chat history"
                  className="liquid-btn-ghost h-8 w-8 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <History className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  data-testid="ai-live-voice-toggle"
                  onClick={() => {
                    setLatestLiveNoteDraft(null);
                    setLatestLiveActions([]);
                    setLiveOpen(true);
                    setLivePresentation('dynamic-island');
                    setDrawerCollapsedForLive(true);
                  }}
                  title="Launch iOS 27 Top-Center Dynamic Island Live Voice"
                  className="h-8 px-3 rounded-full text-[11.5px] font-semibold inline-flex items-center gap-1.5 bg-sky-600 text-white hover:bg-sky-700 shadow-xs transition-colors cursor-pointer"
                >
                  <Radio className="w-3.5 h-3.5" />
                  <span>{liveOpen ? 'Orb' : 'Live'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (liveOpen) {
                      setDrawerCollapsedForLive(true);
                    } else {
                      onClose();
                    }
                  }}
                  aria-label="Close AI Assistant"
                  className="liquid-btn-ghost h-8 w-8 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Compact Controls Row: BYOK Model Selector + AI Voice Selector + Web/ERP + Think + Auto-Speak + Quick Guide (?) */}
            <div className="px-4 py-2 border-b border-slate-900/8 dark:border-sky-200/12 flex items-center justify-between gap-1.5 shrink-0 relative bg-white/50 dark:bg-slate-900/40">
              <div className="relative min-w-0 flex-1 flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="ai-model-selector-pill"
                  onClick={() => {
                    setVoiceMenuOpen(false);
                    setModelMenuOpen((v) => !v);
                  }}
                  className="inline-flex items-center gap-1.5 max-w-[155px] px-2.5 py-1 rounded-full bg-white/90 dark:bg-slate-800/85 border border-slate-900/12 dark:border-sky-200/20 text-[11px] font-semibold text-slate-800 dark:text-slate-100 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <Cpu className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                  <span className="truncate">{activeModelOption?.label || 'Wings Gemini'}</span>
                  <ChevronDown
                    className={`w-3 h-3 text-slate-500 shrink-0 transition-transform duration-200 ${
                      modelMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                <AnimatePresence>
                  {modelMenuOpen && (
                    <motion.div
                      key="ai-model-selector-menu"
                      variants={LIQUID_DROPDOWN_VARIANTS}
                      initial="hidden"
                      animate="visible"
                      exit="exit"
                      data-testid="ai-model-selector-menu"
                      className="liquid-glass-strong absolute left-0 top-full mt-1.5 w-72 max-h-60 overflow-y-auto rounded-2xl bg-white/94 dark:bg-slate-900/94 backdrop-blur-xl border border-slate-900/12 dark:border-sky-200/20 shadow-xl p-1.5 z-30 space-y-0.5 origin-top-left"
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
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Compact AI Voice Selector Dropdown (Male / Female · 6 Gemini Voices) */}
                <div className="relative shrink-0">
                  <button
                    type="button"
                    data-testid="ai-voice-selector-pill"
                    onClick={() => {
                      setModelMenuOpen(false);
                      setVoiceMenuOpen((v) => !v);
                    }}
                    title={`AI Voice: ${getAiVoiceOption(aiVoiceName).label} (${getAiVoiceOption(aiVoiceName).gender})`}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-white/90 dark:bg-slate-800/85 border border-slate-900/12 dark:border-sky-200/20 text-[10.5px] font-semibold text-slate-800 dark:text-slate-100 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <AudioLines className="w-3 h-3 text-sky-600 dark:text-sky-400 shrink-0" />
                    <span>{getAiVoiceOption(aiVoiceName).label}</span>
                    <ChevronDown
                      className={`w-2.5 h-2.5 text-slate-500 transition-transform duration-200 ${
                        voiceMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  <AnimatePresence>
                    {voiceMenuOpen && (
                      <motion.div
                        key="ai-voice-selector-menu"
                        variants={LIQUID_DROPDOWN_VARIANTS}
                        initial="hidden"
                        animate="visible"
                        exit="exit"
                        data-testid="ai-voice-selector-menu"
                        className="liquid-glass-strong ios27-panel-refract absolute left-0 top-full mt-1.5 w-56 rounded-2xl bg-white/95 dark:bg-slate-900/95 border border-slate-900/12 dark:border-sky-200/20 shadow-xl p-2 z-30 space-y-1.5 origin-top-left"
                      >
                        <div className="flex items-center gap-1 pb-1 border-b border-slate-200/70 dark:border-slate-800">
                          <button
                            type="button"
                            onClick={() => handleSelectAiVoice(DEFAULT_FEMALE_VOICE)}
                            className={`flex-1 py-1 rounded-full text-[10.5px] font-semibold cursor-pointer transition-colors ${
                              getAiVoiceOption(aiVoiceName).gender === 'female'
                                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            Female
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSelectAiVoice(DEFAULT_MALE_VOICE)}
                            className={`flex-1 py-1 rounded-full text-[10.5px] font-semibold cursor-pointer transition-colors ${
                              getAiVoiceOption(aiVoiceName).gender === 'male'
                                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            Male
                          </button>
                        </div>

                        {(['female', 'male'] as const).map((group) => (
                          <div key={group} className="space-y-0.5">
                            <p className="px-2 pt-0.5 text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                              {group === 'female' ? 'Female Voices' : 'Male Voices'}
                            </p>
                            {AI_VOICE_OPTIONS.filter((v) => v.gender === group).map((opt) => {
                              const selected = opt.name === aiVoiceName;
                              return (
                                <button
                                  key={opt.name}
                                  type="button"
                                  onClick={() => handleSelectAiVoice(opt.name)}
                                  className={`w-full text-left px-2 py-1.5 rounded-xl flex items-center justify-between gap-2 text-[11px] transition-colors cursor-pointer ${
                                    selected
                                      ? 'bg-sky-600/12 dark:bg-sky-400/15 text-sky-900 dark:text-sky-100 font-semibold'
                                      : 'hover:bg-slate-100/90 dark:hover:bg-slate-800/80 text-slate-700 dark:text-slate-200'
                                  }`}
                                >
                                  <span className="truncate">
                                    {opt.label}{' '}
                                    <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                      · {opt.description}
                                    </span>
                                  </span>
                                  {selected && <Check className="w-3.5 h-3.5 text-sky-600 shrink-0" />}
                                </button>
                              );
                            })}
                          </div>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  data-testid="ai-web-search-toggle"
                  onClick={() => setWebSearchMode((v) => !v)}
                  title={
                    webSearchMode
                      ? 'Live Google & YouTube Web Search Mode Active (click to return to ERP Agent)'
                      : 'Switch to Live Google & YouTube Web Search Mode'
                  }
                  className={`h-7 px-2 rounded-full text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                    webSearchMode
                      ? 'bg-sky-600 text-white'
                      : 'bg-white/80 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border border-slate-900/10 dark:border-white/12'
                  }`}
                >
                  <Globe className="w-3 h-3" />
                  <span>{webSearchMode ? 'Web' : 'ERP'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setHighThinking((v) => !v)}
                  title={highThinking ? 'High Thinking enabled' : 'Enable High Thinking'}
                  className={`h-7 px-2 rounded-full text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                    highThinking
                      ? 'bg-sky-600 text-white'
                      : 'bg-white/80 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border border-slate-900/10 dark:border-white/12'
                  }`}
                >
                  <Brain className="w-3 h-3" />
                  <span>Think</span>
                </button>

                <button
                  type="button"
                  onClick={() => setAutoSpeak((v) => !v)}
                  title={autoSpeak ? 'Auto-Speak Replies On' : 'Auto-Speak Replies Off'}
                  aria-label="Toggle auto-speak replies"
                  className={`h-7 w-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                    autoSpeak
                      ? 'bg-sky-600 text-white'
                      : 'bg-white/80 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border border-slate-900/10 dark:border-white/12'
                  }`}
                >
                  {autoSpeak ? (
                    <Volume2 className="w-3.5 h-3.5" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5" />
                  )}
                </button>

                <button
                  type="button"
                  data-testid="ai-onboarding-tip-toggle"
                  onClick={toggleOnboardingTip}
                  title={showOnboardingTip ? 'Hide Quick Guide' : 'Show Quick Guide'}
                  aria-label="Toggle Quick Guide"
                  aria-expanded={showOnboardingTip}
                  className={`h-7 w-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                    showOnboardingTip
                      ? 'bg-sky-600 text-white'
                      : 'bg-white/80 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border border-slate-900/10 dark:border-white/12'
                  }`}
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {userPointingBadge && (
              <div className="px-4 py-1.5 bg-sky-500/[0.08] border-b border-sky-500/15 flex items-center justify-between gap-2 text-[10.5px] text-sky-900 dark:text-sky-200 shrink-0">
                <span className="inline-flex items-center gap-1.5 truncate font-medium">
                  <MousePointer2 className="w-3 h-3 text-sky-600 dark:text-sky-400 shrink-0" />
                  <span className="truncate">Pointing at: {userPointingBadge.label}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    userPointingAtRef.current = null;
                    setUserPointingBadge(null);
                  }}
                  aria-label="Clear pointer focus"
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {/* Scrollable Conversational Stream (No Permanent Top Shortcut Toolbar!) */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-0">
              {/* Clean High-Contrast Native CSS Apple Clear Liquid Glass Quick Guide Card */}
              <AnimatePresence initial={false}>
                {showOnboardingTip && (
                  <motion.div
                    data-testid="ai-onboarding-tip-card"
                    role="region"
                    aria-label="Quick Guide: Live Voice and Formal Note Drafting"
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2 }}
                    className="rounded-3xl p-4 bg-white/92 dark:bg-slate-900/90 text-slate-900 dark:text-slate-100 border border-slate-900/10 dark:border-white/15 shadow-sm backdrop-blur-xl space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <h3 className="font-display font-bold text-xs text-slate-900 dark:text-white tracking-tight">
                          Quick Guide: Voice, Quotes &amp; Notes
                        </h3>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-600/12 dark:bg-sky-400/15 text-sky-700 dark:text-sky-300 border border-sky-500/25 shrink-0">
                          Tips
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={dismissOnboardingTip}
                        aria-label="Dismiss quick guide"
                        className="h-6 w-6 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-900/5 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="space-y-2 text-[11px] leading-relaxed">
                      <div className="flex items-start gap-2.5 rounded-2xl bg-slate-900/[0.03] dark:bg-white/[0.04] p-2.5">
                        <span className="w-6 h-6 rounded-full bg-sky-600/12 dark:bg-sky-400/15 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0 mt-0.5">
                          <Radio className="w-3.5 h-3.5" />
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-white">
                            Hands-Free Live Voice (Sinhala &amp; English)
                          </p>
                          <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                            Tap <strong>Live</strong> above to speak naturally with real-time
                            captions, Hold/Pause, instant interrupt, and full chat history saved
                            when you end.
                          </p>
                        </div>
                      </div>

                      <div className="flex items-start gap-2.5 rounded-2xl bg-slate-900/[0.03] dark:bg-white/[0.04] p-2.5">
                        <span className="w-6 h-6 rounded-full bg-emerald-600/12 dark:bg-emerald-400/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0 mt-0.5">
                          <FileText className="w-3.5 h-3.5" />
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-white">
                            Step-by-Step Quotes &amp; Formal Note Drafting
                          </p>
                          <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                            Ask to <em>&ldquo;Build a quotation&rdquo;</em> for guided client &amp;
                            item pickers right inside chat, or brainstorm rough points to generate
                            and 1-click paste an A4 Official Note.
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-0.5 flex-wrap">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            dismissOnboardingTip();
                            setLiveOpen(true);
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
                            void sendMessage('Let us build a new quotation step by step.');
                          }}
                          className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-slate-900/[0.06] dark:bg-white/[0.08] text-slate-800 dark:text-slate-100 hover:bg-slate-900/10 dark:hover:bg-white/15 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>Build Quote</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={dismissOnboardingTip}
                        className="text-[11px] font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white px-1.5 py-1 cursor-pointer"
                      >
                        Got it
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Conversation Messages + Triggered Inline Cards */}
              {messages.map((m, msgIndex) => {
                const isLatestMessage = msgIndex === messages.length - 1;
                return (
                  <div
                    key={m.id}
                    className={`flex flex-col gap-2 ${
                      m.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                        m.role === 'user'
                          ? 'bg-sky-600 text-white shadow-sm'
                          : 'bg-white/90 dark:bg-slate-900/80 text-slate-800 dark:text-slate-100 border border-slate-900/10 dark:border-white/12'
                      }`}
                    >
                      {m.text}
                      {m.role === 'assistant' && m.citations && m.citations.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-slate-900/8 dark:border-white/10 flex flex-wrap gap-1.5">
                          {m.citations
                            .filter((c) => isSafeExternalUrl(c.url))
                            .map((cite, cIdx) => (
                              <a
                                key={`${cite.url}_${cIdx}`}
                                href={cite.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-semibold bg-sky-50/90 dark:bg-slate-800/85 text-sky-800 dark:text-sky-200 border border-sky-500/20 hover:bg-sky-100 dark:hover:bg-sky-900/45 transition-colors max-w-full"
                              >
                                {cite.isYouTube ? (
                                  <Youtube className="w-3 h-3 text-rose-600 shrink-0" />
                                ) : (
                                  <Globe className="w-3 h-3 text-sky-600 dark:text-sky-400 shrink-0" />
                                )}
                                <span className="truncate max-w-[180px]">{cite.title}</span>
                                <ExternalLink className="w-2.5 h-2.5 opacity-70 shrink-0" />
                              </a>
                            ))}
                        </div>
                      )}
                      {m.role === 'assistant' && m.modelLabel && (
                        <div className="mt-1.5 pt-1.5 border-t border-slate-900/8 dark:border-white/10 flex items-center justify-between gap-2 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <Cpu className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                            <span>{m.modelLabel}</span>
                          </span>
                          {m.viaLiveVoice && (
                            <span className="text-sky-600 dark:text-sky-400">Live Voice</span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Inline Formal Note Draft Card (ONLY when triggered by AI) */}
                    {m.noteDraft && (
                      <div
                        data-testid="ai-note-draft-card"
                        className="w-full max-w-[95%] rounded-2xl bg-white/95 dark:bg-slate-900/90 border border-sky-500/30 p-3.5 shadow-sm space-y-2"
                      >
                        <div className="border-b border-slate-200/80 dark:border-slate-700/70 pb-2">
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
                          <span>Apply Live to Note Workspace</span>
                        </button>
                      </div>
                    )}

                    {/* Inline Step 1: CRM Client Picker Card + New Recipient Option */}
                    {isLatestMessage && m.inlinePicker === 'select_crm' && (
                      <div
                        data-testid="ai-crm-selector-box"
                        className="w-full rounded-2xl bg-white/94 dark:bg-slate-900/88 border border-sky-500/30 p-3 shadow-sm space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-display font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                            Step 1 · Choose Client ({customers.length})
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowNewClientInline((v) => !v)}
                            className="px-2.5 py-1 rounded-full text-[10.5px] font-semibold bg-sky-500/12 text-sky-800 dark:text-sky-200 border border-sky-500/25 hover:bg-sky-500/20 cursor-pointer"
                          >
                            {showNewClientInline ? 'Back to CRM' : '+ New Recipient'}
                          </button>
                        </div>

                        {showNewClientInline ? (
                          <div className="space-y-2 pt-1">
                            <input
                              type="text"
                              value={newClientName}
                              onChange={(e) => setNewClientName(e.target.value)}
                              placeholder="Recipient or Business Name *"
                              className="liquid-input w-full h-8 rounded-full px-3 text-xs"
                            />
                            <input
                              type="text"
                              value={newClientContact}
                              onChange={(e) => setNewClientContact(e.target.value)}
                              placeholder="Contact Person / Email (optional)"
                              className="liquid-input w-full h-8 rounded-full px-3 text-xs"
                            />
                            <input
                              type="text"
                              value={newClientAddress}
                              onChange={(e) => setNewClientAddress(e.target.value)}
                              placeholder="Physical Address (saved cleanly to CRM Address)"
                              className="liquid-input w-full h-8 rounded-full px-3 text-xs"
                            />
                            <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={newClientSaveCrm}
                                onChange={(e) => setNewClientSaveCrm(e.target.checked)}
                                className="rounded border-slate-300"
                              />
                              <span>Also save this recipient to CRM</span>
                            </label>
                            <button
                              type="button"
                              disabled={!newClientName.trim() || busy}
                              onClick={() => void handleSubmitManualClient()}
                              className="w-full liquid-btn-primary py-2 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Set Recipient &amp; Continue
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="relative">
                              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                              <input
                                type="text"
                                value={crmSearch}
                                onChange={(e) => setCrmSearch(e.target.value)}
                                placeholder="Search CRM clients…"
                                className="liquid-input w-full h-8 rounded-full pl-8 pr-3 text-xs"
                              />
                            </div>

                            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                              {filteredCustomers.length === 0 ? (
                                <p className="text-xs text-slate-500 dark:text-slate-400 py-3 text-center">
                                  No matching CRM clients. Tap &ldquo;+ New Recipient&rdquo; above.
                                </p>
                              ) : (
                                filteredCustomers.map((c) => (
                                  <button
                                    key={c.id}
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handlePickCrmClient(c)}
                                    className="w-full text-left px-3 py-2 rounded-2xl bg-sky-50/80 dark:bg-slate-800/75 hover:bg-sky-100/90 dark:hover:bg-sky-900/45 border border-sky-500/15 transition-colors flex items-center justify-between gap-2 cursor-pointer disabled:opacity-60"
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
                                      Select →
                                    </span>
                                  </button>
                                ))
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {/* Inline Note Step 2: Salutation Quick Chips + Custom Input */}
                    {isLatestMessage && m.inlinePicker === 'select_salutation' && (
                      <div
                        data-testid="ai-salutation-selector-box"
                        className="w-full rounded-2xl bg-white/94 dark:bg-slate-900/88 border border-sky-500/30 p-3 shadow-sm space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-display font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <FileText className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                            Step 2 · Choose Note Salutation
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {SALUTATION_QUICK_CHIPS.map((chip) => (
                            <button
                              key={chip.value}
                              type="button"
                              disabled={busy}
                              onClick={() => void handlePickSalutation(chip.value)}
                              className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-sky-50/90 dark:bg-slate-800/80 hover:bg-sky-100 dark:hover:bg-sky-900/45 text-slate-800 dark:text-slate-100 border border-sky-500/25 cursor-pointer disabled:opacity-60"
                            >
                              {chip.label}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={customSalutation}
                            onChange={(e) => setCustomSalutation(e.target.value)}
                            placeholder="Or type custom (e.g. Dear Mr. Silva,)"
                            className="liquid-input flex-1 h-8 rounded-full px-3 text-xs"
                          />
                          <button
                            type="button"
                            disabled={!customSalutation.trim() || busy}
                            onClick={() => void handlePickSalutation(customSalutation)}
                            className="liquid-btn-primary px-3 h-8 rounded-full text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Inline Note Step 4: Optional Catalog Items Decision + Price Visibility Toggle */}
                    {isLatestMessage && m.inlinePicker === 'select_optional_items' && !optionalItemsExpanded && (
                      <div
                        data-testid="ai-optional-items-box"
                        className="w-full rounded-2xl bg-white/94 dark:bg-slate-900/88 border border-sky-500/30 p-3 shadow-sm space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-display font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <Package className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                            Step 4 · Attach Catalog Items? (Optional)
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setOptionalItemsExpanded(true)}
                            className="flex-1 liquid-btn-primary py-2 px-3 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-60"
                          >
                            Pick Catalog Items
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleSkipOptionalItems()}
                            className="flex-1 liquid-btn-ghost py-2 px-3 rounded-full text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-900/12 dark:border-white/15 cursor-pointer disabled:opacity-60"
                          >
                            No, Skip Items
                          </button>
                        </div>
                        {(activeQuotation?.payload.lineItems.length || 0) > 0 && (
                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-900/8 dark:border-white/10">
                            <span className="text-[11px] text-slate-600 dark:text-slate-300">
                              Item Pricing on Note:
                            </span>
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleToggleItemPrices(true)}
                                className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold cursor-pointer ${
                                  activeQuotation?.payload.presetOverrides?.showItemUnitPrice !== false
                                    ? 'bg-sky-600 text-white'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                Show Prices
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleToggleItemPrices(false)}
                                className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold cursor-pointer ${
                                  activeQuotation?.payload.presetOverrides?.showItemUnitPrice === false
                                    ? 'bg-sky-600 text-white'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                Hide Prices
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Inline Catalog Item Picker Card with Quantity Steppers */}
                    {isLatestMessage &&
                      (m.inlinePicker === 'select_items' ||
                        (m.inlinePicker === 'select_optional_items' && optionalItemsExpanded)) && (
                      <div
                        data-testid="ai-items-selector-box"
                        className="w-full rounded-2xl bg-white/94 dark:bg-slate-900/88 border border-sky-500/30 p-3 shadow-sm"
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="text-xs font-display font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <Package className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                            Pick Catalog Items ({activeItems.length})
                          </span>
                          {activeQuotation?.payload.documentMode === 'note' && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleToggleItemPrices(
                                  activeQuotation?.payload.presetOverrides?.showItemUnitPrice === false
                                )
                              }
                              className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-sky-500/12 text-sky-800 dark:text-sky-200 border border-sky-500/25 cursor-pointer"
                            >
                              {activeQuotation?.payload.presetOverrides?.showItemUnitPrice === false
                                ? 'Prices Hidden · Show'
                                : 'Prices Visible · Hide'}
                            </button>
                          )}
                        </div>

                        <div className="relative mb-2">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={itemSearch}
                            onChange={(e) => setItemSearch(e.target.value)}
                            placeholder="Filter by product name or SKU…"
                            className="liquid-input w-full h-8 rounded-full pl-8 pr-3 text-xs"
                          />
                        </div>

                        <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                          {filteredItems.length === 0 ? (
                            <p className="text-xs text-slate-500 dark:text-slate-400 py-3 text-center">
                              No matching catalog items found.
                            </p>
                          ) : (
                            filteredItems.map((item) => {
                              const qty = selectedItemQtys[item.id] || 0;
                              const checked = qty > 0;
                              return (
                                <div
                                  key={item.id}
                                  className={`p-2.5 rounded-2xl border transition-colors flex items-center justify-between gap-2 ${
                                    checked
                                      ? 'bg-sky-500/12 border-sky-500/40'
                                      : 'bg-sky-50/55 dark:bg-slate-800/70 border-sky-500/15'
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
                                      className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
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
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        aria-label={`Decrease quantity for ${item.name}`}
                                        onClick={() =>
                                          setSelectedItemQtys((prev) => ({
                                            ...prev,
                                            [item.id]: Math.max(0, (prev[item.id] || 1) - 1),
                                          }))
                                        }
                                        className="w-6 h-6 rounded-full bg-white/90 dark:bg-slate-900 border border-slate-900/12 dark:border-white/15 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer"
                                      >
                                        <Minus className="w-3 h-3" />
                                      </button>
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
                                        className="liquid-input w-12 h-6 rounded-full px-1.5 text-[11px] font-mono-num text-center"
                                      />
                                      <button
                                        type="button"
                                        aria-label={`Increase quantity for ${item.name}`}
                                        onClick={() =>
                                          setSelectedItemQtys((prev) => ({
                                            ...prev,
                                            [item.id]: (prev[item.id] || 0) + 1,
                                          }))
                                        }
                                        className="w-6 h-6 rounded-full bg-white/90 dark:bg-slate-900 border border-slate-900/12 dark:border-white/15 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer"
                                      >
                                        <Plus className="w-3 h-3" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>

                        <div className="mt-2.5 flex items-center gap-2">
                          {totalPickedCount > 0 && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleInsertPickedItems()}
                              className="flex-1 liquid-btn-primary py-2 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-60"
                            >
                              Add Selected ({totalPickedCount}) to Document
                            </button>
                          )}
                          {m.inlinePicker === 'select_optional_items' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleSkipOptionalItems()}
                              className="liquid-btn-ghost px-3 py-2 rounded-full text-xs font-semibold text-slate-600 dark:text-slate-300 border border-slate-900/10 dark:border-white/15 cursor-pointer"
                            >
                              Skip
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Inline Catalog Workflow: Category Picker Dropdown Card */}
                    {isLatestMessage && m.inlinePicker === 'select_category' && (
                      <div className="w-full rounded-2xl bg-white/94 dark:bg-slate-900/88 border border-sky-500/30 p-3 shadow-sm space-y-2.5">
                        <span className="text-xs font-display font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <Tag className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                          Choose Product Category
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {CATALOG_CATEGORY_CHIPS.map((cat) => (
                            <button
                              key={cat}
                              type="button"
                              disabled={busy}
                              onClick={() => void sendMessage(`Category: ${cat}`)}
                              className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-sky-50/90 dark:bg-slate-800/80 hover:bg-sky-100 dark:hover:bg-sky-900/45 text-slate-800 dark:text-slate-100 border border-sky-500/25 cursor-pointer disabled:opacity-60"
                            >
                              {cat}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={customCategoryInput}
                            onChange={(e) => setCustomCategoryInput(e.target.value)}
                            placeholder="Or enter a custom category…"
                            className="liquid-input flex-1 h-8 rounded-full px-3 text-xs"
                          />
                          <button
                            type="button"
                            disabled={!customCategoryInput.trim() || busy}
                            onClick={() => {
                              const val = customCategoryInput.trim();
                              setCustomCategoryInput('');
                              void sendMessage(`Category: ${val}`);
                            }}
                            className="liquid-btn-primary px-3 h-8 rounded-full text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Inline Catalog Workflow: Unit Picker Dropdown Card */}
                    {isLatestMessage && m.inlinePicker === 'select_unit' && (
                      <div className="w-full rounded-2xl bg-white/94 dark:bg-slate-900/88 border border-sky-500/30 p-3 shadow-sm space-y-2.5">
                        <span className="text-xs font-display font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <Package className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                          Choose Unit of Measure
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {CATALOG_UNIT_CHIPS.map((unit) => (
                            <button
                              key={unit}
                              type="button"
                              disabled={busy}
                              onClick={() => void sendMessage(`Unit: ${unit}`)}
                              className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-sky-50/90 dark:bg-slate-800/80 hover:bg-sky-100 dark:hover:bg-sky-900/45 text-slate-800 dark:text-slate-100 border border-sky-500/25 cursor-pointer disabled:opacity-60"
                            >
                              {unit}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={customUnitInput}
                            onChange={(e) => setCustomUnitInput(e.target.value)}
                            placeholder="Or custom unit (e.g. Roll, Bundle)…"
                            className="liquid-input flex-1 h-8 rounded-full px-3 text-xs"
                          />
                          <button
                            type="button"
                            disabled={!customUnitInput.trim() || busy}
                            onClick={() => {
                              const val = customUnitInput.trim();
                              setCustomUnitInput('');
                              void sendMessage(`Unit: ${val}`);
                            }}
                            className="liquid-btn-primary px-3 h-8 rounded-full text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Inline A4 Preset Dropdown Picker Card */}
                    {isLatestMessage && m.inlinePicker === 'select_preset' && (
                      <motion.div
                        initial={{ opacity: 0, y: 8, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={LIQUID_MODAL_SPRING}
                        className="liquid-glass w-full rounded-2xl bg-white/92 dark:bg-slate-900/88 backdrop-blur-xl border border-sky-500/30 p-3 shadow-sm space-y-2"
                      >
                        <span className="text-xs font-display font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                          Choose A4 Document Preset ({presets.length})
                        </span>
                        <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                          {presets.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                await runVirtualCursorSequence([
                                  { type: 'set_preset', targetId: p.id, label: `Applying ${p.name}` },
                                ]);
                                void sendMessage(`I selected the "${p.name}" A4 preset. Please continue.`);
                              }}
                              className="w-full text-left px-3 py-2 rounded-2xl bg-sky-50/80 dark:bg-slate-800/75 hover:bg-sky-100/90 dark:hover:bg-sky-900/45 border border-sky-500/15 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                  {p.name}
                                </p>
                                {p.category && (
                                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                                    {p.category}
                                  </p>
                                )}
                              </div>
                              <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 shrink-0">
                                Apply →
                              </span>
                            </button>
                          ))}
                        </div>
                      </motion.div>
                    )}

                    {/* Inline Confirmation Card: Send Email */}
                    {isLatestMessage && m.inlinePicker === 'confirm_email_send' && m.pendingAction && (
                      <motion.div
                        initial={{ opacity: 0, y: 8, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={LIQUID_MODAL_SPRING}
                        className="liquid-glass w-full rounded-2xl bg-white/92 dark:bg-slate-900/88 backdrop-blur-xl border border-sky-500/30 p-3.5 shadow-sm space-y-2.5"
                      >
                        <div className="flex items-center gap-1.5 text-xs font-display font-bold text-slate-900 dark:text-white">
                          <Mail className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                          <span>Confirm Email Dispatch</span>
                        </div>
                        <div className="text-[11px] space-y-1 text-slate-600 dark:text-slate-300">
                          {(m.pendingAction.emailData?.to || m.pendingAction.emailShare?.to) && (
                            <p>
                              <strong className="text-slate-900 dark:text-white">To:</strong>{' '}
                              {m.pendingAction.emailData?.to || m.pendingAction.emailShare?.to}
                            </p>
                          )}
                          {(m.pendingAction.emailData?.subject || m.pendingAction.emailShare?.subject) && (
                            <p>
                              <strong className="text-slate-900 dark:text-white">Subject:</strong>{' '}
                              {m.pendingAction.emailData?.subject || m.pendingAction.emailShare?.subject}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void runVirtualCursorSequence([
                                {
                                  ...m.pendingAction!,
                                  type: 'send_document_email',
                                  emailData: {
                                    ...(m.pendingAction!.emailData || m.pendingAction!.emailShare || {}),
                                    sendDirectly: true,
                                  },
                                },
                              ])
                            }
                            className="flex-1 liquid-btn-primary py-2 rounded-full text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            <span>Send Directly Now</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void runVirtualCursorSequence([
                                {
                                  ...m.pendingAction!,
                                  type: 'send_document_email',
                                  emailData: {
                                    ...(m.pendingAction!.emailData || m.pendingAction!.emailShare || {}),
                                    sendDirectly: false,
                                  },
                                },
                              ])
                            }
                            className="px-3 py-2 rounded-full text-xs font-semibold bg-slate-900/[0.06] dark:bg-white/[0.08] text-slate-800 dark:text-slate-100 cursor-pointer"
                          >
                            Open App
                          </button>
                        </div>
                      </motion.div>
                    )}

                    {/* Inline Confirmation Card: Share via WhatsApp */}
                    {isLatestMessage && m.inlinePicker === 'confirm_whatsapp_share' && m.pendingAction && (
                      <motion.div
                        initial={{ opacity: 0, y: 8, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={LIQUID_MODAL_SPRING}
                        className="liquid-glass w-full rounded-2xl bg-white/92 dark:bg-slate-900/88 backdrop-blur-xl border border-emerald-500/30 p-3.5 shadow-sm space-y-2.5"
                      >
                        <div className="flex items-center gap-1.5 text-xs font-display font-bold text-slate-900 dark:text-white">
                          <MessageCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>Ready to Share on WhatsApp</span>
                        </div>
                        {(m.pendingAction.whatsappData?.phone || m.pendingAction.whatsappShare?.phone) && (
                          <p className="text-[11px] text-slate-600 dark:text-slate-300">
                            <strong className="text-slate-900 dark:text-white">Phone:</strong>{' '}
                            {m.pendingAction.whatsappData?.phone || m.pendingAction.whatsappShare?.phone}
                          </p>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runVirtualCursorSequence([
                              { ...m.pendingAction!, type: 'share_document_whatsapp' },
                            ])
                          }
                          className="w-full py-2 rounded-full text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer inline-flex items-center justify-center gap-1.5"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>Open WhatsApp Share</span>
                        </button>
                      </motion.div>
                    )}

                    {/* Inline Safety Confirmation Card: Delete Saved Document */}
                    {isLatestMessage && m.inlinePicker === 'confirm_delete_document' && m.pendingAction && (
                      <motion.div
                        initial={{ opacity: 0, y: 8, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={LIQUID_MODAL_SPRING}
                        className="liquid-glass w-full rounded-2xl bg-white/92 dark:bg-slate-900/88 backdrop-blur-xl border border-rose-500/35 p-3.5 shadow-sm space-y-2.5"
                      >
                        <div className="flex items-center gap-1.5 text-xs font-display font-bold text-rose-700 dark:text-rose-300">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>Confirm Document Deletion</span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                          {m.pendingAction.label || 'Are you sure you want to permanently delete this document?'}
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              const { appliedSummary } = await runVirtualCursorSequence([
                                { ...m.pendingAction!, type: 'delete_saved_document' },
                              ]);
                              commitMessage({
                                id: `a_del_${Date.now()}`,
                                role: 'assistant',
                                text: appliedSummary,
                                createdAt: new Date().toISOString(),
                                modelLabel: activeModelOption?.label || 'Wings Gemini',
                              });
                            }}
                            className="flex-1 py-2 rounded-full text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              commitMessage({
                                id: `a_cancel_${Date.now()}`,
                                role: 'assistant',
                                text: 'Cancelled deletion. Your saved document is untouched.',
                                createdAt: new Date().toISOString(),
                                modelLabel: activeModelOption?.label || 'Wings Gemini',
                              })
                            }
                            className="px-4 py-2 rounded-full text-xs font-semibold bg-slate-900/[0.06] dark:bg-white/[0.08] text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </motion.div>
                    )}

                    {/* Inline Step 3: Contextual Save / Export PDF / Share QR Action Pills */}
                    {m.inlineActions && m.inlineActions.length > 0 && (
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={LIQUID_MODAL_SPRING}
                        className="flex items-center gap-1.5 flex-wrap"
                      >
                        {m.inlineActions.map((act, idx) => (
                          <motion.button
                            key={`${act.type}_${idx}`}
                            type="button"
                            whileTap={{ scale: 0.96 }}
                            transition={LIQUID_BUTTON_SPRING}
                            onClick={() =>
                              void runVirtualCursorSequence([
                                { type: 'navigate', targetId: 'builder', label: 'Opening Builder' },
                                act,
                              ])
                            }
                            className="px-3 py-1.5 rounded-full text-[11px] font-semibold bg-white/90 dark:bg-slate-900/80 backdrop-blur-md text-sky-800 dark:text-sky-200 border border-sky-500/25 hover:bg-sky-50 dark:hover:bg-sky-900/40 inline-flex items-center gap-1.5 shadow-2xs cursor-pointer transition-colors"
                          >
                            {act.type === 'save_quote' ? (
                              <Save className="w-3 h-3" />
                            ) : act.type === 'open_export' ? (
                              <Download className="w-3 h-3" />
                            ) : act.type === 'open_qr' || act.type === 'publish_qr_link' ? (
                              <QrCode className="w-3 h-3" />
                            ) : act.type === 'toggle_drag_position_mode' ? (
                              <Move className="w-3 h-3" />
                            ) : (
                              <ArrowRight className="w-3 h-3" />
                            )}
                            <span>{act.label}</span>
                          </motion.button>
                        ))}
                      </motion.div>
                    )}
                  </div>
                );
              })}

              {busy && (
                <motion.div
                  data-testid="ai-multistep-progress-pill"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={LIQUID_MODAL_SPRING}
                  className="rounded-2xl px-3 py-2 bg-white/82 dark:bg-slate-900/82 backdrop-blur-md border border-slate-900/10 dark:border-white/15 shadow-xs flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-200"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600 dark:text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-slate-900 dark:text-white truncate">
                        {agentStepProgress
                          ? `Step ${agentStepProgress.current} of ${agentStepProgress.total} · ${agentStepProgress.label}`
                          : agentLoopStatus || 'Thinking & planning next step…'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="ai-stop-agent-btn"
                    onClick={handleStopAgent}
                    className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white/95 dark:bg-slate-800/95 text-rose-700 dark:text-rose-300 border border-rose-500/30 hover:bg-rose-50 dark:hover:bg-rose-950/50 inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                  >
                    <Square className="w-2.5 h-2.5 fill-current" />
                    <span>Stop</span>
                  </button>
                </motion.div>
              )}
              <div ref={feedEndRef} />
            </div>

            {/* Clean Composer */}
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
                aria-label={recording ? 'Stop voice recording' : 'Voice dictation'}
                className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer ${
                  recording
                    ? 'bg-rose-600 text-white animate-pulse'
                    : 'liquid-btn-ghost text-sky-800 dark:text-sky-200'
                }`}
              >
                {recording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  webSearchMode
                    ? 'Search Google or YouTube live (e.g. LKR USD rate, glove specs)…'
                    : 'Ask to build a quote, add CRM/catalog, edit layout, or tap Live…'
                }
                className="liquid-input flex-1 h-10 rounded-full px-3.5 text-xs"
              />

              {busy ? (
                <button
                  type="button"
                  onClick={handleStopAgent}
                  aria-label="Stop AI agent"
                  title="Stop AI agent"
                  className="h-10 w-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer bg-rose-600 hover:bg-rose-700 text-white transition-colors"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  aria-label="Send message"
                  className="liquid-btn-primary h-10 w-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                </button>
              )}
            </form>
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
};
