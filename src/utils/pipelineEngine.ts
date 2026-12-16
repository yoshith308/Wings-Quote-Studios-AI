import type { Quotation, QuotationStatus } from '../types';

export type KanbanStageId =
  | 'Draft'
  | 'Sent'
  | 'Approved'
  | 'In Progress'
  | 'Delivered'
  | 'Paid';

export interface KanbanColumnSpec {
  id: KanbanStageId;
  label: string;
  shortHint: string;
  accentDotClass: string;
  badgeClass: string;
}

export const KANBAN_COLUMNS: KanbanColumnSpec[] = [
  {
    id: 'Draft',
    label: 'Draft',
    shortHint: 'In preparation',
    accentDotClass: 'bg-slate-400',
    badgeClass: 'bg-slate-500/12 text-slate-700 dark:text-slate-200 border-slate-400/30',
  },
  {
    id: 'Sent',
    label: 'Sent',
    shortHint: 'Awaiting client reply',
    accentDotClass: 'bg-sky-500',
    badgeClass: 'bg-sky-500/12 text-sky-700 dark:text-sky-200 border-sky-500/30',
  },
  {
    id: 'Approved',
    label: 'Client Approved',
    shortHint: 'Signed or confirmed',
    accentDotClass: 'bg-emerald-500',
    badgeClass: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-200 border-emerald-500/30',
  },
  {
    id: 'In Progress',
    label: 'In Progress',
    shortHint: 'Production & packing',
    accentDotClass: 'bg-indigo-500',
    badgeClass: 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-200 border-indigo-500/30',
  },
  {
    id: 'Delivered',
    label: 'Delivered',
    shortHint: 'Dispatched to buyer',
    accentDotClass: 'bg-amber-500',
    badgeClass: 'bg-amber-500/12 text-amber-800 dark:text-amber-200 border-amber-500/30',
  },
  {
    id: 'Paid',
    label: 'Paid',
    shortHint: 'Settled revenue',
    accentDotClass: 'bg-teal-600',
    badgeClass: 'bg-teal-500/12 text-teal-800 dark:text-teal-200 border-teal-500/30',
  },
];

const ACTIVE_KANBAN_SET = new Set<string>(KANBAN_COLUMNS.map((c) => c.id));

/**
 * Resolves which Kanban pipeline column a saved quotation belongs to.
 * Returns null for archived Declined / Rejected quotations so the active delivery board stays focused.
 */
export function resolveKanbanStage(quote: Pick<Quotation, 'status' | 'clientApproval'>): KanbanStageId | null {
  if (quote.status === 'Declined' || quote.status === 'Rejected') {
    return null;
  }
  if (ACTIVE_KANBAN_SET.has(quote.status)) {
    if ((quote.status === 'Draft' || quote.status === 'Sent') && quote.clientApproval?.approved) {
      return 'Approved';
    }
    return quote.status as KanbanStageId;
  }
  return 'Draft';
}

export interface KanbanColumnGroup {
  spec: KanbanColumnSpec;
  cards: Quotation[];
  totalValueLkr: number;
}

