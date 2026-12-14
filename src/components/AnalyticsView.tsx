import React, { useEffect, useMemo, useState } from 'react';
import { authFetch, readJsonResponse } from '../utils/safeFetchJson';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  BarChart,
  Bar,
  CartesianGrid,
} from 'recharts';
import {
  Sparkles,
  AlertTriangle,
  TrendingUp,
  Users,
  FileSpreadsheet,
  Package,
  Boxes,
  Clock,
  CheckCircle2,
  RefreshCw,
  GripVertical,
  RotateCcw,
  ArrowUp,
  ArrowDown,
  Grid3X3,
} from 'lucide-react';
import type { CatalogItem, Customer, Quotation } from '../types';
import { formatMoney } from '../utils/calculations';
import {
  computeStockOutWarnings,
  type InventoryForecastResult,
  type StockSeverity,
} from '../utils/inventoryForecast';
import {
  createSnapToGridModifier,
  moveSectionByDelta,
  normalizeSectionOrder,
  reorderSectionList,
} from '../utils/layoutEngine';

type AnalyticsWidgetId = 'kpi-strip' | 'inventory-forecast' | 'charts-grid';

const DEFAULT_WIDGET_ORDER: AnalyticsWidgetId[] = [
  'kpi-strip',
  'inventory-forecast',
  'charts-grid',
];

const WIDGET_LABELS: Record<AnalyticsWidgetId, string> = {
  'kpi-strip': 'Executive KPI Overview',
  'inventory-forecast': 'AI Inventory Forecasting & Stock-Out Warnings',
  'charts-grid': 'Revenue Trend & Top Quoted Products',
};

const WIDGET_ORDER_STORAGE_KEY = 'wings_analytics_widget_order_v1';

interface AnalyticsViewProps {
  quotations: Quotation[];
  items: CatalogItem[];
  customers: Customer[];
}

function severityStyles(severity: StockSeverity | string): string {
  switch (severity) {
    case 'Critical':
      return 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30';
    case 'High':
      return 'bg-amber-500/15 text-amber-800 dark:text-amber-200 border-amber-500/30';
    case 'Medium':
      return 'bg-sky-500/15 text-sky-800 dark:text-sky-200 border-sky-500/30';
    default:
      return 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border-emerald-500/30';
  }
}

interface SortableWidgetFrameProps {
  id: AnalyticsWidgetId;
  title: string;
  index: number;
  total: number;
  onMove: (delta: -1 | 1) => void;
  children: React.ReactNode;
}

