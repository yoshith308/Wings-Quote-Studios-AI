import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Eye,
  X,
  RefreshCw,
  MapPin,
  Monitor,
  Smartphone,
  Tablet,
  Globe,
  FileDown,
  Image as ImageIcon,
  MessageCircle,
  Mail,
  Sparkles,
  Layers,
  PenTool,
  Clock,
} from 'lucide-react';
import type { DocumentMode, PublicActivityEventType, PublicViewTelemetry } from '../types';
import {
  LIQUID_BACKDROP_VARIANTS,
  LIQUID_BUTTON_SPRING,
  LIQUID_PANEL_VARIANTS,
} from '../utils/liquidModalMotion';

interface ViewerActivityBadgeProps {
  shareId: string;
  quoteNumber: string;
  documentMode?: DocumentMode;
  telemetry?: PublicViewTelemetry;
  compact?: boolean;
  onRefresh?: (shareId: string) => Promise<void> | void;
}

const EVENT_META: Record<
  PublicActivityEventType,
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    toneClass: string;
  }
> = {
  page_view: {
    label: 'Opened Public Link',
    icon: Eye,
    toneClass:
      'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25',
  },
  pdf_downloaded: {
    label: 'Downloaded A4 PDF',
    icon: FileDown,
    toneClass:
      'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border-indigo-500/25',
  },
  png_downloaded: {
    label: 'Downloaded HD PNG',
    icon: ImageIcon,
    toneClass:
      'bg-slate-500/12 text-slate-700 dark:text-slate-200 border-slate-500/25',
  },
  whatsapp_clicked: {
    label: 'Clicked WhatsApp',
    icon: MessageCircle,
    toneClass:
      'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  },
  email_clicked: {
    label: 'Clicked Email',
    icon: Mail,
    toneClass:
      'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25',
  },
  ai_question_asked: {
    label: 'Asked AI Assistant',
    icon: Sparkles,
    toneClass:
      'bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/25',
  },
  tier_switched: {
    label: 'Switched Package Tier',
    icon: Layers,
    toneClass:
      'bg-slate-500/12 text-slate-700 dark:text-slate-200 border-slate-500/25',
  },
  quote_signed: {
    label: 'Signed & Approved',
    icon: PenTool,
    toneClass:
      'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border-emerald-500/30',
  },
};

export function formatRelativeActivityTime(iso?: string, nowMs = Date.now()): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 45) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString();
}

export function extractShortCityLabel(location?: string): string {
  const raw = String(location || '').trim();
  if (!raw) return '';
  if (
    raw.toLowerCase() === 'unknown location' ||
    raw.toLowerCase().startsWith('timezone:')
  ) {
    return '';
  }
  const withoutIsp = raw.split('·')[0].trim();
  const firstSegment = withoutIsp.split(',')[0].trim();
  return firstSegment.slice(0, 28);
}

export const ISP_GATEWAY_TOOLTIP =
  'Location is derived from the viewer’s public IP gateway. Sri Lankan ISPs frequently route regional traffic (such as Beliatta or Southern Province) through Colombo gateways.';

export function formatHonestIspLocation(location?: string): string {
  const raw = String(location || '').trim();
  if (!raw) return '—';
  const lower = raw.toLowerCase();
  if (
    lower === 'unknown location' ||
    lower.startsWith('timezone:') ||
    lower.includes('approximate (isp gateway)')
  ) {
    return raw;
  }
  return `${raw} · Approximate (ISP Gateway)`;
}

function DeviceIcon({ device }: { device: string }) {
  const lower = device.toLowerCase();
  if (lower.includes('iphone') || lower.includes('android') || lower.includes('mobile')) {
    return <Smartphone className="w-3.5 h-3.5 shrink-0" />;
  }
  if (lower.includes('ipad') || lower.includes('tablet')) {
    return <Tablet className="w-3.5 h-3.5 shrink-0" />;
  }
  return <Monitor className="w-3.5 h-3.5 shrink-0" />;
}