export function groupQuotationsByKanbanStage(quotations: Quotation[]): {
  columns: KanbanColumnGroup[];
  archivedCount: number;
  totalActivePipelineLkr: number;
} {
  const buckets = new Map<KanbanStageId, Quotation[]>();
  for (const col of KANBAN_COLUMNS) {
    buckets.set(col.id, []);
  }

  let archivedCount = 0;
  for (const quote of quotations) {
    const stage = resolveKanbanStage(quote);
    if (!stage) {
      archivedCount += 1;
      continue;
    }
    buckets.get(stage)!.push(quote);
  }

  let totalActivePipelineLkr = 0;
  const columns: KanbanColumnGroup[] = KANBAN_COLUMNS.map((spec) => {
    const cards = (buckets.get(spec.id) || []).sort((a, b) =>
      (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
    );
    const totalValueLkr = cards.reduce((sum, q) => sum + (Number.isFinite(q.grandTotalLkr) ? q.grandTotalLkr : 0), 0);
    totalActivePipelineLkr += totalValueLkr;
    return { spec, cards, totalValueLkr };
  });

  return { columns, archivedCount, totalActivePipelineLkr };
}

export function applyKanbanStageTransition(
  quote: Quotation,
  targetStage: KanbanStageId,
  nowIso: string = new Date().toISOString()
): Quotation {
  return {
    ...quote,
    status: targetStage as QuotationStatus,
    updatedAt: nowIso,
  };
}

export interface DealPriceBracketMetric {
  bracket: string;
  totalQuotes: number;
  wonQuotes: number;
  winRatePercent: number;
  avgOrderValueLkr: number;
}

export interface DealTopItemMetric {
  itemLabel: string;
  quotedCount: number;
  wonCount: number;
  winRatePercent: number;
  totalQuotedRevenueLkr: number;
}

export interface AnonymizedDealStrategistMetrics {
  totalQuotations: number;
  wonQuotations: number;
  lostQuotations: number;
  openQuotations: number;
  overallWinRatePercent: number;
  totalPipelineLkr: number;
  wonRevenueLkr: number;
  averageQuoteValueLkr: number;
  averageDiscountPercent: number;
  averageTimeToApprovalHours: number | null;
  repeatCustomerCount: number;
  uniqueCustomerCount: number;
  repeatCustomerRatePercent: number;
  optionalAddOnUsageCount: number;
  packageTierUsageCount: number;
  priceBrackets: DealPriceBracketMetric[];
  topItems: DealTopItemMetric[];
  stageBreakdown: Record<string, number>;
}

const WON_STATUSES = new Set<QuotationStatus>(['Approved', 'In Progress', 'Delivered', 'Paid']);
const LOST_STATUSES = new Set<QuotationStatus>(['Declined', 'Rejected']);

/**
 * Computes strictly anonymized aggregate sales metrics (ZERO customer names, emails, phones, or PII)
 * for the AI Deal & Win-Rate Strategist.
 */
export function computeDealStrategistMetrics(
  quotations: Quotation[]
): AnonymizedDealStrategistMetrics {
  const totalQuotations = quotations.length;
  let wonQuotations = 0;
  let lostQuotations = 0;
  let openQuotations = 0;
  let totalPipelineLkr = 0;
  let wonRevenueLkr = 0;
  let discountSum = 0;
  let discountCount = 0;
  let approvalHoursSum = 0;
  let approvalHoursCount = 0;
  let optionalAddOnUsageCount = 0;
  let packageTierUsageCount = 0;

  const customerQuoteCounts = new Map<string, number>();
  const stageBreakdown: Record<string, number> = {};

  const bracketDefs: Array<{ label: string; min: number; max: number }> = [
    { label: 'Under Rs. 50,000', min: 0, max: 50_000 },
    { label: 'Rs. 50,000 – 250,000', min: 50_000, max: 250_000 },
    { label: 'Rs. 250,000 – 1,000,000', min: 250_000, max: 1_000_000 },
    { label: 'Over Rs. 1,000,000', min: 1_000_000, max: Number.POSITIVE_INFINITY },
  ];
  const bracketAccum = bracketDefs.map((b) => ({
    bracket: b.label,
    totalQuotes: 0,
    wonQuotes: 0,
    valueSumLkr: 0,
  }));

  const itemAccum = new Map<
    string,
    { quotedCount: number; wonCount: number; totalQuotedRevenueLkr: number }
  >();

  for (const q of quotations) {
    const val = Number.isFinite(q.grandTotalLkr) ? Math.max(0, q.grandTotalLkr) : 0;
    const isWon = WON_STATUSES.has(q.status) || Boolean(q.clientApproval?.approved);
    const isLost = !isWon && LOST_STATUSES.has(q.status);

    totalPipelineLkr += val;
    stageBreakdown[q.status] = (stageBreakdown[q.status] || 0) + 1;

    if (isWon) {
      wonQuotations += 1;
      wonRevenueLkr += val;
    } else if (isLost) {
      lostQuotations += 1;
    } else {
      openQuotations += 1;
    }

    // Track repeat customer count using an opaque local key (never serialized out)
    const opaqueCustomerKey = (
      q.customerId?.trim() ||
      q.payload.customerName?.trim().toLowerCase() ||
      ''
    );
    if (opaqueCustomerKey) {
      customerQuoteCounts.set(
        opaqueCustomerKey,
        (customerQuoteCounts.get(opaqueCustomerKey) || 0) + 1
      );
    }

    // Discount statistics
    if (Number.isFinite(q.payload.globalDiscountPercent)) {
      discountSum += Math.max(0, q.payload.globalDiscountPercent);
      discountCount += 1;
    }

    // Time-to-approval calculation (hours between creation and clientApproval.approvedAt)
    if (q.clientApproval?.approvedAt && q.createdAt) {
      const startMs = Date.parse(q.createdAt);
      const endMs = Date.parse(q.clientApproval.approvedAt);
      if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
        approvalHoursSum += (endMs - startMs) / 3_600_000;
        approvalHoursCount += 1;
      }
    }

    // Price bracket aggregation
    const bIdx = bracketDefs.findIndex((b) => val >= b.min && val < b.max);
    const targetBracket = bracketAccum[bIdx >= 0 ? bIdx : bracketAccum.length - 1];
    targetBracket.totalQuotes += 1;
    if (isWon) targetBracket.wonQuotes += 1;
    targetBracket.valueSumLkr += val;

    // Item-level stats (using product name / SKU only, never buyer info)
    let hasOptional = false;
    let hasTier = false;
    const seenItemsInQuote = new Set<string>();
    for (const li of q.payload.lineItems || []) {
      if (li.optional) hasOptional = true;
      if (li.packageTier) hasTier = true;
      const label = (li.name || li.sku || 'Industrial Item').trim().slice(0, 60);
      const prev = itemAccum.get(label) || {
        quotedCount: 0,
        wonCount: 0,
        totalQuotedRevenueLkr: 0,
      };
      const lineRev =
        Math.max(0, li.quantity || 0) *
        Math.max(1, li.unitMultiplier || 1) *
        Math.max(0, li.unitPriceLkr || 0) *
        (1 - Math.max(0, Math.min(100, li.discountPercent || 0)) / 100);
      prev.totalQuotedRevenueLkr += lineRev;
      if (!seenItemsInQuote.has(label)) {
        prev.quotedCount += 1;
        if (isWon) prev.wonCount += 1;
        seenItemsInQuote.add(label);
      }
      itemAccum.set(label, prev);
    }
    if (hasOptional) optionalAddOnUsageCount += 1;
    if (hasTier) packageTierUsageCount += 1;
  }

  const uniqueCustomerCount = customerQuoteCounts.size;
  let repeatCustomerCount = 0;
  for (const count of customerQuoteCounts.values()) {
    if (count >= 2) repeatCustomerCount += 1;
  }

  const priceBrackets: DealPriceBracketMetric[] = bracketAccum
    .filter((b) => b.totalQuotes > 0)
    .map((b) => ({
      bracket: b.bracket,
      totalQuotes: b.totalQuotes,
      wonQuotes: b.wonQuotes,
      winRatePercent: Math.round((b.wonQuotes / b.totalQuotes) * 100),
      avgOrderValueLkr: Math.round(b.valueSumLkr / b.totalQuotes),
    }));

  const topItems: DealTopItemMetric[] = Array.from(itemAccum.entries())
    .map(([itemLabel, stats]) => ({
      itemLabel,
      quotedCount: stats.quotedCount,
      wonCount: stats.wonCount,
      winRatePercent:
        stats.quotedCount > 0 ? Math.round((stats.wonCount / stats.quotedCount) * 100) : 0,
      totalQuotedRevenueLkr: Math.round(stats.totalQuotedRevenueLkr),
    }))
    .sort((a, b) => b.totalQuotedRevenueLkr - a.totalQuotedRevenueLkr)
    .slice(0, 8);

  return {
    totalQuotations,
    wonQuotations,
    lostQuotations,
    openQuotations,
    overallWinRatePercent:
      totalQuotations > 0 ? Math.round((wonQuotations / totalQuotations) * 100) : 0,
    totalPipelineLkr: Math.round(totalPipelineLkr),
    wonRevenueLkr: Math.round(wonRevenueLkr),
    averageQuoteValueLkr:
      totalQuotations > 0 ? Math.round(totalPipelineLkr / totalQuotations) : 0,
    averageDiscountPercent:
      discountCount > 0 ? Number((discountSum / discountCount).toFixed(1)) : 0,
    averageTimeToApprovalHours:
      approvalHoursCount > 0 ? Number((approvalHoursSum / approvalHoursCount).toFixed(1)) : null,
    repeatCustomerCount,
    uniqueCustomerCount,
    repeatCustomerRatePercent:
      uniqueCustomerCount > 0 ? Math.round((repeatCustomerCount / uniqueCustomerCount) * 100) : 0,
    optionalAddOnUsageCount,
    packageTierUsageCount,
    priceBrackets,
    topItems,
    stageBreakdown,
  };
}
