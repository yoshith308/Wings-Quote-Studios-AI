import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Save,
  Download,
  QrCode,
  Mail,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  PenTool,
  UserPlus,
  History,
  Sliders,
  ListOrdered,
  Building2,
  Copy,
  Check,
  ExternalLink,
  X,
  MessageCircle,
  ZoomIn,
  ZoomOut,
  RefreshCw,
  Sparkles,
  Settings2,
  ShieldCheck,
  CheckCircle2,
  FileText,
  RotateCcw,
  GripVertical,
  Move,
  ArrowLeftRight,
  Grid3X3,
  FileDown,
  Loader2,
  Printer,
  Wand2,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Fingerprint,
  ChevronDown,
  ChevronUp,
  Mic,
  Package,
  UserCheck,
  Tag,
  ScanLine,
  Layers,
} from 'lucide-react';
import type {
  A4SectionId,
  AuditLogEntry,
  BrandAsset,
  CatalogItem,
  CurrencyCode,
  Customer,
  DensityMode,
  DocumentMode,
  ElementTransform,
  EmailTemplate,
  ExportOptions,
  PackageTierName,
  PresetLayoutConfig,
  QrPortalSectionId,
  QrVerificationConfig,
  Quotation,
  QuotationLineItem,
  TemplatePreset,
  UserProfile,
  ValidityPresetOption,
} from '../types';
import type { PublishPublicQuoteResult } from '../services/dataManager';
import {
  CURRENCY_META,
  PACKAGE_TIER_ORDER,
  UNIT_CONVERSIONS,
  calculateQuotationTotals,
  createSafeId,
  extractAvailablePackageTiers,
  formatMoney,
  resolveActivePackageTier,
} from '../utils/calculations';
import {
  buildMergedPresetConfig,
  computeValidUntilDate,
  generateConfiguredDocumentNumber,
  generateConfiguredInvoicePoNumber,
  hasPerDocumentOverrides,
  inferValidityPreset,
  normalizeGlobalDocumentDefaults,
  resolveEffectiveBankDetails,
} from '../utils/documentSettings';
import { saveLongTermWorkspaceConfig } from '../utils/liquidGlassTokens';
import { runLiquidMorph } from '../utils/viewTransitionMorph';
import { copyTextSafely } from '../utils/safeClipboard';
import {
  OFFICIAL_WINGS_BOTTOM_BORDER_PATH,
  OFFICIAL_WINGS_LOGO_PATH,
} from '../utils/defaultPresets';
import { DEFAULT_BANK_DETAILS } from '../utils/publicQuoteNormalizer';
import {
  A4_SECTION_META,
  BUILDER_GRID_RATIO_META,
  DEFAULT_A4_SECTION_ORDER,
  DEFAULT_QR_SECTION_ORDER,
  DEFAULT_SECTION_LABELS,
  QR_SECTION_META,
  createSnapToGridModifier,
  normalizeSectionOrder,
  reorderSectionList,
  type BuilderGridRatio,
  type SnapGridSize,
} from '../utils/layoutEngine';
import { renderEmailTemplate } from '../utils/conflictResolver';
import { exportQuotationPreview, generatePdfBase64Only } from '../utils/exportEngine';
import { formatExportResolutionLabel } from '../utils/pdfExportSpring';
import {
  buildPublicShareUrl,
  getLastPublicOriginProbeStatus,
  loadCustomPublicShareOrigin,
  probePublicShareOriginStatus,
  resolveDocumentMode,
  resolveDynamicQrLabel,
  subscribePublicShareOriginChanges,
  type PublicOriginProbeStatus,
} from '../utils/quoteShareState';
import {
  QR_PALETTE_PRESETS,
  buildQrVerificationMeta,
  getQrPalette,
  renderBrandedQrDataUrl,
  resolveQrModalVerificationStatus,
  type QrErrorCorrectionLevel,
  type QrPaletteId,
} from '../utils/qrCodeGenerator';
import { sendQuotationViaGmail } from '../services/gmailService';
import { QuotationPreviewA4, type DraggableCanvasElement } from './QuotationPreviewA4';
import { QrLogoStylePicker } from './QrLogoStylePicker';
import { VoiceMemoModal } from './VoiceMemoModal';
import { WorkspaceCustomizationPanel } from './WorkspaceCustomizationPanel';
import {
  isDefaultQuotationFooterDisclaimer,
  resolveDefaultStatusRibbonText,
} from '../utils/workspaceCustomization';
import {
  appendTranscriptToText,
  countVoiceMemos,
  countVoiceMemosForLineItem,
  filterAuditEntries,
  formatRecordingDuration,
  isVoiceMemoEntry,
  type AuditLogFilter,
  type VoiceMemoTarget,
} from '../utils/voiceAnnotations';
import { LiquidToggleSwitch } from './LiquidToggleSwitch';
import { LiquidSelect } from './LiquidSelect';
import { LiquidSlider } from './LiquidSlider';
import { SortableSectionList } from './SortableSectionList';
import { SignaturePadModal } from './SignaturePadModal';
import { AiQuoteToolsModal, type AiQuoteToolTab } from './AiQuoteToolsModal';
import { EmailTemplatesModal } from './EmailTemplatesModal';
import {
  PdfExportProgressOverlay,
  type PdfExportProgressState,
} from './PdfExportProgressOverlay';
import { LiquidQuickGlanceDatePicker } from './LiquidQuickGlanceDatePicker';
import { InfoTooltip } from './InfoTooltip';
import { RevisionHistoryDrawer } from './RevisionHistoryDrawer';
import {
  buildWhatsAppQuoteShareUrl,
  createRevisionSnapshot,
  resolveDocumentSubtypeLabel,
  restoreQuotationFromRevision,
  type DocumentConversionTarget,
} from '../utils/quoteWorkflows';

const PHOTOREALISTIC_NOTICE_GLOVES: Array<{
  name: string;
  sku: string;
  description: string;
  unit: string;
  unitPriceLkr: number;
  imageDataUrl: string;
}> = [
  {
    name: 'Cotton Knitted Safety Glove (7G)',
    sku: 'WE-CK-7G',
    description: 'Heavy-duty natural cotton seamless knit with reinforced overlock cuff',
    unit: 'Pair',
    unitPriceLkr: 135,
    imageDataUrl: '/assets/aistudio/cotton_knitted_a071752c.webp',
  },
  {
    name: 'Nylon Seamless Inspection Glove (13G)',
    sku: 'WE-NY-13G',
    description: 'Low-lint 13-gauge breathable nylon liner for precision assembly',
    unit: 'Pair',
    unitPriceLkr: 165,
    imageDataUrl: '/assets/aistudio/nylon_knitted_6b36cadf.png',
  },
  {
    name: 'Cotton PVC Dotted Grip Glove',
    sku: 'WE-DC-01',
    description: 'High-traction PVC micro-dots on knitted cotton palm for warehouse handling',
    unit: 'Pair',
    unitPriceLkr: 185,
    imageDataUrl: '/assets/aistudio/dot_glove_cotton_6094bd5a.jpg',
  },
  {
    name: 'Nylon PVC Dotted Grip Glove',
    sku: 'WE-DN-02',
    description: 'Flexible 13G nylon shell with anti-slip PVC grip dots',
    unit: 'Pair',
    unitPriceLkr: 210,
    imageDataUrl: '/assets/aistudio/dot_glove_nylon_f0b508a4.jpg',
  },
  {
    name: 'Open-Finger Cotton Dexterity Glove',
    sku: 'WE-OF-CT',
    description: 'Half-finger knitted cotton liner for fine tactile control',
    unit: 'Pair',
    unitPriceLkr: 155,
    imageDataUrl: '/assets/aistudio/open_finger_cotton_99f7ab5f.jpg',
  },
  {
    name: 'Open-Finger Nylon Precision Glove',
    sku: 'WE-OF-NY',
    description: 'Breathable open-finger nylon knit for electronics & delicate handling',
    unit: 'Pair',
    unitPriceLkr: 175,
    imageDataUrl: '/assets/aistudio/open_finger_nylon_2a95a942.jpg',
  },
];

