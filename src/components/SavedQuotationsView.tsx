import React, { useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Search,
  Plus,
  FileDown,
  Copy,
  Trash2,
  ExternalLink,
  QrCode,
  CheckSquare,
  Square,
  Edit3,
  FileText,
  Receipt,
  FileSignature,
} from 'lucide-react';
import type {
  DocumentMode,
  GlobalDocumentDefaults,
  PdfBrandingConfig,
  Quotation,
  QuotationStatus,
  TemplatePreset,
} from '../types';
import { formatMoney } from '../utils/calculations';
import { buildMergedPresetConfig } from '../utils/documentSettings';
import { exportBulkQuotationsPdf } from '../utils/exportEngine';
import { buildPublicShareUrl, resolveDocumentMode } from '../utils/quoteShareState';
import {
  LIQUID_CARD_ELEVATION_SPRING,
  LIQUID_CARD_HOVER_ELEVATION,
} from '../utils/liquidModalMotion';
import { runLiquidMorph } from '../utils/viewTransitionMorph';
import { QuotationPreviewA4 } from './QuotationPreviewA4';
import { LiquidSkeleton } from './LiquidSkeleton';
import { LiquidSelect } from './LiquidSelect';
import {
  PdfExportProgressOverlay,
  type PdfExportProgressState,
} from './PdfExportProgressOverlay';

interface SavedQuotationsViewProps {
  quotations: Quotation[];
  presets: TemplatePreset[];
  pdfBranding: PdfBrandingConfig;
  documentDefaults?: GlobalDocumentDefaults;
  isLoading?: boolean;
  onNewQuotation: (mode?: DocumentMode) => void;
  onOpenQuotation: (quote: Quotation) => void;
  onDuplicateQuotation: (quote: Quotation) => Promise<void>;
  onUpdateStatus: (quoteId: string, status: QuotationStatus) => Promise<void>;
  onDeleteQuotation: (quoteId: string) => Promise<void>;
  onShareQr: (quote: Quotation) => Promise<void>;
  onOpenPublicQuote: (shareId: string, documentMode?: DocumentMode) => void;
}

const STATUS_OPTIONS: ('All' | QuotationStatus)[] = [
  'All',
  'Draft',
  'Sent',
  'Approved',
  'Declined',
  'Rejected',
];

const WORKSPACE_TABS: Array<{
  mode: DocumentMode;
  label: string;
  shortLabel: string;
  singularLabel: string;
  prefixHint: string;
  title: string;
  newCta: string;
  emptyHeading: string;
  emptyBody: string;
  searchPlaceholder: string;
  numberColumn: string;
  dateColumn: string;
  bulkPrefix: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    mode: 'quotation',
    label: 'Quotation Workspace',
    shortLabel: 'Quotations',
    singularLabel: 'Quotation',
    prefixHint: 'WE-Q · 100001+',
    title: 'Quotation Workspace',
    newCta: 'New Quotation',
    emptyHeading: 'No saved quotations yet',
    emptyBody:
      'Create your first quotation in the Builder and click "Save Quotation" — it will appear here with bulk A4 PDF export, status tracking, and persistent QR verification.',
    searchPlaceholder: 'Search quotations by WE-Q #, client name, or title…',
    numberColumn: 'Quote #',
    dateColumn: 'Date / Valid',
    bulkPrefix: 'Wings_Bulk_Quotations',
    icon: FileText,
  },
  {
    mode: 'invoice',
    label: 'Invoice Workspace',
    shortLabel: 'Invoices',
    singularLabel: 'Invoice',
    prefixHint: 'WE-INV · 500001+',
    title: 'Invoice Workspace',
    newCta: 'New Invoice',
    emptyHeading: 'No saved invoices yet',
    emptyBody:
      'Create an invoice in the Invoice Workspace and click "Save Invoice" — every invoice maintains an isolated WE-INV 500001+ sequence, bank details, and live QR portal.',
    searchPlaceholder: 'Search invoices by WE-INV #, PO #, or client name…',
    numberColumn: 'Invoice #',
    dateColumn: 'Issued / Due',
    bulkPrefix: 'Wings_Bulk_Invoices',
    icon: Receipt,
  },
  {
    mode: 'note',
    label: 'Notice Workspace',
    shortLabel: 'Notices',
    singularLabel: 'Notice',
    prefixHint: 'WE-NTC · 900001+',
    title: 'Notice Workspace',
    newCta: 'New Notice',
    emptyHeading: 'No saved official notices yet',
    emptyBody:
      'Compose a notice or memo in the Notice Workspace and click "Save Notice" — notices stay strictly separated from financial quotes & invoices with WE-NTC 900001+ numbering.',
    searchPlaceholder: 'Search notices by WE-NTC #, subject, or recipient…',
    numberColumn: 'Notice #',
    dateColumn: 'Date / Type',
    bulkPrefix: 'Wings_Bulk_Notices',
    icon: FileSignature,
  },
];

