import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ShieldCheck,
  Download,
  Image as ImageIcon,
  Send,
  Sparkles,
  Sun,
  Moon,
  FileWarning,
  Loader2,
  CheckCircle2,
  Printer,
  SlidersHorizontal,
  Phone,
  Mail,
  MessageCircle,
  ThumbsUp,
  Edit3,
  Copy,
  Check,
  Award,
  Fingerprint,
  Clock,
  FileSpreadsheet,
  ExternalLink,
  Megaphone,
  Package,
  Truck,
  ZoomIn,
  ZoomOut,
  Maximize2,
  PenTool,
  Layers,
  Lock,
  Radio,
} from 'lucide-react';
import { LiveVoiceStage, type LiveVoiceLanguage } from './LiveVoiceStage';
import { LiquidGlassVoiceOrb } from './LiquidGlassVoiceOrb';
import type {
  ClientApprovalRecord,
  CurrencyCode,
  PackageTierName,
  PublicActivityEventType,
  PublicQuoteSnapshot,
  QrPortalSectionId,
  Quotation,
} from '../types';
import { fetchPublicQuoteSnapshot } from '../services/dataManager';
import { exportQuotationPreview } from '../utils/exportEngine';
import { copyTextSafely } from '../utils/safeClipboard';
import { readJsonResponse } from '../utils/safeFetchJson';
import {
  calculateLineItemLkr,
  calculateQuotationTotals,
  CURRENCY_META,
  extractAvailablePackageTiers,
  formatMoney,
  isLineItemIncludedInTotals,
  resolveActivePackageTier,
} from '../utils/calculations';
import { DEFAULT_PDF_BRANDING, OFFICIAL_WINGS_LOGO_PATH } from '../utils/defaultPresets';
import {
  computeQuoteFingerprint,
  computeValidityCountdown,
  normalizePublicQuoteSnapshot,
} from '../utils/publicQuoteNormalizer';
import { DEFAULT_QR_SECTION_ORDER, normalizeSectionOrder } from '../utils/layoutEngine';
import { resolveCertificateBadge } from '../utils/documentPagination';
import {
  buildPublicShareUrl,
  resolvePublicUnavailableState,
  type PublicRouteKind,
} from '../utils/quoteShareState';
import {
  buildPublicClientResponseText,
  resolvePortalHeaderBranding,
  resolvePublicAiInitialGreeting,
  resolvePublicPortalContactDetails,
} from '../utils/qrPortalSync';
import { QuotationPreviewA4 } from './QuotationPreviewA4';
import { LiquidSelect } from './LiquidSelect';
import { ClientSignQuoteModal } from './ClientSignQuoteModal';
import {
  PdfExportProgressOverlay,
  type PdfExportProgressState,
} from './PdfExportProgressOverlay';
import {
  LIQUID_BUTTON_SPRING,
  LIQUID_CARD_ELEVATION_SPRING,
  LIQUID_CARD_ENTRANCE_VARIANTS,
  LIQUID_CARD_HOVER_ELEVATION,
} from '../utils/liquidModalMotion';

interface PublicQuoteViewProps {
  shareId: string;
  routeKind?: PublicRouteKind;
  isDark: boolean;
  onToggleTheme: () => void;
}

interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

const QUICK_CLIENT_PROMPTS = [
  'Summarize the total cost and VAT breakdown',
  'What are the payment terms and validity date?',
  'Estimate total cost if we double the order volume',
];

const QUICK_INVOICE_PROMPTS = [
  'Summarize the billed items and net invoice total',
  'What are the payment terms and bank transfer details?',
  'When is payment due and what is the PO number?',
];

const QUICK_NOTICE_PROMPTS = [
  'Summarize the key points of this official note',
  'Which products or references are mentioned?',
  'How can we contact Wings Enterprises about this note?',
];

const FALLBACK_PUBLIC_RATES: Record<CurrencyCode, number> = {
  LKR: 1,
  USD: 0.00338,
  EUR: 0.00312,
  GBP: 0.00266,
  AED: 0.01241,
  INR: 0.285,
  SGD: 0.00452,
  AUD: 0.00518,
  JPY: 0.51,
};

