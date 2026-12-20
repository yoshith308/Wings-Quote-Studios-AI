import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Move, ArrowUp, ArrowDown, Maximize2 } from 'lucide-react';
import type {
  A4SectionId,
  ElementTransform,
  PdfBrandingConfig,
  PresetLayoutConfig,
  QrLogoBrandingStyle,
  Quotation,
  TemplatePreset,
} from '../types';
import {
  calculateLineItemLkr,
  calculateQuotationTotals,
  formatMoney,
  isLineItemIncludedInTotals,
  resolveActivePackageTier,
} from '../utils/calculations';
import {
  OFFICIAL_WINGS_BOTTOM_BORDER_PATH,
  OFFICIAL_WINGS_LOGO_PATH,
} from '../utils/defaultPresets';
import { amountToWords } from '../utils/publicQuoteNormalizer';
import { sanitizeSvgMarkup } from '../utils/svgSanitizer';
import {
  computeAuthenticityFingerprint,
  renderBrandedQrDataUrl,
} from '../utils/qrCodeGenerator';
import {
  A4_SECTION_META,
  DEFAULT_A4_SECTION_ORDER,
  DEFAULT_SECTION_LABELS,
  applyCanvasDragDelta,
  applyCanvasScaleDelta,
  createSnapToGridModifier,
  moveSectionByDelta,
  normalizeSectionOrder,
  reorderSectionList,
} from '../utils/layoutEngine';
import {
  formatItemQtyUnitDisplay,
  resolveDefaultStatusRibbonText,
  resolveDocumentDisplayTitle,
  resolveDocumentFooterDisclaimer,
  resolveItemVisibility,
  resolveNoticeTypographyClasses,
  resolveTextAlignmentClass,
  shouldShowHeaderCurrency,
} from '../utils/workspaceCustomization';
import {
  buildPublicShareUrl,
  resolveDocumentMode,
  resolveDynamicQrLabel,
  subscribePublicShareOriginChanges,
} from '../utils/quoteShareState';
import {
  computeAutoLayoutMetrics,
  computeNoticeItemsReserveLines,
  paginateNoteContent,
  resolveCertificateBadge,
} from '../utils/documentPagination';
import { resolveProductThumbnailDimensions } from '../utils/documentSettings';
import {
  parseInlineNoteFormatting,
  parseNoteBlock,
  type NoteInlineSegment,
} from '../utils/noteFormatting';
import { isDeliveryNoteDocument } from '../utils/quoteWorkflows';

function renderNoteInlineSegments(
  segments: NoteInlineSegment[],
  keyPrefix: string,
  strongColor: string
): React.ReactNode {
  return segments.map((seg, idx) => {
    const key = `${keyPrefix}-s${idx}`;
    if (seg.type === 'bold') {
      return (
        <strong key={key} className="font-semibold" style={{ color: strongColor }}>
          {seg.text}
        </strong>
      );
    }
    if (seg.type === 'italic') {
      return (
        <em key={key} className="italic">
          {seg.text}
        </em>
      );
    }
    return <React.Fragment key={key}>{seg.text}</React.Fragment>;
  });
}

export type DraggableCanvasElement = 'logo' | 'watermark' | 'signature' | 'seal' | 'bottomBorder';

interface QuotationPreviewA4Props {
  quotation: Quotation;
  preset: TemplatePreset;
  pdfBranding: PdfBrandingConfig;
  publicShareUrl?: string;
  qrDarkColor?: string;
  qrErrorCorrectionLevel?: 'M' | 'Q' | 'H';
  qrLogoStyle?: QrLogoBrandingStyle;
  forceShowThumbnails?: boolean;
  elementId?: string;
  interactiveDragMode?: boolean;
  previewScale?: number;
  snapGridSize?: number;
  onUpdateElementTransform?: (element: DraggableCanvasElement, next: ElementTransform) => void;
  onReorderSections?: (nextOrder: A4SectionId[]) => void;
}

interface DraggableOverlayBoxProps {
  label: string;
  transform: ElementTransform;
  enabled: boolean;
  previewScale: number;
  snapGridSize?: number;
  maxOffset?: number;
  onChange?: (next: ElementTransform) => void;
  className?: string;
  origin?: string;
  children: React.ReactNode;
}

const DraggableOverlayBox: React.FC<DraggableOverlayBoxProps> = ({
  label,
  transform,
  enabled,
  previewScale,
  snapGridSize = 0,
  maxOffset = 260,
  onChange,
  className = '',
  origin = 'center center',
  children,
}) => {
  const [dragging, setDragging] = useState<'move' | 'resize' | null>(null);
  const startRef = useRef<{ clientX: number; clientY: number; initial: ElementTransform } | null>(
    null
  );

  const handleMoveDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enabled || !onChange) return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    startRef.current = { clientX: e.clientX, clientY: e.clientY, initial: { ...transform } };
    setDragging('move');
  };

  const handleResizeDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!enabled || !onChange) return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    startRef.current = { clientX: e.clientX, clientY: e.clientY, initial: { ...transform } };
    setDragging('resize');
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragging || !startRef.current || !onChange) return;
    e.stopPropagation();
    const dx = e.clientX - startRef.current.clientX;
    const dy = e.clientY - startRef.current.clientY;
    if (dragging === 'move') {
      const next = applyCanvasDragDelta(startRef.current.initial, dx, dy, previewScale, {
        minX: -maxOffset,
        maxX: maxOffset,
        minY: -maxOffset,
        maxY: maxOffset,
        snapThreshold: 6,
        gridSize: snapGridSize,
      });
      onChange(next.transform);
    } else {
      const next = applyCanvasScaleDelta(startRef.current.initial, dx + dy * 0.5, previewScale);
      onChange(next);
    }
  };

  const handlePointerUp = () => {
    setDragging(null);
    startRef.current = null;
  };

  return (
    <div
      onPointerDown={enabled ? handleMoveDown : undefined}
      onPointerMove={enabled ? handlePointerMove : undefined}
      onPointerUp={enabled ? handlePointerUp : undefined}
      onPointerCancel={enabled ? handlePointerUp : undefined}
      className={`${className} ${
        enabled
          ? 'relative pointer-events-auto cursor-move touch-none rounded-lg outline-2 outline-dashed outline-sky-500/80 bg-sky-500/5 hover:bg-sky-500/10'
          : ''
      }`}
      style={{
        opacity: transform.opacity,
        transform: `translate(${transform.x}px, ${transform.y}px) rotate(${transform.rotation}deg) scale(${transform.scale})`,
        transformOrigin: origin,
      }}
    >
      {enabled && (
        <div
          className="pointer-events-none absolute -bottom-5 left-0 z-30 flex items-center gap-1 rounded-full bg-sky-600/95 text-white px-2 py-0.5 text-[9px] font-mono-num font-semibold whitespace-nowrap shadow-md"
        >
          <Move className="w-2.5 h-2.5" />
          <span>
            {label} · {Math.round(transform.x)},{Math.round(transform.y)} ·{' '}
            {transform.scale.toFixed(2)}x{snapGridSize > 0 ? ` · ${snapGridSize}px` : ''}
          </span>
        </div>
      )}

      {children}

      {enabled && (
        <button
          type="button"
          onPointerDown={handleResizeDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          aria-label={`Resize ${label}`}
          title={`Drag to resize ${label}`}
          className="absolute -bottom-2.5 -right-2.5 z-30 w-5 h-5 rounded-full bg-sky-600 text-white border-2 border-white shadow-md flex items-center justify-center cursor-nwse-resize"
        >
          <Maximize2 className="w-2.5 h-2.5" />
        </button>
      )}
    </div>
  );
};

interface SortableA4SectionWrapperProps {
  id: A4SectionId;
  enabled: boolean;
  index: number;
  total: number;
  onMove: (delta: -1 | 1) => void;
  children: React.ReactNode;
}

