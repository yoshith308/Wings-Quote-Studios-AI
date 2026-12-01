import React, { useMemo, useRef, useState } from 'react';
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
} from 'lucide-react';
import type {
  PdfBrandingConfig,
  Quotation,
  QuotationStatus,
  TemplatePreset,
} from '../types';
import { formatMoney } from '../utils/calculations';
import { exportBulkQuotationsPdf } from '../utils/exportEngine';
import { QuotationPreviewA4 } from './QuotationPreviewA4';
import { LiquidSkeleton } from './LiquidSkeleton';

interface SavedQuotationsViewProps {
  quotations: Quotation[];
  presets: TemplatePreset[];
  pdfBranding: PdfBrandingConfig;
  isLoading?: boolean;
  onNewQuotation: () => void;
  onOpenQuotation: (quote: Quotation) => void;
  onDuplicateQuotation: (quote: Quotation) => Promise<void>;
  onUpdateStatus: (quoteId: string, status: QuotationStatus) => Promise<void>;
  onDeleteQuotation: (quoteId: string) => Promise<void>;
  onShareQr: (quote: Quotation) => Promise<void>;
  onOpenPublicQuote: (shareId: string) => void;
}

const STATUS_OPTIONS: ('All' | QuotationStatus)[] = [
  'All',
  'Draft',
  'Sent',
  'Approved',
  'Declined',
  'Rejected',
];