export const ViewerActivityBadge: React.FC<ViewerActivityBadgeProps> = ({
  shareId,
  quoteNumber,
  documentMode = 'quotation',
  telemetry,
  compact = false,
  onRefresh,
}) => {
  const [open, setOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const totalViews = telemetry?.totalViews ?? 0;
  const recentEvents = telemetry?.recentEvents ?? [];
  const hasActivity = totalViews > 0 || recentEvents.length > 0;
  const relativeLast = formatRelativeActivityTime(
    telemetry?.lastViewedAt || recentEvents[0]?.at
  );
  const shortCity = extractShortCityLabel(
    telemetry?.lastLocation || recentEvents[0]?.location
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const handleRefresh = async () => {
    if (!onRefresh || refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh(shareId);
    } finally {
      setRefreshing(false);
    }
  };

  const handleOpen = (e: React.MouseEvent) => {
    e.stopPropagation();
    setOpen(true);
    if (onRefresh) {
      void handleRefresh();
    }
  };

  const docLabel =
    documentMode === 'invoice'
      ? 'Invoice'
      : documentMode === 'note'
        ? 'Official Note'
        : 'Quotation';

  const summaryPillText = hasActivity
    ? [
        `${totalViews || recentEvents.length} ${(totalViews || recentEvents.length) === 1 ? 'view' : 'views'}`,
        relativeLast,
        shortCity,
      ]
        .filter(Boolean)
        .join(' · ')
    : 'Not opened yet';

  return (
    <>
      <motion.button
        type="button"
        whileTap={{ scale: 0.97 }}
        transition={LIQUID_BUTTON_SPRING}
        data-testid={`viewer-activity-pill-${shareId}`}
        onClick={handleOpen}
        title={
          hasActivity
            ? `Click to inspect viewer timeline · ${telemetry?.lastLocation || 'Location unavailable'}`
            : 'Click to check public link viewer activity'
        }
        className={`inline-flex items-center gap-1.5 rounded-full border transition-colors cursor-pointer backdrop-blur-md select-none ${
          compact ? 'px-2.5 py-0.5 text-[10.5px]' : 'px-2.5 py-1 text-[11px]'
        } font-medium ${
          hasActivity
            ? 'bg-white/75 dark:bg-slate-800/70 border-sky-500/25 dark:border-sky-300/25 text-sky-800 dark:text-sky-200 hover:bg-white/95 dark:hover:bg-slate-800/90 shadow-xs'
            : 'bg-white/55 dark:bg-slate-900/45 border-slate-900/10 dark:border-white/10 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800/70'
        }`}
      >
        <Eye
          className={`${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} shrink-0 ${
            hasActivity ? 'text-sky-600 dark:text-sky-300' : 'text-slate-400 dark:text-slate-500'
          }`}
        />
        <span className="truncate max-w-[230px] font-mono-num">{summaryPillText}</span>
      </motion.button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                key={`viewer-activity-backdrop-${shareId}`}
                variants={LIQUID_BACKDROP_VARIANTS}
                initial="hidden"
                animate="visible"
                exit="exit"
                role="dialog"
                aria-modal="true"
                aria-label={`Viewer Activity Timeline for ${quoteNumber}`}
                onClick={() => setOpen(false)}
                className="fixed inset-0 z-[120] bg-slate-950/35 backdrop-blur-md flex items-center justify-center p-4"
              >
                <motion.div
                  variants={LIQUID_PANEL_VARIANTS}
                  onClick={(e) => e.stopPropagation()}
                  data-testid={`viewer-activity-modal-${shareId}`}
                  className="liquid-glass-strong w-full max-w-2xl max-h-[84vh] rounded-[28px] border border-white/60 dark:border-white/15 shadow-2xl flex flex-col overflow-hidden"
                >
              {/* Modal Header */}
              <div className="px-6 py-4 border-b border-slate-900/10 dark:border-white/10 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-sky-500/12 border border-sky-500/25 flex items-center justify-center shrink-0">
                    <Eye className="w-5 h-5 text-sky-600 dark:text-sky-300" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-display font-bold text-base text-slate-900 dark:text-white truncate">
                        Viewer Activity Timeline
                      </h3>
                      <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-slate-900/5 dark:bg-white/10 text-slate-700 dark:text-slate-200 font-mono-num">
                        {docLabel} #{quoteNumber}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Silent real-time recipient visits, downloads, inquiries, and approvals
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {onRefresh && (
                    <button
                      type="button"
                      onClick={() => void handleRefresh()}
                      disabled={refreshing}
                      title="Refresh viewer telemetry"
                      className="liquid-btn-ghost h-9 w-9 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-4 h-4 text-slate-600 dark:text-slate-300 ${
                          refreshing ? 'animate-spin' : ''
                        }`}
                      />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close activity timeline"
                    className="liquid-btn-ghost h-9 w-9 rounded-full flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                  </button>
                </div>
              </div>

              {/* Summary KPI Strip */}
              <div className="px-6 py-3.5 grid grid-cols-2 sm:grid-cols-4 gap-2.5 border-b border-slate-900/10 dark:border-white/10 bg-white/35 dark:bg-slate-900/30">
                <div className="rounded-2xl bg-white/70 dark:bg-slate-900/55 border border-slate-900/8 dark:border-white/10 px-3 py-2.5">
                  <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                    Total Opens
                  </p>
                  <p className="font-mono-num font-bold text-lg text-slate-900 dark:text-white mt-0.5">
                    {totalViews}
                  </p>
                </div>
                <div className="rounded-2xl bg-white/70 dark:bg-slate-900/55 border border-slate-900/8 dark:border-white/10 px-3 py-2.5">
                  <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                    Last Activity
                  </p>
                  <p className="font-mono-num font-semibold text-xs text-slate-900 dark:text-white mt-1.5 truncate">
                    {relativeLast || 'Not opened yet'}
                  </p>
                </div>
                <div
                  className="rounded-2xl bg-white/70 dark:bg-slate-900/55 border border-slate-900/8 dark:border-white/10 px-3 py-2.5"
                  title={ISP_GATEWAY_TOOLTIP}
                >
                  <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                    Approx. City (ISP Gateway)
                  </p>
                  <p
                    className="font-medium text-xs text-slate-900 dark:text-white mt-1.5 truncate"
                    title={`${formatHonestIspLocation(telemetry?.lastLocation)} — ${ISP_GATEWAY_TOOLTIP}`}
                  >
                    {formatHonestIspLocation(telemetry?.lastLocation)}
                  </p>
                </div>
                <div className="rounded-2xl bg-white/70 dark:bg-slate-900/55 border border-slate-900/8 dark:border-white/10 px-3 py-2.5">
                  <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                    Latest Device
                  </p>
                  <p
                    className="font-medium text-xs text-slate-900 dark:text-white mt-1.5 truncate"
                    title={telemetry?.lastDevice || '—'}
                  >
                    {telemetry?.lastDevice || '—'}
                  </p>
                </div>
              </div>

              {/* Event Timeline List */}
              <div className="flex-1 overflow-y-auto px-6 py-4 space-y-2.5">
                {recentEvents.length === 0 ? (
                  <div className="py-12 text-center space-y-2">
                    <div className="w-12 h-12 rounded-2xl bg-slate-900/5 dark:bg-white/10 flex items-center justify-center mx-auto">
                      <Eye className="w-5 h-5 text-slate-400 dark:text-slate-500" />
                    </div>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                      Not opened by recipient yet
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                      As soon as a client opens this verified QR link, downloads the A4 PDF/PNG, clicks WhatsApp or Email, asks the AI assistant, or signs online, every action will be logged here silently.
                    </p>
                  </div>
                ) : (
                  recentEvents.map((ev, idx) => {
                    const meta = EVENT_META[ev.type] || EVENT_META.page_view;
                    const Icon = meta.icon;
                    const formattedAt = ev.at
                      ? new Date(ev.at).toLocaleString(undefined, {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })
                      : '';
                    const rel = formatRelativeActivityTime(ev.at);
                    return (
                      <div
                        key={`${ev.type}-${ev.at}-${idx}`}
                        className="rounded-2xl bg-white/70 dark:bg-slate-900/55 border border-slate-900/8 dark:border-white/10 p-3.5 flex items-start gap-3"
                      >
                        <div
                          className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${meta.toneClass}`}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 flex-wrap min-w-0">
                              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                                {meta.label}
                              </span>
                              {ev.detail && (
                                <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-slate-900/5 dark:bg-white/10 text-slate-700 dark:text-slate-200 truncate max-w-[260px]">
                                  {ev.detail}
                                </span>
                              )}
                            </div>
                            <span
                              className="inline-flex items-center gap-1 text-[11px] font-mono-num text-slate-500 dark:text-slate-400 shrink-0"
                              title={formattedAt}
                            >
                              <Clock className="w-3 h-3" />
                              {rel ? `${rel} · ${formattedAt}` : formattedAt}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                            <span
                              className="inline-flex items-center gap-1 min-w-0"
                              title={ISP_GATEWAY_TOOLTIP}
                            >
                              <MapPin className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                              <span className="truncate">
                                {ev.location
                                  ? formatHonestIspLocation(ev.location)
                                  : 'Unknown location'}
                              </span>
                            </span>
                            <span className="inline-flex items-center gap-1 shrink-0">
                              <DeviceIcon device={ev.device || ''} />
                              <span>{ev.device || 'Desktop'}</span>
                            </span>
                            <span className="inline-flex items-center gap-1 shrink-0">
                              <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span>{ev.browser || 'Unknown Browser'}</span>
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
};