export const PublicQuoteView: React.FC<PublicQuoteViewProps> = ({
  shareId,
  routeKind = 'quote',
  isDark,
  onToggleTheme,
}) => {
  const [snapshot, setSnapshot] = useState<PublicQuoteSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unavailableTitle, setUnavailableTitle] = useState<
    'Quotation Unavailable' | 'Invoice Unavailable' | 'Note Unavailable'
  >(
    routeKind === 'invoice'
      ? 'Invoice Unavailable'
      : routeKind === 'notice'
        ? 'Note Unavailable'
        : 'Quotation Unavailable'
  );
  const [exporting, setExporting] = useState<'pdf' | 'png' | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportProgress, setExportProgress] = useState<PdfExportProgressState>({
    visible: false,
    percent: 0,
    stage: '',
    formatLabel: 'A4 PDF',
  });

  const [volumeMultiplier, setVolumeMultiplier] = useState<number>(1);
  const prefersReducedMotion = useReducedMotion();
  const [previewCurrency, setPreviewCurrency] = useState<CurrencyCode>('LKR');
  const [rates, setRates] = useState<Record<CurrencyCode, number>>(FALLBACK_PUBLIC_RATES);
  const [clientSelectedTier, setClientSelectedTier] = useState<PackageTierName | undefined>(undefined);
  const [clientOptionalSelection, setClientOptionalSelection] = useState<Record<string, boolean>>({});

  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const messagesRef = useRef<AgentMessage[]>([]);
  const [publicLiveOpen, setPublicLiveOpen] = useState(false);
  const [publicLiveLang, setPublicLiveLang] = useState<LiveVoiceLanguage>('auto');

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);

  const [clientActionMode, setClientActionMode] = useState<'approve' | 'revision' | null>(null);
  const [signModalOpen, setSignModalOpen] = useState(false);
  const [clientNote, setClientNote] = useState('');
  const [clientPoRef, setClientPoRef] = useState('');
  const [copiedHash, setCopiedHash] = useState(false);
  const appliedPortalThemeRef = useRef(false);

  // Universal multi-device A4 responsive viewport scaling (phone, tablet, laptop)
  const docContainerRef = useRef<HTMLDivElement | null>(null);
  const docContentRef = useRef<HTMLDivElement | null>(null);
  const [docFitScale, setDocFitScale] = useState<number>(1);
  const [docZoomMode, setDocZoomMode] = useState<'fit' | 'actual'>('fit');
  const [docCustomScale, setDocCustomScale] = useState<number | null>(null);
  const [docNaturalHeight, setDocNaturalHeight] = useState<number>(1123);

  useEffect(() => {
    const container = docContainerRef.current;
    if (!container) return;
    const updateFit = () => {
      const viewportBound = typeof window !== 'undefined' ? window.innerWidth - 36 : container.clientWidth;
      const measuredWidth = Math.min(container.clientWidth || viewportBound, viewportBound);
      const avail = Math.max(240, measuredWidth - 8);
      const nextFit = Math.min(1, Math.max(0.32, avail / 794));
      setDocFitScale(Number(nextFit.toFixed(4)));
    };
    updateFit();
    window.addEventListener('resize', updateFit);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateFit) : null;
    ro?.observe(container);
    return () => {
      window.removeEventListener('resize', updateFit);
      ro?.disconnect();
    };
  }, [snapshot]);

  useEffect(() => {
    const content = docContentRef.current;
    if (!content || typeof ResizeObserver === 'undefined') return;
    const updateHeight = () => {
      const measured = Math.max(1123, Math.ceil(content.scrollHeight || content.offsetHeight || 1123));
      setDocNaturalHeight(measured);
    };
    updateHeight();
    const ro = new ResizeObserver(updateHeight);
    ro.observe(content);
    return () => ro.disconnect();
  }, [snapshot, volumeMultiplier, previewCurrency]);

  const effectiveDocScale =
    docCustomScale !== null ? docCustomScale : docZoomMode === 'actual' ? 1 : docFitScale;

  useEffect(() => {
    fetch('/api/rates')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { rates?: Record<CurrencyCode, number> } | null) => {
        if (data?.rates?.USD) setRates({ ...FALLBACK_PUBLIC_RATES, ...data.rates });
      })
      .catch(() => {
        // Keep baseline LKR rates
      });
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setUnavailableTitle(
      routeKind === 'invoice'
        ? 'Invoice Unavailable'
        : routeKind === 'notice'
          ? 'Note Unavailable'
          : 'Quotation Unavailable'
    );

    appliedPortalThemeRef.current = false;

    fetchPublicQuoteSnapshot(shareId)
      .then((raw) => {
        if (!active) return;
        const normalized = normalizePublicQuoteSnapshot(raw);
        const unavailableCheck = resolvePublicUnavailableState(routeKind, normalized);
        if (unavailableCheck.unavailable || !normalized) {
          setUnavailableTitle(unavailableCheck.title);
          setError(unavailableCheck.message);
          setSnapshot(null);
        } else {
          setSnapshot(normalized);
          setPreviewCurrency(normalized.quoteData.currency || 'LKR');
          const approvalRecord = normalized.clientApproval || normalized.quoteData.clientApproval;
          const baseItems = normalized.quoteData.payload.lineItems || [];
          const initTier =
            approvalRecord?.selectedPackageTier ||
            resolveActivePackageTier(normalized.quoteData.payload);
          setClientSelectedTier(initTier);
          const initOptional: Record<string, boolean> = {};
          const lockedOptionalSet = approvalRecord?.selectedOptionalItemIds
            ? new Set(approvalRecord.selectedOptionalItemIds)
            : null;
          baseItems.forEach((li) => {
            if (li.optional) {
              initOptional[li.id] = lockedOptionalSet
                ? lockedOptionalSet.has(li.id)
                : li.selected !== false;
            }
          });
          setClientOptionalSelection(initOptional);
          const resolvedMode =
            routeKind === 'invoice' || normalized.quoteData.payload.documentMode === 'invoice'
              ? 'invoice'
              : routeKind === 'notice' || normalized.quoteData.payload.documentMode === 'note'
                ? 'note'
                : 'quotation';
          const initialGreeting = resolvePublicAiInitialGreeting(
            normalized.verificationConfig,
            resolvedMode
          );
          setMessages([
            {
              id: 'welcome',
              role: 'assistant',
              text: initialGreeting,
            },
          ]);
        }
      })
      .catch(() => {
        if (!active) return;
        setUnavailableTitle(
          routeKind === 'invoice'
            ? 'Invoice Unavailable'
            : routeKind === 'notice'
              ? 'Note Unavailable'
              : 'Quotation Unavailable'
        );
        setError(
          routeKind === 'invoice'
            ? 'Unable to load this verified invoice right now. Please refresh or retry.'
            : routeKind === 'notice'
              ? 'Unable to load this verified note right now. Please refresh or retry.'
              : 'Unable to load this verified quotation right now. Please refresh or retry.'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [shareId, routeKind]);

  useEffect(() => {
    if (!snapshot || appliedPortalThemeRef.current) return;
    const pref = snapshot.verificationConfig?.portalThemePreference;
    appliedPortalThemeRef.current = true;
    if (pref === 'light-glass' && isDark) {
      onToggleTheme();
    } else if (pref === 'dark-glass' && !isDark) {
      onToggleTheme();
    }
  }, [snapshot, isDark, onToggleTheme]);

  // Silent, zero-friction public activity telemetry (never shows popups or blocks UI)
  type RichClientDeviceHints = {
    model?: string;
    platform?: string;
    platformVersion?: string;
    architecture?: string;
    bitness?: string;
    mobile?: boolean;
    fullVersionList?: string;
    screenWidth?: number;
    screenHeight?: number;
    devicePixelRatio?: number;
    gpuRenderer?: string;
  };

  const clientOsHintsRef = useRef<RichClientDeviceHints | null | undefined>(undefined);

  const readBestEffortWebGlRenderer = (): string | undefined => {
    try {
      const canvas = document.createElement('canvas');
      const gl =
        canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false }) ||
        canvas.getContext('experimental-webgl');
      if (!gl || !('getExtension' in gl)) return undefined;
      const webgl = gl as WebGLRenderingContext;
      const debugExt = webgl.getExtension('WEBGL_debug_renderer_info');
      const rawRenderer = debugExt
        ? webgl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL)
        : webgl.getParameter(webgl.RENDERER);
      const loseExt = webgl.getExtension('WEBGL_lose_context');
      if (loseExt) loseExt.loseContext();
      if (typeof rawRenderer === 'string' && rawRenderer.trim()) {
        return rawRenderer.trim().slice(0, 140);
      }
    } catch {
      // Graceful fallback when WebGL is disabled or unavailable
    }
    return undefined;
  };

  const resolveClientOsHints = async (): Promise<RichClientDeviceHints | undefined> => {
    if (clientOsHintsRef.current !== undefined) {
      return clientOsHintsRef.current || undefined;
    }
    const hints: RichClientDeviceHints = {};
    try {
      if (typeof window !== 'undefined' && window.screen) {
        if (Number.isFinite(window.screen.width) && window.screen.width > 0) {
          hints.screenWidth = Math.round(window.screen.width);
        }
        if (Number.isFinite(window.screen.height) && window.screen.height > 0) {
          hints.screenHeight = Math.round(window.screen.height);
        }
      }
      if (typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)) {
        hints.devicePixelRatio = Number(window.devicePixelRatio.toFixed(2));
      }
      const gpuRenderer = readBestEffortWebGlRenderer();
      if (gpuRenderer) {
        hints.gpuRenderer = gpuRenderer;
      }

      const navWithUaData = navigator as Navigator & {
        userAgentData?: {
          platform?: string;
          mobile?: boolean;
          getHighEntropyValues?: (
            requested: string[]
          ) => Promise<{
            model?: string;
            platform?: string;
            platformVersion?: string;
            architecture?: string;
            bitness?: string;
            mobile?: boolean;
            fullVersionList?: Array<{ brand?: string; version?: string }>;
          }>;
        };
      };
      if (typeof navWithUaData.userAgentData?.getHighEntropyValues === 'function') {
        const vals = await navWithUaData.userAgentData.getHighEntropyValues([
          'model',
          'platform',
          'platformVersion',
          'architecture',
          'bitness',
          'fullVersionList',
        ]);
        if (vals?.model) hints.model = String(vals.model).slice(0, 64);
        if (vals?.platform || navWithUaData.userAgentData.platform) {
          hints.platform = String(vals?.platform || navWithUaData.userAgentData.platform).slice(
            0,
            40
          );
        }
        if (vals?.platformVersion) {
          hints.platformVersion = String(vals.platformVersion).slice(0, 32);
        }
        if (vals?.architecture) hints.architecture = String(vals.architecture).slice(0, 24);
        if (vals?.bitness) hints.bitness = String(vals.bitness).slice(0, 16);
        if (typeof vals?.mobile === 'boolean') {
          hints.mobile = vals.mobile;
        } else if (typeof navWithUaData.userAgentData.mobile === 'boolean') {
          hints.mobile = navWithUaData.userAgentData.mobile;
        }
        if (Array.isArray(vals?.fullVersionList) && vals.fullVersionList.length > 0) {
          const summary = vals.fullVersionList
            .filter((b) => b?.brand && !/Not[_;]?A|Brand/i.test(b.brand))
            .slice(0, 3)
            .map((b) => `${b.brand} ${b.version || ''}`.trim())
            .join(', ')
            .slice(0, 120);
          if (summary) hints.fullVersionList = summary;
        }
      } else if (navWithUaData.userAgentData?.platform) {
        hints.platform = navWithUaData.userAgentData.platform.slice(0, 40);
        if (typeof navWithUaData.userAgentData.mobile === 'boolean') {
          hints.mobile = navWithUaData.userAgentData.mobile;
        }
      }
    } catch {
      // Graceful fallback for browsers without Client Hints
    }
    const hasAnyHint = Object.keys(hints).length > 0;
    clientOsHintsRef.current = hasAnyHint ? hints : null;
    return hasAnyHint ? hints : undefined;
  };

  const trackPublicActivity = (
    eventType: PublicActivityEventType,
    detail?: string,
    targetShareId?: string
  ) => {
    const sid = (targetShareId || snapshot?.shareId || shareId || '').trim();
    if (!sid || typeof window === 'undefined') return;
    let timezone: string | undefined;
    try {
      timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
    } catch {
      timezone = undefined;
    }
    const cleanDetail = typeof detail === 'string' ? detail.trim().slice(0, 120) : undefined;
    void resolveClientOsHints().then((clientHints) =>
      fetch(`/api/public-quotes/${encodeURIComponent(sid)}/track-activity`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({
          eventType,
          ...(cleanDetail ? { detail: cleanDetail } : {}),
          ...(timezone ? { timezone } : {}),
          ...(clientHints ? { clientHints, clientOsHints: clientHints } : {}),
        }),
      }).catch(() => {
        // Silent best-effort telemetry; never disturb client experience
      })
    );
  };

  // Fire silent page_view once per browser session per shareId once snapshot loads cleanly
  useEffect(() => {
    if (!snapshot?.shareId || typeof window === 'undefined') return;
    const sessionKey = `wings_public_pv_${snapshot.shareId}`;
    try {
      if (window.sessionStorage.getItem(sessionKey) === '1') return;
      window.sessionStorage.setItem(sessionKey, '1');
    } catch {
      // Ignore storage access errors in private iframes
    }
    const modeLabel =
      routeKind === 'invoice' || snapshot.quoteData.payload.documentMode === 'invoice'
        ? 'Invoice'
        : routeKind === 'notice' || snapshot.quoteData.payload.documentMode === 'note'
          ? 'Official Note'
          : 'Quotation';
    trackPublicActivity('page_view', `${modeLabel} #${snapshot.quoteNumber}`, snapshot.shareId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot?.shareId]);

  const availablePackageTiers = useMemo(
    () => extractAvailablePackageTiers(snapshot?.quoteData.payload.lineItems || []),
    [snapshot]
  );

  const optionalLineItems = useMemo(
    () => (snapshot?.quoteData.payload.lineItems || []).filter((li) => li.optional),
    [snapshot]
  );

  const simulatedQuote: Quotation | null = useMemo(() => {
    if (!snapshot) return null;
    const base = snapshot.quoteData;
    const activeRate =
      previewCurrency === base.currency
        ? base.exchangeRate || rates[previewCurrency] || 1
        : rates[previewCurrency] || 1;
    const effectiveTier =
      availablePackageTiers.length > 0
        ? clientSelectedTier && availablePackageTiers.includes(clientSelectedTier)
          ? clientSelectedTier
          : resolveActivePackageTier(base.payload)
        : undefined;
    const scaledItems = (base.payload.lineItems || []).map((li) => ({
      ...li,
      quantity: Math.max(1, Math.round(li.quantity * volumeMultiplier)),
      ...(li.optional
        ? {
            selected:
              typeof clientOptionalSelection[li.id] === 'boolean'
                ? clientOptionalSelection[li.id]
                : li.selected !== false,
          }
        : {}),
    }));
    const payload = {
      ...base.payload,
      selectedPackageTier: effectiveTier,
      lineItems: scaledItems,
    };
    const totals = calculateQuotationTotals(payload, activeRate);
    return {
      ...base,
      currency: previewCurrency,
      exchangeRate: activeRate,
      payload,
      grandTotal: totals.grandTotalDisplay,
      grandTotalLkr: totals.grandTotalLkr,
    };
  }, [
    snapshot,
    volumeMultiplier,
    previewCurrency,
    rates,
    availablePackageTiers,
    clientSelectedTier,
    clientOptionalSelection,
  ]);

  const selectedOptionalItemIds = useMemo(() => {
    if (!simulatedQuote) return [];
    const activeTier = resolveActivePackageTier(simulatedQuote.payload);
    return (simulatedQuote.payload.lineItems || [])
      .filter((li) => li.optional && isLineItemIncludedInTotals(li, activeTier))
      .map((li) => li.id);
  }, [simulatedQuote]);

  const fingerprintHash = useMemo(
    () => (snapshot ? computeQuoteFingerprint(snapshot) : ''),
    [snapshot]
  );

  const validityInfo = useMemo(
    () =>
      simulatedQuote
        ? computeValidityCountdown(simulatedQuote.payload.validUntil)
        : null,
    [simulatedQuote]
  );

  const totalUnits = useMemo(() => {
    if (!simulatedQuote) return 0;
    const activeTier = resolveActivePackageTier(simulatedQuote.payload);
    return (simulatedQuote.payload.lineItems || []).reduce(
      (acc, li) =>
        isLineItemIncludedInTotals(li, activeTier)
          ? acc + li.quantity * (li.unitMultiplier || 1)
          : acc,
      0
    );
  }, [simulatedQuote]);

  const handleExport = async (format: 'pdf' | 'png') => {
    if (!snapshot) return;
    const el = document.getElementById('public-quotation-a4-preview');
    if (!el) return;
    const formatLabel = format === 'pdf' ? 'A4 PDF' : 'HD PNG';
    const resolutionLabel = '2× HD';
    const documentName = snapshot.quoteNumber;
    const detectedSheetCount = Math.max(
      1,
      el.querySelectorAll<HTMLElement>('[data-a4-page="true"]').length || 1
    );
    setExporting(format);
    setExportNotice(null);
    setExportProgress({
      visible: true,
      percent: 8,
      stage:
        detectedSheetCount > 1
          ? `Preparing ${detectedSheetCount} verified A4 sheets…`
          : 'Preparing verified A4 document…',
      formatLabel,
      resolutionLabel,
      documentName,
      currentPage: 1,
      totalPages: detectedSheetCount,
    });
    try {
      await exportQuotationPreview(
        el,
        snapshot.quoteNumber ||
          (routeKind === 'invoice'
            ? 'Wings-Invoice'
            : routeKind === 'notice'
              ? 'Wings-Note'
              : 'Wings-Quotation'),
        {
          format,
          paperSize: 'a4',
          includeProductThumbnails: true,
          highResScale: 2,
          showPageNumbers: false,
        },
        {
          strictSinglePage: routeKind !== 'notice',
          onProgress: (percent, stage, meta) => {
            setExportProgress({
              visible: true,
              percent,
              stage,
              formatLabel,
              resolutionLabel,
              documentName,
              currentPage: meta?.currentPage ?? 1,
              totalPages: meta?.totalPages ?? detectedSheetCount,
            });
          },
        }
      );
      setExportNotice(`Downloaded ${snapshot.quoteNumber}.${format}`);
      trackPublicActivity(
        format === 'pdf' ? 'pdf_downloaded' : 'png_downloaded',
        `${snapshot.quoteNumber}.${format}`
      );
      setTimeout(() => setExportNotice(null), 3000);
      await new Promise((r) => setTimeout(r, 950));
    } catch (err) {
      setExportNotice(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setExportProgress((prev) => ({ ...prev, visible: false }));
      setExporting(null);
    }
  };

  const handleExportCsv = () => {
    if (!simulatedQuote) return;
    const rows = [
      ['#', 'SKU', 'Item', 'Description', 'Qty', 'Unit', `Unit Price (${simulatedQuote.currency})`, 'Discount %', `Net Total (${simulatedQuote.currency})`],
      ...simulatedQuote.payload.lineItems.map((item, idx) => {
        const line = calculateLineItemLkr(item);
        const unitDisplay = (item.unitPriceLkr * simulatedQuote.exchangeRate).toFixed(2);
        const netDisplay = (line.netLkr * simulatedQuote.exchangeRate).toFixed(2);
        return [
          String(idx + 1),
          item.sku,
          item.name,
          item.description || '',
          String(item.quantity),
          item.unit,
          unitDisplay,
          String(item.discountPercent),
          netDisplay,
        ];
      }),
    ];
    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${simulatedQuote.quoteNumber || 'quotation'}-items.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setExportNotice(`Exported ${simulatedQuote.quoteNumber}-items.csv`);
    setTimeout(() => setExportNotice(null), 3000);
  };

  const handleAsk = async (
    promptText?: string,
    opts?: { fromLiveVoice?: boolean }
  ): Promise<{ replyText: string }> => {
    const q = (promptText ?? question).trim();
    if (!q || !snapshot || !simulatedQuote) return { replyText: '' };
    if (asking && !opts?.fromLiveVoice) return { replyText: '' };
    const userMsg: AgentMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: q,
    };
    const nextHistory = [...messagesRef.current, userMsg];
    messagesRef.current = nextHistory;
    setMessages(nextHistory);
    if (!opts?.fromLiveVoice) {
      setQuestion('');
    }
    setAsking(true);
    trackPublicActivity('ai_question_asked', q.slice(0, 96));

    const mergedCfg = {
      ...(snapshot.presetData?.config || {}),
      ...(simulatedQuote.payload.presetOverrides || {}),
    };
    const isDocInvoice =
      routeKind === 'invoice' ||
      simulatedQuote.payload.documentMode === 'invoice' ||
      mergedCfg.documentMode === 'invoice';
    const isDocNote =
      !isDocInvoice &&
      (routeKind === 'notice' ||
        simulatedQuote.payload.documentMode === 'note' ||
        mergedCfg.documentMode === 'note');
    const isDeliveryNoteDoc =
      simulatedQuote.payload.documentSubtype === 'delivery_note' ||
      String(simulatedQuote.payload.title || '').toUpperCase().includes('DELIVERY NOTE');
    const pricingHiddenOnDoc =
      isDeliveryNoteDoc ||
      mergedCfg.showItemUnitPrice === false ||
      mergedCfg.showItemLineTotal === false ||
      (isDocNote && mergedCfg.showItemUnitPrice !== true);

    const buildSafeFallback = (timedOut: boolean) => {
      if (isDocNote) {
        const subj = simulatedQuote.payload.noteSubject?.trim();
        return timedOut
          ? `The assistant took too long to respond. Please review Official Note #${simulatedQuote.quoteNumber}${subj ? ` ("${subj}")` : ''} above or contact ${simulatedQuote.payload.companyName || 'Wings Enterprises'} directly.`
          : `Please refer to Official Note #${simulatedQuote.quoteNumber}${subj ? ` — ${subj}` : ''} above, or reach out to ${simulatedQuote.payload.companyName || 'Wings Enterprises'} for clarification.`;
      }
      if (pricingHiddenOnDoc) {
        return `Please refer to verified document #${simulatedQuote.quoteNumber} above (${simulatedQuote.payload.lineItems.length} item(s)). Pricing is not listed on this document — please contact ${simulatedQuote.payload.companyName || 'Wings Enterprises'} using the contact details in the portal footer.`;
      }
      return `Instant summary (${volumeMultiplier}× volume): Net Total is ${formatMoney(simulatedQuote.grandTotal, previewCurrency)} across ${simulatedQuote.payload.lineItems.length} line item(s), valid until ${simulatedQuote.payload.validUntil}.`;
    };

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 25_000);

    try {
      const resp = await fetch('/api/ai/public-quote-qa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          shareId: snapshot.shareId,
          question: q,
          volumeMultiplier,
          displayCurrency: previewCurrency,
          liveVoiceMode: Boolean(opts?.fromLiveVoice),
          history: nextHistory.slice(-8).map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = await readJsonResponse<{ reply?: string; error?: string }>(
        resp,
        'AI concierge could not answer right now'
      );
      const replyText = data.reply || data.error || buildSafeFallback(false);
      const assistantMsg: AgentMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        text: replyText,
      };
      messagesRef.current = [...messagesRef.current, assistantMsg];
      setMessages((prev) => [...prev, assistantMsg]);
      return { replyText };
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      const fallback = buildSafeFallback(isAbort);
      const assistantMsg: AgentMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        text: fallback,
      };
      messagesRef.current = [...messagesRef.current, assistantMsg];
      setMessages((prev) => [...prev, assistantMsg]);
      return { replyText: fallback };
    } finally {
      window.clearTimeout(timeoutId);
      setAsking(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen liquid-canvas flex flex-col items-center justify-center px-4">
        <div className="liquid-glass-strong rounded-[32px] p-8 flex flex-col items-center gap-4 max-w-sm w-full text-center relative z-10">
          <Loader2 className="w-8 h-8 text-sky-600 dark:text-sky-400 animate-spin" />
          <div>
            <h1 className="font-display font-bold text-lg text-slate-900 dark:text-white">
              {routeKind === 'invoice'
                ? 'Verifying Live Invoice'
                : routeKind === 'notice'
                  ? 'Verifying Live Note'
                  : 'Verifying Live Quotation'}
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
              {routeKind === 'invoice'
                ? 'Retrieving authenticated A4 invoice record…'
                : routeKind === 'notice'
                  ? 'Retrieving authenticated A4 note record…'
                  : 'Retrieving authenticated A4 quotation record…'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (error || !snapshot || !simulatedQuote) {
    return (
      <div className="min-h-screen liquid-canvas flex flex-col items-center justify-center px-4">
        <div
          data-testid="public-unavailable-card"
          className="liquid-glass-strong rounded-[32px] p-8 max-w-md w-full text-center relative z-10"
        >
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto">
            <FileWarning className="w-6 h-6 text-amber-600 dark:text-amber-300" />
          </div>
          <h1
            data-testid="public-unavailable-heading"
            className="mt-4 font-display font-bold text-xl text-slate-900 dark:text-white"
          >
            {unavailableTitle}
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {error ||
              (routeKind === 'invoice'
                ? 'This official invoice is no longer available or has been removed.'
                : routeKind === 'notice'
                  ? 'This official note is no longer available or has been removed.'
                  : 'This quotation is no longer available or has been removed.')}
          </p>
        </div>
      </div>
    );
  }

  const cfg = snapshot.verificationConfig;
  const preset = snapshot.presetData;
  const mergedPresetConfig = {
    ...preset.config,
    ...(simulatedQuote.payload.presetOverrides || {}),
  };
  const isInvoiceMode =
    routeKind === 'invoice' ||
    simulatedQuote.payload.documentMode === 'invoice' ||
    mergedPresetConfig.documentMode === 'invoice';
  const isNoteMode =
    !isInvoiceMode &&
    (routeKind === 'notice' ||
      simulatedQuote.payload.documentMode === 'note' ||
      mergedPresetConfig.documentMode === 'note');
  const activeDocMode = isInvoiceMode ? 'invoice' : isNoteMode ? 'note' : 'quotation';
  const resolvedPortalBranding = resolvePortalHeaderBranding(cfg, activeDocMode);
  const resolvedHeroBadge = resolveCertificateBadge(
    mergedPresetConfig,
    '',
    cfg.customHeroBadge
  );
  const publicUrl =
    typeof window !== 'undefined'
      ? buildPublicShareUrl(
          window.location.origin,
          snapshot.shareId,
          isInvoiceMode ? 'invoice' : isNoteMode ? 'note' : 'quotation'
        )
      : '';

  const showVolumeSim = !isNoteMode && !isInvoiceMode && cfg.allowVolumeSimulator !== false;
  const showCurrencySim = !isNoteMode && cfg.allowCurrencySwitch !== false;
  const showClientActions = cfg.enableClientResponseActions !== false;
  const showHash = cfg.showVerificationHash !== false;
  const showCountdown = !isNoteMode && !isInvoiceMode && cfg.showValidityCountdown !== false;
  const allowCsv = !isNoteMode && cfg.allowClientCsvExport !== false;
  const showQuickCards = !isNoteMode && cfg.showQuickSummaryCards !== false;
  const qrSectionOrder = normalizeSectionOrder<QrPortalSectionId>(
    cfg.qrSectionOrder,
    DEFAULT_QR_SECTION_ORDER
  );
  const btnRadius =
    cfg.portalButtonRadius === 'rounded'
      ? 'rounded-2xl'
      : cfg.portalButtonRadius === 'soft'
        ? 'rounded-[22px]'
        : 'rounded-full';

  const tintBackdropStyle: React.CSSProperties = {
    ...(cfg.portalTintStyle === 'emerald'
      ? {
          backgroundImage:
            'radial-gradient(ellipse 68% 55% at 15% 10%, rgba(16, 185, 129, 0.22), transparent 65%)',
        }
      : cfg.portalTintStyle === 'ocean'
        ? {
            backgroundImage:
              'radial-gradient(ellipse 68% 55% at 85% 10%, rgba(2, 132, 199, 0.26), transparent 65%)',
          }
        : cfg.portalTintStyle === 'slate'
          ? {
              backgroundImage:
                'radial-gradient(ellipse 68% 55% at 50% 0%, rgba(100, 116, 139, 0.2), transparent 65%)',
            }
          : {}),
    ...(cfg.portalGlassIntensity === 'subtle'
      ? ({ '--glass-opacity': '0.42' } as React.CSSProperties)
      : cfg.portalGlassIntensity === 'deep'
        ? ({ '--glass-opacity': '0.86' } as React.CSSProperties)
        : {}),
  };

  const resolvedContact = resolvePublicPortalContactDetails(
    cfg,
    simulatedQuote.payload.companyPhone,
    simulatedQuote.payload.companyEmail
  );
  const cleanWhatsAppDigits = resolvedContact.cleanWhatsAppDigits;
  const buildClientResponseText = (mode: 'approve' | 'revision') =>
    buildPublicClientResponseText({
      mode,
      documentMode: activeDocMode,
      quoteNumber: simulatedQuote.quoteNumber,
      customerName: simulatedQuote.payload.customerName,
      noteSubject: simulatedQuote.payload.noteSubject,
      formattedTotal: formatMoney(simulatedQuote.grandTotal, previewCurrency),
      volumeMultiplier,
      clientPoRef,
      clientNote,
      fingerprintHash,
      publicUrl,
    });

  const safeCtaUrl =
    cfg.customCtaUrl && /^https?:\/\//i.test(cfg.customCtaUrl.trim())
      ? cfg.customCtaUrl.trim()
      : '';

  return (
    <div className="min-h-screen liquid-canvas pb-16 relative" style={tintBackdropStyle}>
      {/* Verified Portal Top Header (Strictly client-facing — zero Back to Workspace links) */}
      <header className="sticky top-0 z-30 px-2.5 sm:px-6 pt-2.5 sm:pt-3 pb-2">
        <div
          className={`liquid-dock-lens max-w-[1380px] mx-auto px-3 sm:px-6 py-2.5 sm:py-3 flex flex-wrap items-center gap-2.5 sm:gap-4 overflow-hidden ${
            cfg.portalHeaderStyle === 'centered-executive'
              ? 'rounded-[26px] sm:rounded-[30px] flex-col text-center justify-center'
              : cfg.portalHeaderStyle === 'compact-bar'
              ? 'rounded-[24px] sm:rounded-full justify-between py-2'
              : 'rounded-[24px] sm:rounded-[28px] justify-between'
          }`}
        >
          <div
            className={`flex items-center gap-3 min-w-0 ${
              cfg.portalHeaderStyle === 'centered-executive' ? 'flex-col' : ''
            }`}
          >
            <img
              src={preset.config?.logoUrl || OFFICIAL_WINGS_LOGO_PATH}
              alt={simulatedQuote.payload.companyName || 'Wings Enterprises'}
              referrerPolicy="no-referrer"
              className="h-9 w-auto object-contain shrink-0"
            />
            <div className="min-w-0">
              <div
                className={`flex items-center gap-2 flex-wrap ${
                  cfg.portalHeaderStyle === 'centered-executive' ? 'justify-center' : ''
                }`}
              >
                {resolvedPortalBranding.portalTitle && (
                  <h1
                    data-testid="public-portal-title"
                    className="font-display font-bold text-sm sm:text-base text-slate-900 dark:text-white truncate"
                  >
                    {resolvedPortalBranding.portalTitle}
                  </h1>
                )}
                {resolvedPortalBranding.verifiedBadgeText && (
                  <span
                    data-testid="public-portal-verified-badge"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold px-3 py-0.5 rounded-full text-white shrink-0"
                    style={{ backgroundColor: cfg.accentColor || '#0284c7' }}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{resolvedPortalBranding.verifiedBadgeText}</span>
                  </span>
                )}
                {resolvedHeroBadge && (
                  <span
                    data-testid="qr-hero-certificate-badge"
                    className="inline-flex items-center gap-1 text-[10.5px] font-medium px-2.5 py-0.5 rounded-full bg-white/75 dark:bg-slate-800/75 text-slate-700 dark:text-sky-200 border border-slate-900/10 dark:border-sky-200/20 shrink-0"
                  >
                    <Award className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                    <span>{resolvedHeroBadge}</span>
                  </span>
                )}
                {showCountdown && validityInfo && (
                  <span
                    data-testid="qr-validity-countdown"
                    className={`inline-flex items-center gap-1 text-[10.5px] font-semibold px-2.5 py-0.5 rounded-full shrink-0 ${
                      validityInfo.status === 'expired'
                        ? 'bg-red-500/15 text-red-700 dark:text-red-300 border border-red-400/30'
                        : validityInfo.status === 'expiring'
                        ? 'bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-400/30'
                        : 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border border-emerald-400/30'
                    }`}
                  >
                    <Clock className="w-3 h-3" />
                    <span>{validityInfo.label}</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                {isInvoiceMode ? (
                  <>
                    Invoice #{simulatedQuote.quoteNumber} · Billed to{' '}
                    {simulatedQuote.payload.customerName || 'Valued Client'} · Invoice Total:{' '}
                    <span className="font-mono-num font-semibold text-slate-900 dark:text-white">
                      {formatMoney(simulatedQuote.grandTotal, simulatedQuote.currency)}
                    </span>
                  </>
                ) : isNoteMode ? (
                  <>
                    Official Note #{simulatedQuote.quoteNumber} ·{' '}
                    {simulatedQuote.payload.noteSubject || simulatedQuote.payload.title} · Addressed to{' '}
                    {simulatedQuote.payload.customerName || 'Valued Recipient'}
                  </>
                ) : (
                  <>
                    Quote #{simulatedQuote.quoteNumber} · Prepared for{' '}
                    {simulatedQuote.payload.customerName || 'Valued Client'} · Net Total:{' '}
                    <span className="font-mono-num font-semibold text-slate-900 dark:text-white">
                      {formatMoney(simulatedQuote.grandTotal, simulatedQuote.currency)}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div
            data-testid="public-header-actions"
            className="w-full sm:w-auto flex flex-wrap items-center justify-center sm:justify-end gap-1.5 sm:gap-2"
          >
            <button
              type="button"
              onClick={() => window.print()}
              className={`liquid-btn-ghost h-8 sm:h-9 px-2.5 sm:px-3.5 ${btnRadius} text-xs font-medium flex items-center gap-1.5 cursor-pointer`}
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Print</span>
            </button>

            {allowCsv && (
              <button
                type="button"
                onClick={handleExportCsv}
                className={`liquid-btn-ghost h-8 sm:h-9 px-2.5 sm:px-3.5 ${btnRadius} text-xs font-medium flex items-center gap-1.5 cursor-pointer`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="hidden sm:inline">CSV</span>
              </button>
            )}

            {cfg.allowClientPdfDownload && (
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => handleExport('pdf')}
                className={`liquid-btn-primary h-8 sm:h-9 px-3 sm:px-4 ${btnRadius} text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60`}
              >
                {exporting === 'pdf' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>Download PDF</span>
              </button>
            )}

            {(cfg.allowClientPngDownload ?? cfg.allowClientPdfDownload) && (
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => handleExport('png')}
                className={`liquid-btn-ghost h-8 sm:h-9 px-2.5 sm:px-3.5 ${btnRadius} text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-60`}
              >
                {exporting === 'png' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ImageIcon className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">HD PNG</span>
              </button>
            )}

            <button
              type="button"
              role="switch"
              aria-checked={isDark}
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch to Light Liquid Glass' : 'Switch to Dark Liquid Glass'}
              className="liquid-theme-track relative h-8 sm:h-9 w-[76px] sm:w-[86px] rounded-full px-2 sm:px-2.5 flex items-center cursor-pointer select-none transition-all duration-300 shrink-0 hover:scale-105 active:scale-95"
            >
              <span
                className={`text-[11px] font-semibold tracking-tight transition-opacity duration-200 ${
                  isDark ? 'opacity-90 text-slate-200 ml-0.5' : 'opacity-0'
                }`}
              >
                Dark
              </span>
              <span
                className={`text-[11px] font-semibold tracking-tight transition-opacity duration-200 ml-auto ${
                  !isDark ? 'opacity-90 text-slate-700 mr-0.5' : 'opacity-0'
                }`}
              >
                Light
              </span>
              <span
                aria-hidden="true"
                style={{ left: isDark ? '44px' : '2px' }}
                className="liquid-theme-droplet absolute top-1/2 -translate-y-1/2 h-10 w-10 rounded-full flex items-center justify-center pointer-events-none transition-[left] duration-300"
              >
                <span className="absolute inset-x-2 top-[3px] h-[36%] rounded-full bg-gradient-to-b from-white/75 to-transparent" />
                {isDark ? (
                  <Moon className="w-4 h-4 text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.85)]" />
                ) : (
                  <Sun className="w-4 h-4 text-amber-500 drop-shadow-[0_0_6px_rgba(245,158,11,0.55)]" />
                )}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-[1380px] mx-auto px-4 sm:px-6 pt-5 relative z-10">
        <div
          className={`grid gap-6 items-start ${
            cfg.enablePublicAiAgent ? 'grid-cols-1 xl:grid-cols-12' : 'grid-cols-1'
          }`}
        >
          {/* Dynamically Ordered Verified Quotation Portal Column */}
          <div
            className={`${
              cfg.enablePublicAiAgent ? 'xl:col-span-8' : 'max-w-[880px] mx-auto w-full'
            } space-y-4`}
          >
            {exportNotice && (
              <div className="px-4 py-2.5 rounded-full liquid-glass text-xs font-medium text-sky-800 dark:text-sky-200">
                {exportNotice}
              </div>
            )}

            {qrSectionOrder.map((sectionId) => {
              switch (sectionId) {
                case 'announcement':
                  if (!cfg.announcementBanner?.trim()) return null;
                  return (
                    <motion.div
                      key={sectionId}
                      variants={LIQUID_CARD_ENTRANCE_VARIANTS}
                      initial={prefersReducedMotion ? false : 'hidden'}
                      animate="visible"
                      data-qr-section="announcement"
                      data-testid="qr-announcement-banner"
                      className="liquid-glass rounded-full px-4 py-2.5 flex items-center justify-center gap-2 text-xs font-semibold text-slate-800 dark:text-sky-100 text-center"
                    >
                      <Megaphone className="w-3.5 h-3.5 text-sky-600 dark:text-sky-300 shrink-0" />
                      <span>{cfg.announcementBanner}</span>
                    </motion.div>
                  );

                case 'kpis': {
                  if (!showQuickCards) return null;
                  const kpiMotionProps = {
                    variants: LIQUID_CARD_ENTRANCE_VARIANTS,
                    initial: prefersReducedMotion ? (false as const) : ('hidden' as const),
                    animate: 'visible' as const,
                    whileHover: prefersReducedMotion ? undefined : LIQUID_CARD_HOVER_ELEVATION,
                    transition: LIQUID_CARD_ELEVATION_SPRING,
                  };
                  return (
                    <div
                      key={sectionId}
                      data-qr-section="kpis"
                      className="grid grid-cols-2 md:grid-cols-4 gap-3"
                    >
                      <motion.div {...kpiMotionProps} className="liquid-glass rounded-[24px] px-4 py-3">
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <Package className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                          <span>Total Order Volume</span>
                        </div>
                        <p className="mt-1 font-display font-bold text-base text-slate-900 dark:text-white font-mono-num">
                          {totalUnits.toLocaleString()} units
                        </p>
                        <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                          {simulatedQuote.payload.lineItems.length} line item(s) · {volumeMultiplier}× scale
                        </p>
                      </motion.div>

                      <motion.div {...kpiMotionProps} className="liquid-glass rounded-[24px] px-4 py-3">
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>{isInvoiceMode ? 'Net Invoice Total' : 'Net Quotation Total'}</span>
                        </div>
                        <p className="mt-1 font-display font-bold text-base text-slate-900 dark:text-white font-mono-num">
                          {formatMoney(simulatedQuote.grandTotal, simulatedQuote.currency)}
                        </p>
                        <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                          {simulatedQuote.payload.vatEnabled
                            ? `Includes ${simulatedQuote.payload.taxRatePercent}% VAT`
                            : 'Tax-exempt / net pricing'}
                        </p>
                      </motion.div>

                      <motion.div {...kpiMotionProps} className="liquid-glass rounded-[24px] px-4 py-3">
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <Truck className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                          <span>{isInvoiceMode ? 'PO / Payment Info' : 'Dispatch & Terms'}</span>
                        </div>
                        <p className="mt-1 font-display font-bold text-sm text-slate-900 dark:text-white truncate">
                          {isInvoiceMode
                            ? simulatedQuote.payload.invoicePoNumber ||
                              simulatedQuote.payload.bankDetails?.bankName ||
                              'Commercial Settlement'
                            : simulatedQuote.payload.deliveryLeadTime ||
                              simulatedQuote.payload.incoterms ||
                              'Standard Dispatch'}
                        </p>
                        <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                          {isInvoiceMode
                            ? simulatedQuote.payload.bankDetails?.bankName || 'Wire / Bank Transfer'
                            : simulatedQuote.payload.incoterms ||
                              simulatedQuote.payload.packingSpec ||
                              'Direct factory fulfillment'}
                        </p>
                      </motion.div>

                      <motion.div {...kpiMotionProps} className="liquid-glass rounded-[24px] px-4 py-3">
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          <span>{isInvoiceMode ? 'Payment Due' : 'Quote Validity'}</span>
                        </div>
                        <p className="mt-1 font-display font-bold text-sm text-slate-900 dark:text-white">
                          {isInvoiceMode
                            ? simulatedQuote.payload.showDueDateOnInvoice === false
                              ? 'On Receipt'
                              : simulatedQuote.payload.invoiceDueDate ||
                                simulatedQuote.payload.validUntil
                            : validityInfo?.label || simulatedQuote.payload.validUntil}
                        </p>
                        <p className="text-[10.5px] text-slate-500 dark:text-slate-400 font-mono-num">
                          {isInvoiceMode
                            ? `Issued ${simulatedQuote.payload.issueDate}`
                            : `Expires ${simulatedQuote.payload.validUntil}`}
                        </p>
                      </motion.div>
                    </div>
                  );
                }

                case 'simulator':
                  if (!showVolumeSim && !showCurrencySim) return null;
                  return (
                    <motion.div
                      key={sectionId}
                      variants={LIQUID_CARD_ENTRANCE_VARIANTS}
                      initial={prefersReducedMotion ? false : 'hidden'}
                      animate="visible"
                      data-qr-section="simulator"
                      className="liquid-glass rounded-[28px] p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                        <SlidersHorizontal className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                        <span>
                          {showVolumeSim && showCurrencySim
                            ? 'Order Volume & Currency Simulator'
                            : showVolumeSim
                              ? 'Order Volume Simulator'
                              : 'Currency Preview Switcher'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {showVolumeSim && (
                          <>
                            {[1, 2, 3, 5].map((mult) => (
                              <motion.button
                                key={mult}
                                type="button"
                                whileTap={{ scale: 0.95 }}
                                transition={LIQUID_BUTTON_SPRING}
                                onClick={() => setVolumeMultiplier(mult)}
                                className={`px-3 py-1.5 ${btnRadius} text-xs font-mono-num font-semibold cursor-pointer ${
                                  volumeMultiplier === mult ? 'liquid-btn-primary' : 'liquid-btn-ghost'
                                }`}
                              >
                                {mult}×
                              </motion.button>
                            ))}
                            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                              <span>Custom:</span>
                              <input
                                type="number"
                                min={0.5}
                                max={100}
                                step={0.5}
                                aria-label="Custom order volume multiplier"
                                value={volumeMultiplier}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  if (Number.isFinite(val) && val > 0)
                                    setVolumeMultiplier(Math.min(100, val));
                                }}
                                className="liquid-input w-16 px-2.5 py-1.5 rounded-full text-xs font-mono-num text-center"
                              />
                            </label>
                          </>
                        )}
                        {showCurrencySim && (
                          <LiquidSelect
                            ariaLabel="Simulate preview currency"
                            size="xs"
                            minMenuWidth={145}
                            align="right"
                            value={previewCurrency}
                            onChange={(val) => setPreviewCurrency(val as CurrencyCode)}
                            options={(Object.keys(CURRENCY_META) as CurrencyCode[]).map((code) => ({
                              value: code,
                              label: code,
                              badge: CURRENCY_META[code].symbol,
                            }))}
                          />
                        )}
                        {(volumeMultiplier !== 1 || previewCurrency !== snapshot.quoteData.currency) && (
                          <button
                            type="button"
                            onClick={() => {
                              setVolumeMultiplier(1);
                              setPreviewCurrency(snapshot.quoteData.currency || 'LKR');
                            }}
                            className="text-[11px] text-sky-700 dark:text-sky-300 underline cursor-pointer"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </motion.div>
                  );

                case 'approval': {
                  const activeClientApproval: ClientApprovalRecord | undefined =
                    snapshot.clientApproval || snapshot.quoteData.clientApproval;
                  const hasInteractiveOptions =
                    !isInvoiceMode &&
                    !isNoteMode &&
                    (availablePackageTiers.length > 0 || optionalLineItems.length > 0);
                  const optionsLocked = Boolean(activeClientApproval?.approved);
                  const activeTierForDisplay = simulatedQuote.payload.selectedPackageTier;
                  const visibleOptionalItems = (simulatedQuote.payload.lineItems || []).filter(
                    (li) =>
                      li.optional &&
                      (!li.packageTier ||
                        !activeTierForDisplay ||
                        li.packageTier === activeTierForDisplay)
                  );
                  if (!showClientActions && !activeClientApproval?.approved && !hasInteractiveOptions) {
                    return null;
                  }
                  return (
                    <div
                      key={sectionId}
                      data-qr-section="approval"
                      className="space-y-3"
                    >
                      {hasInteractiveOptions && (
                        <div
                          data-testid="public-addons-configurator"
                          className="liquid-glass rounded-[28px] p-4 sm:p-5 space-y-3.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <div className="w-8 h-8 rounded-2xl bg-sky-500/12 border border-sky-500/20 flex items-center justify-center text-sky-700 dark:text-sky-300">
                                <Layers className="w-4 h-4" />
                              </div>
                              <div>
                                <p className="text-xs font-bold text-slate-900 dark:text-white">
                                  Configure Your Package &amp; Optional Add-Ons
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {optionsLocked
                                    ? 'Configuration locked with signed client approval.'
                                    : 'Switch tiers or toggle optional services to see instant live pricing before signing.'}
                                </p>
                              </div>
                            </div>
                            <div className="text-right">
                              <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                                Live Configured Total
                              </p>
                              <p
                                data-testid="public-configurator-live-total"
                                className="text-base font-display font-bold font-mono-num text-sky-700 dark:text-sky-300"
                              >
                                {formatMoney(simulatedQuote.grandTotal, simulatedQuote.currency)}
                              </p>
                            </div>
                          </div>

                          {availablePackageTiers.length > 0 && (
                            <div className="space-y-1.5">
                              <p className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                                Select Package Tier
                              </p>
                              <div className="flex flex-wrap items-center gap-2">
                                {availablePackageTiers.map((tier) => {
                                  const isSelected = activeTierForDisplay === tier;
                                  return (
                                    <button
                                      key={tier}
                                      type="button"
                                      disabled={optionsLocked}
                                      data-testid={`public-tier-btn-${tier}`}
                                      onClick={() => {
                                        setClientSelectedTier(tier);
                                        if (activeTierForDisplay !== tier) {
                                          trackPublicActivity('tier_switched', `Selected ${tier} tier`);
                                        }
                                      }}
                                      className={`px-4 py-2 ${btnRadius} text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-65 disabled:cursor-not-allowed ${
                                        isSelected
                                          ? 'liquid-btn-primary'
                                          : 'liquid-btn-ghost text-slate-700 dark:text-slate-200'
                                      }`}
                                    >
                                      {optionsLocked && isSelected && <Lock className="w-3 h-3" />}
                                      <span>{tier}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {visibleOptionalItems.length > 0 && (
                            <div className="space-y-2">
                              <p className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                                Optional Add-Ons
                              </p>
                              <div className="grid sm:grid-cols-2 gap-2">
                                {visibleOptionalItems.map((item) => {
                                  const checked = item.selected !== false;
                                  const itemDisplayAmount =
                                    calculateLineItemLkr(item).netLkr * simulatedQuote.exchangeRate;
                                  return (
                                    <label
                                      key={item.id}
                                      data-testid={`public-addon-card-${item.id}`}
                                      className={`flex items-start justify-between gap-3 p-3 rounded-2xl border transition-all ${
                                        optionsLocked ? 'cursor-not-allowed opacity-80' : 'cursor-pointer'
                                      } ${
                                        checked
                                          ? 'bg-sky-500/[0.08] border-sky-500/30 dark:bg-sky-400/[0.1]'
                                          : 'bg-white/55 dark:bg-slate-900/45 border-slate-900/10 dark:border-white/10'
                                      }`}
                                    >
                                      <div className="flex items-start gap-2.5 min-w-0">
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          disabled={optionsLocked}
                                          data-testid={`public-addon-toggle-${item.id}`}
                                          onChange={(e) =>
                                            setClientOptionalSelection((prev) => ({
                                              ...prev,
                                              [item.id]: e.target.checked,
                                            }))
                                          }
                                          className="mt-0.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                                        />
                                        <div className="min-w-0">
                                          <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                            {item.name}
                                          </p>
                                          {item.description && (
                                            <p className="text-[10.5px] text-slate-500 dark:text-slate-400 line-clamp-1">
                                              {item.description}
                                            </p>
                                          )}
                                        </div>
                                      </div>
                                      <span className="text-[11px] font-mono-num font-semibold text-sky-700 dark:text-sky-300 shrink-0">
                                        +{formatMoney(itemDisplayAmount, simulatedQuote.currency)}
                                      </span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {(showClientActions || activeClientApproval?.approved) && (
                        <div className="liquid-glass rounded-[28px] p-4 space-y-3">
                      {activeClientApproval?.approved && (
                        <div
                          data-testid="public-client-approved-badge"
                          className="rounded-2xl p-3.5 bg-emerald-500/[0.1] border border-emerald-500/25 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                              <CheckCircle2 className="w-4.5 h-4.5 text-emerald-700 dark:text-emerald-300" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-600 text-white">
                                  Client Approved
                                </span>
                                <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                  {activeClientApproval.signerName}
                                  {activeClientApproval.signerTitle
                                    ? ` · ${activeClientApproval.signerTitle}`
                                    : ''}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 font-mono-num">
                                Signed {new Date(activeClientApproval.approvedAt).toLocaleString()}
                                {activeClientApproval.selectedPackageTier
                                  ? ` · Tier: ${activeClientApproval.selectedPackageTier}`
                                  : ''}
                                {typeof activeClientApproval.lockedGrandTotal === 'number'
                                  ? ` · Locked Total: ${formatMoney(activeClientApproval.lockedGrandTotal, simulatedQuote.currency)}`
                                  : ''}
                              </p>
                            </div>
                          </div>
                          {activeClientApproval.signatureDataUrl && (
                            <div className="rounded-xl bg-white/95 border border-slate-200/80 px-3 py-1.5 shadow-sm">
                              <img
                                src={activeClientApproval.signatureDataUrl}
                                alt={`Signature of ${activeClientApproval.signerName}`}
                                className="h-9 max-w-[140px] object-contain"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {showClientActions && (
                      <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="text-xs">
                          <p className="font-semibold text-slate-800 dark:text-slate-100">
                            {isInvoiceMode
                              ? `Confirm settlement or inquire about Invoice #${simulatedQuote.quoteNumber}`
                              : isNoteMode
                                ? `Acknowledge or inquire about Note #${simulatedQuote.quoteNumber}`
                                : activeClientApproval?.approved
                                  ? `Quotation #${simulatedQuote.quoteNumber} has been digitally signed`
                                  : `Ready to proceed with Quote #${simulatedQuote.quoteNumber}?`}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {isInvoiceMode
                              ? 'Send remittance reference confirmation or request a billing clarification directly.'
                              : isNoteMode
                                ? 'Confirm receipt of this official announcement or contact Wings Enterprises directly.'
                                : activeClientApproval?.approved
                                  ? 'This approval is locked. You may still contact sales or download your copy.'
                                  : 'Accept and sign online immediately, or send a quick message to sales.'}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {!isInvoiceMode && !isNoteMode && !activeClientApproval?.approved && (
                            <button
                              type="button"
                              data-testid="public-accept-sign-btn"
                              onClick={() => setSignModalOpen(true)}
                              className={`liquid-btn-primary px-4 py-2 ${btnRadius} text-xs font-semibold flex items-center gap-1.5 cursor-pointer`}
                            >
                              <PenTool className="w-3.5 h-3.5" />
                              <span>Accept &amp; Sign Quote</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setClientActionMode((m) => (m === 'approve' ? null : 'approve'))
                            }
                            className={`${!isInvoiceMode && !isNoteMode && !activeClientApproval?.approved ? 'liquid-btn-ghost' : 'liquid-btn-primary'} px-4 py-2 ${btnRadius} text-xs font-semibold flex items-center gap-1.5 cursor-pointer`}
                          >
                            <ThumbsUp className="w-3.5 h-3.5" />
                            <span>
                              {isInvoiceMode
                                ? 'Confirm Payment'
                                : isNoteMode
                                  ? 'Acknowledge Receipt'
                                  : 'Send PO / Note'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setClientActionMode((m) => (m === 'revision' ? null : 'revision'))
                            }
                            className={`liquid-btn-ghost px-4 py-2 ${btnRadius} text-xs font-semibold flex items-center gap-1.5 cursor-pointer`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>
                              {isInvoiceMode
                                ? 'Billing Inquiry'
                                : isNoteMode
                                  ? 'Send Inquiry'
                                  : 'Request Revision'}
                            </span>
                          </button>
                          {cleanWhatsAppDigits && (
                            <a
                              href={`https://wa.me/${cleanWhatsAppDigits}?text=${encodeURIComponent(
                                `Hello ${simulatedQuote.payload.companyName || 'Sales Team'}, regarding ${isInvoiceMode ? 'Invoice' : isNoteMode ? 'Official Note' : 'Quotation'} #${simulatedQuote.quoteNumber} (${publicUrl}).`
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                              onClick={() => trackPublicActivity('whatsapp_clicked', 'WhatsApp Sales')}
                              className={`liquid-btn-ghost px-4 py-2 ${btnRadius} text-xs font-semibold flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300`}
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>WhatsApp Sales</span>
                            </a>
                          )}
                          {cfg.customCtaLabel?.trim() && safeCtaUrl && (
                            <a
                              href={safeCtaUrl}
                              target="_blank"
                              rel="noreferrer"
                              className={`liquid-btn-ghost px-4 py-2 ${btnRadius} text-xs font-semibold flex items-center gap-1.5 text-sky-700 dark:text-sky-300`}
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>{cfg.customCtaLabel}</span>
                            </a>
                          )}
                        </div>
                      </div>

                      {clientActionMode && (
                        <div className="pt-3 border-t border-slate-900/10 dark:border-sky-200/15 space-y-2.5">
                          <div className="grid sm:grid-cols-2 gap-2.5">
                            <input
                              type="text"
                              value={clientPoRef}
                              onChange={(e) => setClientPoRef(e.target.value)}
                              placeholder={
                                isNoteMode
                                  ? 'Your Name / Organization Reference'
                                  : clientActionMode === 'approve'
                                    ? 'Optional Purchase Order (PO) # or Buyer Name'
                                    : 'Your Name / Reference #'
                              }
                              className="liquid-input px-4 py-2 rounded-2xl text-xs"
                            />
                            <input
                              type="text"
                              value={clientNote}
                              onChange={(e) => setClientNote(e.target.value)}
                              placeholder={
                                isNoteMode
                                  ? clientActionMode === 'approve'
                                    ? 'Optional acknowledgment comment…'
                                    : 'Type your question regarding this official note…'
                                  : clientActionMode === 'approve'
                                    ? 'Delivery date preference or dispatch note…'
                                    : 'Describe requested changes (quantity, specs, lead time)…'
                              }
                              className="liquid-input px-4 py-2 rounded-2xl text-xs"
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <a
                              href={`https://wa.me/${cleanWhatsAppDigits}?text=${encodeURIComponent(
                                buildClientResponseText(clientActionMode)
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                              onClick={() =>
                                trackPublicActivity(
                                  'whatsapp_clicked',
                                  clientActionMode === 'approve'
                                    ? isNoteMode
                                      ? 'WhatsApp Note Acknowledgment'
                                      : 'WhatsApp Approval / Confirmation'
                                    : 'WhatsApp Inquiry'
                                )
                              }
                              className={`liquid-btn-primary px-4 py-2 ${btnRadius} text-xs font-semibold inline-flex items-center gap-1.5`}
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>
                                Send{' '}
                                {isNoteMode
                                  ? clientActionMode === 'approve'
                                    ? 'Acknowledgment'
                                    : 'Inquiry'
                                  : isInvoiceMode
                                    ? clientActionMode === 'approve'
                                      ? 'Confirmation'
                                      : 'Inquiry'
                                    : clientActionMode === 'approve'
                                      ? 'Approval'
                                      : 'Revision'}{' '}
                                via WhatsApp
                              </span>
                            </a>
                            <a
                              href={`mailto:${encodeURIComponent(
                                resolvedContact.displayEmail
                              )}?subject=${encodeURIComponent(
                                clientActionMode === 'approve'
                                  ? `${isInvoiceMode ? 'Payment Confirmation — Invoice' : isNoteMode ? 'Acknowledgment — Note' : 'Order Approval — Quotation'} #${simulatedQuote.quoteNumber}`
                                  : `Inquiry / Revision Request — ${isInvoiceMode ? 'Invoice' : isNoteMode ? 'Note' : 'Quotation'} #${simulatedQuote.quoteNumber}`
                              )}&body=${encodeURIComponent(buildClientResponseText(clientActionMode))}`}
                              onClick={() =>
                                trackPublicActivity(
                                  'email_clicked',
                                  clientActionMode === 'approve' ? 'Email Response' : 'Email Inquiry'
                                )
                              }
                              className={`liquid-btn-ghost px-4 py-2 ${btnRadius} text-xs font-semibold inline-flex items-center gap-1.5`}
                            >
                              <Mail className="w-3.5 h-3.5" />
                              <span>Send via Email</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => setClientActionMode(null)}
                              className="text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white ml-auto cursor-pointer"
                            >
                              Close
                            </button>
                          </div>
                        </div>
                      )}
                      </div>
                      )}
                        </div>
                      )}
                    </div>
                  );
                }

                case 'document':
                  return (
                    <div
                      key={sectionId}
                      data-qr-section="document"
                      className="liquid-glass rounded-[30px] p-4 sm:p-6"
                    >
                      <div className="print-hide flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-900/10 dark:border-sky-200/15">
                        <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>
                            {isInvoiceMode ? (
                              <>
                                Read-only official invoice · Issued{' '}
                                <span className="font-mono-num font-semibold">
                                  {simulatedQuote.payload.issueDate}
                                </span>
                                {simulatedQuote.payload.showDueDateOnInvoice !== false && (
                                  <>
                                    {' '}
                                    · Due{' '}
                                    <span className="font-mono-num font-semibold">
                                      {simulatedQuote.payload.invoiceDueDate ||
                                        simulatedQuote.payload.validUntil}
                                    </span>
                                  </>
                                )}
                              </>
                            ) : isNoteMode ? (
                              <>
                                Read-only official note · Issued{' '}
                                <span className="font-mono-num font-semibold">
                                  {simulatedQuote.payload.issueDate}
                                </span>
                              </>
                            ) : (
                              <>
                                Read-only official record · Valid until{' '}
                                <span className="font-mono-num font-semibold">
                                  {simulatedQuote.payload.validUntil}
                                </span>
                                {volumeMultiplier !== 1 && (
                                  <span className="ml-2 text-sky-700 dark:text-sky-300 font-semibold">
                                    (Simulating {volumeMultiplier}× volume)
                                  </span>
                                )}
                              </>
                            )}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {/* Responsive multi-device zoom & fit controls */}
                          <div className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 bg-slate-900/5 dark:bg-white/10 border border-slate-900/10 dark:border-white/15">
                            <button
                              type="button"
                              aria-label="Zoom out document"
                              onClick={() =>
                                setDocCustomScale(
                                  Math.max(0.32, Number((effectiveDocScale - 0.12).toFixed(2)))
                                )
                              }
                              className="p-1 rounded-full text-slate-600 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-white/15 cursor-pointer"
                            >
                              <ZoomOut className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDocCustomScale(null);
                                setDocZoomMode((m) => (m === 'fit' ? 'actual' : 'fit'));
                              }}
                              title="Toggle Fit to Screen / 100% Actual Size"
                              className="px-2 py-0.5 rounded-full text-[10.5px] font-mono-num font-semibold text-slate-700 dark:text-slate-100 hover:bg-white/60 dark:hover:bg-white/15 cursor-pointer inline-flex items-center gap-1"
                            >
                              <Maximize2 className="w-3 h-3" />
                              <span>
                                {docCustomScale !== null
                                  ? `${Math.round(effectiveDocScale * 100)}%`
                                  : docZoomMode === 'fit'
                                    ? `Fit ${Math.round(docFitScale * 100)}%`
                                    : '100%'}
                              </span>
                            </button>
                            <button
                              type="button"
                              aria-label="Zoom in document"
                              onClick={() =>
                                setDocCustomScale(
                                  Math.min(1.4, Number((effectiveDocScale + 0.12).toFixed(2)))
                                )
                              }
                              className="p-1 rounded-full text-slate-600 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-white/15 cursor-pointer"
                            >
                              <ZoomIn className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {showHash && fingerprintHash && (
                            <button
                              type="button"
                              onClick={() => {
                                void copyTextSafely(fingerprintHash).then((copied) => {
                                  if (copied) {
                                    setCopiedHash(true);
                                    setTimeout(() => setCopiedHash(false), 1800);
                                  }
                                });
                              }}
                              title="Copy Document Verification Fingerprint"
                              className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-slate-900/5 dark:bg-white/10 text-[10.5px] font-mono-num text-slate-600 dark:text-sky-200 hover:bg-sky-500/15 cursor-pointer transition-transform hover:scale-105 active:scale-95"
                            >
                              <Fingerprint className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                              <span>{fingerprintHash}</span>
                              {copiedHash ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3 opacity-60" />
                              )}
                            </button>
                          )}
                          <span className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
                            Status: {simulatedQuote.status}
                          </span>
                        </div>
                      </div>

                      <div
                        ref={docContainerRef}
                        data-testid="public-a4-responsive-stage"
                        className={`w-full pb-2 ${
                          effectiveDocScale > docFitScale + 0.01 ? 'overflow-x-auto' : 'overflow-x-hidden'
                        }`}
                      >
                        <div
                          className="mx-auto relative"
                          style={{
                            width: `${Math.round(794 * effectiveDocScale)}px`,
                            height: `${Math.ceil(docNaturalHeight * effectiveDocScale)}px`,
                          }}
                        >
                          <div
                            ref={docContentRef}
                            style={{
                              width: '794px',
                              transform: `scale(${effectiveDocScale})`,
                              transformOrigin: 'top left',
                            }}
                          >
                            <QuotationPreviewA4
                              elementId="public-quotation-a4-preview"
                              quotation={simulatedQuote}
                              preset={preset}
                              pdfBranding={{
                                ...DEFAULT_PDF_BRANDING,
                                companyName:
                                  simulatedQuote.payload.companyName || DEFAULT_PDF_BRANDING.companyName,
                                companyAddress:
                                  simulatedQuote.payload.companyAddress ||
                                  DEFAULT_PDF_BRANDING.companyAddress,
                                companyPhone:
                                  simulatedQuote.payload.companyPhone ||
                                  resolvedContact.displayPhone ||
                                  DEFAULT_PDF_BRANDING.companyPhone,
                                companyEmail:
                                  simulatedQuote.payload.companyEmail ||
                                  resolvedContact.displayEmail ||
                                  DEFAULT_PDF_BRANDING.companyEmail,
                                taxNumber:
                                  simulatedQuote.payload.companyTaxNumber || DEFAULT_PDF_BRANDING.taxNumber,
                              }}
                              publicShareUrl={publicUrl}
                              qrLogoStyle={cfg.qrLogoStyle || 'classic'}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  );

                case 'contact':
                  if (
                    !(
                      cfg.supportNote ||
                      cfg.bannerSubtitle ||
                      resolvedContact.displayPhone ||
                      resolvedContact.displayEmail ||
                      cleanWhatsAppDigits ||
                      cfg.footerEncryptionBadge
                    )
                  ) {
                    return null;
                  }
                  return (
                    <div
                      key={sectionId}
                      data-qr-section="contact"
                      className="liquid-glass rounded-[28px] p-5 space-y-2 text-center"
                    >
                      {cfg.bannerSubtitle && (
                        <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                          {cfg.bannerSubtitle}
                        </p>
                      )}
                      {cfg.supportNote && (
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          {cfg.supportNote}
                        </p>
                      )}
                      {(resolvedContact.displayPhone ||
                        resolvedContact.displayEmail ||
                        cleanWhatsAppDigits) && (
                        <div className="flex flex-wrap items-center justify-center gap-4 text-xs text-sky-700 dark:text-sky-300 pt-1">
                          {cfg.inquiryHeading && (
                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                              {cfg.inquiryHeading}:
                            </span>
                          )}
                          {resolvedContact.displayPhone && (
                            <a
                              href={`tel:${resolvedContact.displayPhone}`}
                              data-testid="public-portal-contact-phone"
                              className="inline-flex items-center gap-1 hover:underline"
                            >
                              <Phone className="w-3.5 h-3.5" />
                              <span className="font-mono-num">{resolvedContact.displayPhone}</span>
                            </a>
                          )}
                          {resolvedContact.displayEmail && (
                            <a
                              href={`mailto:${resolvedContact.displayEmail}`}
                              data-testid="public-portal-contact-email"
                              onClick={() => trackPublicActivity('email_clicked', 'Support Email')}
                              className="inline-flex items-center gap-1 hover:underline"
                            >
                              <Mail className="w-3.5 h-3.5" />
                              <span>{resolvedContact.displayEmail}</span>
                            </a>
                          )}
                          {cleanWhatsAppDigits && (
                            <a
                              href={`https://wa.me/${cleanWhatsAppDigits}`}
                              target="_blank"
                              rel="noreferrer"
                              data-testid="public-portal-contact-whatsapp"
                              onClick={() => trackPublicActivity('whatsapp_clicked', 'Support WhatsApp')}
                              className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 hover:underline"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span className="font-mono-num">WhatsApp</span>
                            </a>
                          )}
                        </div>
                      )}
                      {cfg.footerEncryptionBadge && (
                        <p className="text-[10px] font-mono-num uppercase tracking-wider text-slate-400 dark:text-slate-500 pt-1">
                          {cfg.footerEncryptionBadge}
                        </p>
                      )}
                    </div>
                  );

                default:
                  return null;
              }
            })}
          </div>

          {/* Client-Facing Verified AI Concierge */}
          {cfg.enablePublicAiAgent && (
            <aside className="xl:col-span-4 xl:sticky xl:top-24">
              <div className="relative liquid-glass-strong rounded-[30px] overflow-hidden flex flex-col min-h-[460px] max-h-[760px]">
                {/* Real Gemini 4 Live API Voice Stage for Public QR Visitors (strict Zero-Leak Allowlist locked server-side) */}
                <LiveVoiceStage
                  open={publicLiveOpen}
                  mode="public"
                  title={
                    isInvoiceMode
                      ? 'Live Invoice Voice'
                      : isNoteMode
                        ? 'Live Note Voice'
                        : 'Live Quote Voice'
                  }
                  subtitle={`${isInvoiceMode ? 'Invoice' : isNoteMode ? 'Note' : 'Quote'} #${simulatedQuote.quoteNumber} · Gemini 4 Live`}
                  language={publicLiveLang}
                  onChangeLanguage={setPublicLiveLang}
                  fetchLiveToken={async (lang) => {
                    const resp = await fetch('/api/ai/public-live-token', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        shareId: snapshot.shareId,
                        language: lang,
                        volumeMultiplier,
                        displayCurrency: simulatedQuote.currency,
                      }),
                    });
                    if (!resp.ok) {
                      throw new Error(`Public Live token failed (${resp.status})`);
                    }
                    const payload = (await resp.json()) as {
                      liveTicket?: string;
                      ephemeralToken?: string;
                      wsPath?: string;
                      model?: string;
                      apiVersion?: string;
                    };
                    const ticket = payload.liveTicket || payload.ephemeralToken;
                    if (!ticket) {
                      throw new Error('Missing Live voice session ticket');
                    }
                    return {
                      ephemeralToken: ticket,
                      liveTicket: ticket,
                      wsPath: payload.wsPath || '/api/live',
                      model: payload.model || 'gemini-4-live',
                      apiVersion: payload.apiVersion || 'v1beta',
                    };
                  }}
                  onLiveTurnComplete={({ userText, assistantText }) => {
                    const additions: AgentMessage[] = [];
                    if (userText) {
                      additions.push({
                        id: `u_live_${Date.now()}`,
                        role: 'user',
                        text: userText,
                      });
                      trackPublicActivity('ai_question_asked', userText.slice(0, 96));
                    }
                    if (assistantText) {
                      additions.push({
                        id: `a_live_${Date.now() + 1}`,
                        role: 'assistant',
                        text: assistantText,
                      });
                    }
                    if (additions.length > 0) {
                      const nextHistory = [...messagesRef.current, ...additions];
                      messagesRef.current = nextHistory;
                      setMessages(nextHistory);
                    }
                  }}
                  onSubmitTranscript={(spoken) => handleAsk(spoken, { fromLiveVoice: true })}
                  onEnd={() => setPublicLiveOpen(false)}
                  useServerTts={true}
                  ttsEndpoint="/api/ai/public-tts"
                  useServerTranscribeFallback={false}
                />

                <div className="px-5 py-4 border-b border-slate-900/10 dark:border-sky-200/15 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <LiquidGlassVoiceOrb
                      size="sm"
                      phase={publicLiveOpen ? 'listening' : 'idle'}
                    />
                    <div className="min-w-0">
                      <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white truncate">
                        {isInvoiceMode
                          ? 'Live AI Invoice Concierge'
                          : isNoteMode
                            ? 'Live AI Note Assistant'
                            : 'Live AI Quote Concierge'}
                      </h2>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        Grounded strictly on {isInvoiceMode ? 'Invoice' : isNoteMode ? 'Note' : 'Quote'} #
                        {simulatedQuote.quoteNumber}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="public-ai-live-voice-toggle"
                    onClick={() => setPublicLiveOpen(true)}
                    title="Speak live in Sinhala or English"
                    className="h-8 px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 bg-sky-600 text-white hover:bg-sky-700 shadow-xs shrink-0 cursor-pointer transition-colors"
                  >
                    <Radio className="w-3.5 h-3.5" />
                    <span>Live</span>
                  </button>
                </div>

                <div className="px-4 pt-3 pb-2 flex flex-wrap gap-1.5 border-b border-slate-900/5 dark:border-sky-200/10">
                  {(isInvoiceMode
                    ? QUICK_INVOICE_PROMPTS
                    : isNoteMode
                      ? QUICK_NOTICE_PROMPTS
                      : QUICK_CLIENT_PROMPTS
                  ).map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={asking}
                      onClick={() => handleAsk(q)}
                      className="text-[11px] px-3 py-1.5 rounded-full bg-sky-500/10 hover:bg-sky-500/20 text-sky-800 dark:text-sky-200 border border-sky-500/20 transition-transform hover:scale-[1.02] active:scale-[0.97] cursor-pointer text-left"
                    >
                      {q}
                    </button>
                  ))}
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[260px] max-h-[440px]">
                  {messages.map((m) => (
                    <div
                      key={m.id}
                      className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[88%] rounded-[22px] px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                          m.role === 'user'
                            ? 'bg-sky-600 text-white'
                            : 'bg-white/85 dark:bg-slate-900/75 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-sky-300/15'
                        }`}
                      >
                        {m.text}
                      </div>
                    </div>
                  ))}
                  {asking && (
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600" />
                      <span>
                        {isInvoiceMode
                          ? 'Reviewing verified invoice details…'
                          : isNoteMode
                            ? 'Reviewing verified notice details…'
                            : 'Reviewing verified quotation details…'}
                      </span>
                    </div>
                  )}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleAsk();
                  }}
                  className="p-3.5 border-t border-slate-900/10 dark:border-sky-200/15 flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder={
                      isInvoiceMode
                        ? 'Ask about billed items, bank details, due date, or totals…'
                        : isNoteMode
                          ? 'Ask about this official notice or contact details…'
                          : 'Ask about pricing, volume discounts, or terms…'
                    }
                    className="liquid-input flex-1 h-10 rounded-full px-4 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={asking || !question.trim()}
                    aria-label="Send question"
                    className="liquid-btn-primary h-10 w-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </div>
            </aside>
          )}
        </div>
      </main>
      <PdfExportProgressOverlay state={exportProgress} isDark={isDark} />
      <ClientSignQuoteModal
        open={signModalOpen}
        shareId={snapshot.shareId}
        quoteNumber={simulatedQuote.quoteNumber}
        companyName={simulatedQuote.payload.companyName || 'Wings Enterprises'}
        formattedTotal={formatMoney(simulatedQuote.grandTotal, simulatedQuote.currency)}
        selectedPackageTier={simulatedQuote.payload.selectedPackageTier}
        selectedOptionalItemIds={
          optionalLineItems.length > 0 ? selectedOptionalItemIds : undefined
        }
        lockedGrandTotal={simulatedQuote.grandTotal}
        lockedGrandTotalLkr={simulatedQuote.grandTotalLkr}
        onClose={() => setSignModalOpen(false)}
        onApproved={(approval) => {
          setSnapshot((prev) =>
            prev
              ? {
                  ...prev,
                  clientApproval: approval,
                  quoteData: {
                    ...prev.quoteData,
                    status: 'Approved',
                    clientApproval: approval,
                    grandTotal:
                      typeof approval.lockedGrandTotal === 'number'
                        ? approval.lockedGrandTotal
                        : simulatedQuote.grandTotal,
                    grandTotalLkr:
                      typeof approval.lockedGrandTotalLkr === 'number'
                        ? approval.lockedGrandTotalLkr
                        : simulatedQuote.grandTotalLkr,
                    payload: {
                      ...prev.quoteData.payload,
                      ...(approval.selectedPackageTier
                        ? { selectedPackageTier: approval.selectedPackageTier }
                        : {}),
                    },
                  },
                }
              : prev
          );
          setExportNotice(`Quotation #${simulatedQuote.quoteNumber} approved and signed by ${approval.signerName}.`);
          trackPublicActivity(
            'quote_signed',
            `Signed by ${approval.signerName}${approval.selectedPackageTier ? ` · ${approval.selectedPackageTier}` : ''}`
          );
        }}
      />
    </div>
  );
};