const SortableA4SectionWrapper: React.FC<SortableA4SectionWrapperProps> = ({
  id,
  enabled,
  index,
  total,
  onMove,
  children,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled: !enabled,
  });

  if (!enabled) {
    return <>{children}</>;
  }

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 25 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`relative group/section rounded-xl pt-3.5 mt-1 transition-all ${
        isDragging
          ? 'ring-2 ring-sky-500 bg-sky-50/40 shadow-lg'
          : 'ring-1 ring-sky-300/45 hover:ring-sky-500/80'
      }`}
    >
      <div className="absolute -top-2.5 right-2 z-20 flex items-center gap-1 rounded-full bg-white/95 border border-sky-400/60 shadow-sm px-2 py-0.5 text-[9px] font-semibold text-sky-800">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Drag section ${A4_SECTION_META[id].label}`}
          className="flex items-center gap-1 cursor-grab active:cursor-grabbing touch-none"
        >
          <GripVertical className="w-2.5 h-2.5 text-sky-600" />
          <span>{A4_SECTION_META[id].label}</span>
        </button>
        <button
          type="button"
          disabled={index === 0}
          onClick={() => onMove(-1)}
          aria-label={`Move ${A4_SECTION_META[id].label} up`}
          className="p-0.5 hover:text-sky-600 disabled:opacity-30 cursor-pointer"
        >
          <ArrowUp className="w-2.5 h-2.5" />
        </button>
        <button
          type="button"
          disabled={index === total - 1}
          onClick={() => onMove(1)}
          aria-label={`Move ${A4_SECTION_META[id].label} down`}
          className="p-0.5 hover:text-sky-600 disabled:opacity-30 cursor-pointer"
        >
          <ArrowDown className="w-2.5 h-2.5" />
        </button>
      </div>
      {children}
    </div>
  );
};

export const QuotationPreviewA4: React.FC<QuotationPreviewA4Props> = ({
  quotation,
  preset,
  pdfBranding,
  publicShareUrl,
  qrDarkColor = '#0369a1',
  qrErrorCorrectionLevel = 'Q',
  qrLogoStyle = 'classic',
  forceShowThumbnails,
  elementId = 'quotation-a4-preview',
  interactiveDragMode = false,
  previewScale = 1,
  snapGridSize = 0,
  onUpdateElementTransform,
  onReorderSections,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const authenticityFingerprint = useMemo(
    () => computeAuthenticityFingerprint(quotation, quotation.publicShareId || quotation.id),
    [quotation]
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
  );

  const sectionSnapModifiers = useMemo(
    () => (snapGridSize > 0 ? [createSnapToGridModifier(snapGridSize, true)] : []),
    [snapGridSize]
  );

  const mergedConfig: PresetLayoutConfig = useMemo(() => {
    const baseLogo = preset.config?.logoTransform || { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
    const baseWatermark = preset.config?.watermarkTransform || { x: 0, y: 0, scale: 1, rotation: -24, opacity: 0.08 };
    const baseBorder = preset.config?.bottomBorderTransform || { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
    const baseSeal = preset.config?.sealTransform || { x: 0, y: 0, scale: 1, rotation: 0, opacity: 0.92 };
    return {
      ...preset.config,
      ...(quotation.payload.presetOverrides || {}),
      logoTransform: {
        ...baseLogo,
        ...(quotation.payload.presetOverrides?.logoTransform || {}),
      },
      watermarkTransform: {
        ...baseWatermark,
        ...(quotation.payload.presetOverrides?.watermarkTransform || {}),
      },
      bottomBorderTransform: {
        ...baseBorder,
        ...(quotation.payload.presetOverrides?.bottomBorderTransform || {}),
      },
      sealTransform: {
        ...baseSeal,
        ...(quotation.payload.presetOverrides?.sealTransform || {}),
      },
      sectionLabels: {
        ...DEFAULT_SECTION_LABELS,
        ...(preset.config?.sectionLabels || {}),
        ...(quotation.payload.presetOverrides?.sectionLabels || {}),
      },
    };
  }, [preset.config, quotation.payload.presetOverrides]);

  const sectionOrder = useMemo(
    () => normalizeSectionOrder(mergedConfig.sectionOrder, DEFAULT_A4_SECTION_ORDER),
    [mergedConfig.sectionOrder]
  );

  const labels = useMemo(
    () => ({ ...DEFAULT_SECTION_LABELS, ...(mergedConfig.sectionLabels || {}) }),
    [mergedConfig.sectionLabels]
  );

  const totals = useMemo(
    () => calculateQuotationTotals(quotation.payload, quotation.exchangeRate),
    [quotation.payload, quotation.exchangeRate]
  );

  const showThumbnails =
    forceShowThumbnails !== undefined
      ? forceShowThumbnails
      : mergedConfig.showProductThumbnails;

  const activeDocumentMode = resolveDocumentMode(
    quotation.payload.documentMode,
    preset,
    quotation
  );
  const isNoteMode = activeDocumentMode === 'note';
  const isInvoiceMode = activeDocumentMode === 'invoice';
  const isDeliveryNote = isDeliveryNoteDocument(quotation);

  const [originVersion, setOriginVersion] = useState(0);
  useEffect(() => {
    return subscribePublicShareOriginChanges(() => {
      setOriginVersion((v) => v + 1);
    });
  }, []);

  const qrTargetUrl = useMemo(() => {
    void originVersion;
    if (mergedConfig.customQrUrl?.trim()) return mergedConfig.customQrUrl.trim();
    if (publicShareUrl) return publicShareUrl;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const shareId = quotation.publicShareId || quotation.id;
    return buildPublicShareUrl(origin, shareId, activeDocumentMode);
  }, [
    originVersion,
    mergedConfig.customQrUrl,
    publicShareUrl,
    quotation.publicShareId,
    quotation.id,
    activeDocumentMode,
  ]);

  const effectiveQrLogoUrl =
    mergedConfig.logoUrl || pdfBranding.defaultLogoUrl || OFFICIAL_WINGS_LOGO_PATH;
  const effectiveQrMonogram = (
    quotation.payload.companyName ||
    pdfBranding.companyName ||
    'W'
  )
    .trim()
    .slice(0, 2);

  useEffect(() => {
    if (!mergedConfig.showQrCodeFooter) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    renderBrandedQrDataUrl({
      url: qrTargetUrl,
      width: 280,
      darkColor: qrDarkColor || '#0369a1',
      lightColor: '#ffffff',
      errorCorrectionLevel: qrErrorCorrectionLevel || 'Q',
      logoStyle: qrLogoStyle,
      logoUrl: effectiveQrLogoUrl,
      monogram: effectiveQrMonogram,
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [
    mergedConfig.showQrCodeFooter,
    qrTargetUrl,
    qrDarkColor,
    qrErrorCorrectionLevel,
    qrLogoStyle,
    effectiveQrLogoUrl,
    effectiveQrMonogram,
  ]);

  const accent = mergedConfig.accentColorOverride || preset.accentColor || '#0284c7';
  const secondary = mergedConfig.secondaryColorOverride || preset.secondaryColor || '#0c4a6e';
  const tableHeaderBg = mergedConfig.tableHeaderBgOverride || secondary;
  const paperBg = mergedConfig.paperBgColor || '#ffffff';
  const inkColor = mergedConfig.textColorOverride || '#0f172a';
  const baseTScale = Math.min(1.2, Math.max(0.85, mergedConfig.typographyScale || 1));
  const horizontalPadPx = Math.min(56, Math.max(16, mergedConfig.paperPaddingPx ?? 40));

  const resolvedCertBadge = useMemo(
    () => resolveCertificateBadge(mergedConfig, pdfBranding.customHeaderText),
    [mergedConfig, pdfBranding.customHeaderText]
  );

  const companyName =
    quotation.payload.companyName ||
    mergedConfig.companyNameOverride ||
    pdfBranding.companyName;
  const companyAddress =
    quotation.payload.companyAddress ||
    mergedConfig.companyAddressOverride ||
    pdfBranding.companyAddress;
  const companyPhone =
    quotation.payload.companyPhone ||
    mergedConfig.companyPhoneOverride ||
    pdfBranding.companyPhone;
  const companyEmail =
    quotation.payload.companyEmail ||
    mergedConfig.companyEmailOverride ||
    pdfBranding.companyEmail;
  const companyTax =
    quotation.payload.companyTaxNumber ||
    mergedConfig.companyTaxOverride ||
    pdfBranding.taxNumber;

  const logoSrc =
    mergedConfig.logoUrl || pdfBranding.defaultLogoUrl || OFFICIAL_WINGS_LOGO_PATH;

  const resolvedBottomBorderImage =
    mergedConfig.bottomBorderImageUrl || OFFICIAL_WINGS_BOTTOM_BORDER_PATH;

  const bottomBorderHeight = mergedConfig.showBottomBorder
    ? Math.max(36, mergedConfig.bottomBorderHeightPx || 68)
    : 0;

  const topPaddingPx = mergedConfig.emptyLetterheadMode
    ? Math.round((mergedConfig.letterheadTopPaddingMm || 44) * 3.78)
    : 34;
  const bottomPaddingPx = mergedConfig.emptyLetterheadMode
    ? Math.max(bottomBorderHeight + 24, Math.round((mergedConfig.letterheadBottomPaddingMm || 28) * 3.78))
    : bottomBorderHeight + 26;

  const fontStack =
    mergedConfig.fontFamily === 'serif'
      ? "Georgia, 'Times New Roman', serif"
      : mergedConfig.fontFamily === 'mono'
        ? "'JetBrains Mono', ui-monospace, monospace"
        : "'Plus Jakarta Sans', system-ui, sans-serif";

  const tableStyle = mergedConfig.tableStyle || 'modern';

  const sig = quotation.payload.signature || {
    mode: 'none' as const,
    drawnDataUrl: '',
    uploadedDataUrl: '',
    signerName: '',
    signerTitle: '',
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  };
  const sigTransform = sig.transform || { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
  const sealTransform = mergedConfig.sealTransform || { x: 0, y: 0, scale: 1, rotation: 0, opacity: 0.92 };
  const showDrawn = (sig.mode === 'drawn' || sig.mode === 'both') && Boolean(sig.drawnDataUrl);
  const showUploaded =
    (sig.mode === 'uploaded' || sig.mode === 'both') && Boolean(sig.uploadedDataUrl);
  const paperFrameStyle = mergedConfig.paperFrameStyle || 'none';
  const cornerStyle = mergedConfig.cornerStyle || 'rounded';
  const rawItemVis = resolveItemVisibility(
    { ...mergedConfig, showProductThumbnails: showThumbnails },
    activeDocumentMode
  );
  const itemVis = isDeliveryNote
    ? {
        ...rawItemVis,
        showItemUnitPrice: false,
        showDiscountColumn: false,
        showItemLineTotal: false,
        showFinancialSummary: false,
        showSkuColumn: true,
        showItemDescription: true,
        showItemQuantity: true,
      }
    : rawItemVis;
  const textAlignClass = resolveTextAlignmentClass(mergedConfig.textAlignment);
  const noticeTypo = resolveNoticeTypographyClasses(
    mergedConfig.noticeLineSpacing || 'comfortable',
    mergedConfig.layoutDensity || 'balanced'
  );
  const showCompanyContact = mergedConfig.showCompanyContactHeader !== false;
  const showClientBlock = mergedConfig.showClientAddressBlock !== false;
  const showSpecsRow = mergedConfig.showCommercialSpecsRow !== false;
  const showNotesBlock = mergedConfig.showNotesBlock !== false;
  const showNoticeRecipient = mergedConfig.showNoticeRecipientBlock !== false;
  const noticeSubjectStyle = mergedConfig.noticeSubjectStyle || 'accent-left';
  const noticeCategoryBadge = (mergedConfig.noticeCategoryBadge || '').trim();
  const noticeItemsLayout = mergedConfig.noticeItemsLayout || 'cards';
  const invoiceStamp = mergedConfig.invoicePaymentStamp || 'none';
  const showHeaderCurrency = shouldShowHeaderCurrency(
    activeDocumentMode,
    itemVis,
    quotation.payload.lineItems.length
  );
  const cardRadiusClass =
    cornerStyle === 'sharp' ? 'rounded-none' : cornerStyle === 'pill-headers' ? 'rounded-2xl' : 'rounded-xl';
  const bankDetails = quotation.payload.bankDetails;
  const hasBankContent = Boolean(
    bankDetails &&
      (bankDetails.bankName || bankDetails.accountName || bankDetails.accountNumber || bankDetails.branchName)
  );
  const metadataBadges: Array<{ label: string; value: string; mono?: boolean }> = isInvoiceMode
    ? [
        ...(quotation.payload.showPoNumberOnInvoice !== false &&
        (quotation.payload.invoicePoNumber || quotation.payload.referencePoNumber)
          ? [
              {
                label: 'PO Number',
                value:
                  quotation.payload.invoicePoNumber ||
                  quotation.payload.referencePoNumber ||
                  '',
                mono: true,
              },
            ]
          : []),
        ...(quotation.payload.customFields || [])
          .filter((cf) => cf && cf.label?.trim() && cf.value?.trim())
          .map((cf) => ({ label: cf.label.trim(), value: cf.value.trim() })),
      ]
    : [
        ...(quotation.payload.referencePoNumber
          ? [{ label: 'PO / Reference #', value: quotation.payload.referencePoNumber, mono: true }]
          : []),
        ...(quotation.payload.incoterms
          ? [{ label: 'Incoterms', value: quotation.payload.incoterms }]
          : []),
        ...(quotation.payload.deliveryLeadTime
          ? [{ label: 'Delivery Lead Time', value: quotation.payload.deliveryLeadTime }]
          : []),
        ...(quotation.payload.packingSpec
          ? [{ label: 'Packing Spec', value: quotation.payload.packingSpec }]
          : []),
        ...(quotation.payload.warrantyNote
          ? [{ label: 'Quality & Warranty', value: quotation.payload.warrantyNote }]
          : []),
        ...(quotation.payload.customFields || [])
          .filter((cf) => cf && cf.label?.trim() && cf.value?.trim())
          .map((cf) => ({ label: cf.label.trim(), value: cf.value.trim() })),
      ];

  // Auto-arranging pagination & adaptive density for commercial quotations
  const autoLayout = useMemo(
    () =>
      computeAutoLayoutMetrics(
        quotation.payload.lineItems,
        mergedConfig.layoutDensity || 'balanced',
        baseTScale,
        mergedConfig.autoArrangeLayout !== false,
        metadataBadges.length > 0,
        Boolean(mergedConfig.showBankDetails && hasBankContent)
      ),
    [
      quotation.payload.lineItems,
      mergedConfig.layoutDensity,
      baseTScale,
      mergedConfig.autoArrangeLayout,
      metadataBadges.length,
      mergedConfig.showBankDetails,
      hasBankContent,
    ]
  );

  const tScale = isNoteMode ? baseTScale : autoLayout.effectiveTypographyScale;
  const cellPadY = autoLayout.cellPadClass;
  const thumbDims = resolveProductThumbnailDimensions(
    mergedConfig.productThumbnailSize,
    tScale
  );

  // Multi-page pagination for standalone extended Note / Notice documents (dynamically calibrated to actual A4 Page 1 blocks)
  const notePages = useMemo(() => {
    if (!isNoteMode) return [];
    const usableWidthPx = 794 - horizontalPadPx * 2;
    const charsPerLine = Math.max(52, Math.floor(usableWidthPx / (7.2 * tScale)));
    const hasSubjectBanner = Boolean(quotation.payload.noteSubject || noticeCategoryBadge);
    const hasSalutation = Boolean(quotation.payload.noteSalutation?.trim());
    const spacingFactor =
      mergedConfig.noticeLineSpacing === 'compact'
        ? 1.08
        : mergedConfig.noticeLineSpacing === 'relaxed'
          ? 0.86
          : 1;
    const baseFirstPageLines =
      44 -
      (showNoticeRecipient ? 5 : 0) -
      (hasSubjectBanner ? 3 : 0) -
      (hasSalutation ? 1 : 0);
    const firstPageMaxLines = Math.max(
      14,
      Math.floor((baseFirstPageLines * spacingFactor) / tScale)
    );
    const continuationPageMaxLines = Math.max(
      20,
      Math.floor((48 * spacingFactor) / tScale)
    );
    const itemCount = quotation.payload.lineItems?.length || 0;
    const noticeItemsReserve = computeNoticeItemsReserveLines(
      itemCount,
      noticeItemsLayout,
      itemVis.showProductThumbnails,
      thumbDims.size
    );
    const signOffReserve = quotation.payload.noteSignOff?.trim() ? 1 : 0;
    const sigReserve =
      (mergedConfig.showSignatureBlock ? 4 : 2) + signOffReserve + noticeItemsReserve;
    return paginateNoteContent(
      quotation.payload.noteBody || quotation.payload.notes || '',
      {
        charsPerLine,
        firstPageMaxLines,
        continuationPageMaxLines,
        signatureReserveLines: sigReserve,
      }
    );
  }, [
    isNoteMode,
    horizontalPadPx,
    tScale,
    showNoticeRecipient,
    noticeCategoryBadge,
    noticeItemsLayout,
    itemVis.showProductThumbnails,
    thumbDims.size,
    mergedConfig.noticeLineSpacing,
    mergedConfig.showSignatureBlock,
    quotation.payload.noteSubject,
    quotation.payload.noteSalutation,
    quotation.payload.noteBody,
    quotation.payload.notes,
    quotation.payload.noteSignOff,
    quotation.payload.lineItems?.length,
  ]);

  const handleSectionDragEnd = (event: DragEndEvent) => {
    if (!onReorderSections) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    onReorderSections(
      reorderSectionList(sectionOrder, active.id as A4SectionId, over.id as A4SectionId)
    );
  };

  const renderSection = (sectionId: A4SectionId): React.ReactNode => {
    switch (sectionId) {
      case 'header':
        if (mergedConfig.emptyLetterheadMode) {
          return (
            <div className="flex items-end justify-between pb-4 mb-5 border-b border-slate-200">
              <div>
                <h1
                  className="font-display font-bold"
                  style={{ color: accent, fontSize: `${24 * tScale}px` }}
                >
                  {resolveDocumentDisplayTitle(
                    activeDocumentMode,
                    quotation.payload.title,
                    mergedConfig.documentTitle
                  )}
                </h1>
                {mergedConfig.showVatNumber && quotation.payload.vatEnabled && companyTax && (
                  <p
                    className="font-mono-num text-slate-600 mt-0.5"
                    style={{ fontSize: `${11 * tScale}px` }}
                  >
                    VAT / Tax Reg: {companyTax}
                  </p>
                )}
              </div>
              <div
                className="text-right font-mono-num text-slate-700 space-y-0.5"
                style={{ fontSize: `${12 * tScale}px` }}
              >
                {isInvoiceMode ? (
                  <>
                    <p className="font-semibold">Invoice #: {quotation.quoteNumber}</p>
                    <p>Invoice Date: {quotation.payload.issueDate}</p>
                    {quotation.payload.showDueDateOnInvoice !== false && (
                      <p>Due Date: {quotation.payload.invoiceDueDate || quotation.payload.validUntil}</p>
                    )}
                  </>
                ) : isNoteMode ? (
                  <>
                    <p className="font-semibold">
                      Note Ref #: {quotation.payload.noteReference || quotation.quoteNumber}
                    </p>
                    <p>Note Date: {quotation.payload.issueDate}</p>
                  </>
                ) : (
                  <>
                    <p className="font-semibold">Quote #: {quotation.quoteNumber}</p>
                    <p>Date: {quotation.payload.issueDate}</p>
                    <p>Valid Until: {quotation.payload.validUntil}</p>
                  </>
                )}
              </div>
            </div>
          );
        }

        return (
          <div
            className={`pb-6 mb-6 ${
              mergedConfig.headerBannerStyle === 'top-band'
                ? 'rounded-2xl p-6 text-white'
                : mergedConfig.headerBannerStyle === 'frosted-card'
                  ? 'rounded-2xl p-5 border border-sky-200/80 bg-sky-50/55'
                  : 'border-b-2'
            }`}
            style={{
              backgroundColor:
                mergedConfig.headerBannerStyle === 'top-band' ? secondary : undefined,
              borderColor:
                mergedConfig.headerBannerStyle === 'split' ||
                mergedConfig.headerBannerStyle === 'minimal-line'
                  ? accent
                  : undefined,
            }}
          >
            {resolvedCertBadge && (
              <p
                data-testid="a4-certificate-badge"
                className={`font-medium tracking-wider mb-3 ${
                  mergedConfig.headerBannerStyle === 'top-band' ? 'text-sky-200' : 'text-slate-500'
                }`}
                style={{ fontSize: `${10 * tScale}px` }}
              >
                {resolvedCertBadge}
              </p>
            )}

            <div className="flex items-start justify-between gap-6">
              <div className="flex items-start gap-4 max-w-[62%]">
                {mergedConfig.showLogo && logoSrc && (
                  <DraggableOverlayBox
                    label="Logo"
                    transform={mergedConfig.logoTransform}
                    enabled={interactiveDragMode}
                    previewScale={previewScale}
                    snapGridSize={snapGridSize}
                    origin="left center"
                    onChange={(next) => onUpdateElementTransform?.('logo', next)}
                    className="shrink-0"
                  >
                    <img
                      src={logoSrc}
                      alt={companyName}
                      referrerPolicy="no-referrer"
                      draggable={false}
                      className="h-16 w-auto max-w-[180px] object-contain"
                    />
                  </DraggableOverlayBox>
                )}

                <div className="min-w-0">
                  <h1
                    className="font-display font-bold tracking-tight leading-tight"
                    style={{
                      fontSize: `${20 * tScale}px`,
                      color:
                        mergedConfig.headerBannerStyle === 'top-band' ? '#ffffff' : secondary,
                    }}
                  >
                    {companyName}
                  </h1>
                  {showCompanyContact && companyAddress && (
                    <p
                      className={`mt-1 leading-snug ${
                        mergedConfig.headerBannerStyle === 'top-band'
                          ? 'text-sky-100/90'
                          : 'text-slate-600'
                      }`}
                      style={{ fontSize: `${11 * tScale}px` }}
                    >
                      {companyAddress}
                    </p>
                  )}
                  {showCompanyContact && (companyPhone || companyEmail) && (
                    <p
                      className={`mt-1 ${
                        mergedConfig.headerBannerStyle === 'top-band'
                          ? 'text-sky-100/90'
                          : 'text-slate-600'
                      }`}
                      style={{ fontSize: `${11 * tScale}px` }}
                    >
                      {[companyPhone, companyEmail].filter(Boolean).join('  ·  ')}
                    </p>
                  )}
                  {mergedConfig.showCompanyTaxDetails &&
                    mergedConfig.showVatNumber &&
                    quotation.payload.vatEnabled &&
                    companyTax && (
                      <p
                        className={`mt-1 font-mono-num font-medium ${
                          mergedConfig.headerBannerStyle === 'top-band'
                            ? 'text-sky-200'
                            : 'text-sky-800'
                        }`}
                        style={{ fontSize: `${11 * tScale}px` }}
                      >
                        VAT / Tax Reg: {companyTax}
                      </p>
                    )}
                </div>
              </div>

              <div className="text-right shrink-0">
                <div className="flex items-center justify-end gap-2">
                  {isInvoiceMode && invoiceStamp !== 'none' && (
                    <span
                      data-testid="a4-invoice-payment-stamp"
                      className={`px-2 py-0.5 rounded-md border-2 font-mono-num font-extrabold uppercase tracking-widest ${
                        invoiceStamp === 'PAID'
                          ? 'border-emerald-600 text-emerald-700 bg-emerald-50/90'
                          : invoiceStamp === 'OVERDUE'
                            ? 'border-rose-600 text-rose-700 bg-rose-50/90'
                            : invoiceStamp === 'PARTIAL'
                              ? 'border-amber-600 text-amber-800 bg-amber-50/90'
                              : invoiceStamp === 'PROFORMA'
                                ? 'border-sky-600 text-sky-700 bg-sky-50/90'
                                : 'border-slate-600 text-slate-700 bg-slate-100/90'
                      }`}
                      style={{ fontSize: `${10 * tScale}px` }}
                    >
                      {invoiceStamp}
                    </span>
                  )}
                  <div
                    className="font-display font-bold tracking-tight"
                    style={{
                      fontSize: `${24 * tScale}px`,
                      color: mergedConfig.headerBannerStyle === 'top-band' ? '#7dd3fc' : accent,
                    }}
                  >
                    {resolveDocumentDisplayTitle(
                      activeDocumentMode,
                      quotation.payload.title,
                      mergedConfig.documentTitle
                    )}
                  </div>
                </div>
                <div
                  className={`mt-2 space-y-0.5 font-mono-num ${
                    mergedConfig.headerBannerStyle === 'top-band'
                      ? 'text-sky-100'
                      : 'text-slate-700'
                  }`}
                  style={{ fontSize: `${12 * tScale}px` }}
                >
                  {isInvoiceMode ? (
                    <>
                      <p>
                        <span className="opacity-70">Invoice #: </span>
                        <span className="font-semibold">{quotation.quoteNumber}</span>
                      </p>
                      <p>
                        <span className="opacity-70">Invoice Date: </span>
                        <span>{quotation.payload.issueDate}</span>
                      </p>
                      {quotation.payload.showDueDateOnInvoice !== false && (
                        <p
                          data-testid="a4-invoice-due-date"
                          className={
                            mergedConfig.showInvoiceDueHighlight
                              ? 'inline-block mt-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 font-semibold'
                              : ''
                          }
                        >
                          <span className={mergedConfig.showInvoiceDueHighlight ? '' : 'opacity-70'}>
                            Due Date:{' '}
                          </span>
                          <span>{quotation.payload.invoiceDueDate || quotation.payload.validUntil}</span>
                        </p>
                      )}
                      {showHeaderCurrency && (
                        <p>
                          <span className="opacity-70">Currency: </span>
                          <span className="font-semibold">{quotation.currency}</span>
                        </p>
                      )}
                    </>
                  ) : isNoteMode ? (
                    <>
                      <p>
                        <span className="opacity-70">Note Ref #: </span>
                        <span className="font-semibold">
                          {quotation.payload.noteReference || quotation.quoteNumber}
                        </span>
                      </p>
                      <p>
                        <span className="opacity-70">Note Date: </span>
                        <span>{quotation.payload.issueDate}</span>
                      </p>
                      {showHeaderCurrency && (
                        <p>
                          <span className="opacity-70">Currency: </span>
                          <span className="font-semibold">{quotation.currency}</span>
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <p>
                        <span className="opacity-70">Quote #: </span>
                        <span className="font-semibold">{quotation.quoteNumber}</span>
                      </p>
                      <p>
                        <span className="opacity-70">Date: </span>
                        <span>{quotation.payload.issueDate}</span>
                      </p>
                      <p
                        data-testid="a4-quote-validity-badge"
                        className={
                          mergedConfig.showQuoteValidityBadge
                            ? 'inline-block mt-1 px-2 py-0.5 rounded-md border font-semibold'
                            : ''
                        }
                        style={
                          mergedConfig.showQuoteValidityBadge
                            ? {
                                backgroundColor: `${accent}18`,
                                borderColor: `${accent}66`,
                                color:
                                  mergedConfig.headerBannerStyle === 'top-band'
                                    ? '#e0f2fe'
                                    : secondary,
                              }
                            : undefined
                        }
                      >
                        <span className={mergedConfig.showQuoteValidityBadge ? '' : 'opacity-70'}>
                          Valid Until:{' '}
                        </span>
                        <span>{quotation.payload.validUntil}</span>
                      </p>
                      {showHeaderCurrency && (
                        <p>
                          <span className="opacity-70">Currency: </span>
                          <span className="font-semibold">{quotation.currency}</span>
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        );

      case 'client':
        if (!showClientBlock) return null;
        return (
          <div
            className={`grid grid-cols-2 gap-6 mb-5 p-4 ${cardRadiusClass} bg-slate-50/90 border border-slate-200/80`}
          >
            <div>
              <p
                className="font-semibold tracking-wide mb-1.5"
                style={{ color: accent, fontSize: `${11 * tScale}px` }}
              >
                {isInvoiceMode && labels.preparedFor === DEFAULT_SECTION_LABELS.preparedFor
                  ? 'BILL TO'
                  : labels.preparedFor}
              </p>
              <p
                className="font-display font-bold"
                style={{ color: inkColor, fontSize: `${14 * tScale}px` }}
              >
                {quotation.payload.customerName || 'Client / Business Name'}
              </p>
              {quotation.payload.customerContact && (
                <p className="text-slate-700 mt-0.5" style={{ fontSize: `${12 * tScale}px` }}>
                  Attn: {quotation.payload.customerContact}
                </p>
              )}
              {quotation.payload.customerAddress && (
                <p
                  className="text-slate-600 mt-0.5 leading-snug"
                  style={{ fontSize: `${12 * tScale}px` }}
                >
                  {quotation.payload.customerAddress}
                </p>
              )}
            </div>
            <div
              className="text-right text-slate-600 space-y-1"
              style={{ fontSize: `${12 * tScale}px` }}
            >
              <p
                className="font-semibold tracking-wide mb-1.5"
                style={{ color: accent, fontSize: `${11 * tScale}px` }}
              >
                {labels.clientContact}
              </p>
              {quotation.payload.customerEmail && <p>{quotation.payload.customerEmail}</p>}
              {quotation.payload.customerPhone && (
                <p className="font-mono-num">{quotation.payload.customerPhone}</p>
              )}
              {mergedConfig.showVatNumber &&
                quotation.payload.vatEnabled &&
                quotation.payload.customerTaxNumber && (
                  <p className="font-mono-num font-medium" style={{ color: inkColor }}>
                    Client VAT/Tax: {quotation.payload.customerTaxNumber}
                  </p>
                )}
            </div>
          </div>
        );

      case 'specs':
        if (!showSpecsRow || metadataBadges.length === 0) return null;
        return (
          <div className="grid grid-cols-3 gap-2.5 mb-5">
            {metadataBadges.map((badge, i) => (
              <div
                key={`${badge.label}-${i}`}
                className={`px-3 py-2 ${cardRadiusClass} bg-slate-50 border border-slate-200/80`}
              >
                <p
                  className="font-semibold uppercase tracking-wider"
                  style={{ color: accent, fontSize: `${10 * tScale}px` }}
                >
                  {badge.label}
                </p>
                <p
                  className={`mt-0.5 ${badge.mono ? 'font-mono-num font-semibold' : 'font-medium'}`}
                  style={{ color: inkColor, fontSize: `${12 * tScale}px` }}
                >
                  {badge.value}
                </p>
              </div>
            ))}
          </div>
        );

      case 'items':
        return renderItemsTable(quotation.payload.lineItems, 0);

      case 'totals': {
        const hasNotes = showNotesBlock && Boolean(quotation.payload.notes);
        const hasTerms =
          mergedConfig.showPaymentTerms &&
          Boolean(quotation.payload.paymentTerms || mergedConfig.paymentTerms);
        const hasPreparedBy =
          mergedConfig.showPreparedBy &&
          Boolean(quotation.payload.preparedByName || quotation.payload.preparedByPhone);

        if (!itemVis.showFinancialSummary && !hasNotes && !hasTerms && !hasPreparedBy) {
          return null;
        }

        return (
          <div className="grid grid-cols-12 gap-6 items-start mb-5">
            <div
              className={`${
                itemVis.showFinancialSummary ? 'col-span-7' : hasPreparedBy ? 'col-span-8' : 'col-span-12'
              } space-y-3`}
            >
              {hasNotes && (
                <div className={`p-3.5 ${cardRadiusClass} bg-slate-50 border border-slate-200/80`}>
                  <p
                    className="font-semibold mb-1"
                    style={{ color: accent, fontSize: `${11 * tScale}px` }}
                  >
                    {labels.notes}
                  </p>
                  <p
                    className="text-slate-600 leading-relaxed whitespace-pre-wrap"
                    style={{ fontSize: `${11 * tScale}px` }}
                  >
                    {quotation.payload.notes}
                  </p>
                </div>
              )}

              {hasTerms && (
                <div className={`p-3.5 ${cardRadiusClass} bg-slate-50 border border-slate-200/80`}>
                  <p
                    className="font-semibold mb-1"
                    style={{ color: accent, fontSize: `${11 * tScale}px` }}
                  >
                    {labels.paymentTerms}
                  </p>
                  <p
                    className="text-slate-600 leading-relaxed"
                    style={{ fontSize: `${11 * tScale}px` }}
                  >
                    {quotation.payload.paymentTerms || mergedConfig.paymentTerms}
                  </p>
                </div>
              )}
            </div>

            {(itemVis.showFinancialSummary || hasPreparedBy) && (
              <div
                className={`${itemVis.showFinancialSummary ? 'col-span-5' : 'col-span-4'} space-y-2.5`}
              >
                {itemVis.showFinancialSummary && (
                  <>
                    <div
                      data-testid="a4-financial-summary-card"
                      className={`${cardRadiusClass} border border-slate-200 overflow-hidden bg-white`}
                    >
                      <div className="p-4 space-y-2" style={{ fontSize: `${12 * tScale}px` }}>
                        <div className="flex justify-between text-slate-600">
                          <span>{labels.subtotal}</span>
                          <span className="font-mono-num font-medium" style={{ color: inkColor }}>
                            {formatMoney(totals.subtotalDisplay, quotation.currency)}
                          </span>
                        </div>
                        {totals.globalDiscountDisplay > 0 && (
                          <div className="flex justify-between text-slate-600">
                            <span>Global Discount ({quotation.payload.globalDiscountPercent}%)</span>
                            <span className="font-mono-num text-emerald-700">
                              -{formatMoney(totals.globalDiscountDisplay, quotation.currency)}
                            </span>
                          </div>
                        )}
                        {quotation.payload.vatEnabled && (
                          <div className="flex justify-between text-slate-600">
                            <span>VAT / Tax ({quotation.payload.taxRatePercent}%)</span>
                            <span className="font-mono-num" style={{ color: inkColor }}>
                              {formatMoney(totals.taxAmountDisplay, quotation.currency)}
                            </span>
                          </div>
                        )}
                        {totals.freightDisplay > 0 && (
                          <div className="flex justify-between text-slate-600">
                            <span>Freight &amp; Logistics</span>
                            <span className="font-mono-num" style={{ color: inkColor }}>
                              {formatMoney(totals.freightDisplay, quotation.currency)}
                            </span>
                          </div>
                        )}
                      </div>
                      <div
                        className="px-4 py-3 text-white flex items-center justify-between"
                        style={{ backgroundColor: accent }}
                      >
                        <span className="font-semibold" style={{ fontSize: `${12 * tScale}px` }}>
                          {labels.netTotal} ({quotation.currency})
                        </span>
                        <span className="font-mono-num font-bold" style={{ fontSize: `${16 * tScale}px` }}>
                          {formatMoney(totals.grandTotalDisplay, quotation.currency)}
                        </span>
                      </div>
                    </div>

                    {mergedConfig.showTotalInWords && (
                      <div
                        data-testid="a4-amount-in-words"
                        className={`px-3.5 py-2 ${cardRadiusClass} bg-slate-50 border border-slate-200/80 text-slate-700 leading-snug`}
                        style={{ fontSize: `${10.5 * tScale}px` }}
                      >
                        <span
                          className="font-semibold uppercase tracking-wider block mb-0.5"
                          style={{ color: accent, fontSize: `${9.5 * tScale}px` }}
                        >
                          {labels.amountInWords}
                        </span>
                        <span className="italic">
                          {amountToWords(totals.grandTotalDisplay, quotation.currency)}
                        </span>
                      </div>
                    )}
                  </>
                )}

                {hasPreparedBy && (
                  <div
                    className={`px-3.5 py-2 ${cardRadiusClass} bg-slate-50 border border-slate-200/80 text-slate-700`}
                    style={{ fontSize: `${10.5 * tScale}px` }}
                  >
                    <span
                      className="font-semibold uppercase tracking-wider block"
                      style={{ color: accent, fontSize: `${9.5 * tScale}px` }}
                    >
                      {labels.salesRep}
                    </span>
                    <p className="font-semibold mt-0.5" style={{ color: inkColor }}>
                      {quotation.payload.preparedByName || 'Wings Sales Desk'}
                    </p>
                    {quotation.payload.preparedByPhone && (
                      <p className="font-mono-num text-slate-500">
                        {quotation.payload.preparedByPhone}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      }

      case 'bank':
        if (isDeliveryNote || !mergedConfig.showBankDetails || !hasBankContent || !bankDetails) return null;
        return (
          <div
            data-testid="a4-bank-details"
            className={`p-3.5 mb-5 ${cardRadiusClass} bg-slate-50 border border-slate-200/80`}
          >
            <p
              className="font-semibold mb-1.5"
              style={{ color: accent, fontSize: `${11 * tScale}px` }}
            >
              {labels.bankDetails}
            </p>
            <div
              className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1 text-slate-700"
              style={{ fontSize: `${10.5 * tScale}px` }}
            >
              {bankDetails.bankName && (
                <p>
                  <span className="text-slate-500">Bank: </span>
                  <span className="font-semibold">{bankDetails.bankName}</span>
                </p>
              )}
              {bankDetails.branchName && (
                <p>
                  <span className="text-slate-500">Branch: </span>
                  <span>{bankDetails.branchName}</span>
                </p>
              )}
              {bankDetails.accountName && (
                <p>
                  <span className="text-slate-500">Account Name: </span>
                  <span className="font-medium">{bankDetails.accountName}</span>
                </p>
              )}
              {bankDetails.accountNumber && (
                <p className="font-mono-num">
                  <span className="text-slate-500 font-sans">Account #: </span>
                  <span className="font-semibold">{bankDetails.accountNumber}</span>
                </p>
              )}
              {bankDetails.swiftCode && (
                <p className="font-mono-num">
                  <span className="text-slate-500 font-sans">SWIFT / BIC: </span>
                  <span>{bankDetails.swiftCode}</span>
                </p>
              )}
            </div>
          </div>
        );

      case 'signature': {
        const showClientAcceptance =
          !isInvoiceMode &&
          !isNoteMode &&
          !isDeliveryNote &&
          (Boolean(mergedConfig.showQuoteAcceptanceBox) || Boolean(quotation.clientApproval?.approved));
        if (!mergedConfig.showSignatureBlock && !showClientAcceptance && !isDeliveryNote) return null;
        return (
          <div className="pt-4 mb-4 border-t border-slate-200/90 flex items-end justify-between gap-6">
            {mergedConfig.showSignatureBlock && (
              <div className="max-w-md flex-1">
                <p
                  className="font-semibold uppercase tracking-wider mb-1"
                  style={{ color: accent, fontSize: `${9.5 * tScale}px` }}
                >
                  {isDeliveryNote ? 'DISPATCHED BY' : labels.authorizedSignature}
                </p>
                <div className="min-h-[68px] flex items-end gap-4 pb-2">
                  {(showDrawn || showUploaded) && (
                    <DraggableOverlayBox
                      label="Signature"
                      transform={sigTransform}
                      enabled={interactiveDragMode}
                      previewScale={previewScale}
                      snapGridSize={snapGridSize}
                      onChange={(next) => onUpdateElementTransform?.('signature', next)}
                      className="flex items-end gap-3"
                    >
                      {showDrawn && (
                        <img
                          src={sig.drawnDataUrl}
                          alt="Digital Signature"
                          draggable={false}
                          className="h-14 max-w-[160px] object-contain"
                        />
                      )}
                      {showUploaded && (
                        <img
                          src={sig.uploadedDataUrl}
                          alt="Authorized PNG Signature"
                          draggable={false}
                          className="h-14 max-w-[160px] object-contain"
                        />
                      )}
                    </DraggableOverlayBox>
                  )}

                  {mergedConfig.showOfficialSeal && (
                    <DraggableOverlayBox
                      label="Company Seal"
                      transform={sealTransform}
                      enabled={interactiveDragMode}
                      previewScale={previewScale}
                      snapGridSize={snapGridSize}
                      onChange={(next) => onUpdateElementTransform?.('seal', next)}
                      className="ml-2 shrink-0 flex items-center justify-center"
                    >
                      {mergedConfig.sealImageUrl ? (
                        <img
                          src={mergedConfig.sealImageUrl}
                          alt="Official Company Seal"
                          referrerPolicy="no-referrer"
                          draggable={false}
                          className="h-16 w-16 object-contain"
                        />
                      ) : (
                        <div
                          className="h-14 w-14 rounded-full border-2 border-dashed flex flex-col items-center justify-center text-[7px] font-bold uppercase tracking-wider text-center leading-tight px-1"
                          style={{ borderColor: accent, color: secondary }}
                        >
                          <span>OFFICIAL</span>
                          <span>SEAL</span>
                        </div>
                      )}
                    </DraggableOverlayBox>
                  )}
                </div>
                <div className="border-t border-slate-400 pt-1.5">
                  <p className="font-semibold" style={{ color: inkColor, fontSize: `${12 * tScale}px` }}>
                    {sig.signerName || 'Authorized Signatory'}
                  </p>
                  <p className="text-slate-500" style={{ fontSize: `${11 * tScale}px` }}>
                    {sig.signerTitle || companyName}
                  </p>
                </div>
              </div>
            )}

            {isDeliveryNote && (
              <div
                data-testid="a4-delivery-received-box"
                className={`w-[295px] shrink-0 p-3.5 ${cardRadiusClass} bg-slate-50/90 border border-slate-300/90 text-left`}
              >
                <p
                  className="font-semibold uppercase tracking-wider mb-1"
                  style={{ color: accent, fontSize: `${9.5 * tScale}px` }}
                >
                  RECEIVED IN GOOD CONDITION
                </p>
                <p className="text-slate-500 leading-snug mb-6" style={{ fontSize: `${9.5 * tScale}px` }}>
                  All items listed above have been inspected and received in good order and condition.
                </p>
                <div
                  className="border-t border-slate-400 pt-1.5 flex items-center justify-between gap-2 text-slate-600"
                  style={{ fontSize: `${10 * tScale}px` }}
                >
                  <span>Receiver Name &amp; Signature</span>
                  <span className="font-mono-num">Date / Stamp</span>
                </div>
              </div>
            )}

            {showClientAcceptance && (
              <div
                data-testid="a4-quote-acceptance-box"
                className={`w-[270px] shrink-0 p-3.5 ${cardRadiusClass} bg-slate-50/90 border border-slate-200/90 text-left`}
              >
                <p
                  className="font-semibold uppercase tracking-wider mb-1"
                  style={{ color: accent, fontSize: `${9.5 * tScale}px` }}
                >
                  {quotation.clientApproval?.approved
                    ? 'CLIENT DIGITALLY APPROVED'
                    : 'CLIENT ACCEPTANCE & PO SIGN-OFF'}
                </p>
                {quotation.clientApproval?.approved ? (
                  <>
                    <div className="min-h-[46px] flex items-end pb-1.5">
                      {quotation.clientApproval.signatureDataUrl && (
                        <img
                          src={quotation.clientApproval.signatureDataUrl}
                          alt={`Client signature: ${quotation.clientApproval.signerName}`}
                          className="h-11 max-w-[160px] object-contain"
                        />
                      )}
                    </div>
                    <div
                      className="border-t border-slate-400 pt-1.5 text-slate-700"
                      style={{ fontSize: `${10 * tScale}px` }}
                    >
                      <p className="font-semibold truncate">{quotation.clientApproval.signerName}</p>
                      <p className="text-slate-500 font-mono-num" style={{ fontSize: `${9 * tScale}px` }}>
                        {quotation.clientApproval.signerTitle
                          ? `${quotation.clientApproval.signerTitle} · `
                          : ''}
                        {new Date(quotation.clientApproval.approvedAt).toLocaleDateString()}
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-slate-500 leading-snug mb-6" style={{ fontSize: `${9.5 * tScale}px` }}>
                      Confirmed &amp; approved as per terms above.
                    </p>
                    <div className="border-t border-slate-400 pt-1.5 flex items-center justify-between gap-2 text-slate-600" style={{ fontSize: `${10 * tScale}px` }}>
                      <span>Authorized Signature</span>
                      <span className="font-mono-num">Date / PO #</span>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        );
      }

      case 'footer': {
        const footerText = resolveDocumentFooterDisclaimer({
          mode: activeDocumentMode,
          showFooterDisclaimer: Boolean(mergedConfig.showFooterDisclaimer),
          payloadFooterDisclaimer: quotation.payload.footerDisclaimer,
          presetFooterDisclaimer: mergedConfig.footerDisclaimer,
          customFooterText: pdfBranding.customFooterText,
        });
        const hasQr = mergedConfig.showQrCodeFooter && Boolean(qrDataUrl);
        const showRemittance = isInvoiceMode && Boolean(mergedConfig.showInvoiceRemittanceStrip);
        if (!footerText && !hasQr && !showRemittance) return null;

        return (
          <div className="space-y-3 pt-2">
            {(footerText || hasQr) && (
              <div className="flex items-end justify-between gap-6">
                <div className="flex-1 min-w-0">
                  {footerText && (
                    <p
                      className="text-slate-500 leading-relaxed max-w-lg"
                      style={{ fontSize: `${10 * tScale}px` }}
                    >
                      {footerText}
                    </p>
                  )}
                </div>

                {hasQr && (
                  <div
                    data-testid="a4-qr-code-card"
                    data-qr-logo-style={qrLogoStyle}
                    className="shrink-0 rounded-2xl bg-white border border-slate-200/90 shadow-[0_6px_18px_-6px_rgba(3,105,161,0.22)] px-3 pt-2.5 pb-2 flex flex-col items-center"
                  >
                    <img
                      src={qrDataUrl}
                      alt={resolveDynamicQrLabel(mergedConfig.qrLabel, activeDocumentMode)}
                      className="w-24 h-24 object-contain"
                    />
                    <span
                      data-testid="a4-qr-caption"
                      className="mt-1 text-[9.5px] font-semibold text-slate-600 tracking-tight"
                    >
                      {resolveDynamicQrLabel(mergedConfig.qrLabel, activeDocumentMode)}
                    </span>
                    <span
                      data-testid="a4-qr-fingerprint"
                      className="text-[8.5px] font-mono-num text-sky-700/90 tracking-wider"
                    >
                      {authenticityFingerprint}
                    </span>
                  </div>
                )}
              </div>
            )}

            {showRemittance && (
              <div
                data-testid="a4-invoice-remittance-strip"
                className={`mt-2 pt-3 border-t-2 border-dashed border-slate-300 text-left`}
              >
                <div
                  className={`p-3 ${cardRadiusClass} bg-slate-50/90 border border-slate-200/90 flex items-center justify-between gap-4`}
                  style={{ fontSize: `${10.5 * tScale}px` }}
                >
                  <div className="space-y-0.5">
                    <p
                      className="font-semibold uppercase tracking-wider"
                      style={{ color: accent, fontSize: `${9.5 * tScale}px` }}
                    >
                      REMITTANCE ADVICE SLIP · PLEASE QUOTE REFERENCE ON TRANSFER
                    </p>
                    <p className="text-slate-700">
                      <span className="font-semibold">{quotation.payload.customerName || 'Client'}</span>
                      {' · '}
                      <span className="font-mono-num">Invoice #{quotation.quoteNumber}</span>
                    </p>
                    {bankDetails?.accountNumber && (
                      <p className="text-slate-500 font-mono-num">
                        Payable to: {bankDetails.accountName || companyName} · {bankDetails.bankName}{' '}
                        ({bankDetails.accountNumber})
                      </p>
                    )}
                  </div>
                  {itemVis.hasAnyPriceColumn && (
                    <div className="text-right shrink-0">
                      <p className="text-slate-500 uppercase tracking-wider" style={{ fontSize: `${9 * tScale}px` }}>
                        Amount Remitted
                      </p>
                      <p
                        className="font-mono-num font-bold"
                        style={{ color: secondary, fontSize: `${13.5 * tScale}px` }}
                      >
                        {formatMoney(totals.grandTotalDisplay, quotation.currency)}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      }

      default:
        return null;
    }
  };

  const renderItemsTable = (
    itemsSlice: Quotation['payload']['lineItems'],
    startIndex: number
  ): React.ReactNode => {
    const qtyUnitHeading =
      itemVis.showItemQuantity && itemVis.showItemUnit
        ? 'Qty / Unit'
        : itemVis.showItemQuantity
          ? 'Qty'
          : 'Unit';

    return (
      <div
        data-testid="a4-items-table"
        data-show-price={String(itemVis.showItemUnitPrice)}
        data-show-qty={String(itemVis.showItemQuantity)}
        data-show-unit={String(itemVis.showItemUnit)}
        data-show-total={String(itemVis.showItemLineTotal)}
        data-show-desc={String(itemVis.showItemDescription)}
        data-thumbnail-size={thumbDims.size}
        className={`${cardRadiusClass} border border-slate-200 overflow-hidden ${autoLayout.sectionGapClass}`}
      >
        <table className="w-full text-left border-collapse">
          <thead>
            <tr
              className="text-white font-semibold"
              style={{ backgroundColor: tableHeaderBg, fontSize: `${11 * tScale}px` }}
            >
              {itemVis.showItemNumbers && <th className={`${cellPadY} px-3 w-10`}>#</th>}
              {itemVis.showProductThumbnails && (
                <th
                  className={`${cellPadY} px-2`}
                  style={{ width: `${thumbDims.tableColWidthPx}px` }}
                >
                  Image
                </th>
              )}
              <th className={`${cellPadY} px-3`}>Item &amp; Specification</th>
              {itemVis.showQtyOrUnitColumn && (
                <th className={`${cellPadY} px-3 text-right`}>{qtyUnitHeading}</th>
              )}
              {itemVis.showItemUnitPrice && (
                <th className={`${cellPadY} px-3 text-right`}>Unit Price</th>
              )}
              {itemVis.showDiscountColumn && (
                <th className={`${cellPadY} px-3 text-right`}>Disc.</th>
              )}
              {itemVis.showItemLineTotal && (
                <th className={`${cellPadY} px-3 text-right`}>Amount</th>
              )}
            </tr>
          </thead>
          <tbody
            className="divide-y divide-slate-200/80"
            style={{ fontSize: `${12 * tScale}px`, color: inkColor }}
          >
            {itemsSlice.length === 0 ? (
              <tr>
                <td
                  colSpan={itemVis.tableColumnCount}
                  className="py-8 text-center text-slate-400 italic"
                >
                  No line items added yet. Select items from your Catalog or add a custom row.
                </td>
              </tr>
            ) : (
              itemsSlice.map((item, idx) => {
                const activeTier = resolveActivePackageTier(quotation.payload);
                const included = isLineItemIncludedInTotals(item, activeTier);
                if (item.packageTier && activeTier && item.packageTier !== activeTier) {
                  return null;
                }
                const globalIdx = startIndex + idx;
                const line = calculateLineItemLkr(item);
                const unitDisplay = item.unitPriceLkr * quotation.exchangeRate;
                const lineNetDisplay = line.netLkr * quotation.exchangeRate;
                const showSkuText = itemVis.showSkuColumn && Boolean(item.sku);
                const showDescText = itemVis.showItemDescription && Boolean(item.description);
                return (
                  <tr
                    key={item.id}
                    className={`${!included ? 'opacity-50' : ''} ${
                      tableStyle === 'bordered'
                        ? 'bg-white [&>td]:border-r [&>td]:border-slate-200/80 [&>td:last-child]:border-r-0'
                        : tableStyle === 'striped'
                          ? idx % 2 === 1
                            ? 'bg-sky-50/75'
                            : 'bg-white'
                          : idx % 2 === 1
                            ? 'bg-slate-50/70'
                            : 'bg-white'
                    }`}
                  >
                    {itemVis.showItemNumbers && (
                      <td className={`${cellPadY} px-3 font-mono-num text-slate-500`}>
                        {globalIdx + 1}
                      </td>
                    )}
                    {itemVis.showProductThumbnails && (
                      <td
                        className="py-2 px-2 align-middle"
                        style={{ width: `${thumbDims.tableColWidthPx}px` }}
                      >
                        {item.imageDataUrl ? (
                          <img
                            src={item.imageDataUrl}
                            alt={item.name}
                            referrerPolicy="no-referrer"
                            className={`${thumbDims.radiusClass} object-contain bg-white border border-slate-200/90 p-0.5 shadow-[0_1px_2px_rgba(15,23,42,0.06)] shrink-0 block`}
                            style={{
                              width: `${thumbDims.scaledPx}px`,
                              height: `${thumbDims.scaledPx}px`,
                            }}
                          />
                        ) : (
                          <div
                            className={`${thumbDims.radiusClass} bg-slate-100 border border-slate-200 flex items-center justify-center text-[10px] text-slate-400 font-mono-num shrink-0`}
                            style={{
                              width: `${thumbDims.scaledPx}px`,
                              height: `${thumbDims.scaledPx}px`,
                            }}
                          >
                            SKU
                          </div>
                        )}
                      </td>
                    )}
                    <td className={`${cellPadY} px-3`}>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p
                          className={`font-semibold ${!included ? 'line-through text-slate-400' : ''}`}
                          style={included ? { color: inkColor } : undefined}
                        >
                          {item.name}
                        </p>
                        {item.packageTier && (
                          <span
                            className="px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-sky-100 text-sky-800 border border-sky-200"
                          >
                            {item.packageTier}
                          </span>
                        )}
                        {item.optional && (
                          <span
                            className={`px-1.5 py-0.5 rounded-full text-[9px] font-semibold border ${
                              included
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-100 text-slate-500 border-slate-200'
                            }`}
                          >
                            {included ? 'Optional · Included' : 'Optional · Excluded'}
                          </span>
                        )}
                      </div>
                      {(showSkuText || showDescText) && (
                        <p
                          className="text-slate-500 font-mono-num"
                          style={{ fontSize: `${10 * tScale}px` }}
                        >
                          {showSkuText ? item.sku : ''}
                          {showSkuText && showDescText ? ' · ' : ''}
                          {showDescText ? item.description : ''}
                        </p>
                      )}
                    </td>
                    {itemVis.showQtyOrUnitColumn && (
                      <td className={`${cellPadY} px-3 text-right font-mono-num whitespace-nowrap`}>
                        {formatItemQtyUnitDisplay(item.quantity, item.unit, itemVis)}
                        {itemVis.showItemQuantity && item.unitMultiplier > 1 && (
                          <span
                            className="block text-slate-400"
                            style={{ fontSize: `${10 * tScale}px` }}
                          >
                            ({item.quantity * item.unitMultiplier} base)
                          </span>
                        )}
                      </td>
                    )}
                    {itemVis.showItemUnitPrice && (
                      <td className={`${cellPadY} px-3 text-right font-mono-num whitespace-nowrap`}>
                        {formatMoney(unitDisplay, quotation.currency)}
                      </td>
                    )}
                    {itemVis.showDiscountColumn && (
                      <td className={`${cellPadY} px-3 text-right font-mono-num text-slate-600`}>
                        {item.discountPercent > 0 ? `${item.discountPercent}%` : '—'}
                      </td>
                    )}
                    {itemVis.showItemLineTotal && (
                      <td
                        className={`${cellPadY} px-3 text-right font-mono-num font-semibold whitespace-nowrap`}
                        style={included ? { color: inkColor } : undefined}
                      >
                        {included ? formatMoney(lineNetDisplay, quotation.currency) : 'Optional'}
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    );
  };

  const renderContinuationHeader = (_pageNumber: number, _totalPages: number) => (
    <div
      className="flex items-center justify-between pb-3 mb-5 border-b"
      style={{ borderColor: `${accent}55` }}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {mergedConfig.showLogo && logoSrc && !mergedConfig.emptyLetterheadMode && (
          <img
            src={logoSrc}
            alt={companyName}
            referrerPolicy="no-referrer"
            className="h-8 w-auto object-contain shrink-0"
          />
        )}
        <div className="min-w-0">
          <p
            className="font-display font-bold truncate"
            style={{ color: secondary, fontSize: `${13 * tScale}px` }}
          >
            {companyName}
          </p>
          <p className="text-slate-500 truncate" style={{ fontSize: `${10 * tScale}px` }}>
            {resolveDocumentDisplayTitle(
              activeDocumentMode,
              quotation.payload.title,
              mergedConfig.documentTitle
            )}
            {quotation.payload.noteSubject && isNoteMode ? ` · ${quotation.payload.noteSubject}` : ''}
          </p>
        </div>
      </div>
      <div className="text-right font-mono-num text-slate-500 shrink-0" style={{ fontSize: `${10.5 * tScale}px` }}>
        <p className="font-semibold" style={{ color: accent }}>
          Ref: {quotation.payload.noteReference || quotation.quoteNumber}
        </p>
      </div>
    </div>
  );

  const renderA4Sheet = (
    pageNumber: number,
    totalPages: number,
    bodyContent: React.ReactNode,
    allowInteractiveOverlays: boolean
  ) => (
    <div
      key={`a4-sheet-${pageNumber}`}
      data-a4-page="true"
      data-page-number={pageNumber}
      className="relative shadow-2xl overflow-hidden flex flex-col justify-between select-text"
      style={{
        width: '794px',
        minHeight: '1123px',
        backgroundColor: paperBg,
        color: inkColor,
        fontFamily: fontStack,
        borderTop: paperFrameStyle === 'accent-bar' ? `8px solid ${accent}` : undefined,
      }}
    >
      {/* Decorative Paper Frame Overlay */}
      {paperFrameStyle === 'clean-line' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-3 rounded-lg border"
          style={{ borderColor: `${accent}44`, zIndex: 4 }}
        />
      )}
      {paperFrameStyle === 'double-formal' && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-2.5 border-2"
            style={{ borderColor: `${secondary}55`, zIndex: 4 }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-4 border"
            style={{ borderColor: `${accent}66`, zIndex: 4 }}
          />
        </>
      )}
      {paperFrameStyle === 'corner-brackets' && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-3 left-3 w-7 h-7 border-t-2 border-l-2 rounded-tl-md"
            style={{ borderColor: accent, zIndex: 4 }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-3 right-3 w-7 h-7 border-t-2 border-r-2 rounded-tr-md"
            style={{ borderColor: accent, zIndex: 4 }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-3 left-3 w-7 h-7 border-b-2 border-l-2 rounded-bl-md"
            style={{ borderColor: secondary, zIndex: 4 }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-3 right-3 w-7 h-7 border-b-2 border-r-2 rounded-br-md"
            style={{ borderColor: secondary, zIndex: 4 }}
          />
        </>
      )}

      {/* Optional Status / Stamp Ribbon (Page 1 only) */}
      {pageNumber === 1 && mergedConfig.showStatusRibbon && (
        <div
          data-testid="a4-status-ribbon"
          aria-hidden="true"
          className="pointer-events-none absolute top-5 right-5 z-[5] px-3 py-1 rounded-md text-[10px] font-display font-bold uppercase tracking-widest border shadow-sm"
          style={{
            backgroundColor: `${accent}15`,
            borderColor: `${accent}66`,
            color: secondary,
          }}
        >
          {resolveDefaultStatusRibbonText(activeDocumentMode, mergedConfig.statusRibbonText)}
        </div>
      )}

      {/* Optional Full-Bleed Empty Letterhead Background */}
      {mergedConfig.emptyLetterheadMode && mergedConfig.letterheadImageUrl && (
        <img
          src={mergedConfig.letterheadImageUrl}
          alt="Uploaded Letterhead"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
          style={{ zIndex: 0 }}
        />
      )}

      {/* Optional Liquid Glass Tint Accent Band for liquid-glass layoutStyle */}
      {!mergedConfig.emptyLetterheadMode && preset.layoutStyle === 'liquid-glass' && (
        <div
          className="absolute inset-x-0 top-0 h-56 pointer-events-none"
          style={{
            background: `radial-gradient(ellipse 85% 90% at 15% 0%, ${accent}22, transparent 70%), radial-gradient(ellipse 75% 85% at 88% 10%, ${secondary}1a, transparent 68%)`,
            zIndex: 0,
          }}
        />
      )}

      {/* Architectural Enterprise Snap-to-Grid Overlay when interactive drag & snap are active */}
      {allowInteractiveOverlays && interactiveDragMode && snapGridSize > 0 && (
        <div
          aria-hidden="true"
          data-export-ignore="true"
          data-testid="a4-snap-grid-overlay"
          className="liquid-snap-grid-overlay pointer-events-none absolute inset-0"
          style={
            {
              zIndex: 11,
              '--snap-grid-size': `${snapGridSize}px`,
            } as React.CSSProperties
          }
        >
          <div className="absolute inset-y-0 left-1/2 w-px border-l border-dashed border-sky-500/45" />
          <div className="absolute inset-x-0 top-1/2 h-px border-t border-dashed border-sky-500/45" />
        </div>
      )}

      {/* Custom Watermark Layer — smooth fluid toggle transition */}
      {(mergedConfig.watermarkImageUrl || mergedConfig.watermarkText) && (
        <div
          data-testid={pageNumber === 1 ? 'a4-watermark-overlay' : undefined}
          data-watermark-visible={mergedConfig.showWatermark ? 'true' : 'false'}
          data-export-ignore={!mergedConfig.showWatermark ? 'true' : undefined}
          aria-hidden={!mergedConfig.showWatermark}
          className="absolute inset-0 flex items-center justify-center pointer-events-none overflow-hidden transition-[opacity,transform,filter] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
          style={{
            zIndex: allowInteractiveOverlays && interactiveDragMode && mergedConfig.showWatermark ? 12 : 1,
            opacity: mergedConfig.showWatermark ? 1 : 0,
            transform: mergedConfig.showWatermark ? 'scale(1)' : 'scale(0.93)',
            filter: mergedConfig.showWatermark ? 'blur(0px)' : 'blur(8px)',
            willChange: 'transform, opacity, filter',
          }}
        >
          <DraggableOverlayBox
            label="Watermark"
            transform={mergedConfig.watermarkTransform}
            enabled={allowInteractiveOverlays && interactiveDragMode && mergedConfig.showWatermark}
            previewScale={previewScale}
            snapGridSize={snapGridSize}
            maxOffset={320}
            onChange={(next) => onUpdateElementTransform?.('watermark', next)}
          >
            {mergedConfig.watermarkImageUrl ? (
              <img
                src={mergedConfig.watermarkImageUrl}
                alt=""
                referrerPolicy="no-referrer"
                draggable={false}
                className="w-80 h-auto object-contain"
              />
            ) : (
              <span
                className="font-display font-bold tracking-[0.22em] text-5xl whitespace-nowrap"
                style={{ color: secondary }}
              >
                {mergedConfig.watermarkText}
              </span>
            )}
          </DraggableOverlayBox>
        </div>
      )}

      {/* Main Page Content Container */}
      <div
        className="relative flex-1 flex flex-col"
        style={{
          zIndex: 2,
          paddingLeft: `${horizontalPadPx}px`,
          paddingRight: `${horizontalPadPx}px`,
          paddingTop: `${topPaddingPx}px`,
          paddingBottom: `${bottomPaddingPx}px`,
          textAlign: mergedConfig.textAlignment || undefined,
        }}
      >
        {bodyContent}
      </div>

      {/* Custom Bottom Border Layer — full-width edge-to-edge */}
      {mergedConfig.showBottomBorder && (() => {
        const sanitizedBorderSvg = sanitizeSvgMarkup(mergedConfig.bottomBorderSvg);
        return (
          <div
            data-testid={pageNumber === 1 ? 'a4-bottom-border' : undefined}
            className="absolute inset-x-0 bottom-0 pointer-events-none flex items-end justify-center"
            style={{
              minHeight: `${bottomBorderHeight}px`,
              zIndex: allowInteractiveOverlays && interactiveDragMode ? 14 : 3,
            }}
          >
            <DraggableOverlayBox
              label="Bottom Border"
              transform={mergedConfig.bottomBorderTransform}
              enabled={allowInteractiveOverlays && interactiveDragMode}
              previewScale={previewScale}
              snapGridSize={snapGridSize}
              origin="bottom center"
              onChange={(next) => onUpdateElementTransform?.('bottomBorder', next)}
              className="w-full"
            >
              {resolvedBottomBorderImage ? (
                <img
                  src={resolvedBottomBorderImage}
                  alt="Official Wings Enterprises Bottom Border"
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="w-full h-auto block"
                  style={{
                    maxHeight: `${Math.max(bottomBorderHeight + 56, 128)}px`,
                    objectFit: 'fill',
                  }}
                />
              ) : sanitizedBorderSvg ? (
                <div
                  className="w-full"
                  style={{ height: `${bottomBorderHeight}px` }}
                  dangerouslySetInnerHTML={{ __html: sanitizedBorderSvg }}
                />
              ) : (
                <div
                  className="w-full"
                  style={{
                    height: `${bottomBorderHeight}px`,
                    background: `linear-gradient(90deg, ${secondary} 0%, ${accent} 100%)`,
                  }}
                />
              )}
            </DraggableOverlayBox>
          </div>
        );
      })()}
    </div>
  );

  // MODE A: STANDALONE MULTI-PAGE NOTE / CORRESPONDENCE LAYOUT
  if (isNoteMode) {
    const pages = notePages.length > 0
      ? notePages
      : [{ pageNumber: 1, totalPages: 1, paragraphs: [], isFirstPage: true, isLastPage: true }];

    const hasNoticeStatsColumn =
      itemVis.showQtyOrUnitColumn ||
      itemVis.showItemUnitPrice ||
      itemVis.showDiscountColumn ||
      itemVis.showItemLineTotal;

    return (
      <div
        id={elementId}
        data-testid="a4-quotation-preview"
        data-document-mode="note"
        data-page-count={pages.length}
        className="flex flex-col gap-6"
        style={{ width: '794px' }}
      >
        {pages.map((slice) =>
          renderA4Sheet(
            slice.pageNumber,
            slice.totalPages,
            <>
              {slice.isFirstPage ? (
                <>
                  {renderSection('header')}

                  {/* Optional Recipient & Reference Strip for Note */}
                  {showNoticeRecipient && (
                    <div
                      data-testid="a4-notice-recipient-block"
                      className={`grid grid-cols-2 gap-6 mb-3.5 px-4 py-3 ${cardRadiusClass} bg-slate-50/90 border border-slate-200/80 text-left`}
                    >
                      <div>
                        <p
                          className="font-semibold tracking-wide mb-0.5"
                          style={{ color: accent, fontSize: `${10.5 * tScale}px` }}
                        >
                          {labels.preparedFor === DEFAULT_SECTION_LABELS.preparedFor
                            ? 'TO / RECIPIENT'
                            : labels.preparedFor}
                        </p>
                        <p
                          className="font-display font-bold"
                          style={{ color: inkColor, fontSize: `${14 * tScale}px` }}
                        >
                          {quotation.payload.customerName || 'Valued Partner / Recipient'}
                        </p>
                        {quotation.payload.customerContact && (
                          <p className="text-slate-700 mt-0.5" style={{ fontSize: `${12 * tScale}px` }}>
                            Attn: {quotation.payload.customerContact}
                          </p>
                        )}
                        {quotation.payload.customerAddress && (
                          <p
                            className="text-slate-600 mt-0.5 leading-snug"
                            style={{ fontSize: `${11.5 * tScale}px` }}
                          >
                            {quotation.payload.customerAddress}
                          </p>
                        )}
                      </div>
                      <div
                        className="text-right text-slate-600 space-y-0.5"
                        style={{ fontSize: `${11.5 * tScale}px` }}
                      >
                        <p
                          className="font-semibold tracking-wide mb-0.5"
                          style={{ color: accent, fontSize: `${10.5 * tScale}px` }}
                        >
                          {labels.clientContact === DEFAULT_SECTION_LABELS.clientContact
                            ? 'CORRESPONDENCE DETAILS'
                            : labels.clientContact}
                        </p>
                        <p className="font-mono-num">
                          Ref: {quotation.payload.noteReference || quotation.quoteNumber}
                        </p>
                        <p className="font-mono-num">Date: {quotation.payload.issueDate}</p>
                        {quotation.payload.customerEmail && <p>{quotation.payload.customerEmail}</p>}
                      </div>
                    </div>
                  )}

                  {/* Customizable Notice Subject Banner + Optional Category / Priority Stamp */}
                  {(quotation.payload.noteSubject || noticeCategoryBadge) && (
                    <div
                      data-testid="a4-notice-subject-banner"
                      data-subject-style={noticeSubjectStyle}
                      className={`mb-3.5 ${textAlignClass} ${
                        noticeSubjectStyle === 'solid-banner'
                          ? `px-4 py-2.5 ${cardRadiusClass} text-white`
                          : noticeSubjectStyle === 'tinted-card'
                            ? `px-4 py-2.5 ${cardRadiusClass} border`
                            : noticeSubjectStyle === 'minimal-underline'
                              ? 'pb-2 border-b-2'
                              : `px-4 py-2.5 ${cardRadiusClass} border-l-4 bg-slate-50/85`
                      }`}
                      style={
                        noticeSubjectStyle === 'solid-banner'
                          ? { backgroundColor: secondary }
                          : noticeSubjectStyle === 'tinted-card'
                            ? { backgroundColor: `${accent}12`, borderColor: `${accent}44` }
                            : noticeSubjectStyle === 'minimal-underline'
                              ? { borderBottomColor: accent }
                              : { borderLeftColor: accent }
                      }
                    >
                      <div
                        className={`flex items-center gap-2 ${
                          mergedConfig.textAlignment === 'center'
                            ? 'justify-center'
                            : mergedConfig.textAlignment === 'right'
                              ? 'justify-end'
                              : 'justify-between'
                        }`}
                      >
                        {quotation.payload.noteSubject && (
                          <p
                            className="text-[10px] font-semibold uppercase tracking-wider"
                            style={{
                              color: noticeSubjectStyle === 'solid-banner' ? '#bae6fd' : accent,
                            }}
                          >
                            SUBJECT
                          </p>
                        )}
                        {noticeCategoryBadge && (
                          <span
                            data-testid="a4-notice-category-badge"
                            className="px-2 py-0.5 rounded border font-mono-num font-bold uppercase tracking-wider"
                            style={{
                              fontSize: `${9.5 * tScale}px`,
                              backgroundColor:
                                noticeSubjectStyle === 'solid-banner'
                                  ? 'rgba(255,255,255,0.16)'
                                  : `${accent}16`,
                              borderColor:
                                noticeSubjectStyle === 'solid-banner'
                                  ? 'rgba(255,255,255,0.35)'
                                  : `${accent}55`,
                              color: noticeSubjectStyle === 'solid-banner' ? '#ffffff' : secondary,
                            }}
                          >
                            {noticeCategoryBadge}
                          </span>
                        )}
                      </div>
                      {quotation.payload.noteSubject && (
                        <h2
                          className="font-display font-bold mt-0.5"
                          style={{
                            color: noticeSubjectStyle === 'solid-banner' ? '#ffffff' : secondary,
                            fontSize: `${15.5 * tScale}px`,
                          }}
                        >
                          {quotation.payload.noteSubject}
                        </h2>
                      )}
                    </div>
                  )}

                  {quotation.payload.noteSalutation && (
                    <p
                      className={`font-semibold mb-2.5 ${textAlignClass}`}
                      style={{ color: inkColor, fontSize: `${13 * tScale}px` }}
                    >
                      {quotation.payload.noteSalutation}
                    </p>
                  )}
                </>
              ) : (
                renderContinuationHeader(slice.pageNumber, slice.totalPages)
              )}

              {/* Paginated Note Body Paragraphs (Safe Markdown-Style Inline Formatting + Context-Aware Spacing) */}
              <div className={`${textAlignClass}`}>
                {slice.paragraphs.length === 0 && slice.isFirstPage ? (
                  <p
                    className="italic text-slate-400 py-8"
                    style={{ fontSize: `${13 * tScale}px` }}
                  >
                    Compose your standalone official note, dispatch memo, or client announcement in
                    the editor panel. Extended multi-paragraph notes automatically paginate across
                    crisp A4 pages.
                  </p>
                ) : (
                  (() => {
                    const noteDensity = mergedConfig.layoutDensity || 'balanced';
                    const standardTopGap =
                      noteDensity === 'compact'
                        ? 'mt-2'
                        : noteDensity === 'executive'
                          ? 'mt-3.5'
                          : 'mt-2.5';
                    const headingTopGap = noteDensity === 'compact' ? 'mt-2.5' : 'mt-3';
                    const parsedBlocks = slice.paragraphs.map((para) => parseNoteBlock(para));

                    return parsedBlocks.map((block, pIdx) => {
                      const prevKind = pIdx > 0 ? parsedBlocks[pIdx - 1].kind : null;
                      const keyPrefix = `note-p-${slice.pageNumber}-${pIdx}`;

                      if (block.kind === 'heading') {
                        return (
                          <h3
                            key={keyPrefix}
                            className={`font-semibold leading-snug ${pIdx === 0 ? '' : headingTopGap}`}
                            style={{ color: inkColor, fontSize: `${12.8 * tScale}px` }}
                          >
                            {renderNoteInlineSegments(block.lines[0] || [], keyPrefix, inkColor)}
                          </h3>
                        );
                      }

                      if (block.kind === 'bullet') {
                        const bulletTopGap =
                          pIdx === 0
                            ? ''
                            : prevKind === 'heading' || prevKind === 'bullet'
                              ? 'mt-1'
                              : standardTopGap;
                        return (
                          <div
                            key={keyPrefix}
                            className={`flex items-start gap-2 pl-1.5 text-left ${noticeTypo.lineHeightClass} ${bulletTopGap}`}
                            style={{ color: inkColor, fontSize: `${12.5 * tScale}px` }}
                          >
                            <span
                              aria-hidden="true"
                              className="select-none shrink-0 font-bold"
                              style={{ color: accent }}
                            >
                              •
                            </span>
                            <span className="flex-1 min-w-0">
                              {renderNoteInlineSegments(block.lines[0] || [], keyPrefix, inkColor)}
                            </span>
                          </div>
                        );
                      }

                      const paraTopGap =
                        pIdx === 0 ? '' : prevKind === 'heading' ? 'mt-1' : standardTopGap;
                      const isCompactMultiLine = block.lines.length > 1;
                      return (
                        <p
                          key={keyPrefix}
                          className={`${isCompactMultiLine ? 'leading-[1.45]' : noticeTypo.lineHeightClass} ${paraTopGap}`}
                          style={{ color: inkColor, fontSize: `${12.5 * tScale}px` }}
                        >
                          {block.lines.map((lineSegs, lIdx) => (
                            <React.Fragment key={`${keyPrefix}-l${lIdx}`}>
                              {lIdx > 0 && <br />}
                              {renderNoteInlineSegments(lineSegs, `${keyPrefix}-l${lIdx}`, inkColor)}
                            </React.Fragment>
                          ))}
                        </p>
                      );
                    });
                  })()
                )}
              </div>

              {/* Customizable Notice Items Block (Cards OR Structured Table with full column visibility control) */}
              {slice.isLastPage && quotation.payload.lineItems.length > 0 && (
                <div
                  data-testid="a4-notice-items-block"
                  data-notice-items-layout={noticeItemsLayout}
                  data-show-price={String(itemVis.showItemUnitPrice)}
                  data-show-qty={String(itemVis.showItemQuantity)}
                  data-show-unit={String(itemVis.showItemUnit)}
                  data-show-total={String(itemVis.showItemLineTotal)}
                  data-show-thumbs={String(itemVis.showProductThumbnails)}
                  data-thumbnail-size={thumbDims.size}
                  className="mt-4 text-left"
                >
                  {noticeItemsLayout === 'table' ? (
                    <div className="space-y-0">
                      {renderItemsTable(quotation.payload.lineItems, 0)}
                      {mergedConfig.showNoticeItemsTotal && itemVis.hasAnyPriceColumn && (
                        <div
                          data-testid="a4-notice-items-total"
                          className={`-mt-2 px-4 py-2.5 ${cardRadiusClass} flex items-center justify-between text-white font-semibold`}
                          style={{ backgroundColor: accent, fontSize: `${11.5 * tScale}px` }}
                        >
                          <span>Note Items Summary ({quotation.currency})</span>
                          <span className="font-mono-num font-bold" style={{ fontSize: `${13.5 * tScale}px` }}>
                            {formatMoney(totals.subtotalDisplay, quotation.currency)}
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div
                      className={`${cardRadiusClass} border border-slate-200/90 overflow-hidden bg-white`}
                    >
                      <div
                        className="px-3.5 py-2 flex items-center justify-between text-white font-semibold"
                        style={{ backgroundColor: tableHeaderBg, fontSize: `${11 * tScale}px` }}
                      >
                        <span>Note Items &amp; Product Reference</span>
                        <span className="font-mono-num opacity-90">
                          {quotation.payload.lineItems.length} Item
                          {quotation.payload.lineItems.length > 1 ? 's' : ''}
                        </span>
                      </div>
                      <div className="divide-y divide-slate-200/80">
                        {quotation.payload.lineItems.map((item, idx) => {
                          const unitDisplay = item.unitPriceLkr * quotation.exchangeRate;
                          const lineNetDisplay =
                            calculateLineItemLkr(item).netLkr * quotation.exchangeRate;
                          const showSkuText = itemVis.showSkuColumn && Boolean(item.sku);
                          const showDescText =
                            itemVis.showItemDescription && Boolean(item.description);
                          const qtyUnitText = formatItemQtyUnitDisplay(
                            item.quantity,
                            item.unit,
                            itemVis
                          );

                          return (
                            <div
                              key={item.id}
                              className={`${noticeTypo.itemRowPadClass} flex items-center gap-3 ${
                                tableStyle === 'bordered'
                                  ? 'bg-white border-b border-slate-200/80 last:border-b-0'
                                  : tableStyle === 'striped'
                                    ? idx % 2 === 1
                                      ? 'bg-sky-50/75'
                                      : 'bg-white'
                                    : idx % 2 === 1
                                      ? 'bg-slate-50/70'
                                      : 'bg-white'
                              }`}
                            >
                              {itemVis.showItemNumbers && (
                                <span
                                  className="font-mono-num text-slate-400 font-semibold w-5 shrink-0 text-center"
                                  style={{ fontSize: `${11 * tScale}px` }}
                                >
                                  {idx + 1}
                                </span>
                              )}
                              {itemVis.showProductThumbnails &&
                                (item.imageDataUrl ? (
                                  <img
                                    src={item.imageDataUrl}
                                    alt={item.name}
                                    referrerPolicy="no-referrer"
                                    className={`${thumbDims.radiusClass} object-contain bg-white border border-slate-200/90 p-0.5 shadow-[0_1px_2px_rgba(15,23,42,0.06)] shrink-0`}
                                    style={{
                                      width: `${thumbDims.scaledPx}px`,
                                      height: `${thumbDims.scaledPx}px`,
                                    }}
                                  />
                                ) : (
                                  <div
                                    className={`${thumbDims.radiusClass} bg-slate-100 border border-slate-200 flex items-center justify-center text-[10px] font-mono-num text-slate-400 shrink-0`}
                                    style={{
                                      width: `${thumbDims.scaledPx}px`,
                                      height: `${thumbDims.scaledPx}px`,
                                    }}
                                  >
                                    IMG
                                  </div>
                                ))}
                              <div className="flex-1 min-w-0">
                                <p
                                  className="font-semibold leading-snug"
                                  style={{ color: inkColor, fontSize: `${12 * tScale}px` }}
                                >
                                  {item.name}
                                </p>
                                {(showSkuText || showDescText) && (
                                  <p
                                    className="text-slate-500 leading-snug mt-0.5"
                                    style={{ fontSize: `${10.5 * tScale}px` }}
                                  >
                                    {showSkuText ? item.sku : ''}
                                    {showSkuText && showDescText ? ' · ' : ''}
                                    {showDescText ? item.description : ''}
                                  </p>
                                )}
                              </div>
                              {hasNoticeStatsColumn && (
                                <div className="text-right shrink-0 space-y-0.5">
                                  {itemVis.showQtyOrUnitColumn && qtyUnitText && (
                                    <p
                                      data-testid="notice-item-qty"
                                      className="font-mono-num font-semibold"
                                      style={{ color: inkColor, fontSize: `${11.5 * tScale}px` }}
                                    >
                                      {qtyUnitText}
                                    </p>
                                  )}
                                  {itemVis.showItemUnitPrice && (
                                    <p
                                      data-testid="notice-item-unit-price"
                                      className="font-mono-num text-slate-500"
                                      style={{ fontSize: `${10 * tScale}px` }}
                                    >
                                      @ {formatMoney(unitDisplay, quotation.currency)}
                                    </p>
                                  )}
                                  {itemVis.showDiscountColumn && item.discountPercent > 0 && (
                                    <p
                                      className="font-mono-num text-emerald-700"
                                      style={{ fontSize: `${9.5 * tScale}px` }}
                                    >
                                      -{item.discountPercent}% disc.
                                    </p>
                                  )}
                                  {itemVis.showItemLineTotal && unitDisplay > 0 && (
                                    <p
                                      data-testid="notice-item-line-total"
                                      className="font-mono-num font-bold"
                                      style={{ color: secondary, fontSize: `${11 * tScale}px` }}
                                    >
                                      {formatMoney(lineNetDisplay, quotation.currency)}
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      {mergedConfig.showNoticeItemsTotal && itemVis.hasAnyPriceColumn && (
                        <div
                          data-testid="a4-notice-items-total"
                          className="px-3.5 py-2.5 border-t border-slate-200 flex items-center justify-between text-white font-semibold"
                          style={{ backgroundColor: accent, fontSize: `${11.5 * tScale}px` }}
                        >
                          <span>Total Reference Value ({quotation.currency})</span>
                          <span className="font-mono-num font-bold" style={{ fontSize: `${13 * tScale}px` }}>
                            {formatMoney(totals.subtotalDisplay, quotation.currency)}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Closing Sign-Off & Authorized Signature flow naturally beneath content; Footer anchors cleanly at sheet bottom */}
              {slice.isLastPage && (
                <>
                  {(quotation.payload.noteSignOff || mergedConfig.showSignatureBlock) && (
                    <div className="mt-4 space-y-2.5">
                      {quotation.payload.noteSignOff && (
                        <p
                          className={`font-medium leading-[1.45] ${textAlignClass}`}
                          style={{ color: inkColor, fontSize: `${12.5 * tScale}px` }}
                        >
                          {quotation.payload.noteSignOff
                            .replace(/\r\n/g, '\n')
                            .split('\n')
                            .map((line, lIdx) => (
                              <React.Fragment key={`note-signoff-${lIdx}`}>
                                {lIdx > 0 && <br />}
                                {renderNoteInlineSegments(
                                  parseInlineNoteFormatting(line),
                                  `note-signoff-${lIdx}`,
                                  inkColor
                                )}
                              </React.Fragment>
                            ))}
                        </p>
                      )}
                      {renderSection('signature')}
                    </div>
                  )}
                  <div className="mt-auto pt-3">
                    {renderSection('footer')}
                  </div>
                </>
              )}
            </>,
            slice.isFirstPage
          )
        )}
      </div>
    );
  }

  // MODE B: MULTI-PAGE AUTO-ARRANGED QUOTATION (when many line items span > 1 A4 page)
  if (autoLayout.itemPages.length > 1) {
    let runningIdx = 0;
    return (
      <div
        id={elementId}
        data-testid="a4-quotation-preview"
        data-document-mode={activeDocumentMode}
        data-page-count={autoLayout.itemPages.length}
        className="flex flex-col gap-6"
        style={{ width: '794px' }}
      >
        {autoLayout.itemPages.map((pageItems, pIdx) => {
          const pageStart = runningIdx;
          runningIdx += pageItems.length;
          const isFirst = pIdx === 0;
          const isLast = pIdx === autoLayout.itemPages.length - 1;
          return renderA4Sheet(
            pIdx + 1,
            autoLayout.itemPages.length,
            <>
              {isFirst ? (
                <>
                  {renderSection('header')}
                  {renderSection('client')}
                  {renderSection('specs')}
                </>
              ) : (
                renderContinuationHeader(pIdx + 1, autoLayout.itemPages.length)
              )}

              {renderItemsTable(pageItems, pageStart)}

              {!isLast && (
                <p
                  className="text-right italic text-slate-400 mt-2"
                  style={{ fontSize: `${10.5 * tScale}px` }}
                >
                  Continued…
                </p>
              )}

              {isLast && (
                <>
                  {renderSection('totals')}
                  {renderSection('bank')}
                  {renderSection('signature')}
                  {renderSection('footer')}
                </>
              )}
            </>,
            isFirst
          );
        })}
      </div>
    );
  }

  // MODE C: SINGLE-PAGE INTERACTIVE A4 QUOTATION (Full Drag & Drop Reorderable Sections)
  return (
    <div
      id={elementId}
      data-testid="a4-quotation-preview"
      data-document-mode={activeDocumentMode}
      data-page-count={1}
      style={{ width: '794px' }}
    >
      {renderA4Sheet(
        1,
        1,
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          modifiers={sectionSnapModifiers}
          onDragEnd={handleSectionDragEnd}
        >
          <SortableContext items={sectionOrder} strategy={verticalListSortingStrategy}>
            {sectionOrder.map((sectionId, idx) => {
              const content = renderSection(sectionId);
              if (!content) return null;
              return (
                <SortableA4SectionWrapper
                  key={sectionId}
                  id={sectionId}
                  enabled={interactiveDragMode}
                  index={idx}
                  total={sectionOrder.length}
                  onMove={(delta) =>
                    onReorderSections?.(moveSectionByDelta(sectionOrder, sectionId, delta))
                  }
                >
                  <div data-ai-target={`a4-section-${sectionId}`} data-a4-section={sectionId}>
                    {content}
                  </div>
                </SortableA4SectionWrapper>
              );
            })}
          </SortableContext>
        </DndContext>,
        true
      )}
    </div>
  );
};