export const SavedQuotationsView: React.FC<SavedQuotationsViewProps> = ({
  quotations,
  presets,
  pdfBranding,
  isLoading = false,
  onNewQuotation,
  onOpenQuotation,
  onDuplicateQuotation,
  onUpdateStatus,
  onDeleteQuotation,
  onShareQr,
  onOpenPublicQuote,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | QuotationStatus>('All');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkExporting, setBulkExporting] = useState(false);
  const bulkStageRef = useRef<HTMLDivElement | null>(null);

  const filtered = useMemo(
    () =>
      quotations.filter((q) => {
        const matchesStatus = statusFilter === 'All' || q.status === statusFilter;
        const term = search.trim().toLowerCase();
        const matchesSearch =
          !term ||
          q.quoteNumber.toLowerCase().includes(term) ||
          q.payload.customerName.toLowerCase().includes(term) ||
          q.payload.title.toLowerCase().includes(term);
        return matchesStatus && matchesSearch;
      }),
    [quotations, search, statusFilter]
  );

  const selectedQuotes = useMemo(
    () => quotations.filter((q) => selectedIds.includes(q.id)),
    [quotations, selectedIds]
  );

  const totalPipelineLkr = useMemo(
    () => filtered.reduce((acc, q) => acc + (q.grandTotalLkr || 0), 0),
    [filtered]
  );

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

  const handleBulkPdfExport = async () => {
    if (selectedQuotes.length === 0) return;
    setBulkExporting(true);
    try {
      // Allow hidden staging nodes to mount and generate QR codes cleanly
      await new Promise((r) => setTimeout(r, 350));
      const nodes = Array.from(
        bulkStageRef.current?.querySelectorAll('[data-bulk-a4-page="true"]') || []
      ) as HTMLElement[];
      if (nodes.length > 0) {
        await exportBulkQuotationsPdf(nodes, `Wings_Bulk_${nodes.length}_Quotations`);
      }
    } finally {
      setBulkExporting(false);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pb-28 space-y-5">
      {/* Header Row */}
      <div className="liquid-glass rounded-[28px] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            Saved Quotations &amp; Sales Pipeline
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
            {filtered.length} quotations · Pipeline value{' '}
            <span className="font-mono-num font-semibold text-sky-700 dark:text-sky-300">
              {formatMoney(totalPipelineLkr, 'LKR')}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {selectedIds.length > 0 && (
            <button
              type="button"
              disabled={bulkExporting}
              onClick={() => void handleBulkPdfExport()}
              className="liquid-btn-ghost px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <FileDown className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <span>
                {bulkExporting
                  ? 'Building Bulk PDF…'
                  : `Export ${selectedIds.length} Selected as Bulk PDF`}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onNewQuotation}
            className="liquid-btn-primary px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Quotation</span>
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
            placeholder="Search by quote #, client name, or title…"
            className="liquid-input w-full pl-10 pr-4 py-2.5 rounded-2xl text-sm"
          />
        </div>

        <div className="flex items-center gap-1 p-1 rounded-2xl liquid-glass">
          {STATUS_OPTIONS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-colors ${
                statusFilter === st
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Quotations Table / Skeleton / Empty State */}
      {isLoading ? (
        <LiquidSkeleton variant="quotations" count={4} />
      ) : (
      <div className="liquid-glass rounded-[28px] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <p className="text-base font-display font-semibold text-slate-800 dark:text-slate-100">
              No saved quotations yet
            </p>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Create your first quotation in the Builder and click “Save Quotation” — it will appear
              immediately here with bulk PDF export, status tracking, and QR sharing.
            </p>
            <button
              type="button"
              onClick={onNewQuotation}
              className="mt-5 liquid-btn-primary px-5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
            >
              Create First Quotation
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-900/10 dark:border-sky-200/15 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3.5 px-4 w-10">
                    <button
                      type="button"
                      onClick={toggleSelectAll}
                      aria-label="Select all quotations"
                      className="text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      {selectedIds.length === filtered.length && filtered.length > 0 ? (
                        <CheckSquare className="w-4 h-4 text-sky-600" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-3.5 px-4 font-semibold">Quote #</th>
                  <th className="py-3.5 px-4 font-semibold">Client</th>
                  <th className="py-3.5 px-4 font-semibold">Date / Valid</th>
                  <th className="py-3.5 px-4 font-semibold">Status</th>
                  <th className="py-3.5 px-4 font-semibold text-right">Net Total</th>
                  <th className="py-3.5 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/8 dark:divide-sky-200/10 text-sm">
                {filtered.map((q) => {
                  const isChecked = selectedIds.includes(q.id);
                  return (
                    <tr
                      key={q.id}
                      className="hover:bg-sky-500/5 transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => toggleSelect(q.id)}
                          aria-label={`Select quotation ${q.quoteNumber}`}
                          className="text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          {isChecked ? (
                            <CheckSquare className="w-4 h-4 text-sky-600" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </td>
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => onOpenQuotation(q)}
                          className="font-mono-num font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer"
                        >
                          {q.quoteNumber}
                        </button>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {q.payload.lineItems.length} item(s) · {q.currency}
                        </p>
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-medium text-slate-900 dark:text-white">
                          {q.payload.customerName || 'Unspecified Client'}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {q.payload.customerEmail || q.payload.customerContact || '—'}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 font-mono-num text-xs text-slate-600 dark:text-slate-300">
                        <p>{q.payload.issueDate}</p>
                        <p className="text-[11px] text-slate-400">Valid: {q.payload.validUntil}</p>
                      </td>
                      <td className="py-3.5 px-4">
                        <select
                          aria-label={`Status for ${q.quoteNumber}`}
                          value={q.status}
                          onChange={(e) =>
                            void onUpdateStatus(q.id, e.target.value as QuotationStatus)
                          }
                          className="liquid-input px-2.5 py-1 rounded-lg text-xs font-medium"
                        >
                          {(['Draft', 'Sent', 'Approved', 'Declined', 'Rejected'] as const).map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-num font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        {formatMoney(q.grandTotal, q.currency)}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenQuotation(q)}
                            title="Edit in Builder"
                            aria-label={`Edit quotation ${q.quoteNumber}`}
                            className="liquid-btn-ghost p-2 rounded-lg cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDuplicateQuotation(q)}
                            title="Duplicate"
                            aria-label={`Duplicate quotation ${q.quoteNumber}`}
                            className="liquid-btn-ghost p-2 rounded-lg cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onShareQr(q)}
                            title="Live QR Share"
                            aria-label={`Open QR link for ${q.quoteNumber}`}
                            className="liquid-btn-ghost p-2 rounded-lg cursor-pointer"
                          >
                            <QrCode className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                          </button>
                          {q.publicShareId && (
                            <button
                              type="button"
                              onClick={() => onOpenPublicQuote(q.publicShareId!)}
                              title="Open Live Public Portal"
                              aria-label={`Open public portal for ${q.quoteNumber}`}
                              className="liquid-btn-ghost p-2 rounded-lg cursor-pointer"
                            >
                              <ExternalLink className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void onDeleteQuotation(q.id)}
                            title="Delete"
                            aria-label={`Delete quotation ${q.quoteNumber}`}
                            className="liquid-btn-ghost p-2 rounded-lg text-red-600 hover:bg-red-500/10 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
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
            return (
              <div key={q.id} data-bulk-a4-page="true">
                <QuotationPreviewA4
                  quotation={q}
                  preset={preset}
                  pdfBranding={pdfBranding}
                  elementId={`bulk-a4-${q.id}`}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
