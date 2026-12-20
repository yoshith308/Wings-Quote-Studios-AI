import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Clock,
  GitCompare,
  History,
  MinusCircle,
  PlusCircle,
  RotateCcw,
  X,
} from 'lucide-react';
import type { Quotation, QuotationRevision } from '../types';
import { formatMoney } from '../utils/calculations';
import {
  LIQUID_BACKDROP_VARIANTS,
  LIQUID_DRAWER_VARIANTS,
} from '../utils/liquidModalMotion';
import { diffQuotationRevision } from '../utils/quoteWorkflows';

interface RevisionHistoryDrawerProps {
  open: boolean;
  quotation: Quotation;
  onClose: () => void;
  onSaveNewRevision: () => void;
  onRestoreRevision: (revision: QuotationRevision) => void;
}

export const RevisionHistoryDrawer: React.FC<RevisionHistoryDrawerProps> = ({
  open,
  quotation,
  onClose,
  onSaveNewRevision,
  onRestoreRevision,
}) => {
  const revisions = quotation.revisions || [];
  const currentRevNumber = quotation.revisionNumber || revisions.length + 1;
  const [selectedRevNumber, setSelectedRevNumber] = useState<number | null>(
    revisions[0]?.revisionNumber ?? null
  );

  useEffect(() => {
    if (!open) return;
    setSelectedRevNumber((prev) => {
      if (prev !== null && revisions.some((r) => r.revisionNumber === prev)) return prev;
      return revisions[0]?.revisionNumber ?? null;
    });
  }, [open, revisions]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const selectedRevision =
    revisions.find((r) => r.revisionNumber === selectedRevNumber) || revisions[0] || null;
  const diff =
    open && selectedRevision ? diffQuotationRevision(quotation, selectedRevision) : null;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="revision-drawer-backdrop"
          variants={LIQUID_BACKDROP_VARIANTS}
          initial="hidden"
          animate="visible"
          exit="exit"
          role="dialog"
          aria-modal="true"
          aria-labelledby="revision-drawer-title"
          data-testid="revision-history-drawer"
          className="fixed inset-0 z-[88] flex justify-end bg-slate-950/35 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            variants={LIQUID_DRAWER_VARIANTS}
            className="liquid-glass-strong w-full max-w-xl h-full overflow-y-auto p-5 sm:p-6 border-l border-white/80 dark:border-sky-200/15 shadow-2xl flex flex-col gap-5"
          >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-sky-500/15 border border-sky-500/25 flex items-center justify-center shrink-0">
              <History className="w-5 h-5 text-sky-700 dark:text-sky-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2
                  id="revision-drawer-title"
                  className="font-display font-bold text-lg text-slate-900 dark:text-white"
                >
                  Revision History
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono-num font-bold bg-sky-500/15 text-sky-800 dark:text-sky-200 border border-sky-500/25">
                  Current v{currentRevNumber}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {quotation.quoteNumber} · Compare changes side-by-side or restore any saved snapshot
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close revision history"
            className="liquid-btn-ghost p-2 rounded-full cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Save New Revision CTA */}
        <div className="rounded-2xl p-3.5 bg-white/60 dark:bg-slate-900/50 border border-slate-900/10 dark:border-sky-200/15 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs">
            <p className="font-semibold text-slate-900 dark:text-white">
              Active Working Draft (v{currentRevNumber})
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num mt-0.5">
              {quotation.payload.lineItems.length} item(s) ·{' '}
              {formatMoney(quotation.grandTotal, quotation.currency)}
            </p>
          </div>
          <button
            type="button"
            data-testid="drawer-save-new-revision-btn"
            onClick={onSaveNewRevision}
            className="liquid-btn-primary px-4 py-2 rounded-full text-xs font-semibold cursor-pointer"
          >
            Save as New Revision (v{currentRevNumber + 1})
          </button>
        </div>

        {revisions.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4 rounded-3xl border border-dashed border-slate-300/80 dark:border-slate-700/80">
            <GitCompare className="w-8 h-8 text-slate-400 mb-3" />
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              No archived revisions yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
              Click “Save as New Revision (v{currentRevNumber + 1})” whenever you send an updated
              price or scope to keep a snapshot of the prior version.
            </p>
          </div>
        ) : (
          <div className="space-y-4 flex-1">
            {/* Revision Selector Strip */}
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Saved Snapshots ({revisions.length})
              </p>
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {revisions.map((rev) => {
                  const isSelected = selectedRevision?.revisionNumber === rev.revisionNumber;
                  return (
                    <button
                      key={`${rev.revisionNumber}-${rev.savedAt}`}
                      type="button"
                      onClick={() => setSelectedRevNumber(rev.revisionNumber)}
                      className={`w-full text-left px-3.5 py-2.5 rounded-2xl border transition-all flex items-center justify-between gap-3 cursor-pointer ${
                        isSelected
                          ? 'bg-sky-500/12 border-sky-500/35 shadow-sm'
                          : 'bg-white/55 dark:bg-slate-900/45 border-slate-900/8 dark:border-white/10 hover:border-sky-400/35'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-num text-xs font-bold text-sky-800 dark:text-sky-200">
                            v{rev.revisionNumber}
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1 truncate">
                            <Clock className="w-3 h-3 shrink-0" />
                            {new Date(rev.savedAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                          {rev.lineItems.length} item(s)
                          {rev.summaryNote ? ` · ${rev.summaryNote}` : ''}
                        </p>
                      </div>
                      <span className="font-mono-num text-xs font-semibold text-slate-900 dark:text-white shrink-0">
                        {formatMoney(rev.grandTotal, rev.currency)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Side-by-Side Comparison */}
            {selectedRevision && diff && (
              <div className="rounded-3xl p-4 bg-white/65 dark:bg-slate-900/55 border border-slate-900/10 dark:border-sky-200/15 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                    <GitCompare className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    <span>
                      Comparing v{selectedRevision.revisionNumber} vs Current v{currentRevNumber}
                    </span>
                  </div>
                  <button
                    type="button"
                    data-testid={`restore-rev-v${selectedRevision.revisionNumber}`}
                    onClick={() => onRestoreRevision(selectedRevision)}
                    className="liquid-btn-ghost px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 text-sky-700 dark:text-sky-300 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restore v{selectedRevision.revisionNumber}</span>
                  </button>
                </div>

                {/* Totals Side-by-Side */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-2xl p-3 bg-slate-900/[0.04] dark:bg-white/[0.04] border border-slate-900/8 dark:border-white/10">
                    <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Snapshot v{selectedRevision.revisionNumber}
                    </p>
                    <p className="font-mono-num font-bold text-sm text-slate-900 dark:text-white mt-1">
                      {formatMoney(selectedRevision.grandTotal, selectedRevision.currency)}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {selectedRevision.lineItems.length} item(s)
                    </p>
                  </div>

                  <div className="rounded-2xl p-3 bg-sky-500/[0.08] border border-sky-500/20">
                    <p className="text-[10.5px] font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-300">
                      Current v{currentRevNumber}
                    </p>
                    <p className="font-mono-num font-bold text-sm text-slate-900 dark:text-white mt-1">
                      {formatMoney(quotation.grandTotal, quotation.currency)}
                    </p>
                    <p
                      className={`text-[11px] font-mono-num font-semibold mt-0.5 ${
                        diff.totalDelta > 0
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : diff.totalDelta < 0
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {diff.totalDelta === 0
                        ? 'No total change'
                        : `${diff.totalDelta > 0 ? '+' : ''}${formatMoney(diff.totalDelta, quotation.currency)}`}
                    </p>
                  </div>
                </div>

                {/* Line-Item Diff List */}
                <div className="space-y-2 text-xs">
                  {diff.addedItems.length === 0 &&
                  diff.removedItems.length === 0 &&
                  diff.changedItems.length === 0 ? (
                    <p className="text-slate-500 dark:text-slate-400 text-center py-2">
                      Line items match v{selectedRevision.revisionNumber} identically (
                      {diff.unchangedCount} item{diff.unchangedCount === 1 ? '' : 's'}).
                    </p>
                  ) : (
                    <>
                      {diff.addedItems.map((item) => (
                        <div
                          key={`add-${item.id}`}
                          className="rounded-xl px-3 py-2 bg-emerald-500/[0.09] border border-emerald-500/25 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <PlusCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            <span className="font-medium text-slate-900 dark:text-white truncate">
                              {item.name}
                            </span>
                          </div>
                          <span className="font-mono-num text-[11px] text-emerald-800 dark:text-emerald-200 shrink-0">
                            Added · {item.quantity} {item.unit}
                          </span>
                        </div>
                      ))}

                      {diff.removedItems.map((item) => (
                        <div
                          key={`rem-${item.id}`}
                          className="rounded-xl px-3 py-2 bg-rose-500/[0.08] border border-rose-500/25 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <MinusCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                            <span className="font-medium text-slate-700 dark:text-slate-200 line-through truncate">
                              {item.name}
                            </span>
                          </div>
                          <span className="font-mono-num text-[11px] text-rose-700 dark:text-rose-300 shrink-0">
                            Removed · {item.quantity} {item.unit}
                          </span>
                        </div>
                      ))}

                      {diff.changedItems.map((chg) => (
                        <div
                          key={`chg-${chg.key}`}
                          className="rounded-xl px-3 py-2 bg-amber-500/[0.09] border border-amber-500/25 space-y-1"
                        >
                          <p className="font-semibold text-slate-900 dark:text-white truncate">
                            {chg.name}
                          </p>
                          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono-num text-slate-700 dark:text-slate-300">
                            {chg.oldQty !== chg.newQty && (
                              <span className="inline-flex items-center gap-1">
                                Qty: {chg.oldQty} <ArrowRight className="w-3 h-3" /> {chg.newQty}
                              </span>
                            )}
                            {chg.oldUnitPriceLkr !== chg.newUnitPriceLkr && (
                              <span className="inline-flex items-center gap-1">
                                Price: {chg.oldUnitPriceLkr.toLocaleString()}{' '}
                                <ArrowRight className="w-3 h-3" />{' '}
                                {chg.newUnitPriceLkr.toLocaleString()} LKR
                              </span>
                            )}
                            {chg.oldDiscountPercent !== chg.newDiscountPercent && (
                              <span className="inline-flex items-center gap-1">
                                Disc: {chg.oldDiscountPercent}% <ArrowRight className="w-3 h-3" />{' '}
                                {chg.newDiscountPercent}%
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