const SortableWidgetFrame: React.FC<SortableWidgetFrameProps> = ({
  id,
  title,
  index,
  total,
  onMove,
  children,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 30 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-testid={`analytics-widget-${id}`}
      className={`space-y-2 transition-shadow ${isDragging ? 'opacity-95 scale-[1.01]' : ''}`}
    >
      <div className="flex items-center justify-between gap-2 px-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label={`Drag to rearrange ${title}`}
            className="liquid-btn-ghost px-2 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-grab active:cursor-grabbing touch-none text-slate-600 dark:text-slate-300"
          >
            <GripVertical className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            <span>{title}</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => onMove(-1)}
            aria-label={`Move ${title} up`}
            className="liquid-btn-ghost p-1.5 rounded-full disabled:opacity-30 cursor-pointer"
          >
            <ArrowUp className="w-3 h-3" />
          </button>
          <button
            type="button"
            disabled={index === total - 1}
            onClick={() => onMove(1)}
            aria-label={`Move ${title} down`}
            className="liquid-btn-ghost p-1.5 rounded-full disabled:opacity-30 cursor-pointer"
          >
            <ArrowDown className="w-3 h-3" />
          </button>
        </div>
      </div>

      {children}
    </div>
  );
};

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  quotations,
  items,
  customers,
}) => {
  const [forecastLoading, setForecastLoading] = useState(false);
  const [forecast, setForecast] = useState<InventoryForecastResult | null>(null);
  const [forecastError, setForecastError] = useState<string | null>(null);

  const [widgetOrder, setWidgetOrder] = useState<AnalyticsWidgetId[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(WIDGET_ORDER_STORAGE_KEY) || 'null');
      return normalizeSectionOrder(saved, DEFAULT_WIDGET_ORDER);
    } catch {
      return [...DEFAULT_WIDGET_ORDER];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(WIDGET_ORDER_STORAGE_KEY, JSON.stringify(widgetOrder));
    } catch {
      // ignore storage errors
    }
  }, [widgetOrder]);

  const [snapToGrid, setSnapToGrid] = useState<boolean>(true);
  const [isDraggingWidget, setIsDraggingWidget] = useState<boolean>(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const widgetDragModifiers = useMemo(
    () => [createSnapToGridModifier(16, snapToGrid)],
    [snapToGrid]
  );

  const handleWidgetDragEnd = (event: DragEndEvent) => {
    setIsDraggingWidget(false);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setWidgetOrder((prev) =>
      reorderSectionList(prev, active.id as AnalyticsWidgetId, over.id as AnalyticsWidgetId)
    );
  };

  const baselineWarnings = useMemo(
    () => computeStockOutWarnings(items, quotations),
    [items, quotations]
  );

  const metrics = useMemo(() => {
    const totalSalesLkr = quotations.reduce((sum, q) => sum + (q.grandTotalLkr || 0), 0);
    const approvedLkr = quotations
      .filter((q) => q.status === 'Approved')
      .reduce((sum, q) => sum + (q.grandTotalLkr || 0), 0);
    const activeItems = items.filter((i) => !i.deleted);
    const lowStockCount = activeItems.filter((i) => i.stockLevel <= i.reorderPoint).length;
    return {
      totalSalesLkr,
      approvedLkr,
      quoteCount: quotations.length,
      customerCount: customers.length,
      activeItemCount: activeItems.length,
      lowStockCount,
    };
  }, [quotations, items, customers]);

  const trendData = useMemo(() => {
    if (quotations.length === 0) return [];
    const byDate = new Map<string, number>();
    quotations.forEach((q) => {
      const key = q.payload.issueDate || q.createdAt.slice(0, 10);
      byDate.set(key, (byDate.get(key) || 0) + (q.grandTotalLkr || 0));
    });
    return Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, totalLkr]) => ({ date, totalLkr: Math.round(totalLkr) }));
  }, [quotations]);

  const topProducts = useMemo(() => {
    const map = new Map<string, { name: string; revenueLkr: number; units: number }>();
    quotations.forEach((q) => {
      q.payload.lineItems.forEach((li) => {
        const prev = map.get(li.name) || { name: li.name, revenueLkr: 0, units: 0 };
        const qty = li.quantity * (li.unitMultiplier || 1);
        prev.revenueLkr += qty * li.unitPriceLkr * (1 - (li.discountPercent || 0) / 100);
        prev.units += qty;
        map.set(li.name, prev);
      });
    });
    return Array.from(map.values())
      .sort((a, b) => b.revenueLkr - a.revenueLkr)
      .slice(0, 6);
  }, [quotations]);

  const runAiForecast = async () => {
    setForecastLoading(true);
    setForecastError(null);
    try {
      const res = await authFetch('/api/ai/forecast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: items.filter((i) => !i.deleted),
          quotations: quotations.map((q) => ({
            quoteNumber: q.quoteNumber,
            status: q.status,
            date: q.payload.issueDate,
            grandTotalLkr: q.grandTotalLkr,
            items: q.payload.lineItems.map((li) => ({
              name: li.name,
              sku: li.sku,
              qty: li.quantity * (li.unitMultiplier || 1),
            })),
          })),
          baselineWarnings,
        }),
      });
      const data = await readJsonResponse<InventoryForecastResult>(
        res,
        'Forecast request failed'
      );
      setForecast(data);
    } catch (err) {
      setForecastError(err instanceof Error ? err.message : 'Unable to generate forecast.');
    } finally {
      setForecastLoading(false);
    }
  };

  const displayedWarnings = useMemo(() => {
    if (forecast && forecast.stockOutWarnings && forecast.stockOutWarnings.length > 0) {
      return forecast.stockOutWarnings;
    }
    return baselineWarnings;
  }, [forecast, baselineWarnings]);

  const renderWidget = (id: AnalyticsWidgetId) => {
    if (id === 'kpi-strip') {
      return (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="liquid-glass rounded-[24px] p-5">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Total Quoted Pipeline</span>
              <TrendingUp className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            </div>
            <p className="mt-2 text-2xl font-mono-num font-bold text-slate-900 dark:text-white">
              {formatMoney(metrics.totalSalesLkr, 'LKR')}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
              Approved: {formatMoney(metrics.approvedLkr, 'LKR')}
            </p>
          </div>

          <div className="liquid-glass rounded-[24px] p-5">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Saved Quotations</span>
              <FileSpreadsheet className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            </div>
            <p className="mt-2 text-2xl font-mono-num font-bold text-slate-900 dark:text-white">
              {metrics.quoteCount}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Across all currencies (normalized LKR)
            </p>
          </div>

          <div className="liquid-glass rounded-[24px] p-5">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Active CRM Clients</span>
              <Users className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            </div>
            <p className="mt-2 text-2xl font-mono-num font-bold text-slate-900 dark:text-white">
              {metrics.customerCount}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Synced with Quotation Builder
            </p>
          </div>

          <div className="liquid-glass rounded-[24px] p-5">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Catalog SKUs &amp; Stock Risk</span>
              <Package className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            </div>
            <p className="mt-2 text-2xl font-mono-num font-bold text-slate-900 dark:text-white">
              {metrics.activeItemCount}
            </p>
            <p
              className={`mt-1 text-xs font-medium ${
                baselineWarnings.length > 0
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {baselineWarnings.length > 0
                ? `${baselineWarnings.length} SKU(s) flagged for stock-out risk`
                : 'All stock levels nominal'}
            </p>
          </div>
        </div>
      );
    }

    if (id === 'inventory-forecast') {
      return (
        <section
          data-testid="inventory-forecast-card"
          aria-label="AI Inventory Forecasting and Stock-Out Warnings"
          className="liquid-glass-strong rounded-[28px] p-6 space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-900/10 dark:border-sky-200/15">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-sky-600/15 dark:bg-sky-400/20 border border-sky-500/30 flex items-center justify-center shrink-0">
                <Boxes className="w-5 h-5 text-sky-700 dark:text-sky-300" />
              </div>
              <div>
                <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
                  AI Inventory Forecasting &amp; Stock-Out Warnings
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  Analyzes historical quotation velocity against catalog inventory to project upcoming
                  raw-material purchase orders and imminent stock-outs.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className="font-mono-num px-2.5 py-1 rounded-full bg-slate-900/5 dark:bg-white/10 text-slate-700 dark:text-slate-200">
                {displayedWarnings.length} Warning{displayedWarnings.length === 1 ? '' : 's'}
              </span>
              {forecast && (
                <span className="font-medium px-2.5 py-1 rounded-full bg-sky-500/15 text-sky-800 dark:text-sky-200">
                  AI Forecast Active
                </span>
              )}
            </div>
          </div>

          {forecastError && (
            <div
              role="alert"
              className="rounded-2xl bg-red-500/10 border border-red-500/25 p-4 text-xs text-red-700 dark:text-red-300"
            >
              {forecastError}
            </div>
          )}

          {forecast?.summary && (
            <div className="rounded-2xl bg-sky-500/10 dark:bg-sky-400/10 border border-sky-500/25 p-4 text-xs sm:text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
              {forecast.summary}
            </div>
          )}

          <div className="grid lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-6 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-display font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span>Potential Stock-Out Warnings</span>
                </h3>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Live Quotation Velocity
                </span>
              </div>

              {displayedWarnings.length === 0 ? (
                <div className="rounded-2xl bg-white/60 dark:bg-slate-900/50 border border-slate-900/10 dark:border-sky-200/15 p-5 flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">
                      No Immediate Stock-Out Warnings Detected
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                      Add glove SKUs with reorder thresholds in Catalog and save client quotations, or
                      run the AI Inventory Forecast to project upcoming seasonal demand buffers.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                  {displayedWarnings.map((w, idx) => (
                    <div
                      key={`${w.itemName}-${idx}`}
                      className="rounded-2xl bg-white/70 dark:bg-slate-900/60 border border-slate-900/10 dark:border-sky-200/15 p-4 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {w.itemName}
                          </p>
                          {'sku' in w && w.sku && (
                            <p className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                              SKU: {w.sku}
                            </p>
                          )}
                        </div>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${severityStyles(
                            w.severity
                          )}`}
                        >
                          {w.severity} Risk
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono-num text-slate-700 dark:text-slate-200">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          Est. {w.daysUntilStockout} day{w.daysUntilStockout === 1 ? '' : 's'} left
                        </span>
                        {'currentStock' in w && typeof w.currentStock === 'number' && (
                          <span>Stock: {w.currentStock}</span>
                        )}
                        {'quotedDemand' in w && typeof w.quotedDemand === 'number' && (
                          <span>Quoted: {w.quotedDemand}</span>
                        )}
                        <span className="font-semibold text-sky-700 dark:text-sky-300">
                          Restock +{w.recommendedOrderQty}
                        </span>
                      </div>

                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {w.warningReason}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-6 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-display font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  <span>Upcoming Raw Material Purchase Requirements</span>
                </h3>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Yarn · Nitrile · Packaging
                </span>
              </div>

              {!forecast ? (
                <div className="rounded-2xl bg-white/60 dark:bg-slate-900/50 border border-dashed border-sky-500/35 p-5 flex flex-col items-start gap-3">
                  <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                    Generate a Gemini AI demand forecast to translate your quotation pipeline into
                    concrete raw material purchase orders (cotton &amp; knitted yarn, 13G/15G nylon
                    filament, nitrile dipping latex, PVC grip dots, and export cartons).
                  </p>
                  <button
                    type="button"
                    disabled={forecastLoading}
                    onClick={() => void runAiForecast()}
                    className="liquid-btn-primary px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {forecastLoading
                        ? 'Calculating Raw Material Orders…'
                        : 'Forecast Raw Material Purchases'}
                    </span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                  {forecast.rawMaterialRequirements.map((req, idx) => (
                    <div
                      key={`${req.materialName}-${idx}`}
                      className="rounded-2xl bg-white/70 dark:bg-slate-900/60 border border-slate-900/10 dark:border-sky-200/15 p-4 space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-white">
                            {req.materialName}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {req.category} · Order {req.targetOrderBy}
                          </p>
                        </div>
                        <span className="font-mono-num text-xs font-bold text-sky-700 dark:text-sky-300 shrink-0">
                          {req.estimatedQuantity.toLocaleString()} {req.unit}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {req.rationale}
                      </p>
                      {req.linkedProducts.length > 0 && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Linked SKUs: {req.linkedProducts.join(', ')}
                        </p>
                      )}
                    </div>
                  ))}

                  {forecast.procurementRecommendations.length > 0 && (
                    <div className="rounded-2xl bg-slate-900/5 dark:bg-white/5 p-3.5">
                      <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
                        Procurement Action Checklist
                      </p>
                      <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300 list-disc pl-4">
                        {forecast.procurementRecommendations.map((rec, i) => (
                          <li key={i}>{rec}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>
      );
    }

    return (
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="liquid-glass rounded-[28px] p-5">
          <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white mb-4">
            Quotation Volume Trend (LKR)
          </h2>
          {trendData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              Save quotations to visualize your revenue trend over time.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData}>
                  <defs>
                    <linearGradient id="wingsArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0284c7" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#0284c7" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="totalLkr"
                    stroke="#0284c7"
                    strokeWidth={2.5}
                    fill="url(#wingsArea)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="liquid-glass rounded-[28px] p-5">
          <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white mb-4">
            Top Quoted Products (LKR)
          </h2>
          {topProducts.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              Add line items and save quotations to compare product demand.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topProducts}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="revenueLkr" fill="#0369a1" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pb-28 space-y-5">
      <div className="liquid-glass rounded-[28px] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            Enterprise Analytics &amp; AI Inventory Forecasting
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
            Drag any widget handle to customize your dashboard layout · Live revenue pipeline &amp;
            AI procurement intelligence.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="analytics-snap-grid-toggle"
            onClick={() => setSnapToGrid((v) => !v)}
            className={`px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              snapToGrid ? 'liquid-btn-primary' : 'liquid-btn-ghost'
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5" />
            <span>Snap Grid: {snapToGrid ? '16px ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => setWidgetOrder([...DEFAULT_WIDGET_ORDER])}
            className="liquid-btn-ghost px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Dashboard Layout</span>
          </button>

          <button
            type="button"
            data-testid="run-ai-forecast-btn"
            disabled={forecastLoading}
            onClick={() => void runAiForecast()}
            className="liquid-btn-primary px-4 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {forecastLoading ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>
              {forecastLoading
                ? 'Analyzing Historical Quotations…'
                : forecast
                  ? 'Refresh AI Forecast'
                  : 'Run AI Inventory Forecast'}
            </span>
          </button>
        </div>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={widgetDragModifiers}
        onDragStart={() => setIsDraggingWidget(true)}
        onDragCancel={() => setIsDraggingWidget(false)}
        onDragEnd={handleWidgetDragEnd}
      >
        <SortableContext items={widgetOrder} strategy={verticalListSortingStrategy}>
          <div
            className={`space-y-5 rounded-[30px] transition-all ${
              isDraggingWidget && snapToGrid
                ? 'liquid-snap-grid-overlay p-2 ring-1 ring-sky-500/35'
                : ''
            }`}
            style={
              isDraggingWidget && snapToGrid
                ? ({ '--snap-grid-size': '16px' } as React.CSSProperties)
                : undefined
            }
          >
            {widgetOrder.map((widgetId, idx) => (
              <SortableWidgetFrame
                key={widgetId}
                id={widgetId}
                title={WIDGET_LABELS[widgetId]}
                index={idx}
                total={widgetOrder.length}
                onMove={(delta) =>
                  setWidgetOrder((prev) => moveSectionByDelta(prev, widgetId, delta))
                }
              >
                {renderWidget(widgetId)}
              </SortableWidgetFrame>
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
};