export const SavedQuotationsView: React.FC<SavedQuotationsViewProps> = ({
  quotations,
  presets,
  pdfBranding,
  documentDefaults,
  isLoading = false,
  onNewQuotation,
  onOpenQuotation,
  onDuplicateQuotation,
  onUpdateStatus,
  onDeleteQuotation,
  onShareQr,
  onOpenPublicQuote,
}) => {
  const [activeWorkspaceMode, setActiveWorkspaceMode] = useState<DocumentMode>('quotation');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | QuotationStatus>('All');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkExporting, setBulkExporting] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const bulkStageRef = useRef<HTMLDivElement | null>(null);

  const activeMeta = useMemo(
    () => WORKSPACE_TABS.find((t) => t.mode === activeWorkspaceMode) || WORKSPACE_TABS[0],
    [activeWorkspaceMode]
  );

  const isNoticeMode = activeWorkspaceMode === 'note';
  const isInvoiceMode = activeWorkspaceMode === 'invoice';

  // Strictly bucket all records into the 3 completely isolated workspaces
  const bucketedByMode = useMemo(() => {
    const map: Record<DocumentMode, Quotation[]> = {
      quotation: [],
      invoice: [],
      note: [],
    };
    for (const q of quotations) {
      const mode = resolveDocumentMode(q.payload.documentMode, undefined, q);
      map[mode].push(q);
    }
    return map;
  }, [quotations]);

  const workspaceRecords = bucketedByMode[activeWorkspaceMode];

  const filtered = useMemo(
    () =>
      workspaceRecords.filter((q) => {
        const matchesStatus = statusFilter === 'All' || q.status === statusFilter;
        const term = search.trim().toLowerCase();
        const matchesSearch =
          !term ||
          q.quoteNumber.toLowerCase().includes(term) ||
          (q.payload.invoicePoNumber || q.payload.referencePoNumber || '').toLowerCase().includes(term) ||
          q.payload.customerName.toLowerCase().includes(term) ||
          (q.payload.noteSubject || '').toLowerCase().includes(term) ||
          q.payload.title.toLowerCase().includes(term);
        return matchesStatus && matchesSearch;
      }),
    [workspaceRecords, search, statusFilter]
  );

  const selectedQuotes = useMemo(
    () => workspaceRecords.filter((q) => selectedIds.includes(q.id)),
    [workspaceRecords, selectedIds]
  );

  const totalPipelineLkr = useMemo(
    () => filtered.reduce((acc, q) => acc + (q.grandTotalLkr || 0), 0),
    [filtered]
  );

  const handleSwitchWorkspace = (mode: DocumentMode) => {
    if (mode === activeWorkspaceMode) return;
    runLiquidMorph(() => {
      setActiveWorkspaceMode(mode);
      setSelectedIds([]);
      setSearch('');
      setStatusFilter('All');
    });
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filtered.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map((q) => q.id));
    }
  };

  const [exportProgress, setExportProgress] = useState<PdfExportProgressState>({
    visible: false,
    percent: 0,
    stage: '',
    formatLabel: 'Bulk A4 PDF',
  });

  const handleBulkPdfExport = async () => {
    if (selectedQuotes.length === 0) return;
    const bundleLabel = `${selectedQuotes.length} Document${selectedQuotes.length > 1 ? 's' : ''}`;
    setBulkExporting(true);
    setExportProgress({
      visible: true,
      percent: 6,
      stage: `Staging ${bundleLabel} for A4 capture…`,
      formatLabel: 'Bulk A4 PDF',
      resolutionLabel: '2× HD',
      documentName: bundleLabel,
    });
    try {
      await new Promise((r) => setTimeout(r, 350));
      const nodes = Array.from(
        bulkStageRef.current?.querySelectorAll('[data-bulk-a4-page="true"]') || []
      ) as HTMLElement[];
      if (nodes.length > 0) {
        await exportBulkQuotationsPdf(nodes, `${activeMeta.bulkPrefix}_${nodes.length}`, {
          onProgress: (percent, stage) => {
            setExportProgress({
              visible: true,
              percent,
              stage,
              formatLabel: 'Bulk A4 PDF',
              resolutionLabel: '2× HD',
              documentName: bundleLabel,
            });
          },
        });
        await new Promise((r) => setTimeout(r, 950));
      }
    } finally {
      setExportProgress((prev) => ({ ...prev, visible: false }));
      setBulkExporting(false);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pb-28 space-y-5">
      {/* Three Completely Isolated Workspaces Switcher (iOS 27 Liquid Glass Segmented Bar) */}
      <div
        data-testid="quotes-tab-workspace-switch"
        className="liquid-glass lg-squircle-card rounded-[28px] p-2.5 flex flex-wrap items-center justify-between gap-3"
      >
        <div
          role="tablist"
          aria-label="Isolated document workspaces"
          className="flex flex-wrap items-center gap-1.5 flex-1"
        >
          {WORKSPACE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeWorkspaceMode === tab.mode;
            const count = bucketedByMode[tab.mode].length;
            const testIdSuffix = tab.mode === 'note' ? 'notice' : tab.mode;
            return (
              <button
                key={tab.mode}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`quotes-workspace-tab-${testIdSuffix}`}
                onClick={() => handleSwitchWorkspace(tab.mode)}
                className={`lg-pressable flex-1 min-w-[180px] px-4 py-2.5 rounded-2xl text-xs font-semibold flex items-center justify-between gap-2.5 cursor-pointer transition-all ${
                  active
                    ? 'liquid-seg-active text-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white/25 dark:hover:bg-white/10'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active
                        ? tab.mode === 'invoice'
                          ? 'text-emerald-600 dark:text-emerald-300'
                          : tab.mode === 'note'
                            ? 'text-indigo-600 dark:text-indigo-300'
                            : 'text-sky-600 dark:text-sky-300'
                        : 'opacity-75'
                    }`}
                  />
                  <span className="truncate">{tab.label}</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  <span className="hidden xl:inline text-[10px] font-mono-num opacity-65">
                    {tab.prefixHint}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-mono-num font-bold ${
                      active
                        ? 'bg-sky-500/15 text-sky-800 dark:text-sky-200 border border-sky-400/35'
                        : 'bg-slate-900/8 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {count}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Header Row */}
      <div className="liquid-glass lg-squircle-card rounded-[28px] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
              {activeMeta.title}
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono-num font-semibold bg-white/45 dark:bg-white/10 text-slate-700 dark:text-slate-200 border border-white/60 dark:border-white/15">
              {activeMeta.prefixHint}
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
            {filtered.length}{' '}
            {(filtered.length === 1 ? activeMeta.singularLabel : activeMeta.shortLabel).toLowerCase()}{' '}
            in isolated workspace
            {!isNoticeMode && (
              <>
                {' · '}
                {isInvoiceMode ? 'Billed total ' : 'Pipeline value '}
                <span className="font-mono-num font-semibold text-sky-700 dark:text-sky-300">
                  {formatMoney(totalPipelineLkr, 'LKR')}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {selectedIds.length > 0 && (
            <button
              type="button"
              disabled={bulkExporting}
              onClick={() => void handleBulkPdfExport()}
              className="liquid-btn-ghost lg-pressable px-4 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <FileDown className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <span>
                {bulkExporting
                  ? 'Building Bulk A4 PDF…'
                  : `Export ${selectedIds.length} Selected as Bulk A4 PDF`}
              </span>
            </button>
          )}

          <button
            type="button"
            data-testid="quotes-new-document-btn"
            onClick={() => onNewQuotation(activeWorkspaceMode)}
            className="liquid-btn-primary lg-pressable px-4 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{activeMeta.newCta}</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={activeMeta.searchPlaceholder}
            className="liquid-input w-full pl-10 pr-4 py-2.5 rounded-2xl text-sm"
          />
        </div>

        <div className="flex items-center gap-1 p-1 rounded-full liquid-glass">
          {STATUS_OPTIONS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`lg-pressable px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all ${
                statusFilter === st
                  ? 'liquid-seg-active text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Isolated Workspace Quote Cards / Skeleton / Empty State */}
      {isLoading ? (
        <LiquidSkeleton variant="quotations" count={4} />
      ) : (
        <div
          data-testid={`quotes-workspace-panel-${isNoticeMode ? 'notice' : activeWorkspaceMode}`}
          className="space-y-3"
        >
          {filtered.length === 0 ? (
            <div className="liquid-glass lg-squircle-card rounded-[28px] py-16 px-6 text-center">
              <p className="text-base font-display font-semibold text-slate-800 dark:text-slate-100">
                {activeMeta.emptyHeading}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {activeMeta.emptyBody}
              </p>
              <button
                type="button"
                onClick={() => onNewQuotation(activeWorkspaceMode)}
                className="mt-5 liquid-btn-primary lg-pressable px-5 py-2.5 rounded-full text-xs font-semibold cursor-pointer"
              >
                {activeMeta.newCta}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {/* Compact Column & Select-All Header Strip */}
              <div
                className={`hidden lg:grid items-center gap-4 px-5 py-2.5 rounded-2xl liquid-glass text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 ${
                  isNoticeMode
                    ? 'lg:grid-cols-[28px_minmax(175px,1.25fr)_minmax(180px,1.3fr)_135px_140px_190px]'
                    : 'lg:grid-cols-[28px_minmax(170px,1.2fr)_minmax(175px,1.2fr)_130px_136px_132px_186px]'
                }`}
              >
                <div className="flex items-center justify-center">
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    aria-label={`Select all ${activeMeta.shortLabel.toLowerCase()}`}
                    className="text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    {selectedIds.length === filtered.length && filtered.length > 0 ? (
                      <CheckSquare className="w-4 h-4 text-sky-600" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>
                </div>
                <div>{activeMeta.numberColumn}</div>
                <div>{isNoticeMode ? 'Recipient / Entity' : 'Client'}</div>
                <div>{activeMeta.dateColumn}</div>
                <div>Status</div>
                {!isNoticeMode && (
                  <div data-testid="quotes-col-net-total" className="text-right">
                    Net Total
                  </div>
                )}
                <div className="text-right">Actions</div>
              </div>

              {/* Mobile Select-All Bar */}
              <div className="flex lg:hidden items-center justify-between px-4 py-2 rounded-2xl liquid-glass text-xs text-slate-600 dark:text-slate-300">
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  aria-label={`Select all ${activeMeta.shortLabel.toLowerCase()}`}
                  className="inline-flex items-center gap-2 font-semibold cursor-pointer"
                >
                  {selectedIds.length === filtered.length && filtered.length > 0 ? (
                    <CheckSquare className="w-4 h-4 text-sky-600" />
                  ) : (
                    <Square className="w-4 h-4" />
                  )}
                  <span>
                    {selectedIds.length === filtered.length && filtered.length > 0
                      ? 'Deselect All'
                      : `Select All (${filtered.length})`}
                  </span>
                </button>
                {selectedIds.length > 0 && (
                  <span className="font-mono-num text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                    {selectedIds.length} selected
                  </span>
                )}
              </div>

              {/* Spring-Elevated Liquid Glass Quote Cards */}
              <div className="space-y-3">
                {filtered.map((q) => {
                  const isChecked = selectedIds.includes(q.id);
                  const rowMode = resolveDocumentMode(q.payload.documentMode, undefined, q);
                  return (
                    <motion.article
                      key={q.id}
                      data-testid={`saved-doc-row-${q.quoteNumber}`}
                      data-quote-card="true"
                      initial={false}
                      whileHover={prefersReducedMotion ? undefined : LIQUID_CARD_HOVER_ELEVATION}
                      whileTap={prefersReducedMotion ? undefined : { y: -1, scale: 0.996 }}
                      transition={LIQUID_CARD_ELEVATION_SPRING}
                      className={`liquid-glass relative rounded-[24px] px-4 sm:px-5 py-4 border transition-colors will-change-transform hover:z-20 focus-within:z-20 ${
                        isChecked
                          ? 'border-sky-500/45 bg-sky-500/[0.06] dark:bg-sky-400/[0.08]'
                          : 'border-white/65 dark:border-sky-200/15 hover:border-sky-400/40 dark:hover:border-sky-300/30'
                      }`}
                    >
                      <div
                        className={`grid grid-cols-1 gap-3 lg:gap-4 items-center text-sm ${
                          isNoticeMode
                            ? 'lg:grid-cols-[28px_minmax(175px,1.25fr)_minmax(180px,1.3fr)_135px_140px_190px]'
                            : 'lg:grid-cols-[28px_minmax(170px,1.2fr)_minmax(175px,1.2fr)_130px_136px_132px_186px]'
                        }`}
                      >
                        {/* Select Checkbox */}
                        <div className="flex items-center justify-between lg:justify-center">
                          <button
                            type="button"
                            onClick={() => toggleSelect(q.id)}
                            aria-label={`Select ${q.quoteNumber}`}
                            className="text-slate-600 dark:text-slate-300 cursor-pointer p-0.5"
                          >
                            {isChecked ? (
                              <CheckSquare className="w-4 h-4 text-sky-600" />
                            ) : (
                              <Square className="w-4 h-4" />
                            )}
                          </button>
                          {!isNoticeMode && (
                            <span className="lg:hidden font-mono-num font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                              {formatMoney(q.grandTotal, q.currency)}
                            </span>
                          )}
                        </div>

                        {/* Quote / Invoice / Notice Number */}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => onOpenQuotation(q)}
                              className="font-mono-num font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer text-left"
                            >
                              {q.quoteNumber}
                            </button>
                            {rowMode === 'invoice' &&
                              (q.payload.invoicePoNumber || q.payload.referencePoNumber) && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono-num font-semibold bg-emerald-500/12 text-emerald-700 dark:text-emerald-200 border border-emerald-400/30">
                                  {q.payload.invoicePoNumber || q.payload.referencePoNumber}
                                </span>
                              )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {rowMode === 'note'
                              ? `${q.payload.noteSubject || q.payload.title || 'Official Notice'}`
                              : `${q.payload.lineItems.length} item(s) · ${q.currency}`}
                          </p>
                        </div>

                        {/* Client / Recipient */}
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 dark:text-white truncate">
                            {q.payload.customerName ||
                              (rowMode === 'note' ? 'All Stakeholders' : 'Unspecified Client')}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {q.payload.customerEmail || q.payload.customerContact || '—'}
                          </p>
                        </div>

                        {/* Dates */}
                        <div className="font-mono-num text-xs text-slate-600 dark:text-slate-300">
                          <p>{q.payload.issueDate}</p>
                          <p className="text-[11px] text-slate-400">
                            {rowMode === 'invoice'
                              ? q.payload.showDueDateOnInvoice === false
                                ? 'Commercial Invoice'
                                : `Due: ${q.payload.invoiceDueDate || q.payload.validUntil}`
                              : rowMode === 'note'
                                ? 'Official Notice'
                                : `Valid: ${q.payload.validUntil}`}
                          </p>
                        </div>

                        {/* Status Selector */}
                        <div>
                          <LiquidSelect
                            ariaLabel={`Status for ${q.quoteNumber}`}
                            size="xs"
                            minMenuWidth={144}
                            value={q.status}
                            onChange={(val) =>
                              void onUpdateStatus(q.id, val as QuotationStatus)
                            }
                            options={(
                              ['Draft', 'Sent', 'Approved', 'Declined', 'Rejected'] as const
                            ).map((st) => ({ value: st, label: st }))}
                          />
                        </div>

                        {/* Net Total (Desktop) */}
                        {!isNoticeMode && (
                          <div className="hidden lg:block text-right font-mono-num font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                            {formatMoney(q.grandTotal, q.currency)}
                          </div>
                        )}

                        {/* Card Actions */}
                        <div className="flex items-center justify-start lg:justify-end gap-1.5 pt-1 lg:pt-0 border-t border-slate-900/6 dark:border-white/8 lg:border-0">
                          <button
                            type="button"
                            onClick={() => onOpenQuotation(q)}
                            title="Edit in Builder"
                            aria-label={`Edit ${q.quoteNumber}`}
                            className="liquid-btn-ghost lg-pressable p-2 rounded-full cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDuplicateQuotation(q)}
                            title="Duplicate"
                            aria-label={`Duplicate ${q.quoteNumber}`}
                            className="liquid-btn-ghost lg-pressable p-2 rounded-full cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onShareQr(q)}
                            title="Live QR Share"
                            aria-label={`Open QR link for ${q.quoteNumber}`}
                            className="liquid-btn-ghost lg-pressable p-2 rounded-full cursor-pointer"
                          >
                            <QrCode className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                          </button>
                          {q.publicShareId && (
                            <button
                              type="button"
                              onClick={() => onOpenPublicQuote(q.publicShareId!, rowMode)}
                              title={
                                rowMode === 'invoice'
                                  ? 'Open Live Public Invoice'
                                  : rowMode === 'note'
                                    ? 'Open Live Public Notice'
                                    : 'Open Live Public Quotation'
                              }
                              aria-label={`Open public portal for ${q.quoteNumber}`}
                              className="liquid-btn-ghost lg-pressable p-2 rounded-full cursor-pointer"
                            >
                              <ExternalLink className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void onDeleteQuotation(q.id)}
                            title="Delete"
                            aria-label={`Delete ${q.quoteNumber}`}
                            className="liquid-btn-ghost lg-pressable p-2 rounded-full text-red-600 hover:bg-red-500/10 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </motion.article>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Offscreen Bulk PDF Render Stage (mounted only during active Bulk PDF export) */}
      {bulkExporting && selectedQuotes.length > 0 && (
        <div
          ref={bulkStageRef}
          style={{ position: 'fixed', left: '-20000px', top: 0, pointerEvents: 'none' }}
          aria-hidden="true"
        >
          {selectedQuotes.map((q) => {
            const preset = presets.find((p) => p.id === q.presetId) || presets[0];
            const bulkMode = resolveDocumentMode(q.payload.documentMode, preset, q);
            const bulkShareUrl =
              q.publicShareId && typeof window !== 'undefined'
                ? buildPublicShareUrl(window.location.origin, q.publicShareId, bulkMode)
                : undefined;
            const effectivePreset: TemplatePreset = {
              ...preset,
              config: buildMergedPresetConfig(
                preset.config,
                documentDefaults,
                q.payload.presetOverrides
              ),
            };
            return (
              <div key={q.id} data-bulk-a4-page="true">
                <QuotationPreviewA4
                  quotation={q}
                  preset={effectivePreset}
                  pdfBranding={pdfBranding}
                  publicShareUrl={bulkShareUrl}
                  elementId={`bulk-a4-${q.id}`}
                />
              </div>
            );
          })}
        </div>
      )}

      <PdfExportProgressOverlay
        state={exportProgress}
        isDark={typeof document !== 'undefined' && document.documentElement.classList.contains('dark')}
      />
    </div>
  );
};