interface QuotationBuilderProps {
  quotation: Quotation;
  onChangeQuotation: (updated: Quotation, auditAction?: string, auditDetail?: string) => void;
  onSaveQuotation: (quotation: Quotation) => Promise<void>;
  onPublishPublicQr: (
    quotation: Quotation,
    preset: TemplatePreset,
    overrideQrConfig?: QrVerificationConfig
  ) => Promise<PublishPublicQuoteResult>;
  onSaveQrVerificationConfig: (config: QrVerificationConfig) => Promise<number | void>;
  onOpenPublicPreview: (shareId: string, documentMode?: DocumentMode) => void;
  presets: TemplatePreset[];
  savedQuotations?: Quotation[];
  customers: Customer[];
  catalogItems: CatalogItem[];
  assets: BrandAsset[];
  emailTemplates: EmailTemplate[];
  onSaveEmailTemplate: (template: EmailTemplate) => Promise<void>;
  onDeleteEmailTemplate: (templateId: string) => Promise<void>;
  profile: UserProfile;
  ratesFromLkr: Record<CurrencyCode, number>;
  ratesSource: string;
  onRefreshRates: () => void;
  onQuickCreateCustomer: (customer: Omit<Customer, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<Customer>;
  onSaveSignatureAsset: (name: string, dataUrl: string) => Promise<void>;
  isPrintPreview: boolean;
  onTogglePrintPreview: () => void;
  densityMode?: DensityMode;
  onChangeDensityMode?: (mode: DensityMode) => void;
  onOpenSettings?: () => void;
  onSaveDocumentDefaults?: (next: import('../types').GlobalDocumentDefaults) => Promise<void>;
  onConvertDocument?: (quote: Quotation, target: DocumentConversionTarget) => Promise<void>;
  externalModalTrigger?: 'export' | 'qr' | null;
  onClearModalTrigger?: () => void;
}

type EditorSubTab = 'details' | 'items' | 'design' | 'audit';
type BuilderPanelId = 'editor' | 'preview';

const BUILDER_PANEL_ORDER_KEY = 'wings_builder_panel_order_v1';
const BUILDER_SNAP_GRID_KEY = 'wings_builder_snap_grid_v1';
const BUILDER_SNAP_SIZE_KEY = 'wings_builder_snap_size_v1';
const BUILDER_GRID_RATIO_KEY = 'wings_builder_grid_ratio_v1';

interface SortableBuilderPanelProps {
  id: BuilderPanelId;
  spanClass: string;
  title: string;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
}

const SortableBuilderPanel: React.FC<SortableBuilderPanelProps> = ({
  id,
  spanClass,
  title,
  headerRight,
  children,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
  });

  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    zIndex: isDragging ? 30 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-testid={`builder-panel-${id}`}
      className={`${spanClass} space-y-2.5 ${id === 'editor' ? 'print-hide' : ''} ${isDragging ? 'opacity-90' : ''}`}
    >
      <div className="print-hide flex flex-wrap items-center justify-between gap-2 px-1">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Drag to reposition ${title}`}
          className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1.5 cursor-grab active:cursor-grabbing touch-none text-slate-700 dark:text-slate-200"
        >
          <GripVertical className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
          <span>{title}</span>
        </button>
        {headerRight}
      </div>
      {children}
    </div>
  );
};

export const QuotationBuilder: React.FC<QuotationBuilderProps> = ({
  quotation,
  onChangeQuotation,
  onSaveQuotation,
  onPublishPublicQr,
  onSaveQrVerificationConfig,
  onOpenPublicPreview,
  presets,
  savedQuotations = [],
  customers,
  catalogItems,
  assets,
  emailTemplates,
  onSaveEmailTemplate,
  onDeleteEmailTemplate,
  profile,
  ratesFromLkr,
  ratesSource,
  onRefreshRates,
  onQuickCreateCustomer,
  onSaveSignatureAsset,
  isPrintPreview,
  onTogglePrintPreview,
  densityMode = 'comfortable',
  onChangeDensityMode,
  onOpenSettings,
  onSaveDocumentDefaults,
  onConvertDocument,
  externalModalTrigger,
  onClearModalTrigger,
}) => {
  const [subTab, setSubTab] = useState<EditorSubTab>('details');
  const [zoom, setZoom] = useState(0.76);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [convertMenuOpen, setConvertMenuOpen] = useState(false);
  const [revisionDrawerOpen, setRevisionDrawerOpen] = useState(false);
  const [canvasDragMode, setCanvasDragMode] = useState(false);
  const [overrideBankOpen, setOverrideBankOpen] = useState(false);
  const [overrideLayoutOpen, setOverrideLayoutOpen] = useState(false);
  const [overrideLabelsOpen, setOverrideLabelsOpen] = useState(false);
  const [validityCustomMode, setValidityCustomMode] = useState(false);
  const [customValidityDays, setCustomValidityDays] = useState<number>(45);
  const [voiceMemoModalTarget, setVoiceMemoModalTarget] = useState<VoiceMemoTarget | null>(null);
  const [auditFilter, setAuditFilter] = useState<AuditLogFilter>('all');
  const [auditLineItemFilter, setAuditLineItemFilter] = useState<string | null>(null);
  const [copiedAuditId, setCopiedAuditId] = useState<string | null>(null);
  const [isDarkTheme, setIsDarkTheme] = useState<boolean>(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );
  const [exportProgress, setExportProgress] = useState<PdfExportProgressState>({
    visible: false,
    percent: 0,
    stage: '',
    formatLabel: 'A4 PDF',
  });
  const previewHostRef = useRef<HTMLDivElement | null>(null);
  const [previewHostWidth, setPreviewHostWidth] = useState<number>(0);

  useEffect(() => {
    const el = previewHostRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateWidth = () => {
      const nextW = Math.round(el.clientWidth);
      if (nextW > 0) setPreviewHostWidth(nextW);
    };
    updateWidth();
    const ro = new ResizeObserver(() => updateWidth());
    ro.observe(el);
    return () => ro.disconnect();
  }, [isPrintPreview]);

  useEffect(() => {
    const onDragModeEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ enabled?: boolean }>).detail;
      if (typeof detail?.enabled === 'boolean') {
        setCanvasDragMode(detail.enabled);
      } else {
        setCanvasDragMode((prev) => !prev);
      }
    };
    window.addEventListener('wings:builder-drag-mode', onDragModeEvent);
    return () => window.removeEventListener('wings:builder-drag-mode', onDragModeEvent);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncTheme = () => {
      setIsDarkTheme(document.documentElement.classList.contains('dark'));
    };
    syncTheme();
    const obs = new MutationObserver(syncTheme);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);
  const [panelOrder, setPanelOrder] = useState<BuilderPanelId[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(BUILDER_PANEL_ORDER_KEY) || 'null');
      return normalizeSectionOrder<BuilderPanelId>(saved, ['editor', 'preview']);
    } catch {
      return ['editor', 'preview'];
    }
  });
  const [snapToGrid, setSnapToGrid] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(BUILDER_SNAP_GRID_KEY);
      return raw === null ? true : raw === '1';
    } catch {
      return true;
    }
  });
  const [snapGridSize, setSnapGridSize] = useState<SnapGridSize>(() => {
    try {
      const raw = Number(localStorage.getItem(BUILDER_SNAP_SIZE_KEY));
      if (raw === 8 || raw === 16 || raw === 24) return raw;
      return 16;
    } catch {
      return 16;
    }
  });
  const [gridRatio, setGridRatio] = useState<BuilderGridRatio>(() => {
    try {
      const raw = localStorage.getItem(BUILDER_GRID_RATIO_KEY) as BuilderGridRatio | null;
      if (raw && raw in BUILDER_GRID_RATIO_META) return raw;
      return 'balanced';
    } catch {
      return 'balanced';
    }
  });
  const [isDraggingPanel, setIsDraggingPanel] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(BUILDER_PANEL_ORDER_KEY, JSON.stringify(panelOrder));
    } catch {
      // ignore
    }
  }, [panelOrder]);

  useEffect(() => {
    try {
      localStorage.setItem(BUILDER_SNAP_GRID_KEY, snapToGrid ? '1' : '0');
    } catch {
      // ignore
    }
  }, [snapToGrid]);

  useEffect(() => {
    try {
      localStorage.setItem(BUILDER_SNAP_SIZE_KEY, String(snapGridSize));
    } catch {
      // ignore
    }
  }, [snapGridSize]);

  useEffect(() => {
    try {
      localStorage.setItem(BUILDER_GRID_RATIO_KEY, gridRatio);
    } catch {
      // ignore
    }
  }, [gridRatio]);

  const panelSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const panelDragModifiers = useMemo(
    () => [createSnapToGridModifier(snapGridSize, snapToGrid)],
    [snapGridSize, snapToGrid]
  );

  const handlePanelDragEnd = (event: DragEndEvent) => {
    setIsDraggingPanel(false);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setPanelOrder((prev) =>
      reorderSectionList(prev, active.id as BuilderPanelId, over.id as BuilderPanelId)
    );
  };

  // Modals
  const [sigModalOpen, setSigModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportOpts, setExportOpts] = useState<ExportOptions>({
    format: 'pdf',
    paperSize: 'a4',
    includeProductThumbnails: false,
    highResScale: 2,
  });

  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrPublishing, setQrPublishing] = useState(false);
  const [qrShareUrl, setQrShareUrl] = useState('');
  const [qrShareId, setQrShareId] = useState('');
  const [qrModalImg, setQrModalImg] = useState('');
  const [qrPaletteId, setQrPaletteId] = useState<QrPaletteId>('ocean');
  const [qrEccLevel, setQrEccLevel] = useState<QrErrorCorrectionLevel>('Q');
  const [qrSyncedToCloud, setQrSyncedToCloud] = useState(false);
  const [qrNotice, setQrNotice] = useState<string | null>(null);
  const [qrCustomizeOpen, setQrCustomizeOpen] = useState(false);
  const [qrConfigDraft, setQrConfigDraft] = useState<QrVerificationConfig>(
    profile.qrVerificationConfig
  );
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    setQrConfigDraft({ ...profile.qrVerificationConfig });
  }, [profile.qrVerificationConfig]);

  const [gmailModalOpen, setGmailModalOpen] = useState(false);
  const [emailTemplatesOpen, setEmailTemplatesOpen] = useState(false);
  const [selectedEmailTemplateId, setSelectedEmailTemplateId] = useState('');
  const [gmailTo, setGmailTo] = useState('');
  const [gmailSubject, setGmailSubject] = useState('');
  const [gmailBody, setGmailBody] = useState('');
  const [gmailAttachPdf, setGmailAttachPdf] = useState(true);
  const [gmailSending, setGmailSending] = useState(false);
  const [gmailStatus, setGmailStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Inline CRM add form
  const [showInlineCrm, setShowInlineCrm] = useState(false);
  const [inlineClient, setInlineClient] = useState({
    businessName: '',
    contactPerson: '',
    email: '',
    phone: '',
    address: '',
    taxNumber: '',
  });

  // Catalog picker filter
  const [itemSearch, setItemSearch] = useState('');

  const activePreset = useMemo(
    () => presets.find((p) => p.id === quotation.presetId) || presets[0],
    [presets, quotation.presetId]
  );

  const globalDefaults = useMemo(
    () => normalizeGlobalDocumentDefaults(profile.documentDefaults),
    [profile.documentDefaults]
  );

  const overrideStatus = useMemo(
    () => hasPerDocumentOverrides(quotation, globalDefaults),
    [quotation, globalDefaults]
  );

  const effectiveBankDetails = useMemo(
    () => resolveEffectiveBankDetails(quotation.payload.bankDetails, globalDefaults),
    [quotation.payload.bankDetails, globalDefaults]
  );

  const inferredValidity = useMemo(
    () => inferValidityPreset(quotation.payload.issueDate, quotation.payload.validUntil),
    [quotation.payload.issueDate, quotation.payload.validUntil]
  );

  const inferredInvoiceDue = useMemo(
    () =>
      inferValidityPreset(
        quotation.payload.issueDate,
        quotation.payload.invoiceDueDate || quotation.payload.validUntil
      ),
    [quotation.payload.issueDate, quotation.payload.invoiceDueDate, quotation.payload.validUntil]
  );

  const mergedConfig: PresetLayoutConfig = useMemo(
    () =>
      buildMergedPresetConfig(
        activePreset.config,
        globalDefaults,
        quotation.payload.presetOverrides
      ),
    [activePreset, globalDefaults, quotation.payload.presetOverrides]
  );

  const activeSectionOrder = useMemo(
    () => normalizeSectionOrder(mergedConfig.sectionOrder, DEFAULT_A4_SECTION_ORDER),
    [mergedConfig.sectionOrder]
  );

  const activeSectionLabels = useMemo(
    () => ({ ...DEFAULT_SECTION_LABELS, ...(mergedConfig.sectionLabels || {}) }),
    [mergedConfig.sectionLabels]
  );

  const totals = useMemo(
    () => calculateQuotationTotals(quotation.payload, quotation.exchangeRate),
    [quotation.payload, quotation.exchangeRate]
  );

  const activeCatalogItems = useMemo(
    () =>
      catalogItems.filter(
        (i) =>
          !i.deleted &&
          (i.name.toLowerCase().includes(itemSearch.toLowerCase()) ||
            i.sku.toLowerCase().includes(itemSearch.toLowerCase()) ||
            i.category.toLowerCase().includes(itemSearch.toLowerCase()))
      ),
    [catalogItems, itemSearch]
  );

  const savedSignatures = useMemo(
    () => assets.filter((a) => a.assetType === 'signature'),
    [assets]
  );

  useEffect(() => {
    if (externalModalTrigger === 'export') {
      setExportModalOpen(true);
      onClearModalTrigger?.();
    } else if (externalModalTrigger === 'qr') {
      void handleOpenQrModal();
      onClearModalTrigger?.();
    }
  }, [externalModalTrigger]);

  // Allow the Autonomous Virtual Cursor to reveal the exact sub-tab before clicking a field
  useEffect(() => {
    const onSwitchSubTab = (ev: Event) => {
      const detail = (ev as CustomEvent<{ subTab?: 'details' | 'items' | 'design' | 'audit' }>).detail;
      if (
        detail?.subTab === 'details' ||
        detail?.subTab === 'items' ||
        detail?.subTab === 'design' ||
        detail?.subTab === 'audit'
      ) {
        setSubTab(detail.subTab);
      }
    };
    window.addEventListener('wings:builder-subtab', onSwitchSubTab);
    return () => window.removeEventListener('wings:builder-subtab', onSwitchSubTab);
  }, []);

  const updatePayload = (
    patch: Partial<Quotation['payload']>,
    auditAction?: string,
    auditDetail?: string
  ) => {
    const nextPayload = { ...quotation.payload, ...patch };
    const nextTotals = calculateQuotationTotals(nextPayload, quotation.exchangeRate);
    onChangeQuotation(
      {
        ...quotation,
        payload: nextPayload,
        grandTotal: nextTotals.grandTotalDisplay,
        grandTotalLkr: nextTotals.grandTotalLkr,
      },
      auditAction,
      auditDetail
    );
  };

  const totalVoiceMemos = useMemo(
    () => countVoiceMemos(quotation.payload.auditLog || []),
    [quotation.payload.auditLog]
  );

  const filteredAuditEntries = useMemo(
    () =>
      filterAuditEntries(
        quotation.payload.auditLog || [],
        auditFilter,
        auditLineItemFilter
      ),
    [quotation.payload.auditLog, auditFilter, auditLineItemFilter]
  );

  const openCustomerVoiceMemo = () => {
    setVoiceMemoModalTarget({
      type: 'customer_request',
      targetLabel: quotation.payload.customerName?.trim() || 'Customer Request',
    });
  };

  const openLineItemVoiceMemo = (li: QuotationLineItem) => {
    setVoiceMemoModalTarget({
      type: 'line_item',
      targetId: li.id,
      targetLabel: li.name?.trim() || 'Line Item',
      targetSku: li.sku?.trim() || undefined,
    });
  };

  const handleAttachVoiceMemo = ({
    entry,
    appendToDocumentField,
  }: {
    entry: AuditLogEntry;
    appendToDocumentField: boolean;
  }) => {
    const nextAuditLog = [entry, ...(quotation.payload.auditLog || [])];
    const patch: Partial<Quotation['payload']> = {
      auditLog: nextAuditLog,
    };

    if (appendToDocumentField && entry.voiceTranscript) {
      if (entry.voiceTargetType === 'line_item' && entry.voiceTargetId) {
        patch.lineItems = quotation.payload.lineItems.map((li) =>
          li.id === entry.voiceTargetId
            ? {
                ...li,
                description: appendTranscriptToText(li.description, entry.voiceTranscript || ''),
              }
            : li
        );
      } else {
        patch.notes = appendTranscriptToText(
          quotation.payload.notes,
          entry.voiceTranscript,
          'Voice Memo'
        );
      }
    }

    updatePayload(patch);
    setSaveMessage('Voice memo transcribed & attached to Audit Log');
    window.setTimeout(() => setSaveMessage(null), 3200);
  };

  const handleDeleteVoiceAuditEntry = (entryId: string) => {
    updatePayload({
      auditLog: (quotation.payload.auditLog || []).filter((e) => e.id !== entryId),
    });
  };

  const handleCopyAuditTranscript = async (entry: AuditLogEntry) => {
    const text = entry.voiceTranscript || entry.detail;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAuditId(entry.id);
      window.setTimeout(() => setCopiedAuditId(null), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  const latestOverridesRef = useRef<Partial<PresetLayoutConfig>>(
    quotation.payload.presetOverrides || {}
  );
  useEffect(() => {
    latestOverridesRef.current = quotation.payload.presetOverrides || {};
  }, [quotation.id, quotation.presetId, quotation.payload.presetOverrides]);

  const updateOverride = (patch: Partial<PresetLayoutConfig>, label?: string) => {
    const mergedNextOverrides: Partial<PresetLayoutConfig> = {
      ...latestOverridesRef.current,
      ...patch,
    };
    latestOverridesRef.current = mergedNextOverrides;
    updatePayload(
      {
        presetOverrides: mergedNextOverrides,
      },
      'Design Updated',
      label || 'Updated document layout override'
    );
  };

  const updateTransform = (
    key: 'logoTransform' | 'watermarkTransform' | 'bottomBorderTransform' | 'sealTransform',
    patch: Partial<ElementTransform>
  ) => {
    const current =
      mergedConfig[key] || { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
    updateOverride({ [key]: { ...current, ...patch } }, `Transformed ${key.replace('Transform', '')}`);
  };

  const handleCanvasElementTransform = (
    element: DraggableCanvasElement,
    next: ElementTransform
  ) => {
    if (element === 'signature') {
      updatePayload(
        {
          signature: {
            ...quotation.payload.signature,
            transform: next,
          },
        },
        'Canvas Drag',
        'Repositioned signature on A4 canvas'
      );
      return;
    }
    const keyMap: Record<
      Exclude<DraggableCanvasElement, 'signature'>,
      'logoTransform' | 'watermarkTransform' | 'sealTransform' | 'bottomBorderTransform'
    > = {
      logo: 'logoTransform',
      watermark: 'watermarkTransform',
      seal: 'sealTransform',
      bottomBorder: 'bottomBorderTransform',
    };
    updateTransform(keyMap[element], next);
  };

  const handleSelectCurrency = (currency: CurrencyCode) => {
    const rate = ratesFromLkr[currency] ?? 1;
    const nextTotals = calculateQuotationTotals(quotation.payload, rate);
    onChangeQuotation(
      {
        ...quotation,
        currency,
        exchangeRate: rate,
        grandTotal: nextTotals.grandTotalDisplay,
        grandTotalLkr: nextTotals.grandTotalLkr,
      },
      'Currency Switched',
      `Converted quotation display to ${currency} (rate ${rate.toFixed(5)})`
    );
  };

  const handleSelectCustomer = (customerId: string) => {
    const c = customers.find((x) => x.id === customerId);
    if (!c) return;
    // Strictly preserve existing line items while auto-populating customer profile!
    onChangeQuotation(
      {
        ...quotation,
        customerId: c.id,
        payload: {
          ...quotation.payload,
          customerName: c.businessName,
          customerContact: c.contactPerson,
          customerEmail: c.email,
          customerPhone: c.phone,
          customerAddress: c.address,
          customerTaxNumber: c.taxNumber,
        },
      },
      'Client Auto-Filled',
      `Populated client profile "${c.businessName}" (line items preserved)`
    );
  };

  const handleCreateInlineCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inlineClient.businessName.trim()) return;
    const created = await onQuickCreateCustomer({
      businessName: inlineClient.businessName.trim(),
      contactPerson: inlineClient.contactPerson.trim() || 'Primary Contact',
      email: inlineClient.email.trim(),
      phone: inlineClient.phone.trim(),
      address: inlineClient.address.trim(),
      taxNumber: inlineClient.taxNumber.trim(),
      notes: '',
    });
    onChangeQuotation(
      {
        ...quotation,
        customerId: created.id,
        payload: {
          ...quotation.payload,
          customerName: created.businessName,
          customerContact: created.contactPerson,
          customerEmail: created.email,
          customerPhone: created.phone,
          customerAddress: created.address,
          customerTaxNumber: created.taxNumber,
        },
      },
      'Client Created Inline',
      `Created and applied client "${created.businessName}"`
    );
    setInlineClient({
      businessName: '',
      contactPerson: '',
      email: '',
      phone: '',
      address: '',
      taxNumber: '',
    });
    setShowInlineCrm(false);
  };

  const addCatalogItemToQuote = (item: CatalogItem) => {
    const newLine: QuotationLineItem = {
      id: createSafeId('li'),
      catalogItemId: item.id,
      name: item.name,
      sku: item.sku,
      description: [item.material, item.weight].filter(Boolean).join(' · ') || item.description || '',
      quantity: 1,
      unit: item.unit || 'Pair',
      unitMultiplier: 1,
      unitPriceLkr: item.unitPrice,
      discountPercent: 0,
      imageDataUrl: item.imageDataUrl,
    };
    updatePayload(
      { lineItems: [...quotation.payload.lineItems, newLine] },
      'Item Added',
      `Added ${item.name} (${item.sku})`
    );
  };

  const addBlankLineItem = () => {
    const newLine: QuotationLineItem = {
      id: createSafeId('li'),
      name: isInvoiceWorkspace
        ? 'Invoiced Product Line'
        : isNoticeWorkspace
          ? 'Featured Product Item'
          : 'Custom Line Item',
      sku: isInvoiceWorkspace
        ? `INV-ITEM-${quotation.payload.lineItems.length + 1}`
        : isNoticeWorkspace
          ? `NTC-ITEM-${quotation.payload.lineItems.length + 1}`
          : `CUSTOM-${quotation.payload.lineItems.length + 1}`,
      description: '',
      quantity: 1,
      unit: 'Pair',
      unitMultiplier: 1,
      unitPriceLkr: 0,
      discountPercent: 0,
    };
    updatePayload(
      { lineItems: [...quotation.payload.lineItems, newLine] },
      isInvoiceWorkspace
        ? 'Invoice Item Added'
        : isNoticeWorkspace
          ? 'Note Item Added'
          : 'Custom Row Added',
      isInvoiceWorkspace
        ? 'Added item to Invoice Workspace'
        : isNoticeWorkspace
          ? 'Added item to Note Workspace'
          : 'Added blank custom quotation item'
    );
  };

  const addPhotorealisticGloveItem = (tpl: (typeof PHOTOREALISTIC_NOTICE_GLOVES)[number]) => {
    const newLine: QuotationLineItem = {
      id: createSafeId('li'),
      name: tpl.name,
      sku: tpl.sku,
      description: tpl.description,
      quantity: 100,
      unit: tpl.unit,
      unitMultiplier: 1,
      unitPriceLkr: tpl.unitPriceLkr,
      discountPercent: 0,
      imageDataUrl: tpl.imageDataUrl,
    };
    updatePayload(
      { lineItems: [...quotation.payload.lineItems, newLine] },
      'Product Added',
      `Added ${tpl.name} (${tpl.sku})`
    );
  };

  const handleUploadLineItemImage = (
    lineId: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      updateLineItem(lineId, { imageDataUrl: String(reader.result || '') });
    };
    reader.readAsDataURL(file);
  };

  const updateLineItem = (lineId: string, patch: Partial<QuotationLineItem>) => {
    const next = quotation.payload.lineItems.map((li) =>
      li.id === lineId ? { ...li, ...patch } : li
    );
    updatePayload({ lineItems: next }, 'Line Item Updated', `Modified line item ${lineId}`);
  };

  const removeLineItem = (lineId: string) => {
    const target = quotation.payload.lineItems.find((li) => li.id === lineId);
    updatePayload(
      { lineItems: quotation.payload.lineItems.filter((li) => li.id !== lineId) },
      'Line Item Removed',
      `Removed ${target?.name || lineId}`
    );
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveMessage(null);
    try {
      await onSaveQuotation(quotation);
      setSaveMessage(
        isInvoiceWorkspace
          ? 'Saved Invoice & synced Live QR'
          : isNoticeWorkspace
            ? 'Saved Note & synced Live QR'
            : 'Saved to Saved Quotations'
      );
      setTimeout(() => setSaveMessage(null), 3200);
    } finally {
      setSaving(false);
    }
  };

  const [exportError, setExportError] = useState<string | null>(null);
  const [aiToolsOpen, setAiToolsOpen] = useState(false);
  const [aiToolsInitialTab, setAiToolsInitialTab] = useState<AiQuoteToolTab>('image-scan');

  const activeDocumentMode: DocumentMode = resolveDocumentMode(
    quotation.payload.documentMode,
    activePreset,
    quotation
  );
  const isNoticeWorkspace = activeDocumentMode === 'note';
  const isInvoiceWorkspace = activeDocumentMode === 'invoice';

  // Permanently record preset selections & text edits in long-term workspace config
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveLongTermWorkspaceConfig(activeDocumentMode, {
        presetId: quotation.presetId,
        documentTitle: quotation.payload.title,
        paymentTerms: quotation.payload.paymentTerms,
        footerDisclaimer: quotation.payload.footerDisclaimer,
        presetOverrides: quotation.payload.presetOverrides
          ? { ...quotation.payload.presetOverrides }
          : undefined,
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [
    activeDocumentMode,
    quotation.presetId,
    quotation.payload.title,
    quotation.payload.paymentTerms,
    quotation.payload.footerDisclaimer,
    quotation.payload.presetOverrides,
  ]);

  const existingNumbersByMode = useMemo(() => {
    const map: Record<DocumentMode, string[]> = { quotation: [], invoice: [], note: [] };
    const invoicePos: string[] = [];
    for (const q of savedQuotations) {
      const m = resolveDocumentMode(q.payload.documentMode, undefined, q);
      map[m].push(q.quoteNumber);
      if (m === 'invoice' && (q.payload.invoicePoNumber || q.payload.referencePoNumber)) {
        invoicePos.push(q.payload.invoicePoNumber || q.payload.referencePoNumber || '');
      }
    }
    return { map, invoicePos };
  }, [savedQuotations]);

  const handleSwitchWorkspaceMode = (nextMode: DocumentMode) => {
    if (nextMode === activeDocumentMode) return;

    const targetPreset =
      nextMode === 'invoice'
        ? presets.find((p) => p.config.documentMode === 'invoice' && p.isOfficial) ||
          presets.find((p) => p.config.documentMode === 'invoice') ||
          activePreset
        : nextMode === 'note'
          ? presets.find((p) => p.config.documentMode === 'note') || activePreset
          : presets.find(
              (p) =>
                p.config.documentMode !== 'note' &&
                p.config.documentMode !== 'invoice' &&
                p.isOfficial
            ) ||
            presets.find(
              (p) => p.config.documentMode !== 'note' && p.config.documentMode !== 'invoice'
            ) ||
            activePreset;

    // Non-destructively stash current mode's number & VAT flag before switching
    const prevSavedQuoteNum =
      activeDocumentMode === 'quotation'
        ? quotation.quoteNumber
        : quotation.payload.savedQuotationNumber;
    const prevSavedQuoteVat =
      activeDocumentMode === 'quotation'
        ? quotation.payload.vatEnabled
        : (quotation.payload.savedQuotationVatEnabled ?? true);
    const prevSavedInvNum =
      activeDocumentMode === 'invoice'
        ? quotation.quoteNumber
        : quotation.payload.invoiceNumber;
    const prevSavedInvVat =
      activeDocumentMode === 'invoice'
        ? quotation.payload.vatEnabled
        : (quotation.payload.savedInvoiceVatEnabled ?? false);
    const prevSavedNoticeNum =
      activeDocumentMode === 'note'
        ? quotation.quoteNumber
        : quotation.payload.noteReference;

    // Auto-generate editable configured numbers for each isolated workspace
    const ensuredQuoteNumber =
      prevSavedQuoteNum && prevSavedQuoteNum.trim()
        ? prevSavedQuoteNum.trim()
        : generateConfiguredDocumentNumber(
            'quotation',
            globalDefaults.numberGenerator,
            existingNumbersByMode.map.quotation
          ).number;
    const ensuredInvoiceNumber =
      prevSavedInvNum && prevSavedInvNum.trim()
        ? prevSavedInvNum.trim()
        : generateConfiguredDocumentNumber(
            'invoice',
            globalDefaults.numberGenerator,
            existingNumbersByMode.map.invoice
          ).number;
    const ensuredNoticeNumber =
      prevSavedNoticeNum && prevSavedNoticeNum.trim()
        ? prevSavedNoticeNum.trim()
        : generateConfiguredDocumentNumber(
            'note',
            globalDefaults.numberGenerator,
            existingNumbersByMode.map.note
          ).number;
    const ensuredInvoicePo =
      quotation.payload.invoicePoNumber?.trim() ||
      quotation.payload.referencePoNumber?.trim() ||
      generateConfiguredInvoicePoNumber(
        globalDefaults.numberGenerator,
        existingNumbersByMode.invoicePos
      );
    const ensuredInvoiceDueDate =
      quotation.payload.invoiceDueDate ||
      quotation.payload.validUntil ||
      computeValidUntilDate(
        quotation.payload.issueDate,
        globalDefaults.validityDefaults.defaultPreset,
        globalDefaults.validityDefaults.customDays
      );

    const nextQuoteNumber =
      nextMode === 'invoice'
        ? ensuredInvoiceNumber
        : nextMode === 'note'
          ? ensuredNoticeNumber
          : ensuredQuoteNumber;

    const currentTitle = (quotation.payload.title || '').trim();
    const isGenericDocTitle =
      !currentTitle ||
      /^(quotation|commercial\s+quotation|invoice|proforma\s+invoice|tax\s+invoice|official\s+note|official\s+notice|dispatch\s+notice|commercial\s+notice)$/i.test(
        currentTitle
      );

    const nextTitle =
      nextMode === 'invoice'
        ? isGenericDocTitle
          ? 'INVOICE'
          : currentTitle
        : nextMode === 'note'
          ? isGenericDocTitle
            ? 'OFFICIAL NOTE'
            : currentTitle
          : isGenericDocTitle
            ? 'QUOTATION'
            : currentTitle;

    const nextQrLabel = resolveDynamicQrLabel(mergedConfig.qrLabel, nextMode);

    const nextVatEnabled =
      nextMode === 'invoice'
        ? prevSavedInvVat
        : nextMode === 'quotation'
          ? prevSavedQuoteVat
          : false;

    const nextOverrides: Partial<PresetLayoutConfig> = {
      ...(quotation.payload.presetOverrides || {}),
      documentMode: nextMode,
      qrLabel: nextQrLabel,
    };

    if (nextMode === 'invoice') {
      nextOverrides.showBankDetails =
        quotation.payload.presetOverrides?.showBankDetails ?? true;
      nextOverrides.showPaymentTerms =
        quotation.payload.presetOverrides?.showPaymentTerms ?? true;
      nextOverrides.showDiscountColumn =
        quotation.payload.presetOverrides?.showDiscountColumn ?? false;
      nextOverrides.showProductThumbnails =
        quotation.payload.presetOverrides?.showProductThumbnails ?? true;
      nextOverrides.showVatNumber = nextVatEnabled;
    } else if (nextMode === 'quotation') {
      nextOverrides.showDiscountColumn =
        quotation.payload.presetOverrides?.showDiscountColumn ?? true;
      nextOverrides.showVatNumber = nextVatEnabled;
    } else {
      nextOverrides.showVatNumber = false;
      nextOverrides.showDiscountColumn = false;
      nextOverrides.showBankDetails = false;
      nextOverrides.showTotalInWords = false;
    }

    const nextPayload: Quotation['payload'] = {
      ...quotation.payload,
      documentMode: nextMode,
      title: nextTitle,
      vatEnabled: nextVatEnabled,
      savedQuotationNumber: ensuredQuoteNumber,
      savedQuotationVatEnabled: prevSavedQuoteVat,
      savedInvoiceVatEnabled: prevSavedInvVat,
      invoiceNumber: ensuredInvoiceNumber,
      noteReference: ensuredNoticeNumber,
      invoicePoNumber: ensuredInvoicePo,
      invoiceDueDate: ensuredInvoiceDueDate,
      showPoNumberOnInvoice: quotation.payload.showPoNumberOnInvoice ?? true,
      showDueDateOnInvoice: quotation.payload.showDueDateOnInvoice ?? true,
      bankDetails:
        nextMode === 'invoice'
          ? quotation.payload.bankDetails || { ...globalDefaults.bankDetails }
          : quotation.payload.bankDetails,
      paymentTerms:
        nextMode === 'invoice' && !quotation.payload.paymentTerms?.trim()
          ? 'Payment due within 14 days from invoice date via corporate bank transfer. Quote Invoice Number as remittance reference.'
          : quotation.payload.paymentTerms,
      noteSubject:
        nextMode === 'note'
          ? quotation.payload.noteSubject || 'Official Product & Supply Update'
          : quotation.payload.noteSubject,
      noteSalutation:
        nextMode === 'note'
          ? quotation.payload.noteSalutation || 'Dear Valued Partner,'
          : quotation.payload.noteSalutation,
      noteBody:
        nextMode === 'note'
          ? quotation.payload.noteBody ||
            'Please find the latest official update from Wings Enterprises (Pvt) Ltd regarding our industrial glove product specifications, unit availability, and scheduled dispatch allocations.'
          : quotation.payload.noteBody,
      noteSignOff:
        nextMode === 'note'
          ? quotation.payload.noteSignOff || 'Yours sincerely,\nWings Enterprises Management'
          : quotation.payload.noteSignOff,
      presetOverrides: nextOverrides,
    };

    const nextTotals = calculateQuotationTotals(nextPayload, quotation.exchangeRate);
    const savedRecordWithSameId = (savedQuotations || []).find((q) => q.id === quotation.id);
    const savedRecordMode = savedRecordWithSameId
      ? resolveDocumentMode(savedRecordWithSameId.payload.documentMode, undefined, savedRecordWithSameId)
      : null;
    const needsFreshWorkspaceId = Boolean(savedRecordWithSameId && savedRecordMode !== nextMode);
    const nextDocId = needsFreshWorkspaceId
      ? createSafeId(nextMode === 'invoice' ? 'inv' : nextMode === 'note' ? 'ntc' : 'quote')
      : quotation.id;
    const nextPublicShareId = needsFreshWorkspaceId ? undefined : quotation.publicShareId;

    runLiquidMorph(() => {
      onChangeQuotation(
        {
          ...quotation,
          id: nextDocId,
          publicShareId: nextPublicShareId,
          quoteNumber: nextQuoteNumber,
          presetId: targetPreset.id,
          payload: nextPayload,
          grandTotal: nextTotals.grandTotalDisplay,
          grandTotalLkr: nextTotals.grandTotalLkr,
        },
        'Workspace Mode Switched',
        nextMode === 'invoice'
          ? `Switched to Invoice Workspace (${ensuredInvoiceNumber}, VAT off by default)`
          : nextMode === 'note'
            ? `Switched to Note Workspace (${ensuredNoticeNumber})`
            : `Switched back to Quotation Workspace (${ensuredQuoteNumber})`
      );
    });
  };

  const ensureQrPublishedBeforeOutput = async () => {
    if (!mergedConfig.showQrCodeFooter || mergedConfig.customQrUrl?.trim()) return;
    try {
      const effectivePreset: TemplatePreset = {
        ...activePreset,
        config: mergedConfig,
      };
      const result = await onPublishPublicQr(quotation, effectivePreset);
      const url = buildPublicShareUrl(
        window.location.origin,
        result.shareId,
        activeDocumentMode
      );
      setQrShareId(result.shareId);
      setQrShareUrl(url);
      setQrSyncedToCloud(result.syncedToCloud);
      await new Promise((r) => setTimeout(r, 160));
    } catch {
      // Non-fatal: proceed with export/print even if background publish fails
    }
  };

  const handlePrintA4 = async () => {
    await ensureQrPublishedBeforeOutput();
    window.print();
  };

  const handleRunExport = async () => {
    const previewEl = document.getElementById('quotation-a4-preview');
    if (!previewEl) {
      setExportError('Live A4 preview could not be located. Please retry.');
      return;
    }
    setExporting(true);
    setExportError(null);
    setExportModalOpen(false);
    const formatLabel =
      exportOpts.format === 'pdf'
        ? `${(exportOpts.paperSize || 'a4').toUpperCase()} PDF`
        : `HD ${exportOpts.format.toUpperCase()}`;
    const resolutionLabel = formatExportResolutionLabel(exportOpts.highResScale || 2);
    const documentName = quotation.quoteNumber;
    const detectedPages = Math.max(
      1,
      previewEl.querySelectorAll('[data-a4-page="true"]').length
    );
    setExportProgress({
      visible: true,
      percent: 6,
      stage: mergedConfig.showQrCodeFooter
        ? 'Publishing live QR link & initializing A4 export…'
        : 'Initializing A4 export engine…',
      formatLabel,
      resolutionLabel,
      documentName,
      currentPage: 1,
      totalPages: detectedPages,
    });
    try {
      await ensureQrPublishedBeforeOutput();
      await new Promise((r) => setTimeout(r, 140));
      await exportQuotationPreview(
        previewEl,
        quotation.quoteNumber,
        {
          ...exportOpts,
          paperSize: exportOpts.paperSize || 'a4',
          metadata: {
            title: `${quotation.payload.title || (isNoticeWorkspace ? 'Note' : 'Quotation')} ${quotation.quoteNumber}`,
            author: quotation.payload.companyName || profile.companyName,
            subject: `Prepared for ${quotation.payload.customerName || 'Client'}`,
            keywords: `${quotation.quoteNumber}, ${quotation.currency}, Wings Quote Studio`,
          },
        },
        {
          strictSinglePage: !isNoticeWorkspace,
          onProgress: (percent, stage, meta) => {
            setExportProgress({
              visible: true,
              percent,
              stage,
              formatLabel,
              resolutionLabel,
              documentName,
              currentPage: meta?.currentPage ?? 1,
              totalPages: meta?.totalPages ?? detectedPages,
            });
          },
        }
      );
      setSaveMessage(`Downloaded ${quotation.quoteNumber}.${exportOpts.format}`);
      setTimeout(() => setSaveMessage(null), 3200);
      await new Promise((r) => setTimeout(r, 980));
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'Export failed unexpectedly. Please retry.'
      );
    } finally {
      setExportProgress((prev) => ({ ...prev, visible: false }));
      setExporting(false);
    }
  };

  const handleQuickExportA4Pdf = async () => {
    const previewEl = document.getElementById('quotation-a4-preview');
    if (!previewEl) {
      setExportError('Live A4 preview could not be located. Please retry.');
      return;
    }
    setExporting(true);
    setExportError(null);
    const resolutionLabel = formatExportResolutionLabel(2);
    const documentName = quotation.quoteNumber;
    const detectedPages = Math.max(
      1,
      previewEl.querySelectorAll('[data-a4-page="true"]').length
    );
    setExportProgress({
      visible: true,
      percent: 8,
      stage: mergedConfig.showQrCodeFooter
        ? 'Publishing live QR link & preparing A4 canvas…'
        : 'Preparing A4 document canvas…',
      formatLabel: 'A4 PDF',
      resolutionLabel,
      documentName,
      currentPage: 1,
      totalPages: detectedPages,
    });
    try {
      await ensureQrPublishedBeforeOutput();
      await new Promise((r) => setTimeout(r, 120));
      await exportQuotationPreview(
        previewEl,
        quotation.quoteNumber,
        {
          ...exportOpts,
          format: 'pdf',
          paperSize: 'a4',
          highResScale: 2,
          showPageNumbers: false,
          metadata: {
            title: `${quotation.payload.title || (isNoticeWorkspace ? 'Note' : 'Quotation')} ${quotation.quoteNumber}`,
            author: quotation.payload.companyName || profile.companyName,
            subject: `Prepared for ${quotation.payload.customerName || 'Client'}`,
            keywords: `${quotation.quoteNumber}, ${quotation.currency}, Wings Quote Studio`,
          },
        },
        {
          strictSinglePage: !isNoticeWorkspace,
          onProgress: (percent, stage, meta) => {
            setExportProgress({
              visible: true,
              percent,
              stage,
              formatLabel: 'A4 PDF',
              resolutionLabel,
              documentName,
              currentPage: meta?.currentPage ?? 1,
              totalPages: meta?.totalPages ?? detectedPages,
            });
          },
        }
      );
      setSaveMessage(`Downloaded A4 PDF (${quotation.quoteNumber}.pdf)`);
      setTimeout(() => setSaveMessage(null), 3200);
      await new Promise((r) => setTimeout(r, 980));
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'Quick A4 PDF export failed. Please retry.'
      );
    } finally {
      setExportProgress((prev) => ({ ...prev, visible: false }));
      setExporting(false);
    }
  };

  const [originVersion, setOriginVersion] = useState(0);
  const [originProbeStatus, setOriginProbeStatus] = useState<PublicOriginProbeStatus | null>(() =>
    getLastPublicOriginProbeStatus()
  );

  useEffect(() => {
    return subscribePublicShareOriginChanges(() => {
      setOriginVersion((v) => v + 1);
      setOriginProbeStatus(getLastPublicOriginProbeStatus());
    });
  }, []);

  const activeQrPalette = useMemo(() => getQrPalette(qrPaletteId), [qrPaletteId]);

  const qrVerificationMeta = useMemo(() => {
    void originVersion;
    return buildQrVerificationMeta({
      origin: typeof window !== 'undefined' ? window.location.origin : '',
      shareId: qrShareId || quotation.publicShareId || quotation.id,
      quotation,
      documentMode: activeDocumentMode,
    });
  }, [originVersion, qrShareId, quotation, activeDocumentMode]);

  const qrModalStatus = useMemo(
    () =>
      resolveQrModalVerificationStatus({
        publishing: qrPublishing,
        shareUrl: qrShareUrl,
        syncedToCloud: qrSyncedToCloud,
        notice: qrNotice,
      }),
    [qrPublishing, qrShareUrl, qrSyncedToCloud, qrNotice]
  );

  // Keep live QR share ID & URL strictly synchronized when switching quotes, workspaces, or verified origin
  useEffect(() => {
    void originVersion;
    if (quotation.publicShareId) {
      setQrShareId(quotation.publicShareId);
      setQrShareUrl(
        buildPublicShareUrl(window.location.origin, quotation.publicShareId, activeDocumentMode)
      );
    } else {
      setQrShareId('');
      setQrShareUrl('');
    }
  }, [originVersion, quotation.id, quotation.publicShareId, activeDocumentMode]);

  const activeQrLogoStyle =
    qrConfigDraft.qrLogoStyle || profile.qrVerificationConfig.qrLogoStyle || 'classic';
  const activeQrLogoUrl =
    mergedConfig.logoUrl || profile.pdfBranding.defaultLogoUrl || OFFICIAL_WINGS_LOGO_PATH;
  const activeQrMonogram = (
    quotation.payload.companyName ||
    profile.companyName ||
    'W'
  )
    .trim()
    .slice(0, 2);

  // Re-render modal QR image whenever share URL, palette, error-correction level, or logo branding style updates
  useEffect(() => {
    if (!qrShareUrl) return;
    let active = true;
    renderBrandedQrDataUrl({
      url: qrShareUrl,
      width: 360,
      errorCorrectionLevel: qrEccLevel,
      darkColor: activeQrPalette.dark,
      lightColor: activeQrPalette.light,
      logoStyle: activeQrLogoStyle,
      logoUrl: activeQrLogoUrl,
      monogram: activeQrMonogram,
    })
      .then((img) => {
        if (active) setQrModalImg(img);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [
    qrShareUrl,
    qrEccLevel,
    activeQrPalette,
    activeQrLogoStyle,
    activeQrLogoUrl,
    activeQrMonogram,
  ]);

  const publishAndRenderQr = async (overrideCfg?: QrVerificationConfig) => {
    setQrPublishing(true);
    setQrNotice(null);
    try {
      const effectivePreset: TemplatePreset = {
        ...activePreset,
        config: mergedConfig,
      };
      const result = await onPublishPublicQr(quotation, effectivePreset, overrideCfg);
      const url = buildPublicShareUrl(
        window.location.origin,
        result.shareId,
        activeDocumentMode
      );
      setQrShareId(result.shareId);
      setQrShareUrl(url);
      setQrSyncedToCloud(result.syncedToCloud);
      setQrNotice(result.notice || null);
      const qrData = await renderBrandedQrDataUrl({
        url,
        width: 360,
        errorCorrectionLevel: qrEccLevel,
        darkColor: activeQrPalette.dark,
        lightColor: activeQrPalette.light,
        logoStyle: overrideCfg?.qrLogoStyle || activeQrLogoStyle,
        logoUrl: activeQrLogoUrl,
        monogram: activeQrMonogram,
      });
      setQrModalImg(qrData);
    } catch {
      setQrSyncedToCloud(false);
      setQrNotice('Prepared local preview QR link. Retry anytime to sync to cloud.');
    } finally {
      setQrPublishing(false);
    }
  };

  const handleDownloadQrPng = async () => {
    const targetUrl = qrShareUrl || qrVerificationMeta.shareUrl;
    if (!targetUrl) return;
    try {
      const hiResDataUrl = await renderBrandedQrDataUrl({
        url: targetUrl,
        width: 720,
        margin: 2,
        errorCorrectionLevel: qrEccLevel,
        darkColor: activeQrPalette.dark,
        lightColor: activeQrPalette.light,
        logoStyle: activeQrLogoStyle,
        logoUrl: activeQrLogoUrl,
        monogram: activeQrMonogram,
      });
      const link = document.createElement('a');
      link.href = hiResDataUrl;
      link.download = qrVerificationMeta.downloadFilename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setSaveMessage(`Downloaded QR PNG (${qrVerificationMeta.downloadFilename})`);
      setTimeout(() => setSaveMessage(null), 2800);
    } catch {
      setQrNotice('Could not download QR image. Please retry.');
    }
  };

  const handleOpenQrModal = async () => {
    setQrConfigDraft({ ...profile.qrVerificationConfig });
    setQrModalOpen(true);
    const probed = await probePublicShareOriginStatus();
    if (probed) setOriginProbeStatus(probed);
    await publishAndRenderQr();
  };

  const emailPreviewContext = useMemo(() => {
    void originVersion;
    return {
      quoteNumber: quotation.quoteNumber,
      customerName: quotation.payload.customerName || 'Valued Client',
      contactPerson:
        quotation.payload.customerContact || quotation.payload.customerName || 'Client',
      grandTotal: formatMoney(totals.grandTotalDisplay, quotation.currency),
      validUntil: quotation.payload.validUntil,
      publicQuoteUrl: quotation.publicShareId
        ? buildPublicShareUrl(window.location.origin, quotation.publicShareId, activeDocumentMode)
        : 'Available upon request',
      companyName: quotation.payload.companyName || profile.companyName,
      senderName: quotation.payload.signature.signerName || profile.displayName || 'Sales Team',
      senderPosition: quotation.payload.signature.signerTitle || profile.companyName || 'Wings Enterprises',
    };
  }, [
    originVersion,
    activeDocumentMode,
    profile.companyName,
    profile.displayName,
    quotation.currency,
    quotation.payload.companyName,
    quotation.payload.customerContact,
    quotation.payload.customerName,
    quotation.payload.signature.signerName,
    quotation.payload.signature.signerTitle,
    quotation.payload.validUntil,
    quotation.publicShareId,
    quotation.quoteNumber,
    totals.grandTotalDisplay,
  ]);

  const handleOpenGmailModal = () => {
    setGmailTo(quotation.payload.customerEmail || '');
    const firstTpl = emailTemplates[0];
    if (firstTpl) {
      setSelectedEmailTemplateId(firstTpl.id);
      const rendered = renderEmailTemplate(firstTpl, emailPreviewContext);
      setGmailSubject(rendered.subject);
      setGmailBody(rendered.body);
    } else {
      setSelectedEmailTemplateId('');
      setGmailSubject(`Quotation ${quotation.quoteNumber} from ${quotation.payload.companyName}`);
      setGmailBody(
        `Dear ${emailPreviewContext.contactPerson},\n\nPlease find attached our official quotation #${quotation.quoteNumber} (${emailPreviewContext.grandTotal}).\n\nLive Verification Link: ${emailPreviewContext.publicQuoteUrl}\n\nBest regards,\n${quotation.payload.signature.signerName || profile.displayName}\n${quotation.payload.companyName}`
      );
    }
    setGmailStatus(null);
    setGmailModalOpen(true);
  };

  const handleConfirmSendGmail = async () => {
    if (!gmailTo.trim()) {
      setGmailStatus({ type: 'err', text: 'Please enter a valid recipient email address.' });
      return;
    }
    setGmailSending(true);
    setGmailStatus(null);
    try {
      let pdfBase64: string | undefined;
      if (gmailAttachPdf) {
        const previewEl = document.getElementById('quotation-a4-preview');
        if (previewEl) {
          pdfBase64 = await generatePdfBase64Only(previewEl, 'a4');
        }
      }
      await sendQuotationViaGmail({
        to: gmailTo.trim(),
        subject: gmailSubject.trim(),
        bodyText: gmailBody,
        pdfBase64,
        pdfFilename: `${quotation.quoteNumber}.pdf`,
      });
      setGmailStatus({ type: 'ok', text: `Sent successfully via Gmail to ${gmailTo.trim()}.` });
      onChangeQuotation(
        { ...quotation, status: 'Sent' },
        'Sent via Gmail',
        `Delivered quotation PDF to ${gmailTo.trim()}`
      );
    } catch (err) {
      setGmailStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gmail send failed.',
      });
    } finally {
      setGmailSending(false);
    }
  };

  const handleUploadInlineAsset = (
    e: React.ChangeEvent<HTMLInputElement>,
    field:
      | 'logoUrl'
      | 'watermarkImageUrl'
      | 'bottomBorderImageUrl'
      | 'letterheadImageUrl'
      | 'sealImageUrl'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result || '');
      const patch: Partial<PresetLayoutConfig> = { [field]: url };
      if (field === 'logoUrl') patch.showLogo = true;
      if (field === 'watermarkImageUrl') patch.showWatermark = true;
      if (field === 'bottomBorderImageUrl') patch.showBottomBorder = true;
      if (field === 'letterheadImageUrl') patch.emptyLetterheadMode = true;
      if (field === 'sealImageUrl') patch.showOfficialSeal = true;
      updateOverride(patch, `Uploaded ${field}`);
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pb-28">
      {/* Action Toolbar */}
      {!isPrintPreview && (
        <div
          data-testid="builder-action-toolbar"
          className="print-hide liquid-glass relative z-30 rounded-[30px] ws-density-toolbar flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <p className="text-[11px] font-medium text-sky-700 dark:text-sky-300">
                {isInvoiceWorkspace
                  ? 'Invoice Workspace'
                  : isNoticeWorkspace
                    ? 'Note Workspace'
                    : 'Active Quotation'}{' '}
                · {quotation.status}
              </p>
              <div className="flex items-center gap-2">
                <span
                  data-testid="builder-active-doc-number"
                  className="font-display font-bold text-base text-slate-900 dark:text-white font-mono-num"
                >
                  {isNoticeWorkspace
                    ? quotation.payload.noteReference || quotation.quoteNumber
                    : quotation.quoteNumber}
                </span>
                {!isNoticeWorkspace && (
                  <>
                    <span className="text-xs text-slate-500 dark:text-slate-400">·</span>
                    <span className="text-sm font-mono-num font-semibold text-sky-700 dark:text-sky-300">
                      {formatMoney(totals.grandTotalDisplay, quotation.currency)}
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Dedicated 3-Way Workspace Mode Switcher: Quotation / Invoice Workspace / Note Workspace */}
            <div className="flex items-center gap-1.5 pl-3 border-l border-slate-900/10 dark:border-sky-200/15">
              <div
                data-testid="workspace-mode-switch"
                className="liquid-segmented-track p-1 rounded-full inline-flex items-center gap-0.5"
              >
                {(
                  [
                    ['quotation', 'Quotation'],
                    ['invoice', 'Invoice Workspace'],
                    ['note', 'Note Workspace'],
                  ] as const
                ).map(([modeId, modeLabel]) => {
                  const active = activeDocumentMode === modeId;
                  return (
                    <button
                      key={modeId}
                      type="button"
                      data-testid={`workspace-mode-${modeId}`}
                      data-ai-target={`workspace-mode-${modeId}`}
                      onClick={() => handleSwitchWorkspaceMode(modeId)}
                      className={`relative px-3 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'text-sky-800 dark:text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="workspaceModeJellyPill"
                          transition={{ type: 'spring', stiffness: 460, damping: 22 }}
                          className="liquid-segmented-pill absolute inset-0 rounded-full"
                        />
                      )}
                      <span className="relative z-10">{modeLabel}</span>
                    </button>
                  );
                })}
              </div>
              <InfoTooltip
                title="Dedicated Workspaces"
                content="Switch non-destructively between Quotation, Invoice Workspace (auto-generated Invoice # & PO #, VAT off by default, bank & payment terms, isolated ?invoice= QR links), and Note Workspace (?notice= QR links)."
                isDark={isDarkTheme}
                testId="info-workspace-mode"
              />
            </div>

            {/* Currency Converter Selector (Hidden in Notice Workspace, Reappears in Quotation & Invoice Workspaces) */}
            {!isNoticeWorkspace && (
              <div
                data-testid="builder-currency-selector"
                className="flex items-center gap-1.5 pl-3 border-l border-slate-900/10 dark:border-sky-200/15"
              >
                <label htmlFor="quote-currency" className="text-xs text-slate-500 dark:text-slate-400">
                  Currency
                </label>
                <LiquidSelect
                  id="quote-currency"
                  ariaLabel="Select quotation currency"
                  size="xs"
                  value={quotation.currency}
                  onChange={(val) => handleSelectCurrency(val as CurrencyCode)}
                  minMenuWidth={140}
                  className="w-[86px] font-mono-num font-medium"
                  options={(Object.keys(CURRENCY_META) as CurrencyCode[]).map((code) => ({
                    value: code,
                    label: code,
                    badge: CURRENCY_META[code].symbol,
                  }))}
                />
                <button
                  type="button"
                  onClick={onRefreshRates}
                  title={`Exchange rates (${ratesSource})`}
                  aria-label="Refresh live currency exchange rates"
                  className="liquid-btn-ghost p-1.5 rounded-full cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {saveMessage && (
              <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300 mr-1">
                {saveMessage}
              </span>
            )}
            <button
              type="button"
              data-testid="builder-scan-image-btn"
              onClick={() => {
                setAiToolsInitialTab('image-scan');
                setAiToolsOpen(true);
              }}
              className="liquid-btn-ghost px-3 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer text-sky-700 dark:text-sky-300"
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span>Scan Image</span>
            </button>
            <button
              type="button"
              data-testid="builder-ai-tools-btn"
              onClick={() => {
                setAiToolsInitialTab('voice');
                setAiToolsOpen(true);
              }}
              className="liquid-btn-ghost px-3 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer text-sky-700 dark:text-sky-300"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI Tools</span>
            </button>

            <button
              type="button"
              onClick={() => void handlePrintA4()}
              data-testid="builder-print-a4-btn"
              title="Print ONLY the isolated A4 document"
              className="liquid-btn-ghost px-3 py-2 rounded-full text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print A4</span>
            </button>

            <button
              type="button"
              onClick={onTogglePrintPreview}
              className="liquid-btn-ghost px-3 py-2 rounded-full text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview</span>
            </button>

            <button
              type="button"
              data-cursor-target="builder-qr"
              data-ai-target="btn-share-qr"
              data-testid="builder-live-qr-btn"
              onClick={() => void handleOpenQrModal()}
              className="liquid-btn-ghost px-3 py-2 rounded-full text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>
                {isInvoiceWorkspace
                  ? 'Live Invoice QR'
                  : isNoticeWorkspace
                    ? 'Live Note QR'
                    : 'Live QR Link'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleOpenGmailModal}
              className="liquid-btn-ghost px-3 py-2 rounded-full text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>Email via Gmail</span>
            </button>

            <button
              type="button"
              data-cursor-target="builder-export"
              data-ai-target="btn-export-pdf"
              onClick={() => {
                setExportOpts((prev) => ({
                  ...prev,
                  includeProductThumbnails: mergedConfig.showProductThumbnails,
                }));
                setExportModalOpen(true);
              }}
              className="liquid-btn-ghost px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>Download PDF / PNG</span>
            </button>

            {/* 1-Click Share via WhatsApp */}
            {!isNoticeWorkspace && (
              <a
                href={buildWhatsAppQuoteShareUrl({
                  companyName: quotation.payload.companyName || profile.companyName || 'Wings Enterprises',
                  quoteNumber: quotation.quoteNumber,
                  customerName: quotation.payload.customerName || 'Valued Client',
                  formattedTotal: formatMoney(quotation.grandTotal, quotation.currency),
                  validUntil: isInvoiceWorkspace
                    ? quotation.payload.invoiceDueDate || quotation.payload.validUntil
                    : quotation.payload.validUntil,
                  publicQuoteUrl: quotation.publicShareId
                    ? buildPublicShareUrl(
                        typeof window !== 'undefined' ? window.location.origin : '',
                        quotation.publicShareId,
                        isInvoiceWorkspace ? 'invoice' : 'quotation'
                      )
                    : undefined,
                  phone: quotation.payload.customerPhone,
                  documentLabel: resolveDocumentSubtypeLabel(quotation),
                })}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="builder-whatsapp-share-btn"
                className="liquid-btn-ghost px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer text-emerald-700 dark:text-emerald-300"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Share via WhatsApp</span>
              </a>
            )}

            {/* Convert To... Menu (Tax Invoice / Proforma Invoice / Delivery Note) */}
            {onConvertDocument && !isNoticeWorkspace && (
              <div className="relative">
                <button
                  type="button"
                  data-testid="builder-convert-menu-btn"
                  aria-expanded={convertMenuOpen}
                  onClick={() => setConvertMenuOpen((v) => !v)}
                  className="liquid-btn-ghost px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  <span>Convert To…</span>
                  <ChevronDown className="w-3 h-3 opacity-70" />
                </button>
                {convertMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-56 rounded-2xl liquid-glass-strong border border-white/80 dark:border-sky-200/20 shadow-2xl p-1.5 z-50 space-y-0.5"
                  >
                    {(
                      [
                        { id: 'tax_invoice', label: 'Tax Invoice', hint: 'INV-…' },
                        { id: 'proforma_invoice', label: 'Proforma Invoice', hint: 'PI-…' },
                        { id: 'delivery_note', label: 'Delivery Note', hint: 'DN-… (no prices)' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setConvertMenuOpen(false);
                          void onConvertDocument(quotation, opt.id);
                        }}
                        className="w-full px-3 py-2 rounded-xl text-left text-xs hover:bg-sky-500/12 flex items-center justify-between gap-2 text-slate-800 dark:text-slate-100 cursor-pointer"
                      >
                        <span className="font-semibold">{opt.label}</span>
                        <span className="font-mono-num text-[10.5px] text-slate-500 dark:text-slate-400">
                          {opt.hint}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Save as New Revision + Revision History Drawer */}
            {!isNoticeWorkspace && (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  data-testid="builder-save-revision-btn"
                  disabled={saving}
                  onClick={async () => {
                    const { nextQuote } = createRevisionSnapshot(quotation);
                    onChangeQuotation(nextQuote);
                    setSaving(true);
                    try {
                      await onSaveQuotation(nextQuote);
                      setSaveMessage(`Saved Revision v${nextQuote.revisionNumber}`);
                      window.setTimeout(() => setSaveMessage(null), 3000);
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className="liquid-btn-ghost px-3 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                  title="Snapshot current quote and increment revision number"
                >
                  <History className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  <span>
                    Save Revision (v{(quotation.revisionNumber || (quotation.revisions?.length || 0) + 1) + 1})
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="builder-open-revisions-btn"
                  onClick={() => setRevisionDrawerOpen(true)}
                  className="liquid-btn-ghost px-2.5 py-2 rounded-full text-xs font-mono-num font-semibold whitespace-nowrap cursor-pointer"
                  title="Compare & restore previous revisions"
                >
                  v{quotation.revisionNumber || (quotation.revisions?.length || 0) + 1}
                  {(quotation.revisions?.length || 0) > 0
                    ? ` (${quotation.revisions!.length})`
                    : ''}
                </button>
              </div>
            )}

            <button
              type="button"
              data-cursor-target="builder-save"
              data-ai-target="btn-save-quote"
              data-testid="builder-save-btn"
              disabled={saving}
              onClick={() => void handleSave()}
              className="liquid-btn-primary px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {saving
                  ? 'Saving…'
                  : isInvoiceWorkspace
                    ? 'Save Invoice'
                    : isNoticeWorkspace
                      ? 'Save Note'
                      : 'Save Quotation'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Print Preview Exit Bar */}
      {isPrintPreview && (
        <div className="print-hide mb-4 flex items-center justify-between liquid-glass-strong rounded-2xl px-4 py-3">
          <span className="text-sm font-display font-semibold text-slate-900 dark:text-white">
            Clean Print Preview Mode — {quotation.quoteNumber}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handlePrintA4()}
              className="liquid-btn-ghost px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print A4 Only</span>
            </button>
            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              className="liquid-btn-primary px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export PDF / PNG</span>
            </button>
            <button
              type="button"
              onClick={onTogglePrintPreview}
              className="liquid-btn-ghost px-4 py-2 rounded-full text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>Exit Preview</span>
            </button>
          </div>
        </div>
      )}

      {/* Enterprise Snap-to-Grid & Layout Ratio Bar */}
      {!isPrintPreview && (
        <div
          data-testid="builder-snap-grid-bar"
          className="print-hide liquid-glass rounded-full px-3.5 py-2 mb-4 flex flex-wrap items-center justify-between gap-2.5"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2">
              <Grid3X3 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
              <span className="text-[11px] font-display font-bold text-slate-800 dark:text-slate-100">
                Snap to Grid
              </span>
              <InfoTooltip
                title="Enterprise Snap-to-Grid"
                content="Aligns dragged workspace panels and interactive A4 canvas overlays (logo, signature, seal, watermark) cleanly onto an 8px, 16px, or 24px grid."
                isDark={isDarkTheme}
                testId="info-snap-grid"
              />
              <LiquidToggleSwitch
                size="sm"
                tone="sky"
                checked={snapToGrid}
                onChange={setSnapToGrid}
                ariaLabel="Toggle Snap to Grid"
                id="builder-snap-grid-toggle"
              />
            </div>

            <div className="hidden sm:block h-4 w-px bg-slate-900/10 dark:bg-white/15" />

            {/* Grid Pitch Selector (8px / 16px / 24px) */}
            <div className="flex items-center gap-1" role="group" aria-label="Snap Grid Pitch">
              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mr-0.5">
                Grid
              </span>
              {([8, 16, 24] as const).map((pitch) => (
                <button
                  key={pitch}
                  type="button"
                  data-testid={`builder-grid-pitch-${pitch}`}
                  disabled={!snapToGrid}
                  onClick={() => setSnapGridSize(pitch)}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-mono-num font-semibold transition-all cursor-pointer disabled:opacity-40 ${
                    snapGridSize === pitch && snapToGrid
                      ? 'liquid-btn-primary'
                      : 'liquid-btn-ghost text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {pitch}px
                </button>
              ))}
            </div>
          </div>

          {/* 12-Column Enterprise Layout Snap Ratios + Smooth Density Switcher */}
          <div className="flex flex-wrap items-center gap-2">
            {onChangeDensityMode && (
              <div
                data-testid="builder-density-toggle"
                role="radiogroup"
                aria-label="Workspace Density"
                className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-white/45 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15"
              >
                {(['compact', 'comfortable'] as const).map((mode) => {
                  const active = densityMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-testid={`builder-density-${mode}`}
                      onClick={() => onChangeDensityMode(mode)}
                      className={`relative px-2.5 py-1 rounded-full text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'text-sky-900 dark:text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="builder-density-liquid-pill"
                          transition={{ type: 'spring', stiffness: 380, damping: 28, mass: 0.72 }}
                          className="absolute inset-0 rounded-full liquid-segmented-pill pointer-events-none"
                        />
                      )}
                      <span className="relative z-10 capitalize">{mode}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="hidden sm:block h-4 w-px bg-slate-900/10 dark:bg-white/15" />

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                Layout
              </span>
              {(['balanced', 'split', 'canvas-wide', 'stacked'] as BuilderGridRatio[]).map((ratio) => {
                const meta = BUILDER_GRID_RATIO_META[ratio];
                const active = gridRatio === ratio;
                return (
                  <button
                    key={ratio}
                    type="button"
                    data-testid={`builder-grid-ratio-${ratio}`}
                    onClick={() => setGridRatio(ratio)}
                    title={`Snap workspace panels to ${meta.label}`}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-mono-num font-semibold transition-all cursor-pointer ${
                      active
                        ? 'liquid-btn-primary'
                        : 'liquid-btn-ghost text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {meta.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Split Workspace (Draggable / Swappable Snap-to-Grid Panels via @dnd-kit) */}
      <DndContext
        sensors={panelSensors}
        collisionDetection={closestCenter}
        modifiers={panelDragModifiers}
        onDragStart={() => setIsDraggingPanel(true)}
        onDragCancel={() => setIsDraggingPanel(false)}
        onDragEnd={handlePanelDragEnd}
      >
        <SortableContext items={panelOrder} strategy={horizontalListSortingStrategy}>
          <div
            data-testid="builder-workspace-grid"
            className={`relative grid ws-density-grid rounded-[30px] transition-all ${
              isPrintPreview ? 'grid-cols-1' : 'lg:grid-cols-12 items-start'
            } ${
              isDraggingPanel && snapToGrid
                ? 'liquid-snap-grid-overlay p-2 ring-1 ring-sky-500/35'
                : ''
            }`}
            style={
              isDraggingPanel && snapToGrid
                ? ({ '--snap-grid-size': `${snapGridSize}px` } as React.CSSProperties)
                : undefined
            }
          >
            {/* Editor Control Panel */}
            {!isPrintPreview && (
              <SortableBuilderPanel
                id="editor"
                spanClass={`${BUILDER_GRID_RATIO_META[gridRatio].editorSpan} ${
                  panelOrder[0] === 'editor' ? 'lg:order-1' : 'lg:order-2'
                }`}
                title={
                  isInvoiceWorkspace
                    ? 'Invoice Studio Controls'
                    : isNoticeWorkspace
                      ? 'Note Studio Controls'
                      : 'Quotation Studio Controls'
                }
              >
                <div
                  data-testid="builder-editor-container"
                  className="liquid-glass rounded-[28px] ws-density-container ws-density-stack"
                >
            {/* Fluid Liquid Glass Segmented Control Sub-Tabs */}
            <div className="liquid-segmented-track grid grid-cols-4 gap-1 p-1.5 rounded-full">
              {(
                [
                  ['details', 'Details', Building2],
                  ['items', 'Items', ListOrdered],
                  ['design', 'Design', Sliders],
                  ['audit', 'Audit', History],
                ] as const
              ).map(([id, label, Icon]) => {
                const isActive = subTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    data-liquid-interactive="true"
                    data-ai-target={id === 'items' ? 'tab-line-items' : `tab-builder-${id}`}
                    onClick={() => setSubTab(id)}
                    className={`relative py-2 px-2 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                      isActive
                        ? 'text-sky-700 dark:text-sky-200'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="builderSubTabPill"
                        initial={{ scaleX: 1.12, scaleY: 0.9 }}
                        animate={{ scaleX: 1, scaleY: 1 }}
                        transition={{ type: 'spring', stiffness: 460, damping: 20, mass: 0.65 }}
                        className="liquid-segmented-pill absolute inset-0 rounded-full"
                      />
                    )}
                    <Icon className="relative z-10 w-3.5 h-3.5" />
                    <span className="relative z-10">{label}</span>
                    {id === 'audit' && totalVoiceMemos > 0 && (
                      <span
                        data-testid="audit-tab-voice-badge"
                        className="relative z-10 inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full text-[9px] font-bold bg-sky-600 text-white"
                      >
                        {totalVoiceMemos}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* SUB-TAB 1: DETAILS & CRM */}
            {subTab === 'details' && (
              <div className="space-y-4">
                {/* One-Click CRM Auto-Fill */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="crm-autofill-select"
                      className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      One-Click CRM Auto-Fill
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowInlineCrm((v) => !v)}
                      className="text-xs font-medium text-sky-700 dark:text-sky-300 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>{showInlineCrm ? 'Close' : 'New Client Inline'}</span>
                    </button>
                  </div>
                  <div data-cursor-target="builder-crm-select">
                    <LiquidSelect
                      id="crm-autofill-select"
                      ariaLabel="One-Click CRM Auto-Fill"
                      value={quotation.customerId || ''}
                      onChange={(val) => handleSelectCustomer(val)}
                      placeholder={
                        customers.length === 0
                          ? 'No saved CRM clients yet — add one inline or in CRM tab'
                          : 'Select a CRM client to auto-populate…'
                      }
                      options={[
                        {
                          value: '',
                          label:
                            customers.length === 0
                              ? 'No saved CRM clients yet — add inline or in CRM'
                              : 'Select a CRM client to auto-populate…',
                        },
                        ...customers.map((c) => ({
                          value: c.id,
                          label: c.businessName,
                          description: c.contactPerson || c.email || undefined,
                        })),
                      ]}
                    />
                  </div>
                </div>

                {/* Inline New Customer Creator */}
                {showInlineCrm && (
                  <form
                    onSubmit={handleCreateInlineCustomer}
                    className="p-4 rounded-2xl bg-sky-500/8 border border-sky-500/25 space-y-2.5"
                  >
                    <p className="text-xs font-semibold text-sky-800 dark:text-sky-200">
                      Create Client &amp; Auto-Fill
                    </p>
                    <div className="grid grid-cols-2 gap-2.5">
                      <input
                        required
                        type="text"
                        placeholder="Business / Client Name *"
                        value={inlineClient.businessName}
                        onChange={(e) =>
                          setInlineClient((p) => ({ ...p, businessName: e.target.value }))
                        }
                        className="liquid-input px-3 py-2 rounded-full text-xs col-span-2"
                      />
                      <input
                        type="text"
                        placeholder="Contact Person"
                        value={inlineClient.contactPerson}
                        onChange={(e) =>
                          setInlineClient((p) => ({ ...p, contactPerson: e.target.value }))
                        }
                        className="liquid-input px-3 py-2 rounded-full text-xs"
                      />
                      <input
                        type="email"
                        placeholder="Email Address"
                        value={inlineClient.email}
                        onChange={(e) => setInlineClient((p) => ({ ...p, email: e.target.value }))}
                        className="liquid-input px-3 py-2 rounded-full text-xs"
                      />
                      <input
                        type="text"
                        placeholder="Phone"
                        value={inlineClient.phone}
                        onChange={(e) => setInlineClient((p) => ({ ...p, phone: e.target.value }))}
                        className="liquid-input px-3 py-2 rounded-full text-xs"
                      />
                      <input
                        type="text"
                        placeholder="VAT / Tax ID"
                        value={inlineClient.taxNumber}
                        onChange={(e) =>
                          setInlineClient((p) => ({ ...p, taxNumber: e.target.value }))
                        }
                        className="liquid-input px-3 py-2 rounded-full text-xs"
                      />
                      <input
                        type="text"
                        placeholder="Delivery Address"
                        value={inlineClient.address}
                        onChange={(e) =>
                          setInlineClient((p) => ({ ...p, address: e.target.value }))
                        }
                        className="liquid-input px-3 py-2 rounded-full text-xs col-span-2"
                      />
                    </div>
                    <button
                      type="submit"
                      className="liquid-btn-primary w-full py-2 rounded-full text-xs font-semibold cursor-pointer"
                    >
                      Save Client &amp; Fill Quotation
                    </button>
                  </form>
                )}

                {/* Document Metadata — Cleanly Tailored to Note Workspace vs Quotation Mode */}
                {isNoticeWorkspace ? (
                  <div data-testid="notice-workspace-fields" className="space-y-3.5">
                    <div className="p-3 rounded-2xl bg-sky-500/8 border border-sky-400/25 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-sky-900 dark:text-sky-200">
                        Standalone Note Workspace Active
                      </span>
                      <InfoTooltip
                        title="Dedicated Note Workspace"
                        content="Quotation-only fields (PO#, Lead Time, Warranty, Packing, VAT) are hidden automatically. Extended multi-paragraph notes auto-paginate cleanly across A4 pages, and QR links route to ?notice=."
                        isDark={isDarkTheme}
                        testId="info-notice-workspace"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Note Title
                        </label>
                        <input
                          type="text"
                          value={
                            quotation.payload.title?.trim().toUpperCase() === 'OFFICIAL NOTICE'
                              ? 'OFFICIAL NOTE'
                              : quotation.payload.title
                          }
                          onChange={(e) => updatePayload({ title: e.target.value })}
                          placeholder="OFFICIAL NOTE"
                          className="liquid-input w-full px-3 py-2 rounded-full text-sm"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            Note Reference #
                          </label>
                          <button
                            type="button"
                            data-testid="notice-regen-number-btn"
                            title="Auto-generate next Note Number using configured pattern"
                            onClick={() => {
                              const nextNum = generateConfiguredDocumentNumber(
                                'note',
                                globalDefaults.numberGenerator,
                                [...existingNumbersByMode.map.note, quotation.quoteNumber]
                              ).number;
                              onChangeQuotation({
                                ...quotation,
                                quoteNumber: nextNum,
                                payload: { ...quotation.payload, noteReference: nextNum },
                              });
                            }}
                            className="text-[10px] font-semibold text-sky-700 dark:text-sky-300 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                          >
                            <Wand2 className="w-2.5 h-2.5" />
                            <span>Auto</span>
                          </button>
                        </div>
                        <input
                          type="text"
                          data-testid="notice-number-input"
                          value={quotation.payload.noteReference || quotation.quoteNumber}
                          onChange={(e) => {
                            onChangeQuotation({
                              ...quotation,
                              quoteNumber: e.target.value,
                              payload: { ...quotation.payload, noteReference: e.target.value },
                            });
                          }}
                          className="liquid-input w-full px-3 py-2 rounded-full text-sm font-mono-num"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center gap-1.5 mb-1">
                        <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                          Note Issue Date
                        </label>
                        <InfoTooltip
                          title="Quick Glance Calendar"
                          content="Select the official note date with quick month navigation, time chip, and instant Reset."
                          isDark={isDarkTheme}
                          testId="info-notice-date"
                        />
                      </div>
                      <LiquidQuickGlanceDatePicker
                        label="Note Issue Date"
                        value={quotation.payload.issueDate}
                        onChange={(nextIso) => updatePayload({ issueDate: nextIso })}
                        isDark={isDarkTheme}
                        testId="date-picker-notice-issue"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Note Subject / Headline
                      </label>
                      <input
                        type="text"
                        data-testid="notice-subject-input"
                        data-ai-target="field-note-subject"
                        value={quotation.payload.noteSubject || ''}
                        onChange={(e) => updatePayload({ noteSubject: e.target.value })}
                        placeholder="e.g. Updated Export Pricing & New Glove Stock Dispatch"
                        className="liquid-input w-full px-3 py-2 rounded-full text-sm font-medium"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Salutation
                      </label>
                      <input
                        type="text"
                        data-ai-target="field-note-salutation"
                        value={quotation.payload.noteSalutation || ''}
                        onChange={(e) => updatePayload({ noteSalutation: e.target.value })}
                        placeholder="Dear Sir,"
                        className="liquid-input w-full px-3 py-2 rounded-full text-xs"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                          Note Message Body (Auto-Paginates on A4)
                        </label>
                        <InfoTooltip
                          title="Multi-Page Auto-Pagination"
                          content="Extended paragraphs automatically flow across discrete A4 sheets with reserved space for featured Note Items, signature, and bottom border."
                          isDark={isDarkTheme}
                          testId="info-notice-body"
                        />
                      </div>
                      <textarea
                        rows={6}
                        data-testid="notice-body-input"
                        data-ai-target="field-note-body"
                        value={quotation.payload.noteBody || ''}
                        onChange={(e) => updatePayload({ noteBody: e.target.value })}
                        placeholder="Write your official announcement, dispatch schedule, or product bulletin here…"
                        className="liquid-input w-full px-3 py-2.5 rounded-2xl text-xs leading-relaxed"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Closing Sign-Off
                      </label>
                      <textarea
                        rows={2}
                        data-ai-target="field-note-signoff"
                        value={quotation.payload.noteSignOff || ''}
                        onChange={(e) => updatePayload({ noteSignOff: e.target.value })}
                        placeholder="Yours sincerely,\nWings Enterprises Management"
                        className="liquid-input w-full px-3 py-2 rounded-[24px] text-xs"
                      />
                    </div>
                  </div>
                ) : isInvoiceWorkspace ? (
                  <div data-testid="invoice-workspace-fields" className="space-y-3.5">
                    <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-400/30 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-emerald-900 dark:text-emerald-200">
                        Dedicated Invoice Workspace Active
                      </span>
                      <InfoTooltip
                        title="Dedicated Invoice Workspace"
                        content="Uses auto-generated editable Invoice & PO numbers, keeps VAT off by default until enabled, includes Bank & Payment Terms, hides Quotation-only fields cleanly, and publishes to isolated ?invoice= live QR links."
                        isDark={isDarkTheme}
                        testId="info-invoice-workspace"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Invoice Title
                        </label>
                        <input
                          type="text"
                          data-testid="invoice-title-input"
                          value={quotation.payload.title}
                          onChange={(e) => updatePayload({ title: e.target.value })}
                          placeholder="INVOICE"
                          className="liquid-input w-full px-3 py-2 rounded-full text-sm"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            Invoice Number
                          </label>
                          <button
                            type="button"
                            data-testid="invoice-regen-number-btn"
                            title="Auto-generate next Invoice Number using configured pattern"
                            onClick={() => {
                              const nextNum = generateConfiguredDocumentNumber(
                                'invoice',
                                globalDefaults.numberGenerator,
                                [...existingNumbersByMode.map.invoice, quotation.quoteNumber]
                              ).number;
                              onChangeQuotation({
                                ...quotation,
                                quoteNumber: nextNum,
                                payload: { ...quotation.payload, invoiceNumber: nextNum },
                              });
                            }}
                            className="text-[10px] font-semibold text-sky-700 dark:text-sky-300 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                          >
                            <Wand2 className="w-2.5 h-2.5" />
                            <span>Auto</span>
                          </button>
                        </div>
                        <input
                          type="text"
                          data-testid="invoice-number-input"
                          value={quotation.quoteNumber}
                          onChange={(e) =>
                            onChangeQuotation({
                              ...quotation,
                              quoteNumber: e.target.value,
                              payload: { ...quotation.payload, invoiceNumber: e.target.value },
                            })
                          }
                          className="liquid-input w-full px-3 py-2 rounded-full text-sm font-mono-num"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Invoice Date
                        </label>
                        <LiquidQuickGlanceDatePicker
                          label="Invoice Date"
                          value={quotation.payload.issueDate}
                          pairedRangeDate={
                            quotation.payload.showDueDateOnInvoice !== false
                              ? quotation.payload.invoiceDueDate || quotation.payload.validUntil
                              : undefined
                          }
                          onChange={(nextIso) => updatePayload({ issueDate: nextIso })}
                          isDark={isDarkTheme}
                          testId="date-picker-invoice-issue"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            Due Date
                          </label>
                          <span className="text-[10px] text-slate-400">
                            {quotation.payload.showDueDateOnInvoice === false ? 'Hidden' : 'Shown'}
                          </span>
                        </div>
                        <LiquidQuickGlanceDatePicker
                          label="Due Date"
                          value={quotation.payload.invoiceDueDate || quotation.payload.validUntil}
                          pairedRangeDate={quotation.payload.issueDate}
                          onChange={(nextIso) => {
                            setValidityCustomMode(false);
                            updatePayload({ invoiceDueDate: nextIso });
                          }}
                          isDark={isDarkTheme}
                          testId="date-picker-invoice-due"
                        />
                        <div className="flex flex-wrap items-center gap-1 mt-1.5">
                          {(
                            [
                              ['30d', '30 Days'],
                              ['1y', '1 Year'],
                              ['custom', 'Custom'],
                            ] as Array<[ValidityPresetOption, string]>
                          ).map(([opt, label]) => {
                            const active =
                              opt === 'custom'
                                ? validityCustomMode || inferredInvoiceDue.preset === 'custom'
                                : !validityCustomMode && inferredInvoiceDue.preset === opt;
                            return (
                              <button
                                key={opt}
                                type="button"
                                data-testid={`invoice-due-preset-${opt}`}
                                onClick={() => {
                                  if (opt === 'custom') {
                                    setValidityCustomMode(true);
                                    const days = inferredInvoiceDue.days || customValidityDays || 45;
                                    setCustomValidityDays(days);
                                    updatePayload({
                                      invoiceDueDate: computeValidUntilDate(
                                        quotation.payload.issueDate,
                                        'custom',
                                        days
                                      ),
                                    });
                                  } else {
                                    setValidityCustomMode(false);
                                    updatePayload({
                                      invoiceDueDate: computeValidUntilDate(
                                        quotation.payload.issueDate,
                                        opt
                                      ),
                                    });
                                  }
                                }}
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer border transition-all ${
                                  active
                                    ? 'liquid-btn-primary border-white/60'
                                    : 'liquid-btn-ghost border-slate-900/10 dark:border-sky-200/15'
                                }`}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                        {(validityCustomMode || inferredInvoiceDue.preset === 'custom') && (
                          <div className="flex items-center gap-1.5 mt-1.5">
                            <input
                              type="number"
                              min={1}
                              max={3650}
                              aria-label="Custom due days"
                              value={
                                validityCustomMode
                                  ? customValidityDays
                                  : inferredInvoiceDue.days
                              }
                              onChange={(e) => {
                                const days = Math.max(1, Math.min(3650, Number(e.target.value) || 1));
                                setValidityCustomMode(true);
                                setCustomValidityDays(days);
                                updatePayload({
                                  invoiceDueDate: computeValidUntilDate(
                                    quotation.payload.issueDate,
                                    'custom',
                                    days
                                  ),
                                });
                              }}
                              className="liquid-input w-20 px-2 py-1 rounded-full text-[11px] font-mono-num"
                            />
                            <span className="text-[10px] text-slate-500 dark:text-slate-400">
                              days from issue
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Auto-Generated & Editable PO Number */}
                    <div className="p-3 rounded-2xl bg-white/45 dark:bg-slate-900/40 border border-white/70 dark:border-sky-200/15 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          Purchase Order (PO) Number
                        </label>
                        <button
                          type="button"
                          data-testid="invoice-regen-po-btn"
                          onClick={() => {
                            const nextPo = generateConfiguredInvoicePoNumber(
                              globalDefaults.numberGenerator,
                              [
                                ...existingNumbersByMode.invoicePos,
                                quotation.payload.invoicePoNumber || '',
                              ].filter(Boolean)
                            );
                            updatePayload({
                              invoicePoNumber: nextPo,
                            });
                          }}
                          className="text-[10.5px] font-semibold text-sky-700 dark:text-sky-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Wand2 className="w-3 h-3" />
                          <span>Auto-Generate PO #</span>
                        </button>
                      </div>
                      <input
                        type="text"
                        data-testid="invoice-po-input"
                        disabled={quotation.payload.showPoNumberOnInvoice === false}
                        placeholder="Auto-generated PO-INV-..."
                        value={quotation.payload.invoicePoNumber || ''}
                        onChange={(e) => updatePayload({ invoicePoNumber: e.target.value })}
                        className="liquid-input w-full px-3 py-2 rounded-full text-xs font-mono-num disabled:opacity-45"
                      />

                      {/* Non-Destructive Optional Invoice Section Toggles */}
                      <div className="grid grid-cols-1 gap-1.5 pt-1">
                        <LiquidToggleSwitch
                          size="sm"
                          checked={quotation.payload.showPoNumberOnInvoice !== false}
                          onChange={(next) =>
                            updatePayload(
                              { showPoNumberOnInvoice: next },
                              'Invoice PO Toggled',
                              next ? 'Shown PO Number on Invoice' : 'Hidden PO Number on Invoice'
                            )
                          }
                          label="Show PO Number on Invoice"
                          ariaLabel="Show PO Number on Invoice"
                        />
                        <LiquidToggleSwitch
                          size="sm"
                          checked={quotation.payload.showDueDateOnInvoice !== false}
                          onChange={(next) =>
                            updatePayload(
                              { showDueDateOnInvoice: next },
                              'Invoice Due Date Toggled',
                              next ? 'Shown Due Date on Invoice' : 'Hidden Due Date on Invoice'
                            )
                          }
                          label="Show Payment Due Date"
                          ariaLabel="Show Payment Due Date"
                        />
                        <LiquidToggleSwitch
                          size="sm"
                          checked={Boolean(mergedConfig.showPaymentTerms)}
                          onChange={(next) =>
                            updateOverride({ showPaymentTerms: next }, 'Toggle Invoice Payment Terms')
                          }
                          label="Show Payment Terms Block"
                          ariaLabel="Show Payment Terms Block"
                        />
                        <LiquidToggleSwitch
                          size="sm"
                          checked={Boolean(mergedConfig.showBankDetails)}
                          onChange={(next) => {
                            if (next && !quotation.payload.bankDetails) {
                              updatePayload({ bankDetails: { ...DEFAULT_BANK_DETAILS } });
                            }
                            updateOverride({ showBankDetails: next }, 'Toggle Invoice Bank Details');
                          }}
                          label="Show Bank & Wire Transfer Details"
                          ariaLabel="Show Bank & Wire Transfer Details"
                        />
                      </div>
                    </div>

                    {/* Centralized Bank & Wire Transfer Details (Collapsible Per-Document Override) */}
                    {mergedConfig.showBankDetails && (
                      <div
                        data-testid="invoice-bank-editor"
                        className="p-3 rounded-2xl bg-white/45 dark:bg-slate-900/40 border border-white/70 dark:border-sky-200/15 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                              Bank &amp; Wire Transfer Details
                            </p>
                            <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                              {effectiveBankDetails.bankName || 'Not set'} ·{' '}
                              {overrideStatus.hasCustomBank
                                ? 'Custom override for this invoice'
                                : 'Managed globally in Settings'}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {onOpenSettings && (
                              <button
                                type="button"
                                onClick={onOpenSettings}
                                className="text-[10.5px] font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer"
                              >
                                Settings
                              </button>
                            )}
                            {overrideStatus.hasCustomBank && (
                              <button
                                type="button"
                                onClick={() =>
                                  updatePayload(
                                    { bankDetails: { ...globalDefaults.bankDetails } },
                                    'Reset Bank Details',
                                    'Restored global bank transfer details from Settings'
                                  )
                                }
                                className="text-[10.5px] font-medium text-amber-700 dark:text-amber-300 hover:underline cursor-pointer"
                              >
                                Reset
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setOverrideBankOpen((v) => !v)}
                              className="liquid-btn-ghost px-2 py-1 rounded-full text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>{overrideBankOpen ? 'Hide' : 'Override'}</span>
                              {overrideBankOpen ? (
                                <ChevronUp className="w-3 h-3" />
                              ) : (
                                <ChevronDown className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        </div>

                        {overrideBankOpen && (
                          <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-slate-900/10 dark:border-sky-200/15">
                            <input
                              type="text"
                              placeholder="Bank Name"
                              value={effectiveBankDetails.bankName}
                              onChange={(e) =>
                                updatePayload({
                                  bankDetails: {
                                    ...effectiveBankDetails,
                                    bankName: e.target.value,
                                  },
                                })
                              }
                              className="liquid-input px-2.5 py-1.5 rounded-full text-xs"
                            />
                            <input
                              type="text"
                              placeholder="Branch Name"
                              value={effectiveBankDetails.branchName}
                              onChange={(e) =>
                                updatePayload({
                                  bankDetails: {
                                    ...effectiveBankDetails,
                                    branchName: e.target.value,
                                  },
                                })
                              }
                              className="liquid-input px-2.5 py-1.5 rounded-full text-xs"
                            />
                            <input
                              type="text"
                              placeholder="Account Name"
                              value={effectiveBankDetails.accountName}
                              onChange={(e) =>
                                updatePayload({
                                  bankDetails: {
                                    ...effectiveBankDetails,
                                    accountName: e.target.value,
                                  },
                                })
                              }
                              className="liquid-input px-2.5 py-1.5 rounded-full text-xs"
                            />
                            <input
                              type="text"
                              placeholder="Account Number"
                              value={effectiveBankDetails.accountNumber}
                              onChange={(e) =>
                                updatePayload({
                                  bankDetails: {
                                    ...effectiveBankDetails,
                                    accountNumber: e.target.value,
                                  },
                                })
                              }
                              className="liquid-input px-2.5 py-1.5 rounded-full text-xs font-mono-num"
                            />
                            <input
                              type="text"
                              placeholder="SWIFT / BIC Code"
                              value={effectiveBankDetails.swiftCode || ''}
                              onChange={(e) =>
                                updatePayload({
                                  bankDetails: {
                                    ...effectiveBankDetails,
                                    swiftCode: e.target.value,
                                  },
                                })
                              }
                              className="liquid-input px-2.5 py-1.5 rounded-full text-xs font-mono-num col-span-2"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <div data-testid="quotation-workspace-fields" className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Document Title
                        </label>
                        <input
                          type="text"
                          value={quotation.payload.title}
                          onChange={(e) => updatePayload({ title: e.target.value })}
                          className="liquid-input w-full px-3 py-2 rounded-full text-sm"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            Quote Number
                          </label>
                          <button
                            type="button"
                            data-testid="quotation-regen-number-btn"
                            title="Auto-generate next Quote Number using configured pattern"
                            onClick={() => {
                              const nextNum = generateConfiguredDocumentNumber(
                                'quotation',
                                globalDefaults.numberGenerator,
                                [...existingNumbersByMode.map.quotation, quotation.quoteNumber]
                              ).number;
                              onChangeQuotation({
                                ...quotation,
                                quoteNumber: nextNum,
                                payload: { ...quotation.payload, savedQuotationNumber: nextNum },
                              });
                            }}
                            className="text-[10px] font-semibold text-sky-700 dark:text-sky-300 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                          >
                            <Wand2 className="w-2.5 h-2.5" />
                            <span>Auto</span>
                          </button>
                        </div>
                        <input
                          type="text"
                          data-testid="quotation-number-input"
                          value={quotation.quoteNumber}
                          onChange={(e) =>
                            onChangeQuotation({ ...quotation, quoteNumber: e.target.value })
                          }
                          className="liquid-input w-full px-3 py-2 rounded-full text-sm font-mono-num"
                        />
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5 mb-1">
                          <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            Issue Date
                          </label>
                          <InfoTooltip
                            title="Quotation Issue Date"
                            content="Sets the official issue date printed on the A4 quotation and highlights the validity span inside the Liquid Glass quick-glance calendar."
                            isDark={isDarkTheme}
                            testId="info-issue-date"
                          />
                        </div>
                        <LiquidQuickGlanceDatePicker
                          label="Issue Date"
                          value={quotation.payload.issueDate}
                          pairedRangeDate={quotation.payload.validUntil}
                          onChange={(nextIso) => updatePayload({ issueDate: nextIso })}
                          isDark={isDarkTheme}
                          testId="date-picker-issue"
                        />
                      </div>
                      <div data-ai-target="field-valid-until">
                        <div className="flex items-center gap-1.5 mb-1">
                          <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            Valid Until
                          </label>
                          <InfoTooltip
                            title="Quotation Validity Deadline"
                            content="Defaults to 30 days (configurable in Settings). Use quick presets below to override to 30 Days, 1 Year, or a Custom duration for this document."
                            isDark={isDarkTheme}
                            testId="info-valid-until"
                          />
                        </div>
                        <LiquidQuickGlanceDatePicker
                          label="Valid Until"
                          value={quotation.payload.validUntil}
                          pairedRangeDate={quotation.payload.issueDate}
                          onChange={(nextIso) => {
                            setValidityCustomMode(false);
                            updatePayload({ validUntil: nextIso });
                          }}
                          isDark={isDarkTheme}
                          testId="date-picker-valid-until"
                        />
                        <div
                          data-testid="builder-validity-presets"
                          className="flex flex-wrap items-center gap-1 mt-1.5"
                        >
                          {(
                            [
                              ['30d', '30 Days'],
                              ['1y', '1 Year'],
                              ['custom', 'Custom'],
                            ] as Array<[ValidityPresetOption, string]>
                          ).map(([opt, label]) => {
                            const active =
                              opt === 'custom'
                                ? validityCustomMode || inferredValidity.preset === 'custom'
                                : !validityCustomMode && inferredValidity.preset === opt;
                            return (
                              <button
                                key={opt}
                                type="button"
                                data-testid={`builder-validity-preset-${opt}`}
                                onClick={() => {
                                  if (opt === 'custom') {
                                    setValidityCustomMode(true);
                                    const days = inferredValidity.days || customValidityDays || 45;
                                    setCustomValidityDays(days);
                                    updatePayload(
                                      {
                                        validUntil: computeValidUntilDate(
                                          quotation.payload.issueDate,
                                          'custom',
                                          days
                                        ),
                                      },
                                      'Validity Updated',
                                      `Set Valid Until to custom ${days} days`
                                    );
                                  } else {
                                    setValidityCustomMode(false);
                                    updatePayload(
                                      {
                                        validUntil: computeValidUntilDate(
                                          quotation.payload.issueDate,
                                          opt
                                        ),
                                      },
                                      'Validity Updated',
                                      `Set Valid Until preset to ${label}`
                                    );
                                  }
                                }}
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer border transition-all ${
                                  active
                                    ? 'liquid-btn-primary border-white/60'
                                    : 'liquid-btn-ghost border-slate-900/10 dark:border-sky-200/15'
                                }`}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                        {(validityCustomMode || inferredValidity.preset === 'custom') && (
                          <div className="flex items-center gap-1.5 mt-1.5">
                            <input
                              type="number"
                              min={1}
                              max={3650}
                              data-testid="builder-validity-custom-days"
                              aria-label="Custom validity days"
                              value={
                                validityCustomMode
                                  ? customValidityDays
                                  : inferredValidity.days
                              }
                              onChange={(e) => {
                                const days = Math.max(1, Math.min(3650, Number(e.target.value) || 1));
                                setValidityCustomMode(true);
                                setCustomValidityDays(days);
                                updatePayload({
                                  validUntil: computeValidUntilDate(
                                    quotation.payload.issueDate,
                                    'custom',
                                    days
                                  ),
                                });
                              }}
                              className="liquid-input w-20 px-2 py-1 rounded-full text-[11px] font-mono-num"
                            />
                            <span className="text-[10px] text-slate-500 dark:text-slate-400">
                              days ({inferredValidity.days}d span)
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Commercial Reference Strip (PO #, Lead Time, Warranty) */}
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                          PO / Ref #
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. PO-2026-88"
                          value={quotation.payload.referencePoNumber || ''}
                          onChange={(e) => updatePayload({ referencePoNumber: e.target.value })}
                          className="liquid-input w-full px-2.5 py-1.5 rounded-full text-xs font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Delivery Lead Time
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. 7–10 Work Days"
                          value={quotation.payload.deliveryLeadTime || ''}
                          onChange={(e) => updatePayload({ deliveryLeadTime: e.target.value })}
                          className="liquid-input w-full px-2.5 py-1.5 rounded-full text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Quality / Warranty
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. ISO / EN388 QA"
                          value={quotation.payload.warrantyNote || ''}
                          onChange={(e) => updatePayload({ warrantyNote: e.target.value })}
                          className="liquid-input w-full px-2.5 py-1.5 rounded-full text-xs"
                        />
                      </div>
                    </div>

                    {/* Export / Trade Terms & Sales Representative */}
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Incoterms / Delivery Basis
                        </label>
                        <LiquidSelect
                          size="xs"
                          ariaLabel="Select Incoterms"
                          value={quotation.payload.incoterms || ''}
                          onChange={(val) => updatePayload({ incoterms: val })}
                          options={[
                            { value: '', label: 'None / Not Specified' },
                            { value: 'Ex-Works (EXW) Colombo', label: 'Ex-Works (EXW) Colombo' },
                            { value: 'FOB Colombo Port', label: 'FOB Colombo Port' },
                            { value: 'CIF Destination Port', label: 'CIF Destination Port' },
                            { value: 'DDP Client Warehouse', label: 'DDP Client Warehouse' },
                            { value: 'Island-wide Direct Delivery', label: 'Island-wide Direct Delivery' },
                          ]}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Packing Specification
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. 12 pairs/poly, 300/ctn"
                          value={quotation.payload.packingSpec || ''}
                          onChange={(e) => updatePayload({ packingSpec: e.target.value })}
                          className="liquid-input w-full px-2.5 py-1.5 rounded-full text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Prepared By (Sales Rep)
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Kasun Perera — Export Sales"
                          value={quotation.payload.preparedByName || ''}
                          onChange={(e) => updatePayload({ preparedByName: e.target.value })}
                          className="liquid-input w-full px-2.5 py-1.5 rounded-full text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Sales Rep Direct Phone
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. +94 77 248 9200"
                          value={quotation.payload.preparedByPhone || ''}
                          onChange={(e) => updatePayload({ preparedByPhone: e.target.value })}
                          className="liquid-input w-full px-2.5 py-1.5 rounded-full text-xs font-mono-num"
                        />
                      </div>
                    </div>

                    {/* Custom Commercial Spec Fields (HS Code, Origin, Sample Ref, etc.) */}
                    <div className="p-3 rounded-2xl bg-white/40 dark:bg-slate-900/35 border border-white/65 dark:border-sky-200/15 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                          Custom Commercial Fields (HS Code, Origin, Certs)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updatePayload({
                              customFields: [
                                ...(quotation.payload.customFields || []),
                                { label: '', value: '' },
                              ],
                            })
                          }
                          className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[11px] font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Add Field</span>
                        </button>
                      </div>
                      {(quotation.payload.customFields || []).length === 0 ? (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Add optional key-value specifications rendered neatly on the A4 quote &amp; QR portal.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {(quotation.payload.customFields || []).map((cf, idx) => (
                            <div key={`cf-${idx}`} className="flex items-center gap-1.5">
                              <input
                                type="text"
                                placeholder="Label (e.g. HS Code)"
                                value={cf.label}
                                onChange={(e) =>
                                  updatePayload({
                                    customFields: (quotation.payload.customFields || []).map((f, i) =>
                                      i === idx ? { ...f, label: e.target.value } : f
                                    ),
                                  })
                                }
                                className="liquid-input w-2/5 px-2.5 py-1.5 rounded-full text-xs"
                              />
                              <input
                                type="text"
                                placeholder="Value (e.g. 6116.92)"
                                value={cf.value}
                                onChange={(e) =>
                                  updatePayload({
                                    customFields: (quotation.payload.customFields || []).map((f, i) =>
                                      i === idx ? { ...f, value: e.target.value } : f
                                    ),
                                  })
                                }
                                className="liquid-input flex-1 px-2.5 py-1.5 rounded-full text-xs"
                              />
                              <button
                                type="button"
                                aria-label="Remove custom field"
                                onClick={() =>
                                  updatePayload({
                                    customFields: (quotation.payload.customFields || []).filter(
                                      (_, i) => i !== idx
                                    ),
                                  })
                                }
                                className="liquid-btn-ghost p-1.5 rounded-full text-rose-500 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* Editable Client Details */}
                <div className="pt-3 border-t border-slate-900/10 dark:border-sky-200/15 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Client Details (Inline Editable)
                    </p>
                    <button
                      type="button"
                      data-testid="details-customer-voice-memo-btn"
                      onClick={openCustomerVoiceMemo}
                      className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[11px] font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1 cursor-pointer"
                      title="Record a voice memo for this customer request and transcribe to audit log"
                    >
                      <Mic className="w-3 h-3" />
                      <span>Voice Memo</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      data-ai-target="field-customer-name"
                      placeholder="Client Business Name"
                      value={quotation.payload.customerName}
                      onChange={(e) => updatePayload({ customerName: e.target.value })}
                      className="liquid-input px-3 py-2 rounded-full text-xs col-span-2"
                    />
                    <input
                      type="text"
                      placeholder="Contact Person"
                      value={quotation.payload.customerContact}
                      onChange={(e) => updatePayload({ customerContact: e.target.value })}
                      className="liquid-input px-3 py-2 rounded-full text-xs"
                    />
                    <input
                      type="email"
                      placeholder="Client Email"
                      value={quotation.payload.customerEmail}
                      onChange={(e) => updatePayload({ customerEmail: e.target.value })}
                      className="liquid-input px-3 py-2 rounded-full text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Client Phone"
                      value={quotation.payload.customerPhone}
                      onChange={(e) => updatePayload({ customerPhone: e.target.value })}
                      className="liquid-input px-3 py-2 rounded-full text-xs"
                    />
                    {!isNoticeWorkspace && (
                      <input
                        type="text"
                        placeholder="Client VAT / Tax Number"
                        value={quotation.payload.customerTaxNumber}
                        onChange={(e) => updatePayload({ customerTaxNumber: e.target.value })}
                        className="liquid-input px-3 py-2 rounded-full text-xs"
                      />
                    )}
                    <input
                      type="text"
                      data-ai-target="field-customer-address"
                      placeholder="Client Address"
                      value={quotation.payload.customerAddress}
                      onChange={(e) => updatePayload({ customerAddress: e.target.value })}
                      className="liquid-input px-3 py-2 rounded-full text-xs col-span-2"
                    />
                  </div>
                </div>

                {/* Tax / VAT Toggle, Freight, Global Discount (Quotation & Invoice Modes) */}
                {!isNoticeWorkspace && (
                <div className="pt-3 border-t border-slate-900/10 dark:border-sky-200/15 space-y-3">
                  <div className="p-3 rounded-2xl bg-white/45 dark:bg-slate-900/40 border border-white/70 dark:border-sky-200/15 flex items-start gap-2">
                    <div className="flex-1 min-w-0">
                      <LiquidToggleSwitch
                        checked={quotation.payload.vatEnabled}
                        ariaLabel="Toggle VAT and Tax number"
                        label="Include VAT / Tax Number & Tax Calculation"
                        description={
                          isInvoiceWorkspace
                            ? 'Off by default for invoices — toggle on only when charging VAT/Tax'
                            : 'Toggle off to hide VAT registration numbers and compute tax-exempt totals'
                        }
                        onChange={(next) => {
                          updatePayload(
                            {
                              vatEnabled: next,
                              ...(isInvoiceWorkspace
                                ? { savedInvoiceVatEnabled: next }
                                : { savedQuotationVatEnabled: next }),
                              presetOverrides: {
                                ...(quotation.payload.presetOverrides || {}),
                                showVatNumber: next,
                              },
                            },
                            'VAT Toggled',
                            next ? 'Enabled VAT/Tax' : 'Removed VAT/Tax'
                          );
                        }}
                      />
                    </div>
                    <InfoTooltip
                      title="VAT & Tax Switch"
                      content="When enabled, displays VAT registration numbers and calculates VAT % on the subtotal. Invoices keep VAT off by default so tax is never added unless requested."
                      isDark={isDarkTheme}
                      testId="info-vat-toggle"
                    />
                  </div>

                  <div className={`grid ${isInvoiceWorkspace ? 'grid-cols-2' : 'grid-cols-3'} gap-2.5`}>
                    <div>
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        VAT / Tax (%)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={0.5}
                        disabled={!quotation.payload.vatEnabled}
                        value={quotation.payload.taxRatePercent}
                        onChange={(e) =>
                          updatePayload({ taxRatePercent: Number(e.target.value) || 0 })
                        }
                        className="liquid-input w-full px-3 py-2 rounded-full text-xs font-mono-num disabled:opacity-45"
                      />
                    </div>
                    {!isInvoiceWorkspace && (
                      <div>
                        <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                          Global Disc (%)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step={0.5}
                          value={quotation.payload.globalDiscountPercent}
                          onChange={(e) =>
                            updatePayload({ globalDiscountPercent: Number(e.target.value) || 0 })
                          }
                          className="liquid-input w-full px-3 py-2 rounded-full text-xs font-mono-num"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        Freight (LKR)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={100}
                        value={quotation.payload.freightChargeLkr}
                        onChange={(e) =>
                          updatePayload({ freightChargeLkr: Number(e.target.value) || 0 })
                        }
                        className="liquid-input w-full px-3 py-2 rounded-full text-xs font-mono-num"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Payment Terms
                    </label>
                    <textarea
                      rows={2}
                      data-ai-target="field-payment-terms"
                      value={quotation.payload.paymentTerms}
                      onChange={(e) => updatePayload({ paymentTerms: e.target.value })}
                      className="liquid-input w-full px-3 py-2 rounded-[24px] text-xs"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400">
                        {isInvoiceWorkspace
                          ? 'Invoice Notes & Remittance Instructions'
                          : 'Notes & Delivery Instructions'}
                      </label>
                      <button
                        type="button"
                        data-testid="notes-voice-memo-btn"
                        onClick={openCustomerVoiceMemo}
                        className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Mic className="w-3 h-3" />
                        <span>Dictate Request Memo</span>
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={quotation.payload.notes}
                      onChange={(e) => updatePayload({ notes: e.target.value })}
                      placeholder={
                        isInvoiceWorkspace
                          ? 'Bank reference instructions, dispatch note, or billing remarks…'
                          : 'Lead time, delivery destination, special packaging…'
                      }
                      className="liquid-input w-full px-3 py-2 rounded-full text-xs"
                    />
                  </div>
                </div>
                )}
              </div>
            )}

            {/* SUB-TAB 2: LINE ITEMS / NOTICE ITEMS */}
            {subTab === 'items' && (
              <div className="space-y-4">
                {/* Photorealistic Industrial Glove Quick-Add Gallery (Invoice & Notice Workspaces) */}
                {(isNoticeWorkspace || isInvoiceWorkspace) && (
                  <div className="p-3 rounded-2xl bg-sky-500/8 border border-sky-400/25 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-sky-900 dark:text-sky-200">
                          {isInvoiceWorkspace
                            ? 'Photorealistic Industrial Gloves (1-Click Add)'
                            : 'Photorealistic Note Product Cards'}
                        </span>
                        <InfoTooltip
                          title={isInvoiceWorkspace ? 'Invoice Product Gallery' : 'Note Featured Items'}
                          content="Add photorealistic industrial glove items with specifications, unit counts, and unit prices directly onto the A4 sheet."
                          isDark={isDarkTheme}
                          testId="info-notice-items"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {PHOTOREALISTIC_NOTICE_GLOVES.map((tpl) => (
                        <button
                          key={tpl.sku}
                          type="button"
                          data-testid={`${isInvoiceWorkspace ? 'invoice' : 'notice'}-quick-glove-${tpl.sku}`}
                          onClick={() => addPhotorealisticGloveItem(tpl)}
                          className="p-2 rounded-full liquid-btn-ghost flex items-center gap-2 text-left cursor-pointer"
                        >
                          <img
                            src={tpl.imageDataUrl}
                            alt={tpl.name}
                            className="w-9 h-9 rounded-[22px] object-cover border border-white/60 shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-semibold truncate">{tpl.name}</p>
                            <p className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400">
                              Rs. {tpl.unitPriceLkr} / {tpl.unit}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Catalog Quick Picker */}
                <div data-ai-target="field-line-items" data-cursor-target="builder-add-item" className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      {isNoticeWorkspace || isInvoiceWorkspace
                        ? 'Or Add from Item Catalog'
                        : 'Add from Item Catalog'}
                    </span>
                    <button
                      type="button"
                      onClick={addBlankLineItem}
                      className="text-xs font-medium text-sky-700 dark:text-sky-300 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>
                        {isInvoiceWorkspace
                          ? 'Custom Invoice Item'
                          : isNoticeWorkspace
                            ? 'Custom Note Item'
                            : 'Custom Row'}
                      </span>
                    </button>
                  </div>
                  <input
                    type="search"
                    value={itemSearch}
                    onChange={(e) => setItemSearch(e.target.value)}
                    placeholder="Search catalog by name, SKU, or category…"
                    className="liquid-input w-full px-3.5 py-2 rounded-full text-xs"
                  />
                  {activeCatalogItems.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                      No catalog items found. Add products in the Catalog tab or click “{isNoticeWorkspace ? 'Custom Note Item' : 'Custom Row'}”.
                    </p>
                  ) : (
                    <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                      {activeCatalogItems.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => addCatalogItemToQuote(item)}
                          className="w-full p-2.5 rounded-full liquid-btn-ghost flex items-center justify-between gap-2 text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {item.imageDataUrl && (
                              <img
                                src={item.imageDataUrl}
                                alt={item.name}
                                className="w-8 h-8 rounded-[22px] object-cover shrink-0"
                              />
                            )}
                            <div className="min-w-0">
                              <p className="text-xs font-semibold truncate">{item.name}</p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                                {item.sku} · {formatMoney(item.unitPrice, 'LKR')} / {item.unit}
                              </p>
                            </div>
                          </div>
                          <Plus className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Package Tier Active Switcher (when line items have package tiers assigned) */}
                {(() => {
                  const tiers = extractAvailablePackageTiers(quotation.payload.lineItems);
                  if (tiers.length === 0) return null;
                  const activeTier = resolveActivePackageTier(quotation.payload);
                  return (
                    <div
                      data-testid="builder-package-tier-bar"
                      className="p-3 rounded-2xl bg-sky-500/[0.07] dark:bg-sky-400/[0.08] border border-sky-500/20 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-800 dark:text-sky-200">
                        <Layers className="w-3.5 h-3.5" />
                        <span>Active Tier Preview</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {tiers.map((tier) => (
                          <button
                            key={tier}
                            type="button"
                            data-testid={`builder-active-tier-${tier}`}
                            onClick={() =>
                              updatePayload(
                                { selectedPackageTier: tier },
                                'Package Tier Switched',
                                `Active preview tier set to ${tier}`
                              )
                            }
                            className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold cursor-pointer transition-all ${
                              activeTier === tier
                                ? 'bg-sky-600 text-white shadow-sm'
                                : 'bg-white/75 dark:bg-slate-900/60 text-slate-700 dark:text-slate-200 border border-slate-900/10 dark:border-white/15 hover:bg-white'
                            }`}
                          >
                            {tier}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* Active Line Items */}
                <div className="space-y-3 pt-3 border-t border-slate-900/10 dark:border-sky-200/15 max-h-[420px] overflow-y-auto pr-1">
                  {quotation.payload.lineItems.length === 0 ? (
                    <p className="text-xs text-center text-slate-500 dark:text-slate-400 py-6">
                      {isNoticeWorkspace
                        ? 'No product items attached to this note yet.'
                        : 'Your quotation has no line items yet.'}
                    </p>
                  ) : (
                    quotation.payload.lineItems.map((li, idx) => {
                      const itemMemoCount = countVoiceMemosForLineItem(
                        quotation.payload.auditLog || [],
                        li.id
                      );
                      return (
                      <div
                        key={li.id}
                        className="p-3.5 rounded-2xl bg-white/55 dark:bg-slate-900/50 border border-slate-900/10 dark:border-sky-200/15 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {li.imageDataUrl && (
                              <img
                                src={li.imageDataUrl}
                                alt={li.name}
                                className="w-7 h-7 rounded-[22px] object-cover border border-slate-200/80 shrink-0"
                              />
                            )}
                            <span className="text-[11px] font-mono-num font-semibold text-sky-700 dark:text-sky-300 truncate">
                              {isNoticeWorkspace ? `Note Item #${idx + 1}` : `Item #${idx + 1}`}
                            </span>
                            {itemMemoCount > 0 && (
                              <button
                                type="button"
                                data-testid={`line-item-voice-count-${idx}`}
                                onClick={() => {
                                  setAuditLineItemFilter(li.id);
                                  setAuditFilter('line_item');
                                  setSubTab('audit');
                                }}
                                className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-500/15 text-sky-800 dark:text-sky-200 border border-sky-400/30 flex items-center gap-1 cursor-pointer shrink-0"
                                title="View voice memos attached to this line item in the Audit Log"
                              >
                                <Mic className="w-2.5 h-2.5" />
                                <span>
                                  {itemMemoCount} {itemMemoCount === 1 ? 'Memo' : 'Memos'}
                                </span>
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              data-testid={`line-item-voice-memo-btn-${idx}`}
                              onClick={() => openLineItemVoiceMemo(li)}
                              className="px-2 py-0.5 rounded-full bg-sky-500/10 hover:bg-sky-500/20 text-[10px] font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1 cursor-pointer transition-colors"
                              title={`Record a voice memo for ${li.name || 'this item'}`}
                            >
                              <Mic className="w-3 h-3" />
                              <span>Voice</span>
                            </button>
                            <label className="text-[10px] font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer">
                              Photo
                              <input
                                type="file"
                                accept="image/*"
                                onChange={(e) => handleUploadLineItemImage(li.id, e)}
                                className="hidden"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => removeLineItem(li.id)}
                              aria-label={`Remove ${li.name}`}
                              className="text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={li.name}
                            onChange={(e) => updateLineItem(li.id, { name: e.target.value })}
                            placeholder="Item Name"
                            className="liquid-input px-2.5 py-1.5 rounded-full text-xs col-span-2 font-medium"
                          />
                          <input
                            type="text"
                            value={li.description || ''}
                            onChange={(e) => updateLineItem(li.id, { description: e.target.value })}
                            placeholder="Item Description / Material Specs"
                            className="liquid-input px-2.5 py-1.5 rounded-full text-xs col-span-2"
                          />
                          <input
                            type="text"
                            value={li.sku}
                            onChange={(e) => updateLineItem(li.id, { sku: e.target.value })}
                            placeholder="SKU"
                            className="liquid-input px-2.5 py-1.5 rounded-full text-xs font-mono-num"
                          />
                          <LiquidSelect
                            size="xs"
                            ariaLabel="Select unit conversion"
                            value={`${li.unit}|${li.unitMultiplier}`}
                            onChange={(val) => {
                              const [u, m] = val.split('|');
                              updateLineItem(li.id, { unit: u, unitMultiplier: Number(m) || 1 });
                            }}
                            options={UNIT_CONVERSIONS.map((uc) => ({
                              value: `${uc.unit}|${uc.multiplier}`,
                              label: uc.unit,
                              badge: uc.multiplier > 1 ? `×${uc.multiplier}` : undefined,
                            }))}
                          />
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">Qty</label>
                            <input
                              type="number"
                              min={1}
                              value={li.quantity}
                              onChange={(e) =>
                                updateLineItem(li.id, {
                                  quantity: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="liquid-input w-full px-2.5 py-1.5 rounded-full text-xs font-mono-num"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">
                              Unit Price (LKR)
                            </label>
                            <input
                              type="number"
                              min={0}
                              step={10}
                              value={li.unitPriceLkr}
                              onChange={(e) =>
                                updateLineItem(li.id, {
                                  unitPriceLkr: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="liquid-input w-full px-2.5 py-1.5 rounded-full text-xs font-mono-num"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">
                              Disc (%)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={li.discountPercent}
                              onChange={(e) =>
                                updateLineItem(li.id, {
                                  discountPercent: Math.min(
                                    100,
                                    Math.max(0, Number(e.target.value) || 0)
                                  ),
                                })
                              }
                              className="liquid-input w-full px-2.5 py-1.5 rounded-full text-xs font-mono-num"
                            />
                          </div>
                        </div>

                        {!isNoticeWorkspace && (
                          <div className="pt-2 border-t border-slate-900/8 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                data-testid={`line-item-optional-toggle-${idx}`}
                                onClick={() =>
                                  updateLineItem(li.id, {
                                    optional: !li.optional,
                                    selected: !li.optional ? true : undefined,
                                  })
                                }
                                className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer transition-colors border ${
                                  li.optional
                                    ? 'bg-sky-500/15 text-sky-800 dark:text-sky-200 border-sky-400/35'
                                    : 'bg-slate-900/5 dark:bg-white/5 text-slate-500 dark:text-slate-400 border-slate-900/10 dark:border-white/10 hover:text-slate-800 dark:hover:text-slate-200'
                                }`}
                              >
                                {li.optional ? 'Optional Add-On' : '+ Make Optional'}
                              </button>
                              {li.optional && (
                                <button
                                  type="button"
                                  data-testid={`line-item-optional-selected-${idx}`}
                                  onClick={() =>
                                    updateLineItem(li.id, {
                                      selected: li.selected === false,
                                    })
                                  }
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer border ${
                                    li.selected !== false
                                      ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border-emerald-500/30'
                                      : 'bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-300/60 dark:border-slate-700'
                                  }`}
                                >
                                  {li.selected !== false ? 'Selected' : 'Unselected'}
                                </button>
                              )}
                            </div>

                            <div className="flex items-center gap-1 flex-wrap">
                              <span className="text-[9.5px] uppercase tracking-wider font-semibold text-slate-400 mr-0.5">
                                Tier
                              </span>
                              {(['Base', ...PACKAGE_TIER_ORDER] as const).map((tierOpt) => {
                                const isActive =
                                  tierOpt === 'Base' ? !li.packageTier : li.packageTier === tierOpt;
                                return (
                                  <button
                                    key={tierOpt}
                                    type="button"
                                    data-testid={`line-item-tier-${idx}-${tierOpt}`}
                                    onClick={() => {
                                      const nextTier: PackageTierName | undefined =
                                        tierOpt === 'Base' ? undefined : tierOpt;
                                      updateLineItem(li.id, { packageTier: nextTier });
                                    }}
                                    className={`px-2 py-0.5 rounded-full text-[9.5px] font-semibold cursor-pointer transition-colors ${
                                      isActive
                                        ? 'bg-slate-800 dark:bg-sky-600 text-white'
                                        : 'bg-white/70 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 border border-slate-900/10 dark:border-white/10 hover:text-slate-800 dark:hover:text-slate-200'
                                    }`}
                                  >
                                    {tierOpt}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* SUB-TAB 3: DESIGN, TRANSFORMS, SIGNATURE & QR */}
            {subTab === 'design' && (
              <div className="space-y-4 max-h-[560px] overflow-y-auto pr-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                    Active A4 Preset Template
                  </label>
                  <LiquidSelect
                    ariaLabel="Active A4 Preset Template"
                    value={quotation.presetId}
                    onChange={(val) =>
                      onChangeQuotation(
                        {
                          ...quotation,
                          presetId: val,
                          payload: { ...quotation.payload, presetOverrides: {} },
                        },
                        'Preset Changed',
                        `Applied template preset ${presets.find((p) => p.id === val)?.name || val}`
                      )
                    }
                    options={presets.map((p) => ({
                      value: p.id,
                      label: p.name,
                      badge: p.isOfficial ? 'Official' : undefined,
                    }))}
                  />
                </div>

                {/* Workspace-Tailored Quick Layouts, Item Detail Toggles & Studio Customizations */}
                <WorkspaceCustomizationPanel
                  mode={activeDocumentMode}
                  mergedConfig={mergedConfig}
                  isDarkTheme={isDarkTheme}
                  onUpdateOverride={updateOverride}
                  defaultThumbnailSize={globalDefaults.layoutStyling.productThumbnailSize || 'md'}
                  onSetDefaultThumbnailSize={
                    onSaveDocumentDefaults
                      ? async (size) => {
                          await onSaveDocumentDefaults({
                            ...globalDefaults,
                            layoutStyling: {
                              ...globalDefaults.layoutStyling,
                              productThumbnailSize: size,
                            },
                          });
                        }
                      : undefined
                  }
                />

                {/* Visibility Toggles (Fluid Liquid Glass Toggle Switches with Contextual 'i' Info Icons) */}
                <div className="space-y-2 pt-2 border-t border-slate-900/10 dark:border-sky-200/15">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Document Sections &amp; Toggles
                    </p>
                    <InfoTooltip
                      title="Visibility Controls"
                      content="Toggle individual document blocks on or off in real time. Changes sync immediately to the live A4 preview, PDF export, and QR portal."
                      isDark={isDarkTheme}
                      testId="info-visibility-toggles"
                    />
                  </div>
                  <div className="space-y-1.5">
                    {(
                      [
                        ['showLogo', 'Header Logo', 'Displays your company logo at the top of the A4 letterhead.'],
                        ['showCompanyContactHeader', 'Company Address & Contact Info', 'Shows company address, phone, and email in the A4 header.'],
                        ['showClientAddressBlock', isInvoiceWorkspace ? 'Bill To / Client Card' : 'Prepared For / Client Card', 'Shows or hides the recipient business and contact block.'],
                        ['showNotesBlock', 'Notes & Special Instructions Box', 'Displays the notes and remarks section above the footer.'],
                        ['showVatNumber', 'Show VAT / Tax Number', 'Shows tax registration numbers in the header and client box.'],
                        ['showTotalInWords', 'Grand Total in Words Box', 'Prints the net amount spelled out in formal legal words.'],
                        ['showPreparedBy', 'Sales Representative Block', 'Includes the sales representative contact block in the footer.'],
                        ['showWatermark', 'Watermark Layer', 'Overlays a subtle brand watermark across the center of the sheet.'],
                        ['showBottomBorder', 'Wings Glove / Custom Bottom Border', 'Renders the edge-to-edge bottom border cleanly inside A4 limits.'],
                        ['showSignatureBlock', 'Signature Block', 'Adds drawn or uploaded authorized signatory block.'],
                        ['showOfficialSeal', 'Official Company Stamp / Seal', 'Overlays your company stamp near the signature area.'],
                        ['showBankDetails', 'Bank & Wire Transfer Details', 'Displays corporate wire transfer and SWIFT instructions.'],
                        ['showStatusRibbon', 'Top-Right Status Stamp Ribbon', 'Adds a formal status badge in the top-right corner of Page 1.'],
                        ['showQrCodeFooter', isInvoiceWorkspace ? 'Embed Live Invoice QR Code' : isNoticeWorkspace ? 'Embed Live Note QR Code' : 'Embed Live Verification QR Code', isInvoiceWorkspace ? 'Embeds a scannable QR code linking directly to this live ?invoice= verification page.' : isNoticeWorkspace ? 'Embeds a scannable QR code linking directly to this live ?notice= verification page.' : 'Embeds a scannable QR code linking directly to this live ?quote= verification page.'],
                        ['emptyLetterheadMode', 'Empty Letterhead Overlay Mode', 'Places content cleanly over a scanned blank company letterhead image.'],
                      ] as const
                    )
                      .filter(([field]) => {
                        // Dynamic UI hiding: strip invoice/quote-only blocks cleanly in Notice Workspace
                        if (isNoticeWorkspace) {
                          return ![
                            'showClientAddressBlock',
                            'showNotesBlock',
                            'showVatNumber',
                            'showTotalInWords',
                            'showBankDetails',
                            'showPreparedBy',
                          ].includes(field);
                        }
                        return true;
                      })
                      .map(([field, label, tip]) => (
                      <div
                        key={field}
                        data-testid={`design-toggle-row-${field}`}
                        className="px-3 py-2 rounded-2xl bg-white/40 dark:bg-slate-900/35 border border-white/65 dark:border-sky-200/10 flex items-center justify-between gap-2"
                      >
                        <div className="flex-1 min-w-0">
                          <LiquidToggleSwitch
                            checked={
                              field === 'showCompanyContactHeader' ||
                              field === 'showClientAddressBlock' ||
                              field === 'showNotesBlock'
                                ? mergedConfig[field] !== false
                                : Boolean(mergedConfig[field])
                            }
                            onChange={(next) => {
                              updateOverride({ [field]: next }, label);
                              if (field === 'showQrCodeFooter' && next && !quotation.publicShareId) {
                                void publishAndRenderQr();
                              }
                            }}
                            label={label}
                            size="sm"
                          />
                        </div>
                        <InfoTooltip
                          title={label}
                          content={tip}
                          isDark={isDarkTheme}
                          testId={`info-toggle-${field}`}
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Status Ribbon Label & Bank Details Quick Editor */}
                {mergedConfig.showStatusRibbon && (
                  <div className="p-3 rounded-2xl bg-sky-500/8 border border-sky-500/20 space-y-2">
                    <label className="block text-[11px] font-semibold text-sky-900 dark:text-sky-200">
                      Status Ribbon Badge Text
                    </label>
                    <input
                      type="text"
                      value={
                        mergedConfig.statusRibbonText !== undefined
                          ? mergedConfig.statusRibbonText
                          : resolveDefaultStatusRibbonText(activeDocumentMode)
                      }
                      onChange={(e) =>
                        updateOverride({ statusRibbonText: e.target.value }, 'Status ribbon text')
                      }
                      placeholder={
                        isNoticeWorkspace
                          ? 'e.g. OFFICIAL NOTE · URGENT · CIRCULAR'
                          : isInvoiceWorkspace
                            ? 'e.g. TAX INVOICE · ORIGINAL · COPY'
                            : 'e.g. OFFICIAL QUOTE · CONFIDENTIAL · REVISED'
                      }
                      className="liquid-input w-full px-3 py-1.5 rounded-full text-xs"
                    />
                  </div>
                )}

                {!isNoticeWorkspace && mergedConfig.showBankDetails && (
                  <div
                    data-testid="builder-override-bank-card"
                    className="p-3.5 rounded-2xl bg-white/45 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                            Bank &amp; Wire Transfer Details
                          </p>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[9.5px] font-semibold ${
                              overrideStatus.hasCustomBank
                                ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/25'
                                : 'bg-sky-500/12 text-sky-800 dark:text-sky-200 border border-sky-500/20'
                            }`}
                          >
                            {overrideStatus.hasCustomBank ? 'Doc Override' : 'Global Settings'}
                          </span>
                        </div>
                        <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {effectiveBankDetails.bankName || 'Managed globally in Settings'}
                          {effectiveBankDetails.accountNumber
                            ? ` · ${effectiveBankDetails.accountNumber}`
                            : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {onOpenSettings && (
                          <button
                            type="button"
                            data-testid="builder-bank-open-settings-btn"
                            onClick={onOpenSettings}
                            className="text-[10.5px] font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer"
                          >
                            Edit Global
                          </button>
                        )}
                        {overrideStatus.hasCustomBank && (
                          <button
                            type="button"
                            onClick={() =>
                              updatePayload(
                                { bankDetails: { ...globalDefaults.bankDetails } },
                                'Reset Bank Details',
                                'Restored global bank details from Settings'
                              )
                            }
                            className="text-[10.5px] font-medium text-amber-700 dark:text-amber-300 hover:underline cursor-pointer"
                          >
                            Reset
                          </button>
                        )}
                        <button
                          type="button"
                          data-testid="builder-toggle-bank-override-btn"
                          onClick={() => setOverrideBankOpen((v) => !v)}
                          className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>{overrideBankOpen ? 'Hide' : 'Override'}</span>
                          {overrideBankOpen ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </div>

                    {overrideBankOpen && (
                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-900/10 dark:border-sky-200/15">
                        <input
                          type="text"
                          placeholder="Bank Name"
                          value={effectiveBankDetails.bankName}
                          onChange={(e) =>
                            updatePayload({
                              bankDetails: {
                                ...effectiveBankDetails,
                                bankName: e.target.value,
                              },
                            })
                          }
                          className="liquid-input px-2.5 py-1.5 rounded-full text-xs"
                        />
                        <input
                          type="text"
                          placeholder="Branch Name"
                          value={effectiveBankDetails.branchName}
                          onChange={(e) =>
                            updatePayload({
                              bankDetails: {
                                ...effectiveBankDetails,
                                branchName: e.target.value,
                              },
                            })
                          }
                          className="liquid-input px-2.5 py-1.5 rounded-full text-xs"
                        />
                        <input
                          type="text"
                          placeholder="Account Holder Name"
                          value={effectiveBankDetails.accountName}
                          onChange={(e) =>
                            updatePayload({
                              bankDetails: {
                                ...effectiveBankDetails,
                                accountName: e.target.value,
                              },
                            })
                          }
                          className="liquid-input px-2.5 py-1.5 rounded-full text-xs"
                        />
                        <input
                          type="text"
                          placeholder="Account Number"
                          value={effectiveBankDetails.accountNumber}
                          onChange={(e) =>
                            updatePayload({
                              bankDetails: {
                                ...effectiveBankDetails,
                                accountNumber: e.target.value,
                              },
                            })
                          }
                          className="liquid-input px-2.5 py-1.5 rounded-full text-xs font-mono-num"
                        />
                        <input
                          type="text"
                          placeholder="SWIFT / BIC Code (Optional)"
                          value={effectiveBankDetails.swiftCode || ''}
                          onChange={(e) =>
                            updatePayload({
                              bankDetails: {
                                ...effectiveBankDetails,
                                swiftCode: e.target.value,
                              },
                            })
                          }
                          className="liquid-input px-2.5 py-1.5 rounded-full text-xs font-mono-num col-span-2"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Centralized Layout, Frame, Typography & Colors (Collapsible Per-Document Override) */}
                <div
                  data-testid="builder-override-layout-card"
                  className="p-3.5 rounded-2xl bg-white/45 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-900 dark:text-white">
                          Layout, Frame, Typography &amp; Colors
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9.5px] font-semibold ${
                            overrideStatus.hasCustomStyling
                              ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/25'
                              : 'bg-sky-500/12 text-sky-800 dark:text-sky-200 border border-sky-500/20'
                          }`}
                        >
                          {overrideStatus.hasCustomStyling ? 'Doc Override' : 'Global Settings'}
                        </span>
                      </div>
                      <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Centralized in Settings · Optional per-document override below
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {onOpenSettings && (
                        <button
                          type="button"
                          data-testid="builder-layout-open-settings-btn"
                          onClick={onOpenSettings}
                          className="text-[10.5px] font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer"
                        >
                          Edit Global
                        </button>
                      )}
                      {overrideStatus.hasCustomStyling && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextOverrides = { ...(quotation.payload.presetOverrides || {}) };
                            delete nextOverrides.headerBannerStyle;
                            delete nextOverrides.paperFrameStyle;
                            delete nextOverrides.fontFamily;
                            delete nextOverrides.tableStyle;
                            delete nextOverrides.layoutDensity;
                            delete nextOverrides.cornerStyle;
                            delete nextOverrides.accentColorOverride;
                            delete nextOverrides.secondaryColorOverride;
                            delete nextOverrides.paperBgColor;
                            delete nextOverrides.tableHeaderBgOverride;
                            delete nextOverrides.textColorOverride;
                            delete nextOverrides.textAlignment;
                            delete nextOverrides.typographyScale;
                            delete nextOverrides.paperPaddingPx;
                            updatePayload(
                              {
                                presetOverrides: nextOverrides,
                                footerDisclaimer: isNoticeWorkspace
                                  ? ''
                                  : globalDefaults.layoutStyling.footerDisclaimer,
                              },
                              'Reset Layout Override',
                              'Restored global layout, typography & colors from Settings'
                            );
                          }}
                          className="text-[10.5px] font-medium text-amber-700 dark:text-amber-300 hover:underline cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="builder-toggle-layout-override-btn"
                        onClick={() => setOverrideLayoutOpen((v) => !v)}
                        className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>{overrideLayoutOpen ? 'Hide' : 'Override'}</span>
                        {overrideLayoutOpen ? (
                          <ChevronUp className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  </div>
                  {overrideLayoutOpen && (
                  <>
                  <div className="grid grid-cols-2 gap-2.5 text-[11px] pt-2 border-t border-slate-900/10 dark:border-sky-200/15">
                    <div className="space-y-1">
                      <span className="block text-slate-600 dark:text-slate-300 font-medium">
                        Header Banner Style
                      </span>
                      <LiquidSelect
                        size="xs"
                        ariaLabel="Header Banner Style"
                        value={mergedConfig.headerBannerStyle || 'split'}
                        onChange={(val) =>
                          updateOverride(
                            {
                              headerBannerStyle: val as PresetLayoutConfig['headerBannerStyle'],
                            },
                            'Changed header banner style'
                          )
                        }
                        options={[
                          { value: 'split', label: 'Split Classic' },
                          { value: 'top-band', label: 'Executive Top Band' },
                          { value: 'frosted-card', label: 'Frosted Header Card' },
                          { value: 'minimal-line', label: 'Minimal Hairline' },
                        ]}
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="block text-slate-600 dark:text-slate-300 font-medium">
                        Paper Border Frame
                      </span>
                      <LiquidSelect
                        size="xs"
                        ariaLabel="Paper Border Frame"
                        value={mergedConfig.paperFrameStyle || 'none'}
                        onChange={(val) =>
                          updateOverride(
                            {
                              paperFrameStyle: val as PresetLayoutConfig['paperFrameStyle'],
                            },
                            'Changed paper frame'
                          )
                        }
                        options={[
                          { value: 'none', label: 'None (Clean Bleed)' },
                          { value: 'clean-line', label: 'Clean Inset Line' },
                          { value: 'double-formal', label: 'Double Formal Border' },
                          { value: 'accent-bar', label: 'Top Accent Band' },
                          { value: 'corner-brackets', label: 'Precision Corner Brackets' },
                        ]}
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="block text-slate-600 dark:text-slate-300 font-medium">
                        Font Family
                      </span>
                      <LiquidSelect
                        size="xs"
                        ariaLabel="Font Family"
                        value={mergedConfig.fontFamily || 'sans'}
                        onChange={(val) =>
                          updateOverride(
                            { fontFamily: val as 'sans' | 'serif' | 'mono' },
                            'Changed document font'
                          )
                        }
                        options={[
                          { value: 'sans', label: 'Modern Sans' },
                          { value: 'serif', label: 'Executive Serif' },
                          { value: 'mono', label: 'Technical Mono' },
                        ]}
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="block text-slate-600 dark:text-slate-300 font-medium">
                        Table Style
                      </span>
                      <LiquidSelect
                        size="xs"
                        ariaLabel="Table Style"
                        value={mergedConfig.tableStyle || 'modern'}
                        onChange={(val) =>
                          updateOverride(
                            { tableStyle: val as 'modern' | 'striped' | 'bordered' },
                            'Changed table style'
                          )
                        }
                        options={[
                          { value: 'modern', label: 'Modern Clean' },
                          { value: 'striped', label: 'Zebra Striped' },
                          { value: 'bordered', label: 'Formal Bordered' },
                        ]}
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="block text-slate-600 dark:text-slate-300 font-medium">
                        Layout Density
                      </span>
                      <LiquidSelect
                        size="xs"
                        ariaLabel="Layout Density"
                        value={mergedConfig.layoutDensity || 'balanced'}
                        onChange={(val) =>
                          updateOverride(
                            { layoutDensity: val as PresetLayoutConfig['layoutDensity'] },
                            'Changed layout density'
                          )
                        }
                        options={[
                          { value: 'compact', label: 'Compact (More Rows)' },
                          { value: 'balanced', label: 'Balanced Standard' },
                          { value: 'executive', label: 'Executive Spacious' },
                        ]}
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="block text-slate-600 dark:text-slate-300 font-medium">
                        Corner &amp; Shape Style
                      </span>
                      <LiquidSelect
                        size="xs"
                        ariaLabel="Corner and Shape Style"
                        value={mergedConfig.cornerStyle || 'rounded'}
                        onChange={(val) =>
                          updateOverride(
                            { cornerStyle: val as PresetLayoutConfig['cornerStyle'] },
                            'Changed corner style'
                          )
                        }
                        options={[
                          { value: 'rounded', label: 'Curved Rounded' },
                          { value: 'pill-headers', label: 'Curved Pill Headers' },
                          { value: 'sharp', label: 'Crisp Architectural' },
                        ]}
                      />
                    </div>
                    <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[22px] bg-white/50 dark:bg-slate-900/50 border border-slate-900/10 dark:border-sky-200/15">
                      <span>Accent</span>
                      <input
                        type="color"
                        value={mergedConfig.accentColorOverride || activePreset.accentColor}
                        onChange={(e) =>
                          updateOverride({ accentColorOverride: e.target.value }, 'Accent color')
                        }
                        className="w-7 h-6 rounded cursor-pointer border-0 bg-transparent"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[22px] bg-white/50 dark:bg-slate-900/50 border border-slate-900/10 dark:border-sky-200/15">
                      <span>Secondary</span>
                      <input
                        type="color"
                        value={mergedConfig.secondaryColorOverride || activePreset.secondaryColor}
                        onChange={(e) =>
                          updateOverride(
                            { secondaryColorOverride: e.target.value },
                            'Secondary color'
                          )
                        }
                        className="w-7 h-6 rounded cursor-pointer border-0 bg-transparent"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[22px] bg-white/50 dark:bg-slate-900/50 border border-slate-900/10 dark:border-sky-200/15">
                      <span>Paper Bg</span>
                      <input
                        type="color"
                        value={mergedConfig.paperBgColor || '#ffffff'}
                        onChange={(e) =>
                          updateOverride({ paperBgColor: e.target.value }, 'Paper surface color')
                        }
                        className="w-7 h-6 rounded cursor-pointer border-0 bg-transparent"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[22px] bg-white/50 dark:bg-slate-900/50 border border-slate-900/10 dark:border-sky-200/15">
                      <span>Table Head</span>
                      <input
                        type="color"
                        value={
                          mergedConfig.tableHeaderBgOverride ||
                          mergedConfig.secondaryColorOverride ||
                          activePreset.secondaryColor
                        }
                        onChange={(e) =>
                          updateOverride(
                            { tableHeaderBgOverride: e.target.value },
                            'Table header color'
                          )
                        }
                        className="w-7 h-6 rounded cursor-pointer border-0 bg-transparent"
                      />
                    </label>
                    <label className="col-span-2 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[22px] bg-white/50 dark:bg-slate-900/50 border border-slate-900/10 dark:border-sky-200/15">
                      <span>Body Text Ink Color</span>
                      <input
                        type="color"
                        value={mergedConfig.textColorOverride || '#0f172a'}
                        onChange={(e) =>
                          updateOverride({ textColorOverride: e.target.value }, 'Body ink color')
                        }
                        className="w-7 h-6 rounded cursor-pointer border-0 bg-transparent"
                      />
                    </label>
                    <div className="col-span-2 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[22px] bg-white/50 dark:bg-slate-900/50 border border-slate-900/10 dark:border-sky-200/15">
                      <span className="text-slate-600 dark:text-slate-300 font-medium">
                        Text Alignment
                      </span>
                      <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-white/60 dark:bg-slate-800/70">
                        {(
                          [
                            ['left', AlignLeft, 'Left'],
                            ['center', AlignCenter, 'Center'],
                            ['right', AlignRight, 'Right'],
                          ] as const
                        ).map(([align, Icon, title]) => {
                          const active = (mergedConfig.textAlignment || 'left') === align;
                          return (
                            <button
                              key={align}
                              type="button"
                              aria-label={`Align text ${title}`}
                              title={`Align ${title}`}
                              onClick={() =>
                                updateOverride({ textAlignment: align }, `Text alignment: ${title}`)
                              }
                              className={`p-1.5 rounded-full cursor-pointer transition-all ${
                                active
                                  ? 'liquid-seg-active text-sky-700 dark:text-white'
                                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Blending Liquid Glass Sliders for Typography Scale & Page Margin */}
                  <div className="space-y-2.5 pt-2 border-t border-slate-900/10 dark:border-sky-200/15">
                    <LiquidSlider
                      label="Typography Scale"
                      ariaLabel="Document Typography Scale"
                      value={mergedConfig.typographyScale ?? 1}
                      min={0.85}
                      max={1.2}
                      step={0.01}
                      valueLabel={`${Math.round((mergedConfig.typographyScale ?? 1) * 100)}%`}
                      onChange={(val) => updateOverride({ typographyScale: val }, 'Typography scale')}
                    />
                    <LiquidSlider
                      label="Page Horizontal Padding"
                      ariaLabel="Page Horizontal Margin Padding"
                      value={mergedConfig.paperPaddingPx ?? 40}
                      min={16}
                      max={56}
                      step={2}
                      valueLabel={`${mergedConfig.paperPaddingPx ?? 40}px`}
                      onChange={(val) => updateOverride({ paperPaddingPx: val }, 'Page margin padding')}
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">
                      Footer Legal Disclaimer
                    </label>
                    <textarea
                      rows={2}
                      value={
                        isNoticeWorkspace
                          ? isDefaultQuotationFooterDisclaimer(quotation.payload.footerDisclaimer)
                            ? ''
                            : quotation.payload.footerDisclaimer || ''
                          : quotation.payload.footerDisclaimer || mergedConfig.footerDisclaimer || ''
                      }
                      onChange={(e) => updatePayload({ footerDisclaimer: e.target.value })}
                      placeholder={
                        isNoticeWorkspace
                          ? 'Optional custom footer note for this Note only (leave blank for a clean footer)…'
                          : 'Custom footer disclaimer or legal validity clause…'
                      }
                      className="liquid-input w-full px-2.5 py-1.5 rounded-[24px] text-xs"
                    />
                  </div>
                  </>
                  )}

                  {mergedConfig.showOfficialSeal && (
                    <div className="flex items-center justify-between pt-2 border-t border-slate-900/10 dark:border-sky-200/15">
                      <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Official Company Seal PNG
                      </span>
                      <label className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer">
                        {mergedConfig.sealImageUrl ? 'Replace Seal PNG' : 'Upload Seal PNG'}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleUploadInlineAsset(e, 'sealImageUrl')}
                          className="hidden"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {/* Drag-and-Drop A4 Section Position Organizer (@dnd-kit — Quotation & Invoice only) */}
                {!isNoticeWorkspace && (
                  <div
                    data-testid="a4-section-organizer"
                    className="p-3.5 rounded-2xl bg-white/45 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="block text-xs font-semibold text-slate-900 dark:text-white">
                          A4 Section Order (Drag &amp; Drop)
                        </span>
                        <span className="block text-[10.5px] text-slate-500 dark:text-slate-400">
                          Drag handles to reposition any block on the A4{' '}
                          {isInvoiceWorkspace ? 'invoice' : 'quotation'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          updateOverride(
                            { sectionOrder: [...DEFAULT_A4_SECTION_ORDER] },
                            'Reset A4 section order'
                          )
                        }
                        className="liquid-btn-ghost px-2 py-1 rounded-full text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset</span>
                      </button>
                    </div>
                    <SortableSectionList<A4SectionId>
                      compact
                      items={activeSectionOrder.map((id) => ({
                        id,
                        label: A4_SECTION_META[id].label,
                        description: A4_SECTION_META[id].description,
                      }))}
                      onReorder={(nextOrder) =>
                        updateOverride({ sectionOrder: nextOrder }, 'Reordered A4 document sections')
                      }
                    />
                  </div>
                )}

                {/* Centralized Custom Section Headings & Labels (Collapsible Per-Document Override) */}
                <div
                  data-testid="builder-override-labels-card"
                  className="p-3.5 rounded-2xl bg-white/45 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-900 dark:text-white">
                          Custom Section Headings &amp; Labels
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9.5px] font-semibold ${
                            overrideStatus.hasCustomLabels
                              ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/25'
                              : 'bg-sky-500/12 text-sky-800 dark:text-sky-200 border border-sky-500/20'
                          }`}
                        >
                          {overrideStatus.hasCustomLabels ? 'Doc Override' : 'Global Settings'}
                        </span>
                      </div>
                      <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Centralized in Settings · Override headings for this document only if needed
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {onOpenSettings && (
                        <button
                          type="button"
                          data-testid="builder-labels-open-settings-btn"
                          onClick={onOpenSettings}
                          className="text-[10.5px] font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer"
                        >
                          Edit Global
                        </button>
                      )}
                      {overrideStatus.hasCustomLabels && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextOverrides = { ...(quotation.payload.presetOverrides || {}) };
                            delete nextOverrides.sectionLabels;
                            updatePayload(
                              { presetOverrides: nextOverrides },
                              'Reset Section Labels',
                              'Restored global section headings from Settings'
                            );
                          }}
                          className="text-[10.5px] font-medium text-amber-700 dark:text-amber-300 hover:underline cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="builder-toggle-labels-override-btn"
                        onClick={() => setOverrideLabelsOpen((v) => !v)}
                        className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>{overrideLabelsOpen ? 'Hide' : 'Override'}</span>
                        {overrideLabelsOpen ? (
                          <ChevronUp className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  </div>
                  {overrideLabelsOpen && (
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-900/10 dark:border-sky-200/15">
                      {(
                        [
                          ['preparedFor', isNoticeWorkspace ? 'Recipient Heading' : 'Client Block Title'],
                          ['clientContact', isNoticeWorkspace ? 'Correspondence Title' : 'Client Contact Title'],
                          ['notes', 'Notes Heading'],
                          ['paymentTerms', 'Payment Terms Heading'],
                          ['bankDetails', 'Bank Wire Heading'],
                          ['subtotal', 'Subtotal Label'],
                          ['netTotal', 'Net Total Label'],
                          ['amountInWords', 'Amount in Words Title'],
                          ['salesRep', 'Sales Rep Title'],
                          ['authorizedSignature', 'Signature Heading'],
                        ] as const
                      )
                        .filter(([field]) =>
                          isNoticeWorkspace
                            ? ['preparedFor', 'clientContact', 'authorizedSignature'].includes(field)
                            : true
                        )
                        .map(([field, placeholder]) => (
                        <div key={field}>
                          <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-0.5">
                            {placeholder}
                          </label>
                          <input
                            type="text"
                            value={activeSectionLabels[field] || ''}
                            onChange={(e) =>
                              updateOverride(
                                {
                                  sectionLabels: {
                                    ...activeSectionLabels,
                                    [field]: e.target.value,
                                  },
                                },
                                `Renamed ${placeholder}`
                              )
                            }
                            className="liquid-input w-full px-2.5 py-1.5 rounded-full text-xs"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Custom QR URL Override */}
                {mergedConfig.showQrCodeFooter && (
                  <div className="p-3.5 rounded-2xl bg-sky-500/8 border border-sky-500/20 space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-sky-800 dark:text-sky-200">
                        {isInvoiceWorkspace
                          ? 'Live Invoice QR Settings'
                          : isNoticeWorkspace
                            ? 'Live Note QR Settings'
                            : 'QR Code Settings'}
                      </p>
                      <InfoTooltip
                        title="Dynamic QR Routing"
                        content={
                          isInvoiceWorkspace
                            ? 'Automatically labels the QR footer "Scan for Live Invoice" and routes clients to an isolated ?invoice= verification link.'
                            : isNoticeWorkspace
                              ? 'Automatically labels the QR footer "Scan for Live Note" and routes clients to an isolated ?notice= verification link.'
                              : 'Automatically labels the QR footer "Scan for Live Quote" and routes clients to an isolated ?quote= verification link.'
                        }
                        isDark={isDarkTheme}
                        testId="info-qr-settings"
                      />
                    </div>
                    <input
                      type="text"
                      value={resolveDynamicQrLabel(mergedConfig.qrLabel, activeDocumentMode)}
                      onChange={(e) => updateOverride({ qrLabel: e.target.value })}
                      placeholder={
                        isInvoiceWorkspace
                          ? 'QR Caption (e.g. Scan for Live Invoice)'
                          : isNoticeWorkspace
                            ? 'QR Caption (e.g. Scan for Live Note)'
                            : 'QR Caption (e.g. Scan for Live Quote)'
                      }
                      className="liquid-input w-full px-3 py-1.5 rounded-full text-xs"
                    />
                    <input
                      type="url"
                      value={mergedConfig.customQrUrl}
                      onChange={(e) => updateOverride({ customQrUrl: e.target.value })}
                      placeholder={
                        isInvoiceWorkspace
                          ? 'Leave blank to link automatically to this Live Invoice (?invoice=)'
                          : isNoticeWorkspace
                            ? 'Leave blank to link automatically to this Live Note (?notice=)'
                            : 'Leave blank to link automatically to this Live Quote (?quote=)'
                      }
                      className="liquid-input w-full px-3 py-1.5 rounded-full text-xs"
                    />
                  </div>
                )}

                {/* Signature Button */}
                <div className="pt-2 border-t border-slate-900/10 dark:border-sky-200/15">
                  <button
                    type="button"
                    onClick={() => setSigModalOpen(true)}
                    className="liquid-btn-ghost w-full py-2.5 px-4 rounded-full text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <PenTool className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    <span>Configure Drawn / PNG Signature ({quotation.payload.signature.mode})</span>
                  </button>
                </div>

                {/* Logo Transform & Upload */}
                <div className="p-3.5 rounded-2xl bg-white/45 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">Logo Transform</span>
                    <label className="text-[11px] font-medium text-sky-700 dark:text-sky-300 hover:underline cursor-pointer">
                      Upload Logo
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleUploadInlineAsset(e, 'logoUrl')}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <label>
                      Scale ({mergedConfig.logoTransform.scale.toFixed(2)}x)
                      <input
                        type="range"
                        min={0.4}
                        max={2}
                        step={0.05}
                        value={mergedConfig.logoTransform.scale}
                        onChange={(e) =>
                          updateTransform('logoTransform', { scale: Number(e.target.value) })
                        }
                        className="w-full accent-sky-600"
                      />
                    </label>
                    <label>
                      Offset X ({mergedConfig.logoTransform.x}px)
                      <input
                        type="range"
                        min={-60}
                        max={120}
                        value={mergedConfig.logoTransform.x}
                        onChange={(e) =>
                          updateTransform('logoTransform', { x: Number(e.target.value) })
                        }
                        className="w-full accent-sky-600"
                      />
                    </label>
                    <label>
                      Offset Y ({mergedConfig.logoTransform.y}px)
                      <input
                        type="range"
                        min={-40}
                        max={60}
                        value={mergedConfig.logoTransform.y}
                        onChange={(e) =>
                          updateTransform('logoTransform', { y: Number(e.target.value) })
                        }
                        className="w-full accent-sky-600"
                      />
                    </label>
                    <label>
                      Rotation ({mergedConfig.logoTransform.rotation}°)
                      <input
                        type="range"
                        min={-30}
                        max={30}
                        value={mergedConfig.logoTransform.rotation}
                        onChange={(e) =>
                          updateTransform('logoTransform', { rotation: Number(e.target.value) })
                        }
                        className="w-full accent-sky-600"
                      />
                    </label>
                  </div>
                </div>

                {/* Watermark Transform & Opacity */}
                <div className="p-3.5 rounded-2xl bg-white/45 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">Watermark &amp; Opacity</span>
                    <label className="text-[11px] font-medium text-sky-700 dark:text-sky-300 hover:underline cursor-pointer">
                      Upload Image
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleUploadInlineAsset(e, 'watermarkImageUrl')}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <input
                    type="text"
                    value={mergedConfig.watermarkText}
                    onChange={(e) => updateOverride({ watermarkText: e.target.value })}
                    placeholder="Watermark text (used if no image)"
                    className="liquid-input w-full px-3 py-1.5 rounded-full text-xs"
                  />
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <label>
                      Opacity ({Math.round(mergedConfig.watermarkTransform.opacity * 100)}%)
                      <input
                        type="range"
                        min={0.02}
                        max={0.45}
                        step={0.01}
                        value={mergedConfig.watermarkTransform.opacity}
                        onChange={(e) =>
                          updateTransform('watermarkTransform', { opacity: Number(e.target.value) })
                        }
                        className="w-full accent-sky-600"
                      />
                    </label>
                    <label>
                      Scale ({mergedConfig.watermarkTransform.scale.toFixed(2)}x)
                      <input
                        type="range"
                        min={0.5}
                        max={2.2}
                        step={0.05}
                        value={mergedConfig.watermarkTransform.scale}
                        onChange={(e) =>
                          updateTransform('watermarkTransform', { scale: Number(e.target.value) })
                        }
                        className="w-full accent-sky-600"
                      />
                    </label>
                    <label>
                      Rotation ({mergedConfig.watermarkTransform.rotation}°)
                      <input
                        type="range"
                        min={-60}
                        max={60}
                        value={mergedConfig.watermarkTransform.rotation}
                        onChange={(e) =>
                          updateTransform('watermarkTransform', {
                            rotation: Number(e.target.value),
                          })
                        }
                        className="w-full accent-sky-600"
                      />
                    </label>
                    <label>
                      Offset Y ({mergedConfig.watermarkTransform.y}px)
                      <input
                        type="range"
                        min={-150}
                        max={150}
                        value={mergedConfig.watermarkTransform.y}
                        onChange={(e) =>
                          updateTransform('watermarkTransform', { y: Number(e.target.value) })
                        }
                        className="w-full accent-sky-600"
                      />
                    </label>
                  </div>
                </div>

                {/* Custom Bottom Border Transform & Height */}
                <div className="p-3.5 rounded-2xl bg-white/45 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold">Custom Bottom Border</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          updateOverride(
                            {
                              showBottomBorder: true,
                              bottomBorderImageUrl: OFFICIAL_WINGS_BOTTOM_BORDER_PATH,
                              bottomBorderHeightPx: 68,
                            },
                            'Restored Official Wings Glove Bottom Border'
                          )
                        }
                        className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Wings Glove Border</span>
                      </button>
                      <label className="text-[11px] font-medium text-sky-700 dark:text-sky-300 hover:underline cursor-pointer">
                        Upload Image
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleUploadInlineAsset(e, 'bottomBorderImageUrl')}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <label>
                      Height ({mergedConfig.bottomBorderHeightPx}px)
                      <input
                        type="range"
                        min={24}
                        max={120}
                        value={mergedConfig.bottomBorderHeightPx}
                        onChange={(e) =>
                          updateOverride({ bottomBorderHeightPx: Number(e.target.value) })
                        }
                        className="w-full accent-sky-600"
                      />
                    </label>
                    <label>
                      Opacity ({Math.round(mergedConfig.bottomBorderTransform.opacity * 100)}%)
                      <input
                        type="range"
                        min={0.2}
                        max={1}
                        step={0.05}
                        value={mergedConfig.bottomBorderTransform.opacity}
                        onChange={(e) =>
                          updateTransform('bottomBorderTransform', {
                            opacity: Number(e.target.value),
                          })
                        }
                        className="w-full accent-sky-600"
                      />
                    </label>
                  </div>
                </div>

                {/* Empty Letterhead Upload */}
                {mergedConfig.emptyLetterheadMode && (
                  <div className="p-3.5 rounded-2xl bg-sky-500/8 border border-sky-500/25 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-sky-800 dark:text-sky-200">
                        Empty Letterhead Background
                      </span>
                      <label className="text-[11px] font-medium text-sky-700 dark:text-sky-300 hover:underline cursor-pointer">
                        Upload Scan
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleUploadInlineAsset(e, 'letterheadImageUrl')}
                          className="hidden"
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <label>
                        Top Safe Zone ({mergedConfig.letterheadTopPaddingMm}mm)
                        <input
                          type="range"
                          min={20}
                          max={90}
                          value={mergedConfig.letterheadTopPaddingMm}
                          onChange={(e) =>
                            updateOverride({ letterheadTopPaddingMm: Number(e.target.value) })
                          }
                          className="w-full accent-sky-600"
                        />
                      </label>
                      <label>
                        Bottom Safe Zone ({mergedConfig.letterheadBottomPaddingMm}mm)
                        <input
                          type="range"
                          min={15}
                          max={70}
                          value={mergedConfig.letterheadBottomPaddingMm}
                          onChange={(e) =>
                            updateOverride({ letterheadBottomPaddingMm: Number(e.target.value) })
                          }
                          className="w-full accent-sky-600"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* SUB-TAB 4: AUDIT LOG & VOICE MEMO ANNOTATIONS */}
            {subTab === 'audit' && (
              <div className="space-y-3 max-h-[560px] overflow-y-auto pr-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Quotation Audit Trail ({quotation.payload.auditLog.length} events)
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      {totalVoiceMemos === 0
                        ? 'Attach AI-transcribed voice memos to line items or customer requests'
                        : `${totalVoiceMemos} AI-transcribed voice ${totalVoiceMemos === 1 ? 'memo' : 'memos'} attached`}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="audit-record-voice-memo-btn"
                    onClick={openCustomerVoiceMemo}
                    className="liquid-btn-primary px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>Record Voice Memo</span>
                  </button>
                </div>

                {/* Filter Pills */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['all', `All (${quotation.payload.auditLog.length})`],
                      ['voice_memo', `Voice Memos (${totalVoiceMemos})`],
                      ['line_item', 'Line Items'],
                      ['customer_request', 'Customer Requests'],
                      ['system', 'System'],
                    ] as const
                  ).map(([filterKey, filterLabel]) => {
                    const active = auditFilter === filterKey && !auditLineItemFilter;
                    return (
                      <button
                        key={filterKey}
                        type="button"
                        data-testid={`audit-filter-${filterKey}`}
                        onClick={() => {
                          setAuditLineItemFilter(null);
                          setAuditFilter(filterKey);
                        }}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-semibold cursor-pointer transition-colors ${
                          active
                            ? 'liquid-btn-primary'
                            : 'liquid-btn-ghost text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {filterLabel}
                      </button>
                    );
                  })}

                  {auditLineItemFilter && (
                    <button
                      type="button"
                      data-testid="audit-clear-item-filter"
                      onClick={() => {
                        setAuditLineItemFilter(null);
                        setAuditFilter('all');
                      }}
                      className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-400/30 flex items-center gap-1 cursor-pointer"
                    >
                      <span>Filtered to selected item</span>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {filteredAuditEntries.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                    {quotation.payload.auditLog.length === 0
                      ? 'Edits to items, pricing, clients, design, and AI voice memos will be logged here with timestamp and user attribution.'
                      : 'No audit events match the active filter.'}
                  </p>
                ) : (
                  <div className="space-y-2.5" data-testid="audit-entries-list">
                    {filteredAuditEntries.map((entry) => {
                      const isVoice = isVoiceMemoEntry(entry);
                      if (isVoice) {
                        return (
                          <div
                            key={entry.id}
                            data-testid="audit-voice-memo-card"
                            className="p-3.5 rounded-[22px] bg-gradient-to-br from-sky-500/10 via-white/65 to-cyan-500/8 dark:from-sky-500/15 dark:via-slate-900/60 dark:to-cyan-500/10 border border-sky-400/35 space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-600 text-white">
                                  <Mic className="w-2.5 h-2.5" />
                                  <span>
                                    {entry.voiceTargetType === 'line_item'
                                      ? 'Line Item Memo'
                                      : 'Customer Request'}
                                  </span>
                                </span>
                                {entry.voiceTargetLabel && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/75 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border border-slate-900/10 dark:border-sky-200/15 truncate max-w-[200px]">
                                    {entry.voiceTargetType === 'line_item' ? (
                                      <Package className="w-2.5 h-2.5 text-sky-600 shrink-0" />
                                    ) : (
                                      <UserCheck className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
                                    )}
                                    <span className="truncate">
                                      {entry.voiceTargetLabel}
                                      {entry.voiceTargetSku ? ` (${entry.voiceTargetSku})` : ''}
                                    </span>
                                  </span>
                                )}
                                {typeof entry.voiceDurationSec === 'number' &&
                                  entry.voiceDurationSec > 0 && (
                                    <span className="font-mono-num text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                                      {formatRecordingDuration(entry.voiceDurationSec)}
                                    </span>
                                  )}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => void handleCopyAuditTranscript(entry)}
                                  title="Copy transcript"
                                  className="text-slate-500 hover:text-sky-600 dark:text-slate-400 dark:hover:text-sky-300 cursor-pointer"
                                >
                                  {copiedAuditId === entry.id ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteVoiceAuditEntry(entry.id)}
                                  title="Remove voice memo from audit log"
                                  className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {entry.voiceSummary && (
                              <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                                {entry.voiceSummary}
                              </p>
                            )}

                            <blockquote
                              data-testid="audit-voice-transcript"
                              className="p-2.5 rounded-[16px] bg-white/75 dark:bg-slate-950/50 border border-slate-900/8 dark:border-sky-200/12 text-xs text-slate-700 dark:text-slate-200 leading-relaxed italic"
                            >
                              “{entry.voiceTranscript || entry.detail}”
                            </blockquote>

                            {entry.voiceActionItems && entry.voiceActionItems.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {entry.voiceActionItems.map((tag, tagIdx) => (
                                  <span
                                    key={`${entry.id}-tag-${tagIdx}`}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-semibold bg-cyan-500/15 text-cyan-900 dark:text-cyan-200"
                                  >
                                    <Tag className="w-2.5 h-2.5" />
                                    <span>{tag}</span>
                                  </span>
                                ))}
                              </div>
                            )}

                            <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400 pt-0.5">
                              <span>Recorded by {entry.actor}</span>
                              <span className="font-mono-num">
                                {new Date(entry.timestamp).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={entry.id}
                          className="p-3 rounded-[22px] bg-white/55 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-sky-700 dark:text-sky-300">
                              {entry.action}
                            </span>
                            <span className="font-mono-num text-slate-500 dark:text-slate-400">
                              {new Date(entry.timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-700 dark:text-slate-200">
                            {entry.detail}
                          </p>
                          <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                            By {entry.actor}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
                </div>
              </SortableBuilderPanel>
            )}

        {/* Live A4 Preview Panel — Strictly Center-Aligned with Auto-Fit Anti-Cutoff Scaling */}
        {(() => {
          const desiredScale = isPrintPreview ? 0.95 : zoom;
          const fitScaleCap =
            previewHostWidth > 140
              ? Math.max(0.42, (previewHostWidth - 36) / 794)
              : desiredScale;
          const effectivePreviewScale = Math.min(desiredScale, fitScaleCap);
          const scaledWidthPx = Math.round(794 * effectivePreviewScale);
          const scaledMinHeightPx = Math.round(1123 * effectivePreviewScale);

          const previewCanvasCard = (
            <div
              ref={previewHostRef}
              data-testid="builder-preview-container"
              className="w-full liquid-glass lg-squircle-card rounded-[28px] ws-density-container overflow-x-auto flex flex-col items-center"
            >
              <div
                className="mx-auto shrink-0"
                style={{
                  width: `${scaledWidthPx}px`,
                  minHeight: `${scaledMinHeightPx}px`,
                }}
              >
                <div
                  style={{
                    width: '794px',
                    transform: `scale(${effectivePreviewScale})`,
                    transformOrigin: 'top left',
                  }}
                >
                  <QuotationPreviewA4
                    quotation={quotation}
                    preset={{ ...activePreset, config: mergedConfig }}
                    pdfBranding={profile.pdfBranding}
                    publicShareUrl={qrShareUrl || undefined}
                    qrDarkColor={activeQrPalette.dark}
                    qrErrorCorrectionLevel={qrEccLevel}
                    qrLogoStyle={activeQrLogoStyle}
                    forceShowThumbnails={
                      exportModalOpen ? exportOpts.includeProductThumbnails : undefined
                    }
                    interactiveDragMode={
                      canvasDragMode && !isPrintPreview && !exporting && !exportModalOpen
                    }
                    previewScale={effectivePreviewScale}
                    snapGridSize={snapToGrid ? snapGridSize : 0}
                    onUpdateElementTransform={handleCanvasElementTransform}
                    onReorderSections={(nextOrder) =>
                      updateOverride({ sectionOrder: nextOrder }, 'Reordered sections on A4 canvas')
                    }
                  />
                </div>
              </div>
            </div>
          );

          if (isPrintPreview) {
            return <div className="col-span-1 w-full flex flex-col items-center">{previewCanvasCard}</div>;
          }

          return (
            <SortableBuilderPanel
              id="preview"
              spanClass={`${BUILDER_GRID_RATIO_META[gridRatio].previewSpan} ${
                panelOrder[0] === 'preview' ? 'lg:order-1' : 'lg:order-2'
              }`}
              title="Live A4 Document Canvas"
              headerRight={
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Zoom out preview"
                    onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.08).toFixed(2))))}
                    className="liquid-btn-ghost w-7 h-7 rounded-full flex items-center justify-center cursor-pointer"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[11px] font-mono-num text-slate-600 dark:text-slate-300 w-9 text-center">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    aria-label="Zoom in preview"
                    onClick={() => setZoom((z) => Math.min(1.1, Number((z + 0.08).toFixed(2))))}
                    className="liquid-btn-ghost w-7 h-7 rounded-full flex items-center justify-center cursor-pointer"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>
              }
            >
              <div data-ai-target="a4-live-preview" className="space-y-3">
                <div className="print-hide flex flex-wrap items-center justify-between gap-2 px-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="swap-builder-panels-btn"
                      onClick={() => setPanelOrder((prev) => [prev[1], prev[0]])}
                      title="Swap Editor & Preview Panel Positions"
                      className="liquid-btn-ghost px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                      <span>Swap Panels</span>
                    </button>

                    <button
                      type="button"
                      data-testid="toggle-canvas-drag-mode"
                      data-ai-target="btn-drag-position"
                      onClick={() => setCanvasDragMode((v) => !v)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer ${
                        canvasDragMode ? 'liquid-btn-primary' : 'liquid-btn-ghost'
                      }`}
                    >
                      <Move className="w-3.5 h-3.5" />
                      <span>
                        {canvasDragMode ? 'Drag & Position: ON' : 'Drag & Position Mode'}
                      </span>
                    </button>

                    {canvasDragMode && (
                      <button
                        type="button"
                        onClick={() =>
                          updateOverride(
                            {
                              logoTransform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
                              watermarkTransform: {
                                x: 0,
                                y: 0,
                                scale: 1,
                                rotation: -24,
                                opacity: 0.08,
                              },
                              bottomBorderTransform: {
                                x: 0,
                                y: 0,
                                scale: 1,
                                rotation: 0,
                                opacity: 1,
                              },
                              sealTransform: {
                                x: 0,
                                y: 0,
                                scale: 1,
                                rotation: 0,
                                opacity: 0.92,
                              },
                              sectionOrder: [...DEFAULT_A4_SECTION_ORDER],
                            },
                            'Reset all canvas element positions'
                          )
                        }
                        className="liquid-btn-ghost px-2.5 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset Layout</span>
                      </button>
                    )}
                  </div>
                </div>

                {canvasDragMode && (
                  <div className="px-3.5 py-2 rounded-2xl bg-sky-500/12 border border-sky-500/30 text-[11px] text-sky-900 dark:text-sky-100 flex items-center justify-between gap-2">
                    <span>
                      Drag Logo, Watermark, Signature, Seal, Bottom Border, or Section handles
                      directly on the A4 canvas. Use the blue corner handle to resize.
                    </span>
                    <button
                      type="button"
                      onClick={() => setCanvasDragMode(false)}
                      className="font-semibold underline shrink-0 cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                )}

                {previewCanvasCard}
              </div>
            </SortableBuilderPanel>
          );
        })()}
          </div>
        </SortableContext>
      </DndContext>

      {/* Signature Modal */}
      <SignaturePadModal
        open={sigModalOpen}
        signature={quotation.payload.signature}
        savedSignatures={savedSignatures}
        onClose={() => setSigModalOpen(false)}
        onApply={(updated) =>
          updatePayload(
            { signature: updated },
            'Signature Updated',
            `Applied ${updated.mode} signature (${updated.signerName})`
          )
        }
        onSaveSignatureAsset={(name, dataUrl) => void onSaveSignatureAsset(name, dataUrl)}
      />

      <AiQuoteToolsModal
        open={aiToolsOpen}
        initialTab={aiToolsInitialTab}
        onClose={() => setAiToolsOpen(false)}
        quotation={quotation}
        catalogItems={catalogItems}
        customers={customers}
        onApplyComposedQuote={({
          customer,
          customerId,
          lineItems,
          paymentTerms,
          notes,
          auditLabel,
        }) => {
          const nextPayload = {
            ...quotation.payload,
            ...(customer || {}),
            ...(paymentTerms ? { paymentTerms } : {}),
            ...(notes ? { notes } : {}),
            lineItems:
              lineItems && lineItems.length > 0
                ? [...quotation.payload.lineItems, ...lineItems]
                : quotation.payload.lineItems,
          };
          const nextTotals = calculateQuotationTotals(nextPayload, quotation.exchangeRate);
          onChangeQuotation(
            {
              ...quotation,
              ...(customerId ? { customerId } : {}),
              payload: nextPayload,
              grandTotal: nextTotals.grandTotalDisplay,
              grandTotalLkr: nextTotals.grandTotalLkr,
              updatedAt: new Date().toISOString(),
            },
            'AI Tools',
            auditLabel
          );
          setSaveMessage(auditLabel);
          setTimeout(() => setSaveMessage(null), 3200);
        }}
      />

      {/* Export Configuration Dialog (A4 vs Letter + Product Image Thumbnails Toggle + PDF/PNG) */}
      {exportModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Export Configuration Dialog"
        >
          <div className="liquid-glass-strong max-w-md w-full rounded-[30px] p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                  Export Live Quotation Preview
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Captures your exact live preview — never a legacy layout.
                </p>
                {(() => {
                  const previewEl =
                    typeof document !== 'undefined'
                      ? document.getElementById('quotation-a4-preview')
                      : null;
                  const sheetCount = previewEl
                    ? previewEl.querySelectorAll('[data-a4-page="true"]').length
                    : 0;
                  if (sheetCount <= 1) return null;
                  return (
                    <p
                      data-testid="export-dialog-multipage-hint"
                      className="mt-1 text-[11px] font-medium font-mono-num tabular-nums text-sky-700 dark:text-sky-300"
                    >
                      Multi-page document · {sheetCount} A4 sheets
                    </p>
                  );
                })()}
              </div>
              <button
                type="button"
                onClick={() => setExportModalOpen(false)}
                aria-label="Close export dialog"
                className="liquid-btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
                  Export Format
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['pdf', 'Smart PDF'],
                      ['png', 'HD PNG'],
                      ['jpg', 'HD JPG'],
                    ] as const
                  ).map(([fmt, label]) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setExportOpts((p) => ({ ...p, format: fmt }))}
                      className={`py-2.5 px-3 rounded-full text-xs font-semibold cursor-pointer ${
                        exportOpts.format === fmt ? 'liquid-btn-primary' : 'liquid-btn-ghost'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {exportOpts.format === 'pdf' && (
                <>
                  <div>
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
                      Paper Size
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          ['a4', 'A4 Document (210×297mm)'],
                          ['letter', 'US Letter (8.5×11in)'],
                        ] as const
                      ).map(([size, label]) => (
                        <button
                          key={size}
                          type="button"
                          onClick={() => setExportOpts((p) => ({ ...p, paperSize: size }))}
                          className={`py-2.5 px-3 rounded-full text-xs font-semibold cursor-pointer ${
                            exportOpts.paperSize === size ? 'liquid-btn-primary' : 'liquid-btn-ghost'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <div className="p-3.5 rounded-2xl bg-white/50 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15">
                <LiquidToggleSwitch
                  checked={exportOpts.includeProductThumbnails}
                  onChange={(next) =>
                    setExportOpts((p) => ({ ...p, includeProductThumbnails: next }))
                  }
                  label="Include Product Image Thumbnails"
                  description="Display catalog item thumbnails inside the line-item table"
                />
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
                  Resolution Upscaling
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      [1, 'Standard (1×)'],
                      [2, 'HD (2×)'],
                      [3, 'Ultra Print (3×)'],
                    ] as const
                  ).map(([scale, label]) => (
                    <button
                      key={scale}
                      type="button"
                      onClick={() => setExportOpts((p) => ({ ...p, highResScale: scale }))}
                      className={`py-2 px-2.5 rounded-full text-xs font-semibold cursor-pointer ${
                        exportOpts.highResScale === scale
                          ? 'liquid-btn-primary'
                          : 'liquid-btn-ghost'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {exportError && (
                <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/25 text-xs text-red-700 dark:text-red-300">
                  {exportError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setExportModalOpen(false)}
                className="liquid-btn-ghost px-4 py-2 rounded-full text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleRunExport()}
                className="liquid-btn-primary px-5 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <Download className="w-4 h-4" />
                <span>
                  {exporting
                    ? 'Rendering Preview…'
                    : `Download ${exportOpts.format.toUpperCase()}`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Remade Live Quotation Portal QR Modal with Portal Customization & Zero Raw Permission JSON */}
      {qrModalOpen && (
        <div
          className="fixed inset-0 z-[90] bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Live Quotation QR Verification Link"
        >
          <div className="liquid-glass-strong max-w-lg w-full max-h-[88vh] overflow-y-auto rounded-[32px] p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center">
                  <QrCode className="w-5 h-5 text-sky-600 dark:text-sky-300" />
                </div>
                <div>
                  <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                    {isInvoiceWorkspace
                      ? 'Live Invoice Portal'
                      : isNoticeWorkspace
                        ? 'Live Note Portal'
                        : 'Live Quotation Portal'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                    {isInvoiceWorkspace
                      ? `Invoice #${quotation.quoteNumber}`
                      : isNoticeWorkspace
                        ? `Note #${quotation.payload.noteReference || quotation.quoteNumber}`
                        : `Quote #${quotation.quoteNumber}`}{' '}
                    · Persistent QR Link
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQrModalOpen(false)}
                aria-label="Close QR dialog"
                className="liquid-btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Customers can scan this QR code or open this link to inspect, verify, simulate order
              volumes, ask the AI quote concierge, and download this official A4 quotation in
              read-only mode without logging in.
            </p>

            {/* Live Visual Verification Status Indicator & One-Click Test Scan Link */}
            <div
              data-testid="qr-modal-status-indicator"
              data-status={qrModalStatus.state}
              className={`rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs border transition-colors ${
                qrModalStatus.state === 'active'
                  ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-900 dark:text-emerald-100'
                  : qrModalStatus.state === 'publishing'
                    ? 'bg-sky-500/12 border-sky-400/35 text-sky-900 dark:text-sky-100'
                    : qrModalStatus.state === 'local'
                      ? 'bg-sky-500/12 border-sky-500/30 text-sky-900 dark:text-sky-100'
                      : 'bg-amber-500/12 border-amber-500/30 text-amber-900 dark:text-amber-100'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
                  {(qrModalStatus.state === 'active' ||
                    qrModalStatus.state === 'local' ||
                    qrModalStatus.state === 'publishing') && (
                    <span
                      className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                        qrModalStatus.state === 'active' ? 'bg-emerald-400' : 'bg-sky-400'
                      }`}
                    />
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                      qrModalStatus.state === 'active'
                        ? 'bg-emerald-500'
                        : qrModalStatus.state === 'pending'
                          ? 'bg-amber-500'
                          : 'bg-sky-500'
                    }`}
                  />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-display font-bold tracking-tight text-xs">
                      {qrModalStatus.label}
                    </span>
                    {qrModalStatus.state === 'active' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : qrModalStatus.state === 'publishing' ? (
                      <Loader2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 animate-spin shrink-0" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] opacity-85 leading-snug truncate">
                    {qrModalStatus.detail}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {qrModalStatus.state === 'local' && (
                  <button
                    type="button"
                    onClick={() => void publishAndRenderQr(qrConfigDraft)}
                    className="liquid-btn-ghost px-2.5 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer"
                  >
                    Sync
                  </button>
                )}
                {qrModalStatus.canTestScan && qrShareUrl ? (
                  <a
                    href={qrShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="qr-modal-test-scan-link"
                    className="liquid-btn-primary px-3 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Test Scan</span>
                  </a>
                ) : (
                  <span
                    aria-disabled="true"
                    className="px-3 py-1.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 bg-slate-900/5 dark:bg-white/10 text-slate-500 dark:text-slate-400 select-none"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Test Scan</span>
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-3xl bg-white p-5 flex flex-col items-center shadow-sm border border-slate-200/80 space-y-3">
              {qrPublishing ? (
                <div className="w-44 h-44 flex items-center justify-center text-xs text-slate-500">
                  Publishing verified snapshot…
                </div>
              ) : (
                qrModalImg && (
                  <img
                    data-testid="qr-modal-image"
                    data-qr-logo-style={activeQrLogoStyle}
                    src={qrModalImg}
                    alt="Scan with mobile camera"
                    className="w-44 h-44 object-contain"
                  />
                )
              )}
              <div className="flex flex-col items-center gap-1">
                <span className="text-[11px] font-mono-num tracking-[0.16em] text-slate-500">
                  SCAN WITH MOBILE CAMERA
                </span>
                <span
                  data-testid="qr-modal-fingerprint"
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-50 border border-sky-200/80 text-[11px] font-mono-num font-semibold text-sky-800"
                >
                  <Fingerprint className="w-3.5 h-3.5 text-sky-600" />
                  <span>Authenticity ID: {qrVerificationMeta.fingerprint}</span>
                </span>
              </div>

              {/* QR Styling & High-Res PNG Download */}
              <div className="w-full pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5" role="group" aria-label="QR code color style">
                  {QR_PALETTE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setQrPaletteId(preset.id)}
                      aria-label={`QR style ${preset.label}`}
                      aria-pressed={qrPaletteId === preset.id}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1.5 border transition cursor-pointer ${
                        qrPaletteId === preset.id
                          ? 'bg-sky-50 border-sky-400 text-sky-900'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: preset.dark }}
                      />
                      <span>{preset.label.split(' ')[1]}</span>
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="flex items-center gap-0.5 rounded-full bg-slate-100 p-0.5" role="group" aria-label="QR error correction level">
                    {(['M', 'Q', 'H'] as const).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setQrEccLevel(lvl)}
                        aria-pressed={qrEccLevel === lvl}
                        title={`Error correction level ${lvl}`}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono-num font-bold cursor-pointer transition ${
                          qrEccLevel === lvl
                            ? 'bg-white text-sky-700 shadow-xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    data-testid="qr-download-png-btn"
                    onClick={() => void handleDownloadQrPng()}
                    disabled={!qrShareUrl || qrPublishing}
                    className="liquid-btn-ghost px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                  >
                    <Download className="w-3.5 h-3.5 text-sky-600" />
                    <span>Save QR PNG</span>
                  </button>
                </div>
              </div>
            </div>

            {/* One-Click Embed Verification QR on A4 Document Toggle */}
            <div
              data-testid="qr-modal-embed-a4-row"
              className="rounded-2xl bg-sky-500/8 dark:bg-sky-500/12 border border-sky-400/25 px-3.5 py-2.5 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  Embed Verification QR on A4 {qrVerificationMeta.documentLabel}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  Prints this live scannable QR code & authenticity ID in the document footer.
                </p>
              </div>
              <div data-testid="qr-modal-embed-a4-toggle">
                <LiquidToggleSwitch
                  checked={Boolean(mergedConfig.showQrCodeFooter)}
                  onChange={(next) =>
                    updateOverride(
                      { showQrCodeFooter: next },
                      next ? 'Embedded Live Verification QR on A4' : 'Removed QR from A4 footer'
                    )
                  }
                  label=""
                  ariaLabel="Embed Verification QR on A4 Document"
                  size="sm"
                />
              </div>
            </div>

            <div className="rounded-2xl bg-white/60 dark:bg-slate-900/50 border border-slate-900/10 dark:border-sky-200/15 p-3 space-y-2">
              <p className="text-[10px] font-semibold tracking-wider text-slate-500 dark:text-slate-400">
                PUBLIC VERIFICATION PORTAL URL:
              </p>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  type="text"
                  data-testid="qr-modal-share-url-input"
                  value={qrShareUrl}
                  className="liquid-input flex-1 px-3 py-2 rounded-full text-xs font-mono-num"
                />
                <button
                  type="button"
                  data-testid="qr-modal-copy-url-btn"
                  onClick={() => {
                    void copyTextSafely(qrShareUrl);
                    setCopiedUrl(true);
                    setTimeout(() => setCopiedUrl(false), 2000);
                  }}
                  className="liquid-btn-primary px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedUrl ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              {originProbeStatus?.reason === 'shared_not_published_404' &&
                !loadCustomPublicShareOrigin() && (
                  <p
                    data-testid="qr-origin-verified-note"
                    className="text-[11px] leading-snug text-slate-600 dark:text-slate-300"
                  >
                    Using your verified active server URL so scanning never hits a 404 page. To use
                    a public company or Vercel domain for external devices, configure it in{' '}
                    <span className="font-semibold">Settings → Public QR &amp; Document Share URL</span>.
                  </p>
                )}
            </div>

            {/* Expandable Public QR Portal Customization Panel */}
            <div className="rounded-2xl bg-white/50 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15 overflow-hidden">
              <button
                type="button"
                onClick={() => setQrCustomizeOpen((v) => !v)}
                className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Settings2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  <span>Customize Public QR Portal Website</span>
                </span>
                <span className="text-[11px] text-sky-700 dark:text-sky-300">
                  {qrCustomizeOpen ? 'Hide' : 'Configure'}
                </span>
              </button>

              {qrCustomizeOpen && (
                <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-900/10 dark:border-sky-200/15 space-y-2.5">
                  <QrLogoStylePicker
                    compact
                    value={qrConfigDraft.qrLogoStyle || 'classic'}
                    onChange={(nextStyle) =>
                      setQrConfigDraft((p) => ({ ...p, qrLogoStyle: nextStyle }))
                    }
                    logoUrl={activeQrLogoUrl}
                    accentColor={activeQrPalette.dark}
                    testIdPrefix="qr-modal-logo-style"
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={qrConfigDraft.portalTitle}
                      onChange={(e) =>
                        setQrConfigDraft((p) => ({ ...p, portalTitle: e.target.value }))
                      }
                      placeholder="Portal Title"
                      className="liquid-input px-3 py-1.5 rounded-full text-xs col-span-2"
                    />
                    <input
                      type="text"
                      value={qrConfigDraft.verifiedBadgeText}
                      onChange={(e) =>
                        setQrConfigDraft((p) => ({ ...p, verifiedBadgeText: e.target.value }))
                      }
                      placeholder="Verified Badge Text"
                      className="liquid-input px-3 py-1.5 rounded-full text-xs"
                    />
                    <label className="flex items-center justify-between gap-2 px-3 py-1 rounded-full liquid-input text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Badge Color</span>
                      <input
                        type="color"
                        value={qrConfigDraft.accentColor || '#0284c7'}
                        onChange={(e) =>
                          setQrConfigDraft((p) => ({ ...p, accentColor: e.target.value }))
                        }
                        className="w-6 h-5 bg-transparent border-0 cursor-pointer"
                      />
                    </label>
                    <input
                      type="text"
                      value={qrConfigDraft.contactPhone || ''}
                      onChange={(e) =>
                        setQrConfigDraft((p) => ({ ...p, contactPhone: e.target.value }))
                      }
                      placeholder="Direct Sales Phone"
                      className="liquid-input px-3 py-1.5 rounded-full text-xs"
                    />
                    <input
                      type="email"
                      value={qrConfigDraft.contactEmail || ''}
                      onChange={(e) =>
                        setQrConfigDraft((p) => ({ ...p, contactEmail: e.target.value }))
                      }
                      placeholder="Direct Sales Email"
                      className="liquid-input px-3 py-1.5 rounded-full text-xs"
                    />
                    <input
                      type="text"
                      value={qrConfigDraft.contactWhatsApp || ''}
                      onChange={(e) =>
                        setQrConfigDraft((p) => ({ ...p, contactWhatsApp: e.target.value }))
                      }
                      placeholder="WhatsApp Business # (e.g. +94772489200)"
                      className="liquid-input px-3 py-1.5 rounded-full text-xs"
                    />
                    <LiquidSelect
                      size="xs"
                      ariaLabel="Portal Theme Preference"
                      value={qrConfigDraft.portalThemePreference || 'match-user'}
                      onChange={(val) =>
                        setQrConfigDraft((p) => ({
                          ...p,
                          portalThemePreference: val as QrVerificationConfig['portalThemePreference'],
                        }))
                      }
                      options={[
                        { value: 'match-user', label: 'Theme: Follow Visitor' },
                        { value: 'light-glass', label: 'Theme: Light Liquid Glass' },
                        { value: 'dark-glass', label: 'Theme: Dark Liquid Glass' },
                      ]}
                    />
                    <LiquidSelect
                      size="xs"
                      ariaLabel="Portal Header Layout Style"
                      value={qrConfigDraft.portalHeaderStyle || 'glass-pill'}
                      onChange={(val) =>
                        setQrConfigDraft((p) => ({
                          ...p,
                          portalHeaderStyle: val as QrVerificationConfig['portalHeaderStyle'],
                        }))
                      }
                      options={[
                        { value: 'glass-pill', label: 'Header: Floating Glass Pill' },
                        { value: 'centered-executive', label: 'Header: Centered Executive' },
                        { value: 'compact-bar', label: 'Header: Compact Bar' },
                      ]}
                    />
                    <LiquidSelect
                      size="xs"
                      ariaLabel="Portal Glass Tint Mood"
                      value={qrConfigDraft.portalTintStyle || 'crystal'}
                      onChange={(val) =>
                        setQrConfigDraft((p) => ({
                          ...p,
                          portalTintStyle: val as QrVerificationConfig['portalTintStyle'],
                        }))
                      }
                      options={[
                        { value: 'crystal', label: 'Glass Tint: Pure Crystal' },
                        { value: 'ocean', label: 'Glass Tint: Ocean Cyan' },
                        { value: 'emerald', label: 'Glass Tint: Emerald QA' },
                        { value: 'slate', label: 'Glass Tint: Executive Slate' },
                      ]}
                    />
                    <LiquidSelect
                      size="xs"
                      ariaLabel="Portal Glass Depth Intensity"
                      value={qrConfigDraft.portalGlassIntensity || 'crystal'}
                      onChange={(val) =>
                        setQrConfigDraft((p) => ({
                          ...p,
                          portalGlassIntensity: val as QrVerificationConfig['portalGlassIntensity'],
                        }))
                      }
                      options={[
                        { value: 'subtle', label: 'Glass Depth: Subtle Clear' },
                        { value: 'crystal', label: 'Glass Depth: Crystal Refraction' },
                        { value: 'deep', label: 'Glass Depth: Deep Frosted' },
                      ]}
                    />
                    <LiquidSelect
                      size="xs"
                      ariaLabel="Portal Button Curvature"
                      value={qrConfigDraft.portalButtonRadius || 'pill'}
                      onChange={(val) =>
                        setQrConfigDraft((p) => ({
                          ...p,
                          portalButtonRadius: val as QrVerificationConfig['portalButtonRadius'],
                        }))
                      }
                      options={[
                        { value: 'pill', label: 'Buttons: Full Liquid Pill' },
                        { value: 'rounded', label: 'Buttons: Curved Squircle' },
                        { value: 'soft', label: 'Buttons: Soft Rounded' },
                      ]}
                    />
                    <input
                      type="text"
                      value={qrConfigDraft.announcementBanner || ''}
                      onChange={(e) =>
                        setQrConfigDraft((p) => ({ ...p, announcementBanner: e.target.value }))
                      }
                      placeholder="Top Announcement Banner (e.g. Priority Dispatch Available)"
                      className="liquid-input px-3 py-1.5 rounded-full text-xs col-span-2"
                    />
                    <input
                      type="text"
                      value={qrConfigDraft.customHeroBadge || ''}
                      onChange={(e) =>
                        setQrConfigDraft((p) => ({ ...p, customHeroBadge: e.target.value }))
                      }
                      placeholder="Hero Quality Badge (e.g. ISO 9001:2015 Certified)"
                      className="liquid-input px-3 py-1.5 rounded-full text-xs col-span-2"
                    />
                    <input
                      type="text"
                      value={qrConfigDraft.customCtaLabel || ''}
                      onChange={(e) =>
                        setQrConfigDraft((p) => ({ ...p, customCtaLabel: e.target.value }))
                      }
                      placeholder="Custom Action Button Label (e.g. Download Spec Sheet)"
                      className="liquid-input px-3 py-1.5 rounded-full text-xs"
                    />
                    <input
                      type="url"
                      value={qrConfigDraft.customCtaUrl || ''}
                      onChange={(e) =>
                        setQrConfigDraft((p) => ({ ...p, customCtaUrl: e.target.value }))
                      }
                      placeholder="Custom Button URL (https://…)"
                      className="liquid-input px-3 py-1.5 rounded-full text-xs"
                    />
                    <input
                      type="text"
                      value={qrConfigDraft.supportNote}
                      onChange={(e) =>
                        setQrConfigDraft((p) => ({ ...p, supportNote: e.target.value }))
                      }
                      placeholder="Portal Footer Support Note"
                      className="liquid-input px-3 py-1.5 rounded-full text-xs col-span-2"
                    />
                  </div>

                  <div className="space-y-1.5 pt-1">
                    <div className="px-3 py-2 rounded-2xl bg-white/45 dark:bg-slate-900/40 border border-white/60 dark:border-sky-200/10">
                      <LiquidToggleSwitch
                        size="sm"
                        checked={qrConfigDraft.showValidityCountdown ?? true}
                        onChange={(next) =>
                          setQrConfigDraft((p) => ({ ...p, showValidityCountdown: next }))
                        }
                        label="Live Validity Countdown Badge"
                      />
                    </div>
                    <div className="px-3 py-2 rounded-2xl bg-white/45 dark:bg-slate-900/40 border border-white/60 dark:border-sky-200/10">
                      <LiquidToggleSwitch
                        size="sm"
                        checked={qrConfigDraft.showQuickSummaryCards ?? true}
                        onChange={(next) =>
                          setQrConfigDraft((p) => ({ ...p, showQuickSummaryCards: next }))
                        }
                        label="4-Card Quick Summary KPI Strip"
                      />
                    </div>
                    <div className="px-3 py-2 rounded-2xl bg-white/45 dark:bg-slate-900/40 border border-white/60 dark:border-sky-200/10">
                      <LiquidToggleSwitch
                        size="sm"
                        checked={qrConfigDraft.allowClientPdfDownload}
                        onChange={(next) =>
                          setQrConfigDraft((p) => ({ ...p, allowClientPdfDownload: next }))
                        }
                        label="Allow Client PDF Download"
                      />
                    </div>
                    <div className="px-3 py-2 rounded-2xl bg-white/45 dark:bg-slate-900/40 border border-white/60 dark:border-sky-200/10">
                      <LiquidToggleSwitch
                        size="sm"
                        checked={qrConfigDraft.allowClientPngDownload ?? true}
                        onChange={(next) =>
                          setQrConfigDraft((p) => ({ ...p, allowClientPngDownload: next }))
                        }
                        label="Allow Client HD PNG Export"
                      />
                    </div>
                    <div className="px-3 py-2 rounded-2xl bg-white/45 dark:bg-slate-900/40 border border-white/60 dark:border-sky-200/10">
                      <LiquidToggleSwitch
                        size="sm"
                        checked={qrConfigDraft.allowClientCsvExport ?? true}
                        onChange={(next) =>
                          setQrConfigDraft((p) => ({ ...p, allowClientCsvExport: next }))
                        }
                        label="Allow Procurement CSV Export"
                      />
                    </div>
                    <div className="px-3 py-2 rounded-2xl bg-white/45 dark:bg-slate-900/40 border border-white/60 dark:border-sky-200/10">
                      <LiquidToggleSwitch
                        size="sm"
                        checked={qrConfigDraft.allowVolumeSimulator ?? true}
                        onChange={(next) =>
                          setQrConfigDraft((p) => ({ ...p, allowVolumeSimulator: next }))
                        }
                        label="Interactive Order Volume Simulator"
                      />
                    </div>
                    <div className="px-3 py-2 rounded-2xl bg-white/45 dark:bg-slate-900/40 border border-white/60 dark:border-sky-200/10">
                      <LiquidToggleSwitch
                        size="sm"
                        checked={qrConfigDraft.allowCurrencySwitch ?? true}
                        onChange={(next) =>
                          setQrConfigDraft((p) => ({ ...p, allowCurrencySwitch: next }))
                        }
                        label="Live Currency Preview Switcher"
                      />
                    </div>
                    <div className="px-3 py-2 rounded-2xl bg-white/45 dark:bg-slate-900/40 border border-white/60 dark:border-sky-200/10">
                      <LiquidToggleSwitch
                        size="sm"
                        checked={qrConfigDraft.enableClientResponseActions ?? true}
                        onChange={(next) =>
                          setQrConfigDraft((p) => ({ ...p, enableClientResponseActions: next }))
                        }
                        label="Client One-Click Approve & Revision Bar"
                      />
                    </div>
                    <div className="px-3 py-2 rounded-2xl bg-white/45 dark:bg-slate-900/40 border border-white/60 dark:border-sky-200/10">
                      <LiquidToggleSwitch
                        size="sm"
                        checked={qrConfigDraft.showVerificationHash ?? true}
                        onChange={(next) =>
                          setQrConfigDraft((p) => ({ ...p, showVerificationHash: next }))
                        }
                        label="Show Document Verification Fingerprint Hash"
                      />
                    </div>
                    <div className="px-3 py-2 rounded-2xl bg-white/45 dark:bg-slate-900/40 border border-white/60 dark:border-sky-200/10">
                      <LiquidToggleSwitch
                        size="sm"
                        checked={qrConfigDraft.enablePublicAiAgent}
                        onChange={(next) =>
                          setQrConfigDraft((p) => ({ ...p, enablePublicAiAgent: next }))
                        }
                        label="AI Quote Concierge Assistant"
                      />
                    </div>
                  </div>

                  {/* Drag-and-Drop Public QR Website Section Order */}
                  <div className="pt-2 border-t border-slate-900/10 dark:border-sky-200/15 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                        Public QR Website Section Order (Drag &amp; Drop)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setQrConfigDraft((p) => ({
                            ...p,
                            qrSectionOrder: [...DEFAULT_QR_SECTION_ORDER],
                          }))
                        }
                        className="text-[10.5px] text-sky-700 dark:text-sky-300 hover:underline cursor-pointer"
                      >
                        Reset
                      </button>
                    </div>
                    <SortableSectionList<QrPortalSectionId>
                      compact
                      items={normalizeSectionOrder(
                        qrConfigDraft.qrSectionOrder,
                        DEFAULT_QR_SECTION_ORDER
                      ).map((id) => ({
                        id,
                        label: QR_SECTION_META[id].label,
                        description: QR_SECTION_META[id].description,
                      }))}
                      onReorder={(nextOrder) =>
                        setQrConfigDraft((p) => ({ ...p, qrSectionOrder: nextOrder }))
                      }
                    />
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Saves globally and updates all existing Quotation, Invoice, and Note links automatically — your current URLs and QR codes never change.
                  </p>
                  <button
                    type="button"
                    data-testid="qr-modal-save-portal-settings-btn"
                    disabled={qrPublishing}
                    onClick={async () => {
                      setQrPublishing(true);
                      try {
                        await onSaveQrVerificationConfig(qrConfigDraft);
                        if (!qrShareId) {
                          await publishAndRenderQr(qrConfigDraft);
                        }
                        setQrCustomizeOpen(false);
                      } finally {
                        setQrPublishing(false);
                      }
                    }}
                    className="liquid-btn-primary w-full py-2 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {qrPublishing ? 'Applying to All Live Links…' : 'Save & Apply to All Existing Links'}
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={!qrShareId}
                  onClick={() => {
                    setQrModalOpen(false);
                    onOpenPublicPreview(qrShareId, activeDocumentMode);
                  }}
                  className="text-xs font-semibold text-sky-700 dark:text-sky-300 hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-40"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>
                    {isInvoiceWorkspace
                      ? 'Preview Invoice Here'
                      : isNoticeWorkspace
                        ? 'Preview Note Here'
                        : 'Preview Public View'}
                  </span>
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(
                    `Official ${isInvoiceWorkspace ? 'Invoice' : isNoticeWorkspace ? 'Note' : 'Quotation'} #${quotation.quoteNumber} from ${quotation.payload.companyName}: ${qrShareUrl}`
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:underline flex items-center gap-1"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </a>
              </div>

              <button
                type="button"
                onClick={() => setQrModalOpen(false)}
                className="px-5 py-2 rounded-full bg-slate-900 dark:bg-sky-500 text-white text-xs font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mandatory User Confirmation Dialog before Sending Email via Gmail (with Reusable Email Templates) */}
      {gmailModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Send Quotation via Gmail"
        >
          <div className="liquid-glass-strong max-w-lg w-full max-h-[90vh] overflow-y-auto rounded-[30px] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                  Confirm Gmail Delivery
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Review recipient and message before sending on your behalf via Gmail.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGmailModalOpen(false)}
                aria-label="Close Gmail dialog"
                className="liquid-btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Reusable Email Template Selector */}
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <LiquidSelect
                  size="sm"
                  ariaLabel="Select reusable email template"
                  value={selectedEmailTemplateId}
                  onChange={(id) => {
                    setSelectedEmailTemplateId(id);
                    const tpl = emailTemplates.find((t) => t.id === id);
                    if (tpl) {
                      const rendered = renderEmailTemplate(tpl, emailPreviewContext);
                      setGmailSubject(rendered.subject);
                      setGmailBody(rendered.body);
                    }
                  }}
                  options={[
                    { value: '', label: 'Choose an Email Template…' },
                    ...emailTemplates.map((tpl) => ({
                      value: tpl.id,
                      label: tpl.name,
                    })),
                  ]}
                />
              </div>
              <button
                type="button"
                onClick={() => setEmailTemplatesOpen(true)}
                className="liquid-btn-ghost px-3 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                <span>Manage Templates</span>
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Recipient Email
                </label>
                <input
                  type="email"
                  value={gmailTo}
                  onChange={(e) => setGmailTo(e.target.value)}
                  placeholder="client@company.com"
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Subject
                </label>
                <input
                  type="text"
                  value={gmailSubject}
                  onChange={(e) => setGmailSubject(e.target.value)}
                  className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Message
                </label>
                <textarea
                  rows={5}
                  value={gmailBody}
                  onChange={(e) => setGmailBody(e.target.value)}
                  className="liquid-input w-full px-3.5 py-2 rounded-[24px] text-xs leading-relaxed"
                />
              </div>
              <div className="p-3 rounded-2xl bg-white/50 dark:bg-slate-900/45 border border-slate-900/10 dark:border-sky-200/15">
                <LiquidToggleSwitch
                  size="sm"
                  checked={gmailAttachPdf}
                  onChange={setGmailAttachPdf}
                  label={`Attach live A4 PDF (${quotation.quoteNumber}.pdf)`}
                />
              </div>
            </div>

            {gmailStatus && (
              <div
                className={`rounded-2xl px-3.5 py-2.5 text-xs ${
                  gmailStatus.type === 'ok'
                    ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                    : 'bg-red-500/12 border border-red-500/30 text-red-700 dark:text-red-300'
                }`}
              >
                {gmailStatus.text}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="flex items-center gap-3">
                <a
                  href={`mailto:${encodeURIComponent(gmailTo)}?subject=${encodeURIComponent(
                    gmailSubject
                  )}&body=${encodeURIComponent(gmailBody)}`}
                  className="text-xs font-medium text-sky-700 dark:text-sky-300 hover:underline"
                >
                  System Mail
                </a>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`${gmailSubject}\n\n${gmailBody}`)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:underline inline-flex items-center gap-1"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </a>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setGmailModalOpen(false)}
                  className="liquid-btn-ghost px-4 py-2 rounded-full text-xs font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={gmailSending}
                  onClick={() => void handleConfirmSendGmail()}
                  className="liquid-btn-primary px-5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>{gmailSending ? 'Sending via Gmail…' : 'Confirm & Send Email'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <EmailTemplatesModal
        open={emailTemplatesOpen}
        onClose={() => setEmailTemplatesOpen(false)}
        templates={emailTemplates}
        ownerId={profile.uid}
        previewContext={emailPreviewContext}
        onSaveTemplate={onSaveEmailTemplate}
        onDeleteTemplate={onDeleteEmailTemplate}
        onApplyTemplate={({ subject, body }) => {
          setGmailSubject(subject);
          setGmailBody(body);
        }}
      />

      {/* Voice-to-Text AI Annotation Recorder Modal */}
      {voiceMemoModalTarget && (
        <VoiceMemoModal
          isOpen={Boolean(voiceMemoModalTarget)}
          initialTarget={voiceMemoModalTarget}
          lineItems={quotation.payload.lineItems}
          customerName={quotation.payload.customerName}
          documentNumber={quotation.quoteNumber}
          actorName={profile.displayName || profile.companyName || 'Sales Rep'}
          catalogItems={catalogItems}
          customers={customers}
          onClose={() => setVoiceMemoModalTarget(null)}
          onAttachVoiceMemo={handleAttachVoiceMemo}
          onApplyStructuredVoiceQuote={({
            customer,
            customerId,
            lineItems,
            notes,
            auditLabel,
          }) => {
            const nextPayload = {
              ...quotation.payload,
              ...(customer || {}),
              ...(notes ? { notes } : {}),
              lineItems:
                lineItems && lineItems.length > 0
                  ? [...quotation.payload.lineItems, ...lineItems]
                  : quotation.payload.lineItems,
            };
            const nextTotals = calculateQuotationTotals(nextPayload, quotation.exchangeRate);
            onChangeQuotation(
              {
                ...quotation,
                ...(customerId ? { customerId } : {}),
                payload: nextPayload,
                grandTotal: nextTotals.grandTotalDisplay,
                grandTotalLkr: nextTotals.grandTotalLkr,
                updatedAt: new Date().toISOString(),
              },
              'Voice AI Quote',
              auditLabel
            );
            setSaveMessage(auditLabel);
            setTimeout(() => setSaveMessage(null), 3200);
          }}
        />
      )}

      {/* Floating Liquid Glass Quick A4 Export PDF Action Button (Bottom-Right Corner) */}
      {typeof document !== 'undefined' &&
        !isPrintPreview &&
        createPortal(
          <motion.button
            type="button"
            data-testid="floating-export-pdf-btn"
            aria-label="Export PDF"
            title="Quick A4 PDF Export"
            disabled={exporting}
            whileHover={{ scale: 1.05, y: -2 }}
            whileTap={{ scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 460, damping: 20 }}
            onClick={() => void handleQuickExportA4Pdf()}
            style={{ position: 'fixed', bottom: 92, right: 24, zIndex: 48 }}
            className="print-hide liquid-fab-pdf rounded-full pl-3.5 pr-4.5 py-2.5 flex items-center gap-2.5 text-slate-900 dark:text-white cursor-pointer disabled:opacity-65 select-none"
          >
            <span className="w-8 h-8 rounded-full bg-gradient-to-br from-sky-500 to-cyan-700 text-white flex items-center justify-center shadow-md shadow-sky-500/35 shrink-0">
              {exporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileDown className="w-4 h-4" />
              )}
            </span>
            <span className="flex flex-col items-start leading-tight">
              <span className="text-xs font-display font-bold tracking-tight whitespace-nowrap">
                {exporting ? 'Exporting A4…' : 'Export PDF'}
              </span>
              <span className="text-[10px] font-medium text-slate-600 dark:text-sky-200/85 whitespace-nowrap">
                {isInvoiceWorkspace
                  ? 'Quick A4 Invoice'
                  : isNoticeWorkspace
                    ? 'Quick A4 Note'
                    : 'Quick A4 Document'}
              </span>
            </span>
          </motion.button>,
          document.body
        )}

      {/* Liquid-Glass Ring PDF Export Progress Overlay */}
      <PdfExportProgressOverlay state={exportProgress} isDark={isDarkTheme} />

      {/* Revision History & Side-by-Side Comparison Drawer */}
      <RevisionHistoryDrawer
        open={revisionDrawerOpen}
        quotation={quotation}
        onClose={() => setRevisionDrawerOpen(false)}
        onSaveNewRevision={() => {
          const { nextQuote } = createRevisionSnapshot(quotation);
          onChangeQuotation(nextQuote);
          void onSaveQuotation(nextQuote).then(() => {
            setSaveMessage(`Saved Revision v${nextQuote.revisionNumber}`);
            window.setTimeout(() => setSaveMessage(null), 3000);
          });
        }}
        onRestoreRevision={(rev) => {
          const restored = restoreQuotationFromRevision(quotation, rev);
          onChangeQuotation(restored);
          void onSaveQuotation(restored).then(() => {
            setRevisionDrawerOpen(false);
            setSaveMessage(`Restored snapshot v${rev.revisionNumber}`);
            window.setTimeout(() => setSaveMessage(null), 3000);
          });
        }}
      />
    </div>
  );
};
