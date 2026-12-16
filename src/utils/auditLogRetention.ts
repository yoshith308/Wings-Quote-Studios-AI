import type {
  AuditLogResetMode,
  AuditLogResetPreset,
  AuditLogRetentionPolicy,
  WorkspaceAuditLogEntry,
} from '../types';

export const MS_PER_DAY = 86_400_000;
export const DEFAULT_AUDIT_RETENTION_DAYS = 30;
export const MIN_AUDIT_RETENTION_DAYS = 1;
export const MAX_AUDIT_RETENTION_DAYS = 3650;

export interface AuditRetentionPresetOption {
  id: AuditLogResetPreset;
  label: string;
  shortLabel: string;
  days: number | null;
}

export const AUDIT_RETENTION_PRESET_OPTIONS: AuditRetentionPresetOption[] = [
  { id: '7_days', label: '7 Days', shortLabel: '7d', days: 7 },
  { id: '14_days', label: '14 Days', shortLabel: '14d', days: 14 },
  { id: '30_days', label: '1 Month (30 Days)', shortLabel: '1 Month', days: 30 },
  { id: '60_days', label: '2 Months (60 Days)', shortLabel: '2 Months', days: 60 },
  { id: '90_days', label: '3 Months (90 Days)', shortLabel: '90d', days: 90 },
  { id: '180_days', label: '6 Months (180 Days)', shortLabel: '6 Months', days: 180 },
  { id: '365_days', label: '1 Year (365 Days)', shortLabel: '1 Year', days: 365 },
  { id: 'custom', label: 'Custom', shortLabel: 'Custom', days: null },
  { id: 'never', label: 'Never (Manual Only)', shortLabel: 'Never', days: null },
];

export type CustomDurationUnit = 'days' | 'weeks' | 'months';

const VALID_PRESETS = new Set<AuditLogResetPreset>(
  AUDIT_RETENTION_PRESET_OPTIONS.map((p) => p.id)
);

export function clampRetentionDays(days: number): number {
  if (!Number.isFinite(days)) return DEFAULT_AUDIT_RETENTION_DAYS;
  return Math.min(
    MAX_AUDIT_RETENTION_DAYS,
    Math.max(MIN_AUDIT_RETENTION_DAYS, Math.round(days))
  );
}

export function convertDurationToDays(value: number, unit: CustomDurationUnit): number {
  const safeVal = Number.isFinite(value) ? Math.max(1, Math.round(value)) : 1;
  const multiplier = unit === 'months' ? 30 : unit === 'weeks' ? 7 : 1;
  return clampRetentionDays(safeVal * multiplier);
}

export function inferPresetFromDays(
  days: number,
  autoResetEnabled: boolean
): AuditLogResetPreset {
  if (!autoResetEnabled) return 'never';
  const clamped = clampRetentionDays(days);
  const match = AUDIT_RETENTION_PRESET_OPTIONS.find((p) => p.days === clamped);
  return match ? match.id : 'custom';
}

export function buildDefaultAuditLogRetentionPolicy(
  nowIso: string = new Date().toISOString()
): AuditLogRetentionPolicy {
  return {
    id: 'audit_log_retention',
    autoResetEnabled: true,
    preset: '30_days',
    retentionDays: DEFAULT_AUDIT_RETENTION_DAYS,
    resetMode: 'full_cycle_reset',
    lastResetAt: nowIso,
    updatedBy: 'System Default',
    updatedAt: nowIso,
  };
}

export function normalizeAuditLogRetentionPolicy(
  raw: unknown,
  fallbackNowIso: string = new Date().toISOString()
): AuditLogRetentionPolicy {
  const fallback = buildDefaultAuditLogRetentionPolicy(fallbackNowIso);
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;

  const rawPreset =
    typeof obj.preset === 'string' && VALID_PRESETS.has(obj.preset as AuditLogResetPreset)
      ? (obj.preset as AuditLogResetPreset)
      : undefined;

  const autoResetEnabled =
    rawPreset === 'never'
      ? false
      : typeof obj.autoResetEnabled === 'boolean'
        ? obj.autoResetEnabled
        : fallback.autoResetEnabled;

  const presetOpt = rawPreset
    ? AUDIT_RETENTION_PRESET_OPTIONS.find((p) => p.id === rawPreset)
    : undefined;

  const retentionDays =
    typeof obj.retentionDays === 'number' && Number.isFinite(obj.retentionDays)
      ? clampRetentionDays(obj.retentionDays)
      : presetOpt?.days ?? fallback.retentionDays;

  const preset: AuditLogResetPreset =
    rawPreset ?? inferPresetFromDays(retentionDays, autoResetEnabled);

  const resetMode: AuditLogResetMode =
    obj.resetMode === 'rolling_expiry' || obj.resetMode === 'full_cycle_reset'
      ? obj.resetMode
      : fallback.resetMode;

  const lastResetAt =
    typeof obj.lastResetAt === 'string' && Number.isFinite(Date.parse(obj.lastResetAt))
      ? obj.lastResetAt
      : fallback.lastResetAt;

  const updatedAt =
    typeof obj.updatedAt === 'string' && Number.isFinite(Date.parse(obj.updatedAt))
      ? obj.updatedAt
      : fallback.updatedAt;

  const updatedBy =
    typeof obj.updatedBy === 'string' && obj.updatedBy.trim()
      ? obj.updatedBy.trim().slice(0, 200)
      : fallback.updatedBy;

  return {
    id: 'audit_log_retention',
    autoResetEnabled,
    preset,
    retentionDays,
    resetMode,
    lastResetAt,
    updatedBy,
    updatedAt,
  };
}

