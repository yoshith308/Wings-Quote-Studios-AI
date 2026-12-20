import React, { useMemo } from 'react';
import {
  Activity,
  Monitor,
  Smartphone,
  Tablet,
  Globe,
  RefreshCw,
  Download,
  QrCode,
  Clock,
} from 'lucide-react';
import type { PublicViewTelemetry } from '../types';
import {
  computePublicVisitorAnalytics,
  type VisitorDeviceCategory,
} from '../utils/publicVisitorAnalytics';

export interface PublicVisitorAnalyticsWidgetProps {
  telemetry?: PublicViewTelemetry | null;
  isRefreshing?: boolean;
  lastSyncedAt?: number | null;
  onRefresh?: () => void;
  accentColor?: string;
}

function DeviceIcon({ type }: { type: VisitorDeviceCategory }) {
  switch (type) {
    case 'Mobile':
      return <Smartphone className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />;
    case 'Desktop':
      return <Monitor className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />;
    case 'Tablet':
      return <Tablet className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />;
    default:
      return <Globe className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />;
  }
}

/**
 * Privacy-safe Live Visitor Analytics widget for the Public QR Verification portal.
 * Displays real-time anonymized scan counts, recent 24h velocity, downloads,
 * and device category distribution — strictly zero IP, location, or PII disclosure.
 */
export const PublicVisitorAnalyticsWidget: React.FC<PublicVisitorAnalyticsWidgetProps> = ({
  telemetry,
  isRefreshing = false,
  lastSyncedAt = null,
  onRefresh,
  accentColor,
}) => {
  const summary = useMemo(() => computePublicVisitorAnalytics(telemetry), [telemetry]);

  const syncedLabel = useMemo(() => {
    if (!lastSyncedAt) return null;
    try {
      return new Date(lastSyncedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return null;
    }
  }, [lastSyncedAt]);

  const barAccent = accentColor || '#0284c7';

  return (
    <section
      data-testid="public-visitor-analytics-widget"
      aria-label="Live Visitor Analytics"
      className="liquid-glass rounded-[28px] p-5 sm:p-6 space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-full bg-sky-500/12 dark:bg-sky-400/15 flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white tracking-tight">
                Live Visitor Analytics
              </h2>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"
                />
                <span>Live</span>
              </span>
            </div>
            <p className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              Last scan ·{' '}
              <span className="font-mono-num tabular-nums text-slate-700 dark:text-slate-200 font-medium">
                {summary.lastScanRelative}
              </span>
              {syncedLabel ? (
                <>
                  {' · '}Updated <span className="font-mono-num tabular-nums">{syncedLabel}</span>
                </>
              ) : null}
            </p>
          </div>
        </div>

        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            aria-label="Refresh visitor analytics"
            className="liquid-btn-ghost h-8 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isRefreshing ? 'Syncing' : 'Refresh'}</span>
          </button>
        )}
      </div>

      {/* Primary KPI Strip (Single elevation, hairline dividers, tabular numerals) */}
      <div className="grid grid-cols-3 divide-x divide-slate-900/10 dark:divide-white/10 border-y border-slate-900/10 dark:border-white/10 py-3.5">
        <div className="pr-3 sm:pr-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <QrCode className="w-3 h-3 text-sky-600 dark:text-sky-400 shrink-0" />
            <span>Total Scans</span>
          </div>
          <p
            data-testid="visitor-analytics-total-scans"
            className="mt-1 text-2xl sm:text-[26px] font-display font-bold font-mono-num tabular-nums tracking-tight text-slate-900 dark:text-white leading-none"
          >
            {summary.totalScans.toLocaleString()}
          </p>
        </div>

        <div className="px-3 sm:px-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <Clock className="w-3 h-3 text-sky-600 dark:text-sky-400 shrink-0" />
            <span>Last 24h</span>
          </div>
          <p
            data-testid="visitor-analytics-last-24h"
            className="mt-1 text-2xl sm:text-[26px] font-display font-bold font-mono-num tabular-nums tracking-tight text-slate-900 dark:text-white leading-none"
          >
            {summary.scansLast24h.toLocaleString()}
          </p>
        </div>

        <div className="pl-3 sm:pl-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <Download className="w-3 h-3 text-sky-600 dark:text-sky-400 shrink-0" />
            <span>Downloads</span>
          </div>
          <p
            data-testid="visitor-analytics-downloads"
            className="mt-1 text-2xl sm:text-[26px] font-display font-bold font-mono-num tabular-nums tracking-tight text-slate-900 dark:text-white leading-none"
          >
            {summary.downloadsCount.toLocaleString()}
          </p>
        </div>
      </div>

      {/* Device Breakdown & Recent Anonymized Scans */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 md:gap-6">
        {/* Device Type Distribution */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Device Types
            </h3>
            {summary.hasData && (
              <span className="text-[11px] font-mono-num tabular-nums text-slate-500 dark:text-slate-400">
                7d scans · {summary.scansLast7d}
              </span>
            )}
          </div>

          {summary.deviceBreakdown.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
              Awaiting first verified QR scan on this document.
            </p>
          ) : (
            <ul data-testid="visitor-analytics-device-list" className="space-y-2.5">
              {summary.deviceBreakdown.map((entry) => (
                <li key={entry.type} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-100">
                      <DeviceIcon type={entry.type} />
                      <span>{entry.type}</span>
                    </span>
                    <span className="font-mono-num tabular-nums text-slate-600 dark:text-slate-300">
                      {entry.count} · {entry.percent}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-900/8 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500 ease-out"
                      style={{
                        width: `${Math.max(4, Math.min(100, entry.percent))}%`,
                        backgroundColor: barAccent,
                        opacity: 0.85,
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Recent Anonymized Activity */}
        <div className="space-y-2.5 md:border-l md:border-slate-900/10 md:dark:border-white/10 md:pl-6">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Recent Scan Activity
            </h3>
            <span className="text-[10.5px] text-slate-400 dark:text-slate-500">
              Anonymized
            </span>
          </div>

          {summary.recentActivity.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
              Verification scans and downloads appear here automatically.
            </p>
          ) : (
            <ul
              data-testid="visitor-analytics-recent-list"
              className="divide-y divide-slate-900/8 dark:divide-white/8"
            >
              {summary.recentActivity.map((item) => (
                <li
                  key={item.id}
                  className="py-1.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <DeviceIcon type={item.deviceType} />
                    <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                      {item.actionLabel}
                    </span>
                    <span className="text-slate-400 dark:text-slate-500 shrink-0">
                      · {item.deviceType}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono-num tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                    {item.relativeTime}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
};
