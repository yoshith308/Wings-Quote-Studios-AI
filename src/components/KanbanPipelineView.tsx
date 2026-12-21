import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  GripVertical,
  Kanban,
  Loader2,
  Plus,
  Search,
  Sparkles,
} from 'lucide-react';
import type {
  DocumentMode,
  PublicViewTelemetry,
  Quotation,
  QuotationStatus,
} from '../types';
import { formatMoney } from '../utils/calculations';
import {
  LIQUID_BUTTON_SPRING,
  LIQUID_CARD_ELEVATION_SPRING,
  LIQUID_CARD_ENTRANCE_VARIANTS,
  LIQUID_CARD_HOVER_ELEVATION,
} from '../utils/liquidModalMotion';
import { resolveDocumentMode } from '../utils/quoteShareState';
import {
  KANBAN_COLUMNS,
  groupQuotationsByKanbanStage,
  type KanbanStageId,
} from '../utils/pipelineEngine';
import { ViewerActivityBadge } from './ViewerActivityBadge';
import { LiquidSelect } from './LiquidSelect';

interface KanbanPipelineViewProps {
  quotations: Quotation[];
  publicTelemetryByShareId?: Record<string, PublicViewTelemetry>;
  onRefreshPublicTelemetry?: (shareId: string) => Promise<void>;
  onOpenQuotation: (quote: Quotation) => void;
  onUpdateStatus: (quoteId: string, status: QuotationStatus) => Promise<void>;
  onNewQuotation: (mode?: DocumentMode) => void;
}

