/**
 * Privacy-Safe Live Visitor Analytics Aggregator for the Public QR Verification Portal.
 *
 * Strictly aggregates scan counts, recent activity windows, and anonymized device types
 * (`Desktop`, `Mobile`, `Tablet`, `Other`). NEVER exposes IP addresses, precise locations,
 * ISP gateways, emails, or personal user identifiers to public portal visitors.
 */

import type { PublicActivityEventType, PublicViewTelemetry } from '../types';

export type VisitorDeviceCategory = 'Desktop' | 'Mobile' | 'Tablet' | 'Other';

export interface DeviceBreakdownEntry {
  type: VisitorDeviceCategory;
  count: number;
  percent: number;
}

export interface AnonymizedScanEntry {
  id: string;
  eventType: PublicActivityEventType;
  actionLabel: string;
  deviceType: VisitorDeviceCategory;
  at: string;
  relativeTime: string;
}

export interface PublicVisitorAnalyticsSummary {
  totalScans: number;
  scansLast24h: number;
  scansLast7d: number;
  downloadsCount: number;
  lastScanAt: string | null;
  lastScanRelative: string;
  deviceBreakdown: DeviceBreakdownEntry[];
  recentActivity: AnonymizedScanEntry[];
  hasData: boolean;
}

/**
 * Classifies a raw device string (e.g. "Desktop (Windows 11)", "Mobile (iOS 18)", "iPad")
 * into a clean anonymized device category.
 */
export function classifyVisitorDeviceType(rawDevice?: string | null): VisitorDeviceCategory {
  const clean = String(rawDevice || '').trim().toLowerCase();
  if (!clean) return 'Other';
  if (/tablet|ipad|playbook|silk/.test(clean)) return 'Tablet';
  if (/mobile|iphone|ipod|android/.test(clean)) return 'Mobile';
  if (/desktop|windows|macos|mac os|linux|chromeos|ubuntu/.test(clean)) return 'Desktop';
  return 'Other';
}

/**
 * Formats an ISO timestamp into a concise human-readable relative label.
 */
export function formatRelativeScanTime(iso?: string | null, nowMs = Date.now()): string {
  if (!iso) return 'No scans yet';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return 'Recently';
  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(parsed).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function resolvePublicActionLabel(type: PublicActivityEventType): string {
  switch (type) {
    case 'page_view':
      return 'QR Verification Scan';
    case 'pdf_downloaded':
      return 'PDF Downloaded';
    case 'png_downloaded':
      return 'HD Image Saved';
    case 'quote_signed':
      return 'Document Signed';
    case 'ai_question_asked':
      return 'Concierge Inquiry';
    case 'tier_switched':
      return 'Package Configured';
    case 'whatsapp_clicked':
    case 'email_clicked':
      return 'Supplier Contacted';
    default:
      return 'Portal Visit';
  }
}

/**
 * Computes privacy-safe live visitor analytics for the Public QR Verification portal.
 */
export function computePublicVisitorAnalytics(
  telemetry?: PublicViewTelemetry | null,
  nowMs = Date.now()
): PublicVisitorAnalyticsSummary {
  const events = Array.isArray(telemetry?.recentEvents) ? telemetry!.recentEvents : [];
  const rawTotalViews =
    typeof telemetry?.totalViews === 'number' && Number.isFinite(telemetry.totalViews)
      ? Math.max(0, Math.floor(telemetry.totalViews))
      : 0;

  const pageViewEvents = events.filter((ev) => ev.type === 'page_view');
  const totalScans = Math.max(rawTotalViews, pageViewEvents.length);

  const ms24h = 24 * 60 * 60 * 1000;
  const ms7d = 7 * ms24h;

  let scansLast24h = 0;
  let scansLast7d = 0;
  let downloadsCount = 0;

  const deviceCounts: Record<VisitorDeviceCategory, number> = {
    Desktop: 0,
    Mobile: 0,
    Tablet: 0,
    Other: 0,
  };

  for (const ev of events) {
    const ts = Date.parse(ev.at || '');
    const isValidTs = Number.isFinite(ts);
    const age = isValidTs ? Math.max(0, nowMs - ts) : Number.POSITIVE_INFINITY;

    if (ev.type === 'page_view') {
      if (age <= ms24h) scansLast24h += 1;
      if (age <= ms7d) scansLast7d += 1;
      const cat = classifyVisitorDeviceType(ev.device);
      deviceCounts[cat] += 1;
    } else if (ev.type === 'pdf_downloaded' || ev.type === 'png_downloaded') {
      downloadsCount += 1;
    }
  }

  // Fallback: if totalViews > 0 but recentEvents had no page_view entries (e.g. legacy snapshot)
  const countedDevices =
    deviceCounts.Desktop + deviceCounts.Mobile + deviceCounts.Tablet + deviceCounts.Other;
  if (countedDevices === 0 && totalScans > 0) {
    const fallbackCat = classifyVisitorDeviceType(telemetry?.lastDevice);
    deviceCounts[fallbackCat] = totalScans;
    const lastTs = Date.parse(telemetry?.lastViewedAt || '');
    if (Number.isFinite(lastTs)) {
      const age = Math.max(0, nowMs - lastTs);
      if (age <= ms24h) scansLast24h = Math.max(scansLast24h, 1);
      if (age <= ms7d) scansLast7d = Math.max(scansLast7d, 1);
    }
  }

  const totalDeviceSamples =
    deviceCounts.Desktop + deviceCounts.Mobile + deviceCounts.Tablet + deviceCounts.Other;

  const orderedCategories: VisitorDeviceCategory[] = ['Mobile', 'Desktop', 'Tablet', 'Other'];
  const nonZero = orderedCategories.filter((cat) => deviceCounts[cat] > 0);
  let deviceBreakdown: DeviceBreakdownEntry[] = [];

  if (totalDeviceSamples > 0 && nonZero.length > 0) {
    // Largest-remainder rounding so displayed percentages cleanly sum to 100%
    const rawEntries = nonZero.map((type) => {
      const exact = (deviceCounts[type] / totalDeviceSamples) * 100;
      return {
        type,
        count: deviceCounts[type],
        floor: Math.floor(exact),
        rem: exact - Math.floor(exact),
      };
    });
    let remainder = 100 - rawEntries.reduce((sum, e) => sum + e.floor, 0);
    const byRem = [...rawEntries].sort((a, b) => b.rem - a.rem);
    for (let i = 0; i < byRem.length && remainder > 0; i += 1) {
      byRem[i].floor += 1;
      remainder -= 1;
    }
    deviceBreakdown = rawEntries
      .map((e) => ({
        type: e.type,
        count: e.count,
        percent: e.floor,
      }))
      .sort((a, b) => b.count - a.count);
  }

  const recentActivity: AnonymizedScanEntry[] = events.slice(0, 5).map((ev, idx) => ({
    id: `${ev.type}_${ev.at}_${idx}`,
    eventType: ev.type,
    actionLabel: resolvePublicActionLabel(ev.type),
    deviceType: classifyVisitorDeviceType(ev.device),
    at: ev.at,
    relativeTime: formatRelativeScanTime(ev.at, nowMs),
  }));

  const lastScanAt = telemetry?.lastViewedAt || events[0]?.at || null;

  return {
    totalScans,
    scansLast24h,
    scansLast7d,
    downloadsCount,
    lastScanAt,
    lastScanRelative: formatRelativeScanTime(lastScanAt, nowMs),
    deviceBreakdown,
    recentActivity,
    hasData: totalScans > 0 || events.length > 0,
  };
}