export function formatRetentionWindowLabel(policy: AuditLogRetentionPolicy): string {
  if (!policy.autoResetEnabled || policy.preset === 'never') {
    return 'Manual Only (Auto-Reset Off)';
  }
  const days = clampRetentionDays(policy.retentionDays);
  if (days === 30) return '1 Month (30 days)';
  if (days === 60) return '2 Months (60 days)';
  if (days === 90) return '3 Months (90 days)';
  if (days === 180) return '6 Months (180 days)';
  if (days === 365) return '1 Year (365 days)';
  if (days % 30 === 0 && days < 365) {
    const months = days / 30;
    return `${months} Month${months === 1 ? '' : 's'} (${days} days)`;
  }
  if (days % 7 === 0 && days <= 28) {
    const weeks = days / 7;
    return `${weeks} Week${weeks === 1 ? '' : 's'} (${days} days)`;
  }
  return `${days} Day${days === 1 ? '' : 's'}`;
}

export function formatCountdownLabel(msRemaining: number): string {
  if (!Number.isFinite(msRemaining) || msRemaining <= 0) return 'Due now';
  const totalMinutes = Math.ceil(msRemaining / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days >= 1) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  if (hours >= 1) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  return `${Math.max(1, minutes)}m`;
}

export interface AuditLogResetEvaluation {
  shouldReset: boolean;
  entryIdsToDelete: string[];
  cutoffIso: string | null;
  nextResetAtIso: string | null;
  msUntilNextReset: number | null;
  remainingLabel: string;
}

/**
 * Evaluates whether the Owner Activity & Audit Log should automatically reset or prune
 * expired entries under the active customizable retention policy.
 */
export function evaluateAuditLogReset(
  entries: WorkspaceAuditLogEntry[],
  policy: AuditLogRetentionPolicy,
  nowMs: number = Date.now()
): AuditLogResetEvaluation {
  if (!policy.autoResetEnabled || policy.preset === 'never') {
    return {
      shouldReset: false,
      entryIdsToDelete: [],
      cutoffIso: null,
      nextResetAtIso: null,
      msUntilNextReset: null,
      remainingLabel: 'Auto-reset paused',
    };
  }

  const retentionMs = clampRetentionDays(policy.retentionDays) * MS_PER_DAY;

  if (policy.resetMode === 'rolling_expiry') {
    const cutoffMs = nowMs - retentionMs;
    const cutoffIso = new Date(cutoffMs).toISOString();
    const expiredIds: string[] = [];
    let oldestActiveMs: number | null = null;

    for (const entry of entries) {
      const createdMs = Date.parse(entry.createdAt);
      if (!Number.isFinite(createdMs)) continue;
      if (createdMs < cutoffMs) {
        expiredIds.push(entry.id);
      } else if (oldestActiveMs === null || createdMs < oldestActiveMs) {
        oldestActiveMs = createdMs;
      }
    }

    const nextExpiryMs =
      oldestActiveMs !== null ? oldestActiveMs + retentionMs : nowMs + retentionMs;
    const msUntilNext = Math.max(0, nextExpiryMs - nowMs);

    return {
      shouldReset: expiredIds.length > 0,
      entryIdsToDelete: expiredIds,
      cutoffIso,
      nextResetAtIso: new Date(nextExpiryMs).toISOString(),
      msUntilNextReset: msUntilNext,
      remainingLabel:
        expiredIds.length > 0
          ? `Pruning ${expiredIds.length} expired`
          : oldestActiveMs !== null
            ? `Next prune in ${formatCountdownLabel(msUntilNext)}`
            : `Rolling ${formatRetentionWindowLabel(policy)}`,
    };
  }

  // Default: 'full_cycle_reset' — resets the entire audit log after the configured cycle (default: 1 month)
  const parsedLastResetMs = Date.parse(policy.lastResetAt);
  const oldestEntryMs = entries.reduce<number | null>((min, e) => {
    const ts = Date.parse(e.createdAt);
    if (!Number.isFinite(ts)) return min;
    return min === null || ts < min ? ts : min;
  }, null);

  // Anchor cycle start to policy.lastResetAt (or oldest entry if older than lastResetAt wasn't explicitly reset later)
  const anchorMs = Number.isFinite(parsedLastResetMs)
    ? parsedLastResetMs
    : oldestEntryMs ?? nowMs;
  const nextResetMs = anchorMs + retentionMs;
  const isDue = nowMs >= nextResetMs;
  const msUntilNext = Math.max(0, nextResetMs - nowMs);

  // Also ensure entries strictly older than the configured retention window are cleared even if lastResetAt is recent
  const eligibleIds = isDue
    ? entries.map((e) => e.id)
    : [];

  return {
    shouldReset: isDue && entries.length > 0,
    entryIdsToDelete: eligibleIds,
    cutoffIso: isDue ? new Date(nowMs).toISOString() : null,
    nextResetAtIso: new Date(nextResetMs).toISOString(),
    msUntilNextReset: msUntilNext,
    remainingLabel: isDue
      ? 'Reset due now'
      : `Resets in ${formatCountdownLabel(msUntilNext)}`,
  };
}

export function buildAuditLogsCsv(entries: WorkspaceAuditLogEntry[]): string {
  const escapeCsv = (val: string) => {
    const safe = String(val ?? '').replace(/\r?\n/g, ' ');
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const header = ['Timestamp', 'Action', 'Actor Name', 'Actor Email', 'Target', 'Details'];
  const rows = entries.map((e) =>
    [e.createdAt, e.action, e.actorName, e.actorEmail, e.targetLabel, e.details]
      .map(escapeCsv)
      .join(',')
  );
  return [header.join(','), ...rows].join('\n');
}