export const KanbanPipelineView: React.FC<KanbanPipelineViewProps> = ({
  quotations,
  publicTelemetryByShareId,
  onRefreshPublicTelemetry,
  onOpenQuotation,
  onUpdateStatus,
  onNewQuotation,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [searchQuery, setSearchQuery] = useState('');
  const [draggingQuoteId, setDraggingQuoteId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<KanbanStageId | null>(null);
  const [updatingQuoteId, setUpdatingQuoteId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const filteredQuotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return quotations;
    return quotations.filter((item) => {
      const hay = [
        item.quoteNumber,
        item.payload.customerName,
        item.payload.customerContact,
        item.payload.title,
        item.status,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [quotations, searchQuery]);

  const { columns, archivedCount } = useMemo(
    () => groupQuotationsByKanbanStage(filteredQuotes),
    [filteredQuotes]
  );

  const pipelineSummary = useMemo(() => {
    let totalActiveLkr = 0;
    let totalPaidLkr = 0;
    let activeDeals = 0;
    for (const col of columns) {
      if (col.spec.id === 'Paid') {
        totalPaidLkr += col.totalValueLkr;
      } else {
        totalActiveLkr += col.totalValueLkr;
      }
      activeDeals += col.cards.length;
    }
    return { totalActiveLkr, totalPaidLkr, activeDeals };
  }, [columns]);

  const handleTransition = async (quote: Quotation, targetStage: KanbanStageId) => {
    if (quote.status === targetStage) return;
    setUpdatingQuoteId(quote.id);
    try {
      await onUpdateStatus(quote.id, targetStage);
      const colLabel = KANBAN_COLUMNS.find((c) => c.id === targetStage)?.label || targetStage;
      setStatusNotice(`Moved #${quote.quoteNumber} → ${colLabel}`);
      setTimeout(() => setStatusNotice(null), 2600);
    } finally {
      setUpdatingQuoteId(null);
    }
  };

  return (
    <div
      data-testid="kanban-pipeline-view"
      className="max-w-[1600px] mx-auto px-4 sm:px-6 pb-28 space-y-5"
    >
      {/* Header & Pipeline Summary */}
      <div className="liquid-glass rounded-[28px] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-2xl bg-sky-500/12 border border-sky-500/20 flex items-center justify-center text-sky-700 dark:text-sky-300">
              <Kanban className="w-4.5 h-4.5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-white">
                Quote-to-Delivery Pipeline
              </h1>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Drag deals across stages or use the card stage picker · Syncs directly to cloud records.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="px-3.5 py-2 rounded-2xl bg-white/65 dark:bg-slate-900/55 border border-slate-900/10 dark:border-white/10">
            <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
              Active Pipeline
            </p>
            <p className="text-sm font-display font-bold font-mono-num text-slate-900 dark:text-white">
              {formatMoney(pipelineSummary.totalActiveLkr, 'LKR')}
            </p>
          </div>
          <div className="px-3.5 py-2 rounded-2xl bg-emerald-500/[0.08] border border-emerald-500/20">
            <p className="text-[10px] uppercase tracking-wider font-semibold text-emerald-700 dark:text-emerald-300">
              Paid / Settled
            </p>
            <p className="text-sm font-display font-bold font-mono-num text-emerald-800 dark:text-emerald-200">
              {formatMoney(pipelineSummary.totalPaidLkr, 'LKR')}
            </p>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter quotes or clients…"
              className="liquid-input pl-9 pr-4 py-2 rounded-full text-xs w-48 sm:w-56"
            />
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            transition={LIQUID_BUTTON_SPRING}
            onClick={() => onNewQuotation('quotation')}
            className="liquid-btn-primary px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Quote</span>
          </motion.button>
        </div>
      </div>

      {(statusNotice || archivedCount > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-2 text-xs">
          {statusNotice ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/12 text-emerald-800 dark:text-emerald-200 border border-emerald-500/25 font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {statusNotice}
            </span>
          ) : (
            <span />
          )}
          {archivedCount > 0 && (
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {archivedCount} archived declined/rejected quote{archivedCount === 1 ? '' : 's'} hidden from active pipeline
            </span>
          )}
        </div>
      )}

      {/* 6-Column Apple Liquid Glass Kanban Board */}
      <div className="overflow-x-auto pb-4 -mx-1 px-1">
        <div className="grid grid-flow-col auto-cols-[minmax(268px,1fr)] gap-4 min-w-[1100px]">
          {columns.map(({ spec, cards: colQuotes, totalValueLkr }) => {
            const isOver = dragOverStage === spec.id;
            return (
              <section
                key={spec.id}
                data-testid={`kanban-col-${spec.id}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverStage !== spec.id) setDragOverStage(spec.id);
                }}
                onDragLeave={() => {
                  if (dragOverStage === spec.id) setDragOverStage(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverStage(null);
                  const droppedId =
                    e.dataTransfer.getData('text/plain') || draggingQuoteId;
                  setDraggingQuoteId(null);
                  if (!droppedId) return;
                  const targetQuote = quotations.find((item) => item.id === droppedId);
                  if (targetQuote) {
                    void handleTransition(targetQuote, spec.id);
                  }
                }}
                className={`liquid-glass rounded-[26px] p-3.5 flex flex-col min-h-[480px] transition-all duration-200 ${
                  isOver
                    ? 'ring-2 ring-sky-500/45 bg-sky-500/[0.06] dark:bg-sky-400/[0.08]'
                    : ''
                }`}
              >
                {/* Column Header */}
                <div className="pb-3 mb-3 border-b border-slate-900/10 dark:border-sky-200/15 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${spec.accentDotClass}`}
                      />
                      <h2 className="text-xs font-display font-bold text-slate-900 dark:text-white truncate">
                        {spec.label}
                      </h2>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-mono-num font-bold border ${spec.badgeClass}`}
                    >
                      {colQuotes.length}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-500 dark:text-slate-400 truncate pr-2">
                      {spec.shortHint}
                    </span>
                    <span
                      data-testid={`kanban-col-total-${spec.id}`}
                      className="font-mono-num font-bold text-slate-800 dark:text-slate-100 shrink-0"
                    >
                      {formatMoney(totalValueLkr, 'LKR')}
                    </span>
                  </div>
                </div>

                {/* Cards Stack */}
                <div className="flex-1 space-y-2.5">
                  {colQuotes.length === 0 ? (
                    <div className="h-28 rounded-2xl border border-dashed border-slate-900/12 dark:border-white/12 flex flex-col items-center justify-center text-center px-3 text-[11px] text-slate-400 dark:text-slate-500">
                      <span>Drop a quotation here</span>
                    </div>
                  ) : (
                    colQuotes.map((quote) => {
                      const isDragging = draggingQuoteId === quote.id;
                      const isUpdating = updatingQuoteId === quote.id;
                      return (
                        <motion.div
                          key={quote.id}
                          variants={LIQUID_CARD_ENTRANCE_VARIANTS}
                          initial={prefersReducedMotion ? false : 'hidden'}
                          animate="visible"
                          whileHover={
                            prefersReducedMotion || isDragging
                              ? undefined
                              : LIQUID_CARD_HOVER_ELEVATION
                          }
                          transition={LIQUID_CARD_ELEVATION_SPRING}
                          className="rounded-2xl"
                        >
                          <article
                            draggable
                            data-testid={`kanban-card-${quote.id}`}
                            onDragStart={(e) => {
                              setDraggingQuoteId(quote.id);
                              e.dataTransfer.setData('text/plain', quote.id);
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            onDragEnd={() => {
                              setDraggingQuoteId(null);
                              setDragOverStage(null);
                            }}
                            className={`rounded-2xl p-3.5 bg-white/75 dark:bg-slate-900/65 border border-slate-900/10 dark:border-sky-200/15 shadow-sm transition-colors cursor-grab active:cursor-grabbing space-y-2.5 hover:border-sky-500/35 ${
                              isDragging ? 'opacity-50 scale-[0.98]' : ''
                            }`}
                          >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <GripVertical className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span className="text-[11px] font-mono-num font-bold text-sky-700 dark:text-sky-300 truncate">
                                #{quote.quoteNumber}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => onOpenQuotation(quote)}
                              title="Open in Quotation Builder"
                              className="p-1 rounded-full text-slate-500 hover:text-sky-700 dark:hover:text-sky-300 hover:bg-sky-500/10 cursor-pointer shrink-0"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {quote.payload.customerName || 'Walk-in Client'}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {quote.payload.lineItems.length} item
                              {quote.payload.lineItems.length === 1 ? '' : 's'}
                              {quote.payload.selectedPackageTier
                                ? ` · ${quote.payload.selectedPackageTier} Tier`
                                : ''}
                            </p>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-display font-bold font-mono-num text-slate-900 dark:text-white">
                              {formatMoney(quote.grandTotal, quote.currency)}
                            </span>
                            {quote.clientApproval?.approved && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                                <Sparkles className="w-2.5 h-2.5" />
                                Signed
                              </span>
                            )}
                          </div>

                          {quote.publicShareId && (
                            <div className="flex items-center">
                              <ViewerActivityBadge
                                compact
                                shareId={quote.publicShareId}
                                quoteNumber={quote.quoteNumber}
                                documentMode={resolveDocumentMode(
                                  quote.payload.documentMode,
                                  undefined,
                                  quote
                                )}
                                telemetry={publicTelemetryByShareId?.[quote.publicShareId]}
                                onRefresh={onRefreshPublicTelemetry}
                              />
                            </div>
                          )}

                          <div className="pt-2 border-t border-slate-900/8 dark:border-white/10 flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-[10px] font-mono-num text-slate-500 dark:text-slate-400">
                              <Clock className="w-3 h-3" />
                              {quote.payload.validUntil || quote.payload.issueDate}
                            </span>

                            <div className="flex items-center gap-1">
                              {isUpdating && (
                                <Loader2 className="w-3 h-3 animate-spin text-sky-600" />
                              )}
                              <LiquidSelect
                                ariaLabel={`Move quote ${quote.quoteNumber} to stage`}
                                testId={`kanban-card-status-${quote.id}`}
                                value={spec.id}
                                disabled={isUpdating}
                                size="xs"
                                align="right"
                                minMenuWidth={168}
                                onChange={(nextStage) =>
                                  void handleTransition(quote, nextStage as KanbanStageId)
                                }
                                options={KANBAN_COLUMNS.map((opt) => ({
                                  value: opt.id,
                                  label: opt.label,
                                }))}
                                className="max-w-[132px]"
                              />
                            </div>
                          </div>
                          </article>
                        </motion.div>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
};
