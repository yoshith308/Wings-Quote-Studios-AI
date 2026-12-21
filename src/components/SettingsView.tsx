import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Save,
  Upload,
  Download,
  Lock,
  LogOut,
  Sun,
  Moon,
  ShieldCheck,
  User,
  FileBadge,
  Sparkles,
  RefreshCw,
  GitMerge,
  RotateCcw,
  LayoutGrid,
  Barcode,
  Globe,
  Users,
  CheckCircle2,
  XCircle,
  Clock,
  Crown,
  Ban,
  Monitor,
  MapPin,
  Cpu,
  ExternalLink,
  UserMinus,
  Trash2,
  QrCode,
  Mail,
  Activity,
  Search,
  SlidersHorizontal,
  CalendarClock,
  KeyRound,
  Eye,
  EyeOff,
  Loader2,
  Plus,
} from 'lucide-react';
import type {
  AuditLogResetMode,
  AuditLogResetPreset,
  AuditLogRetentionPolicy,
  ConflictStrategy,
  CurrencyCode,
  DensityMode,
  GlobalDocumentDefaults,
  UserProfile,
  WorkspaceAuditActionType,
  WorkspaceAuditLogEntry,
} from '../types';
import {
  AUDIT_RETENTION_PRESET_OPTIONS,
  buildAuditLogsCsv,
  buildDefaultAuditLogRetentionPolicy,
  clampRetentionDays,
  convertDurationToDays,
  evaluateAuditLogReset,
  formatRetentionWindowLabel,
  type CustomDurationUnit,
} from '../utils/auditLogRetention';
import {
  canDemoteOwnerRole,
  DEFAULT_VERIFICATION_CHANNELS_STATUS,
  formatVerificationChannelBadge,
  type AccessRequestRecord,
  type ApprovalRole,
  type ApprovedUserRecord,
  type BlockedUserRecord,
  type VerificationChannelsStatus,
} from '../utils/accessApproval';
import { authFetch, readJsonResponse } from '../utils/safeFetchJson';
import { compressImageFileToBudget } from '../utils/imageCompression';
import {
  AI_PROVIDER_DEFINITIONS,
  addCustomAiKey,
  detectAiProviderFromKey,
  loadCustomAiKeys,
  maskApiKey,
  removeCustomAiKey,
  type CustomAiProviderKey,
} from '../utils/aiProviderRegistry';
import { normalizeGlobalDocumentDefaults } from '../utils/documentSettings';
import { GlobalDocumentDefaultsPanel } from './GlobalDocumentDefaultsPanel';
import { DENSITY_MODES, DENSITY_TRANSITION_SPRING } from '../utils/densityConfig';
import { CURRENCY_META } from '../utils/calculations';
import {
  decryptBackupBundle,
  encryptBackupBundle,
  type BackupBundle,
} from '../utils/cryptoBackup';
import {
  DEFAULT_SKU_FORMAT_CONFIG,
  generateUniqueSku,
  loadSkuFormatConfig,
  saveSkuFormatConfig,
  SKU_PATTERN_PRESETS,
  type SkuDateFormat,
  type SkuFormatConfig,
} from '../utils/skuGenerator';
import {
  loadCustomPublicShareOrigin,
  resolvePublicShareOrigin,
  saveCustomPublicShareOrigin,
  subscribePublicShareOriginChanges,
} from '../utils/quoteShareState';
import { LiquidSelect } from './LiquidSelect';
import { LiquidSlider } from './LiquidSlider';
import { LiquidToggleSwitch } from './LiquidToggleSwitch';
import { LiquidInfoTip } from './LiquidInfoTip';
import { useSafeAvatarUrl } from '../utils/safeAvatar';

interface SettingsViewProps {
  profile: UserProfile;
  isAuthenticated: boolean;
  isDark: boolean;
  onToggleTheme: () => void;
  glassMode: 'clear' | 'tinted';
  onChangeGlassMode: (mode: 'clear' | 'tinted') => void;
  glassOpacity: number;
  onChangeGlassOpacity: (opacity: number) => void;
  glassTint?: number;
  onChangeGlassTint?: (tint: number) => void;
  glassBlurPx?: number;
  onChangeGlassBlurPx?: (blurPx: number) => void;
  glassRefractionPct?: number;
  onChangeGlassRefractionPct?: (refractionPct: number) => void;
  densityMode: DensityMode;
  onChangeDensityMode: (mode: DensityMode) => void;
  pendingOfflineCount: number;
  onFlushOfflineQueue: () => Promise<void>;
  onSaveProfile: (updated: UserProfile) => Promise<void>;
  onSaveDocumentDefaults: (next: GlobalDocumentDefaults) => Promise<void>;
  onSignOut: () => Promise<void>;
  onGoogleSignIn: () => Promise<void>;
  onExportBackupBundle: () => BackupBundle;
  onRestoreBackupBundle: (bundle: BackupBundle) => Promise<void>;
  pendingAccessRequests?: AccessRequestRecord[];
  approvedUsers?: ApprovedUserRecord[];
  blockedUsers?: BlockedUserRecord[];
  currentUserUid?: string;
  isCurrentUserOwner?: boolean;
  onOpenApprovalModal?: (targetUid?: string) => void;
  onApproveAccessRequest?: (request: AccessRequestRecord, grantRole?: ApprovalRole) => Promise<void>;
  onDeclineAccessRequest?: (request: AccessRequestRecord, reason?: string) => Promise<void>;
  onUpdateUserRole?: (member: ApprovedUserRecord, nextRole: ApprovalRole) => Promise<void>;
  onRemoveApprovedUser?: (member: ApprovedUserRecord) => Promise<void>;
  onBlockApprovedUser?: (member: ApprovedUserRecord, reason?: string) => Promise<void>;
  onUnblockUser?: (blocked: BlockedUserRecord) => Promise<void>;
  workspaceAuditLogs?: WorkspaceAuditLogEntry[];
  auditRetentionPolicy?: AuditLogRetentionPolicy;
  auditRetentionPersisted?: boolean;
  onSaveAuditRetentionPolicy?: (
    next: Pick<
      AuditLogRetentionPolicy,
      'autoResetEnabled' | 'preset' | 'retentionDays' | 'resetMode' | 'lastResetAt'
    >
  ) => Promise<void>;
  onResetAuditLogsNow?: (options?: { recordMarker?: boolean }) => Promise<{ deletedCount: number }>;
}

const AUDIT_ACTION_META: Record<
  WorkspaceAuditActionType,
  { label: string; category: 'security' | 'documents' | 'approvals'; badgeClass: string }
> = {
  user_approved: {
    label: 'User Approved',
    category: 'security',
    badgeClass: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  },
  user_declined: {
    label: 'User Declined',
    category: 'security',
    badgeClass: 'bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/25',
  },
  user_blocked: {
    label: 'User Blocked',
    category: 'security',
    badgeClass: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
  },
  user_unblocked: {
    label: 'User Unblocked',
    category: 'security',
    badgeClass: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25',
  },
  user_removed: {
    label: 'User Removed',
    category: 'security',
    badgeClass: 'bg-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-500/25',
  },
  user_role_updated: {
    label: 'Role Updated',
    category: 'security',
    badgeClass: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25',
  },
  quotation_deleted: {
    label: 'Quotation Deleted',
    category: 'documents',
    badgeClass: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
  },
  quotation_converted: {
    label: 'Quotation Converted',
    category: 'documents',
    badgeClass: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25',
  },
  client_quote_accepted: {
    label: 'Client Quote Accepted',
    category: 'approvals',
    badgeClass: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  },
  audit_log_reset: {
    label: 'Audit Log Reset',
    category: 'security',
    badgeClass: 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border-indigo-500/25',
  },
};

export const SettingsView: React.FC<SettingsViewProps> = ({
  profile,
  isAuthenticated,
  isDark,
  onToggleTheme,
  glassMode,
  onChangeGlassMode,
  glassOpacity,
  onChangeGlassOpacity,
  glassTint = 0.25,
  onChangeGlassTint,
  glassBlurPx = 7,
  onChangeGlassBlurPx,
  glassRefractionPct = 100,
  onChangeGlassRefractionPct,
  densityMode,
  onChangeDensityMode,
  pendingOfflineCount,
  onFlushOfflineQueue,
  onSaveProfile,
  onSaveDocumentDefaults,
  onSignOut,
  onGoogleSignIn,
  onExportBackupBundle,
  onRestoreBackupBundle,
  pendingAccessRequests = [],
  approvedUsers = [],
  blockedUsers = [],
  currentUserUid = '',
  isCurrentUserOwner = false,
  onOpenApprovalModal,
  onApproveAccessRequest,
  onDeclineAccessRequest,
  onUpdateUserRole,
  onRemoveApprovedUser,
  onBlockApprovedUser,
  onUnblockUser,
  workspaceAuditLogs = [],
  auditRetentionPolicy,
  auditRetentionPersisted = false,
  onSaveAuditRetentionPolicy,
  onResetAuditLogsNow,
}) => {
  const [reviewingUid, setReviewingUid] = useState<string | null>(null);
  const [auditCategoryFilter, setAuditCategoryFilter] = useState<
    'all' | 'security' | 'documents' | 'approvals'
  >('all');
  const [auditSearch, setAuditSearch] = useState('');
  const effectiveAuditRetention = auditRetentionPolicy || buildDefaultAuditLogRetentionPolicy();
  const [retentionPanelOpen, setRetentionPanelOpen] = useState(false);
  const [retentionEnabledDraft, setRetentionEnabledDraft] = useState<boolean>(
    effectiveAuditRetention.autoResetEnabled
  );
  const [retentionPresetDraft, setRetentionPresetDraft] = useState<AuditLogResetPreset>(
    effectiveAuditRetention.preset
  );
  const [retentionDaysDraft, setRetentionDaysDraft] = useState<number>(
    effectiveAuditRetention.retentionDays
  );
  const [customValueDraft, setCustomValueDraft] = useState<number>(
    effectiveAuditRetention.retentionDays % 30 === 0
      ? Math.max(1, effectiveAuditRetention.retentionDays / 30)
      : effectiveAuditRetention.retentionDays
  );
  const [customUnitDraft, setCustomUnitDraft] = useState<CustomDurationUnit>(
    effectiveAuditRetention.retentionDays % 30 === 0 ? 'months' : 'days'
  );
  const [retentionModeDraft, setRetentionModeDraft] = useState<AuditLogResetMode>(
    effectiveAuditRetention.resetMode
  );
  const [savingRetention, setSavingRetention] = useState(false);
  const [retentionStatusMsg, setRetentionStatusMsg] = useState<string | null>(null);
  const [confirmingAuditReset, setConfirmingAuditReset] = useState(false);
  const [resettingAuditLog, setResettingAuditLog] = useState(false);

  useEffect(() => {
    setRetentionEnabledDraft(effectiveAuditRetention.autoResetEnabled);
    setRetentionPresetDraft(effectiveAuditRetention.preset);
    setRetentionDaysDraft(effectiveAuditRetention.retentionDays);
    setRetentionModeDraft(effectiveAuditRetention.resetMode);
    if (effectiveAuditRetention.retentionDays % 30 === 0) {
      setCustomValueDraft(Math.max(1, effectiveAuditRetention.retentionDays / 30));
      setCustomUnitDraft('months');
    } else if (effectiveAuditRetention.retentionDays % 7 === 0) {
      setCustomValueDraft(Math.max(1, effectiveAuditRetention.retentionDays / 7));
      setCustomUnitDraft('weeks');
    } else {
      setCustomValueDraft(effectiveAuditRetention.retentionDays);
      setCustomUnitDraft('days');
    }
  }, [
    effectiveAuditRetention.autoResetEnabled,
    effectiveAuditRetention.preset,
    effectiveAuditRetention.retentionDays,
    effectiveAuditRetention.resetMode,
  ]);
  const [channelsStatus, setChannelsStatus] = useState<VerificationChannelsStatus>(
    DEFAULT_VERIFICATION_CHANNELS_STATUS
  );
  const [channelsChecked, setChannelsChecked] = useState(false);
  const [draft, setDraft] = useState<UserProfile>(profile);
  const { safeSrc: safeAvatarSrc, imgRef: avatarImgRef, handleImageError } = useSafeAvatarUrl(
    draft.photoUrl
  );

  useEffect(() => {
    if (!isAuthenticated) {
      setChannelsStatus(DEFAULT_VERIFICATION_CHANNELS_STATUS);
      setChannelsChecked(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const resp = await authFetch('/api/auth/verification-channels', { method: 'GET' });
        if (!resp.ok) return;
        const data = await readJsonResponse<{
          ok?: boolean;
          channels?: Partial<VerificationChannelsStatus>;
        }>(resp, 'Unable to check verification channels');
        if (!cancelled && data.channels) {
          setChannelsStatus({
            email: data.channels.email || DEFAULT_VERIFICATION_CHANNELS_STATUS.email,
            authenticator:
              data.channels.authenticator || DEFAULT_VERIFICATION_CHANNELS_STATUS.authenticator,
          });
          setChannelsChecked(true);
        }
      } catch {
        // Keep safe defaults
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);
  useEffect(() => {
    setDraft(profile);
  }, [profile]);
  const [previewToggle, setPreviewToggle] = useState(true);
  const [saving, setSaving] = useState(false);
  const [flushing, setFlushing] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // Automatic Catalog SKU Generator Configuration
  const [skuConfig, setSkuConfig] = useState<SkuFormatConfig>(() => loadSkuFormatConfig());
  const [skuSamplePreview, setSkuSamplePreview] = useState<string>(() =>
    generateUniqueSku({ config: loadSkuFormatConfig(), category: 'Industrial Gloves' })
  );
  const [skuSavedNotice, setSkuSavedNotice] = useState<string | null>(null);

  // Public Share Origin Configuration (for QR codes & cross-device links)
  const [customShareOrigin, setCustomShareOrigin] = useState<string>(() =>
    loadCustomPublicShareOrigin()
  );
  const [shareOriginNotice, setShareOriginNotice] = useState<string | null>(null);
  const [, setOriginRefreshTick] = useState(0);
  useEffect(() => {
    return subscribePublicShareOriginChanges(() => {
      setOriginRefreshTick((t) => t + 1);
    });
  }, []);

  const updateSkuConfig = (patch: Partial<SkuFormatConfig>) => {
    const next = saveSkuFormatConfig({ ...skuConfig, ...patch });
    setSkuConfig(next);
    setSkuSamplePreview(generateUniqueSku({ config: next, category: 'Industrial Gloves' }));
    setSkuSavedNotice('SKU format saved');
    setTimeout(() => setSkuSavedNotice(null), 1600);
  };

  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [backupNotice, setBackupNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // BYOK Multi-Model AI Keys (strictly browser localStorage — never persisted to Firestore or logged)
  const [customAiKeys, setCustomAiKeys] = useState<CustomAiProviderKey[]>(() =>
    loadCustomAiKeys()
  );
  const [newApiKeyInput, setNewApiKeyInput] = useState('');
  const [newApiKeyNickname, setNewApiKeyNickname] = useState('');
  const [showApiKeyPlain, setShowApiKeyPlain] = useState(false);
  const [revealedSavedKeyIds, setRevealedSavedKeyIds] = useState<Record<string, boolean>>({});
  const [testingApiKey, setTestingApiKey] = useState(false);
  const [apiKeyNotice, setApiKeyNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const detectedNewProvider = detectAiProviderFromKey(newApiKeyInput);

  const handleSaveCustomAiKey = async (runLiveTest: boolean) => {
    setApiKeyNotice(null);
    const trimmed = newApiKeyInput.trim();
    const detected = detectAiProviderFromKey(trimmed);
    if (!detected) {
      setApiKeyNotice({
        type: 'err',
        text: 'Unrecognized key prefix. Supported: sk-ant- (Claude), AIza (Gemini), sk- / sk-proj- (OpenAI), gsk_ (Groq), sk-or- (OpenRouter).',
      });
      return;
    }

    if (runLiveTest) {
      setTestingApiKey(true);
      try {
        const testModel = detected.models[0]?.model || '';
        const resp = await authFetch('/api/ai/test-provider-key', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-byok-provider': detected.provider,
            'x-byok-model': testModel,
            'x-byok-key': trimmed,
          },
          body: JSON.stringify({}),
        });
        const data = await readJsonResponse<{ ok?: boolean; error?: string }>(
          resp,
          'Could not verify this API key.'
        );
        if (!resp.ok || !data.ok) {
          throw new Error(data.error || 'Provider rejected this API key.');
        }
      } catch (err) {
        setTestingApiKey(false);
        setApiKeyNotice({
          type: 'err',
          text: err instanceof Error ? err.message : 'API key verification failed.',
        });
        return;
      } finally {
        setTestingApiKey(false);
      }
    }

    const result = addCustomAiKey({ apiKey: trimmed, nickname: newApiKeyNickname });
    if (!result.ok) {
      setApiKeyNotice({ type: 'err', text: result.error });
      return;
    }
    setCustomAiKeys(result.keys);
    setNewApiKeyInput('');
    setNewApiKeyNickname('');
    setShowApiKeyPlain(false);
    setApiKeyNotice({
      type: 'ok',
      text:
        detected.provider === 'gemini'
          ? 'Google Gemini detected — automatically switched to Gemini 4 Hydrogen (gemini-4-hydrogen)'
          : `${runLiveTest ? 'Verified & saved' : 'Saved'} ${detected.label} key locally (${maskApiKey(trimmed)}). Models are now unlocked in the AI Assistant.`,
    });
  };

  const handleRemoveCustomAiKey = (keyId: string) => {
    const next = removeCustomAiKey(keyId);
    setCustomAiKeys(next);
    setApiKeyNotice({ type: 'ok', text: 'Removed custom API key from this browser.' });
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSavedNotice(null);
    try {
      const compressed = await compressImageFileToBudget(file, {
        maxDataUrlBytes: 165 * 1024,
        maxDimension: 640,
      });
      setDraft((p) => ({ ...p, photoUrl: compressed.dataUrl }));
    } catch (err) {
      setSavedNotice(
        err instanceof Error ? err.message : 'Unable to compress profile photo. Choose a PNG, JPG, or WebP under 8 MB.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleBrandingLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSavedNotice(null);
    try {
      const compressed = await compressImageFileToBudget(file, {
        maxDataUrlBytes: 295 * 1024,
        maxDimension: 1000,
        preserveTransparency: true,
      });
      setDraft((p) => ({
        ...p,
        pdfBranding: { ...p.pdfBranding, defaultLogoUrl: compressed.dataUrl },
      }));
    } catch (err) {
      setSavedNotice(
        err instanceof Error ? err.message : 'Unable to compress logo image. Choose a PNG, JPG, or WebP under 8 MB.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(null);
    try {
      await onSaveProfile(draft);
      setSavedNotice('Account profile and PDF branding saved.');
      setTimeout(() => setSavedNotice(null), 3200);
    } finally {
      setSaving(false);
    }
  };

  const handleEncryptedExport = async () => {
    setBackupNotice(null);
    try {
      const bundle = onExportBackupBundle();
      const encrypted = await encryptBackupBundle(bundle, backupPassphrase);
      const blob = new Blob([encrypted], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `wings_encrypted_backup_${new Date().toISOString().slice(0, 10)}.wingsbak`;
      a.click();
      URL.revokeObjectURL(url);
      setBackupNotice({
        type: 'ok',
        text: 'Encrypted AES-256 backup (.wingsbak) downloaded successfully.',
      });
    } catch (err) {
      setBackupNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Backup export failed.',
      });
    }
  };

  const handleEncryptedImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupNotice(null);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const bundle = await decryptBackupBundle(String(reader.result || ''), backupPassphrase);
        await onRestoreBackupBundle(bundle);
        setBackupNotice({
          type: 'ok',
          text: `Restored encrypted backup from ${bundle.exportedAt.slice(0, 10)}.`,
        });
      } catch (err) {
        setBackupNotice({
          type: 'err',
          text:
            err instanceof Error
              ? err.message
              : 'Decryption failed — verify your passphrase and backup file.',
        });
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pb-28 space-y-6">
      <div className="liquid-glass rounded-[28px] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            Account Settings, PDF Branding &amp; Encrypted Backup
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
            {isAuthenticated
              ? `Signed in as ${profile.email} · Private cloud database synced`
              : 'Local Workspace mode · Sign in with Google anytime to sync to your cloud database'}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleTheme}
            className="liquid-btn-ghost px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4 text-sky-300" /> : <Moon className="w-4 h-4 text-sky-700" />}
            <span>{isDark ? 'Switch to Light Glass' : 'Switch to Dark Glass'}</span>
          </button>

          {isAuthenticated ? (
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="liquid-btn-ghost px-4 py-2 rounded-full text-xs font-semibold text-red-600 dark:text-red-300 flex items-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out &amp; Clear Cache</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void onGoogleSignIn()}
              className="liquid-btn-primary px-4 py-2 rounded-full text-xs font-semibold cursor-pointer"
            >
              Sign in with Google
            </button>
          )}
        </div>
      </div>

      <form onSubmit={handleSave} className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Profile Card */}
        <div className="lg:col-span-6 liquid-glass rounded-[28px] p-6 space-y-4">
          <div className="flex items-center gap-2 text-slate-900 dark:text-white">
            <User className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <h2 className="text-base font-display font-bold">Profile &amp; Company Details</h2>
          </div>

          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl overflow-hidden border border-sky-500/30 bg-sky-500/10 flex items-center justify-center shrink-0">
              {safeAvatarSrc ? (
                <img
                  ref={avatarImgRef}
                  src={safeAvatarSrc}
                  alt={draft.displayName}
                  referrerPolicy="no-referrer"
                  onError={handleImageError}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-xl font-display font-bold text-sky-700 dark:text-sky-300">
                  {(draft.displayName || 'W').slice(0, 1).toUpperCase()}
                </span>
              )}
            </div>
            <label className="liquid-btn-ghost px-3.5 py-2 rounded-full text-xs font-medium flex items-center gap-2 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>Change Profile Photo</span>
              <input
                type="file"
                accept="image/*"
                onChange={handlePhotoUpload}
                className="hidden"
              />
            </label>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Display Name
              </label>
              <input
                type="text"
                value={draft.displayName}
                onChange={(e) => setDraft((p) => ({ ...p, displayName: e.target.value }))}
                className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Default Currency
              </label>
              <LiquidSelect
                ariaLabel="Default Currency"
                size="md"
                className="w-full font-mono-num"
                value={draft.defaultCurrency}
                onChange={(val) =>
                  setDraft((p) => ({ ...p, defaultCurrency: val as CurrencyCode }))
                }
                options={(Object.keys(CURRENCY_META) as CurrencyCode[]).map((c) => ({
                  value: c,
                  label: CURRENCY_META[c].label,
                  badge: CURRENCY_META[c].symbol,
                }))}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Company Name
              </label>
              <input
                type="text"
                value={draft.companyName}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    companyName: e.target.value,
                    pdfBranding: { ...p.pdfBranding, companyName: e.target.value },
                  }))
                }
                className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Company Email
              </label>
              <input
                type="email"
                value={draft.companyEmail}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    companyEmail: e.target.value,
                    pdfBranding: { ...p.pdfBranding, companyEmail: e.target.value },
                  }))
                }
                className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Company Phone
              </label>
              <input
                type="text"
                value={draft.companyPhone}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    companyPhone: e.target.value,
                    pdfBranding: { ...p.pdfBranding, companyPhone: e.target.value },
                  }))
                }
                className="liquid-input w-full px-3.5 py-2 rounded-full text-sm font-mono-num"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                VAT / Tax Registration Number
              </label>
              <input
                type="text"
                value={draft.taxNumber}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    taxNumber: e.target.value,
                    pdfBranding: { ...p.pdfBranding, taxNumber: e.target.value },
                  }))
                }
                className="liquid-input w-full px-3.5 py-2 rounded-full text-sm font-mono-num"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Registered Factory / Office Address
              </label>
              <input
                type="text"
                value={draft.companyAddress}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    companyAddress: e.target.value,
                    pdfBranding: { ...p.pdfBranding, companyAddress: e.target.value },
                  }))
                }
                className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
              />
            </div>
          </div>
        </div>

        {/* PDF Branding Configuration Menu */}
        <div className="lg:col-span-6 liquid-glass rounded-[28px] p-6 space-y-4">
          <div className="flex items-center gap-2 text-slate-900 dark:text-white">
            <FileBadge className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <h2 className="text-base font-display font-bold">PDF Branding Configuration</h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Custom logos, header lines, and footer legal notes injected dynamically into every
            generated A4 and Letter PDF.
          </p>

          <div className="flex items-center gap-4">
            <div className="h-14 w-32 rounded-[22px] bg-white border border-slate-200 p-2 flex items-center justify-center">
              {draft.pdfBranding.defaultLogoUrl && (
                <img
                  src={draft.pdfBranding.defaultLogoUrl}
                  alt="Default PDF Logo"
                  referrerPolicy="no-referrer"
                  className="max-h-full max-w-full object-contain"
                />
              )}
            </div>
            <label className="liquid-btn-ghost px-3.5 py-2 rounded-full text-xs font-medium flex items-center gap-2 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Default PDF Logo</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleBrandingLogoUpload}
                className="hidden"
              />
            </label>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                PDF Header Kicker / Certification Line
              </label>
              <input
                type="text"
                value={draft.pdfBranding.customHeaderText}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    pdfBranding: { ...p.pdfBranding, customHeaderText: e.target.value },
                  }))
                }
                className="liquid-input w-full px-3.5 py-2 rounded-full text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Default PDF Footer Line
              </label>
              <textarea
                rows={3}
                value={draft.pdfBranding.customFooterText}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    pdfBranding: { ...p.pdfBranding, customFooterText: e.target.value },
                  }))
                }
                className="liquid-input w-full px-3.5 py-2 rounded-full text-xs"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            {savedNotice ? (
              <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                {savedNotice}
              </span>
            ) : (
              <span />
            )}
            <button
              type="submit"
              disabled={saving}
              className="liquid-btn-primary px-5 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Saving…' : 'Save Settings & Branding'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Centralized Global Document Customization, Number Generator, Validity & Bank Defaults */}
      <GlobalDocumentDefaultsPanel
        defaults={normalizeGlobalDocumentDefaults(profile.documentDefaults)}
        onSaveDefaults={onSaveDocumentDefaults}
      />

      {/* Workspace Density Mode (Compact / Comfortable / Spacious) */}
      <div
        data-testid="settings-density-card"
        className="liquid-glass rounded-[28px] p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-slate-900 dark:text-white">
            <LayoutGrid className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <h2 className="text-base font-display font-bold">
              Workspace Density Mode
            </h2>
            <LiquidInfoTip
              title="Dynamic Workspace Spacing Tokens"
              content="Switches container padding, card padding, toolbar margins, and grid gaps across the Quotation, Invoice, and Note Builder using global CSS variables."
            />
          </div>
          <span
            data-testid="density-active-tokens"
            className="text-[11px] font-mono-num px-3 py-1 rounded-full bg-white/60 dark:bg-slate-800/70 text-slate-700 dark:text-sky-200 border border-white/80 dark:border-sky-200/20"
          >
            Pad {DENSITY_MODES[densityMode].cssVars['--ws-container-pad']} · Gap{' '}
            {DENSITY_MODES[densityMode].cssVars['--ws-grid-gap']}
          </span>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300">
          Choose how compact or spacious panels, controls, and containers appear across the Builder workspace.
        </p>

        <div
          role="radiogroup"
          aria-label="Workspace Density Mode"
          className="grid sm:grid-cols-3 gap-2.5 p-1.5 rounded-[28px] bg-white/40 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15"
        >
          {(['compact', 'comfortable', 'spacious'] as DensityMode[]).map((mode) => {
            const meta = DENSITY_MODES[mode];
            const active = densityMode === mode;
            return (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={`density-mode-${mode}`}
                onClick={() => onChangeDensityMode(mode)}
                className={`relative p-3.5 rounded-[22px] text-left transition-colors cursor-pointer ${
                  active
                    ? 'text-slate-900 dark:text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/40 dark:hover:bg-white/5'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="settings-density-liquid-pill"
                    transition={DENSITY_TRANSITION_SPRING}
                    className="absolute inset-0 rounded-[22px] liquid-seg-active border border-white/95 dark:border-sky-200/35 shadow-[0_8px_22px_rgba(14,165,233,0.16)] pointer-events-none"
                  />
                )}
                <div className="relative z-10 flex items-center justify-between gap-2">
                  <p className="text-xs font-display font-bold">{meta.label}</p>
                  <span className="text-[10px] font-mono-num opacity-75">
                    {meta.cssVars['--ws-container-pad']}
                  </span>
                </div>
                <p className="relative z-10 text-[11px] opacity-75 mt-0.5 leading-snug">
                  {meta.tagline}
                </p>
              </button>
            );
          })}
        </div>

        {/* Live Animated Liquid Density Layout Preview */}
        <motion.div
          layout
          transition={DENSITY_TRANSITION_SPRING}
          data-testid="density-live-preview"
          className="ws-density-container rounded-[26px] bg-white/35 dark:bg-slate-900/40 border border-white/70 dark:border-sky-200/15"
        >
          <motion.div
            layout
            transition={DENSITY_TRANSITION_SPRING}
            className="flex items-center justify-between gap-3 rounded-full bg-white/55 dark:bg-white/10 px-4 py-2 border border-white/75 dark:border-white/10"
          >
            <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Live Liquid Container Rhythm
            </span>
            <span className="text-[10.5px] font-mono-num text-sky-700 dark:text-sky-300">
              {DENSITY_MODES[densityMode].label} · Spring 420ms
            </span>
          </motion.div>
          <motion.div
            layout
            transition={DENSITY_TRANSITION_SPRING}
            className="grid grid-cols-3 ws-density-grid"
          >
            {['Toolbar', 'Controls', 'A4 Canvas'].map((slot) => (
              <motion.div
                key={slot}
                layout
                transition={DENSITY_TRANSITION_SPRING}
                className="ws-density-card rounded-[20px] bg-white/50 dark:bg-white/[0.07] border border-white/75 dark:border-white/10 text-center"
              >
                <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  {slot}
                </p>
                <p className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400 mt-0.5">
                  {DENSITY_MODES[densityMode].cssVars['--ws-card-pad']}
                </p>
              </motion.div>
            ))}
          </motion.div>
        </motion.div>
      </div>

      {/* Liquid Glass Optics + Offline Sync & Conflict Resolution */}
      <div className="grid lg:grid-cols-12 ws-density-grid items-start">
        <div className="lg:col-span-6 liquid-glass rounded-[30px] ws-density-container">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-slate-900 dark:text-white">
              <Sparkles className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-base font-display font-bold">
                Liquid Glass Optics &amp; Global Opacity
              </h2>
              <LiquidInfoTip
                title="Production-Safe Liquid Glass Optics"
                content="Adjusts precomputed frosted alpha tokens across all panels, floating bars, calendars, and menus in both Light and Dark Liquid Glass themes."
              />
            </div>
            <button
              type="button"
              onClick={() => {
                onChangeGlassMode('clear');
                onChangeGlassTint?.(0.25);
                onChangeGlassBlurPx?.(7);
                onChangeGlassRefractionPct?.(100);
              }}
              className="liquid-btn-ghost lg-pressable px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Tune iOS 27 <strong>Liquid Glass 2.0</strong> optics in real time with independent{' '}
            <span className="font-semibold">Glass Blur Amount</span> (0px crystal clear → 18px soft frost) and{' '}
            <span className="font-semibold">Optical Refraction Amount</span> (0% → 150% edge lens bending), updating{' '}
            <code className="font-mono-num">--ios27-glass-blur</code> and SVG{' '}
            <code className="font-mono-num">feDisplacementMap</code> lenses live across every card, floating dock, Siri orb, and dropdown menu.
          </p>

          {/* iOS 27 Liquid Glass 2.0 Dual Sliders: Glass Blur Amount + Optical Refraction Amount */}
          <div
            data-testid="settings-glass-tint-card"
            className="rounded-2xl p-4 bg-white/55 dark:bg-slate-900/55 border border-slate-900/12 dark:border-white/15 space-y-4"
          >
            {/* 1. Glass Blur Amount (0px -> 18px, default 7px) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="settings-glass-blur-slider"
                  className="text-xs font-semibold text-slate-800 dark:text-slate-100"
                >
                  Glass Blur Amount (<code className="font-mono-num">--ios27-glass-blur</code>)
                </label>
                <span
                  data-testid="settings-glass-blur-value"
                  className="text-[11px] font-mono-num font-bold text-sky-700 dark:text-sky-300"
                >
                  {glassBlurPx}px ·{' '}
                  {glassBlurPx <= 2
                    ? 'Crystal Clear'
                    : glassBlurPx <= 8
                      ? 'iOS 27 Crisp'
                      : glassBlurPx <= 13
                        ? 'Soft Frost'
                        : 'Deep Frost'}
                </span>
              </div>
              <LiquidSlider
                ariaLabel="Glass Blur Amount"
                value={glassBlurPx}
                min={0}
                max={18}
                step={1}
                variant="sky"
                onChange={(val) => onChangeGlassBlurPx?.(val)}
              />
              <input
                id="settings-glass-blur-slider"
                data-testid="settings-glass-blur-slider"
                type="range"
                min={0}
                max={18}
                step={1}
                value={glassBlurPx}
                aria-label="Glass Blur Amount Range"
                onChange={(e) => onChangeGlassBlurPx?.(Number(e.target.value))}
                className="sr-only"
              />
              <div className="flex items-center justify-between text-[10px] font-medium text-slate-500 dark:text-slate-400 px-0.5">
                <span>0px Crystal Clear</span>
                <span>7px Default</span>
                <span>18px Frosted</span>
              </div>
            </div>

            <div className="h-px bg-slate-900/10 dark:bg-white/10" />

            {/* 2. Optical Refraction Amount (0% -> 150%, default 100%) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="settings-glass-refraction-slider"
                  className="text-xs font-semibold text-slate-800 dark:text-slate-100"
                >
                  Optical Refraction Amount (<code className="font-mono-num">feDisplacementMap</code>)
                </label>
                <span
                  data-testid="settings-glass-refraction-value"
                  className="text-[11px] font-mono-num font-bold text-sky-700 dark:text-sky-300"
                >
                  {glassRefractionPct}% ·{' '}
                  {glassRefractionPct === 0
                    ? 'Flat Glass'
                    : glassRefractionPct <= 60
                      ? 'Subtle Bevel'
                      : glassRefractionPct <= 110
                        ? 'iOS 27 Optics'
                        : 'Deep Prism'}
                </span>
              </div>
              <LiquidSlider
                ariaLabel="Optical Refraction Amount"
                value={glassRefractionPct}
                min={0}
                max={150}
                step={1}
                variant="spectrum"
                onChange={(val) => onChangeGlassRefractionPct?.(val)}
              />
              <input
                id="settings-glass-refraction-slider"
                data-testid="settings-glass-refraction-slider"
                type="range"
                min={0}
                max={150}
                step={1}
                value={glassRefractionPct}
                aria-label="Optical Refraction Amount Range"
                onChange={(e) => onChangeGlassRefractionPct?.(Number(e.target.value))}
                className="sr-only"
              />
              <div className="flex items-center justify-between text-[10px] font-medium text-slate-500 dark:text-slate-400 px-0.5">
                <span>0% Flat</span>
                <span>100% Default</span>
                <span>150% Max Lens</span>
              </div>
            </div>

            {/* Quick Liquid Glass 2.0 Presets */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {(
                [
                  { label: 'Crystal Clear (0px / 135%)', blur: 0, refract: 135, tint: 0.0 },
                  { label: 'iOS 27 Default (7px / 100%)', blur: 7, refract: 100, tint: 0.25 },
                  { label: 'Soft Studio (14px / 70%)', blur: 14, refract: 70, tint: 0.7 },
                ] as const
              ).map((preset) => {
                const active =
                  glassBlurPx === preset.blur && Math.abs(glassRefractionPct - preset.refract) <= 3;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    data-testid={`settings-glass-preset-${preset.blur}-${preset.refract}`}
                    onClick={() => {
                      onChangeGlassBlurPx?.(preset.blur);
                      onChangeGlassRefractionPct?.(preset.refract);
                      onChangeGlassTint?.(preset.tint);
                    }}
                    className={`lg-pressable px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer transition-all border ${
                      active
                        ? 'liquid-seg-active text-slate-900 dark:text-white border-white/80'
                        : 'liquid-btn-ghost border-slate-900/12 dark:border-white/18'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Global --glass-opacity Slider */}
          <div className="rounded-2xl p-4 bg-white/40 dark:bg-slate-900/40 border border-white/75 dark:border-sky-200/15 space-y-3">
            <LiquidSlider
              label="Global Glass Surface Opacity"
              ariaLabel="Global Liquid Glass Transparency"
              value={glassOpacity}
              min={0.25}
              max={0.95}
              step={0.01}
              variant="spectrum"
              valueLabel={`${Math.round(glassOpacity * 100)}%`}
              onChange={(val) => onChangeGlassOpacity(val)}
            />

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {(
                [
                  [0.35, 'Ultra Clear 35%'],
                  [0.54, 'Crystal 54%'],
                  [0.88, 'Heavy Frost 88%'],
                ] as const
              ).map(([presetVal, presetLabel]) => {
                const active = Math.abs(glassOpacity - presetVal) <= 0.03;
                return (
                  <button
                    key={presetLabel}
                    type="button"
                    onClick={() => onChangeGlassOpacity(presetVal)}
                    className={`lg-pressable px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer transition-all border ${
                      active
                        ? 'liquid-btn-primary border-white/60'
                        : 'liquid-btn-ghost border-white/70 dark:border-sky-200/15'
                    }`}
                  >
                    {presetLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live Blending Optics Preview */}
          <div
            data-testid="glass-opacity-live-preview"
            className="relative rounded-2xl p-4 overflow-hidden border border-white/70 dark:border-sky-200/20"
            style={{
              backgroundImage:
                'radial-gradient(circle at 18% 30%, rgba(14,165,233,0.48), transparent 55%), radial-gradient(circle at 82% 72%, rgba(168,85,247,0.42), transparent 55%), linear-gradient(135deg, rgba(16,185,129,0.22), rgba(56,189,248,0.26))',
            }}
          >
            <div className="liquid-glass rounded-2xl p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-display font-bold text-slate-900 dark:text-white">
                  Live Blending Glass Preview
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  Opacity {Math.round(glassOpacity * 100)}% · Refracts mesh beneath
                </p>
              </div>
              <LiquidToggleSwitch
                size="sm"
                tone="emerald"
                checked={previewToggle}
                onChange={setPreviewToggle}
                ariaLabel="Preview blending toggle switch"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ['clear', 'Clear Crystal', 'High transparency & prismatic lens'],
                ['tinted', 'Tinted Frost', 'Higher opacity & maximum legibility'],
              ] as const
            ).map(([mode, title, desc]) => (
              <button
                key={mode}
                type="button"
                onClick={() => onChangeGlassMode(mode)}
                className={`p-3.5 rounded-2xl text-left transition-all cursor-pointer border ${
                  glassMode === mode
                    ? 'bg-sky-500/15 border-sky-500/45 shadow-sm'
                    : 'bg-white/40 dark:bg-slate-900/40 border-slate-900/10 dark:border-sky-200/15'
                }`}
              >
                <p className="text-xs font-display font-bold text-slate-900 dark:text-white">
                  {title}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{desc}</p>
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-6 liquid-glass rounded-[28px] p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-slate-900 dark:text-white">
              <GitMerge className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-base font-display font-bold">
                Offline Sync &amp; Conflict Resolution
              </h2>
              <LiquidInfoTip
                title="Offline Vault & Tenant Isolation"
                content="Changes queue automatically offline and reconcile with your cloud account on reconnect. Signing out wipes local caches and auto-saved drafts."
              />
            </div>
            <span className="text-[11px] font-mono-num px-2.5 py-1 rounded-[22px] bg-sky-500/12 text-sky-800 dark:text-sky-200 border border-sky-500/20">
              {pendingOfflineCount} queued
            </span>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300">
            Choose how edits are reconciled when reconnecting after offline work on Catalog, CRM, or
            Quotations.
          </p>

          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['smart-merge', 'Smart Merge', 'Newest timestamp + field merge'],
                ['local-wins', 'Local Wins', 'Prefer this device edits'],
                ['cloud-wins', 'Cloud Wins', 'Prefer Firestore copy'],
              ] as Array<[ConflictStrategy, string, string]>
            ).map(([strategy, title, subtitle]) => {
              const active = (draft.conflictStrategy || 'smart-merge') === strategy;
              return (
                <button
                  key={strategy}
                  type="button"
                  onClick={() => {
                    const next = { ...draft, conflictStrategy: strategy };
                    setDraft(next);
                    void onSaveProfile(next);
                  }}
                  className={`p-2.5 rounded-2xl text-left border cursor-pointer transition-all ${
                    active
                      ? 'bg-sky-500/15 border-sky-500/45'
                      : 'bg-white/40 dark:bg-slate-900/40 border-slate-900/10 dark:border-sky-200/15'
                  }`}
                >
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">{title}</p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {pendingOfflineCount > 0
                ? `${pendingOfflineCount} offline change(s) ready to replay to cloud.`
                : 'All workspace records are synchronized.'}
            </span>
            <button
              type="button"
              disabled={flushing || !isAuthenticated}
              onClick={async () => {
                setFlushing(true);
                try {
                  await onFlushOfflineQueue();
                } finally {
                  setFlushing(false);
                }
              }}
              className="liquid-btn-ghost px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${flushing ? 'animate-spin' : ''}`} />
              <span>{flushing ? 'Syncing…' : 'Sync Offline Queue Now'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Automatic Unique Catalog SKU Format + Public QR Domain Settings */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div
          data-testid="settings-sku-format-card"
          className="lg:col-span-7 liquid-glass rounded-[28px] p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-slate-900 dark:text-white">
              <Barcode className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-base font-display font-bold">
                Automatic Catalog SKU Generator
              </h2>
            </div>
            <div className="flex items-center gap-2">
              {skuSavedNotice && (
                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  {skuSavedNotice}
                </span>
              )}
              <button
                type="button"
                onClick={() => updateSkuConfig(DEFAULT_SKU_FORMAT_CONFIG)}
                className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300">
            Automatically assigns a guaranteed-unique SKU to every new and CSV-imported catalog item. Customize your prefix, suffix, and pattern tokens below.
          </p>

          {/* Live Preview Banner */}
          <div className="rounded-2xl p-3.5 bg-white/45 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="block text-[10.5px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                Live Generated SKU Sample
              </span>
              <code
                data-testid="settings-sku-live-preview"
                className="text-sm font-mono-num font-bold text-sky-800 dark:text-sky-300"
              >
                {skuSamplePreview}
              </code>
            </div>
            <button
              type="button"
              data-testid="settings-sku-test-btn"
              onClick={() =>
                setSkuSamplePreview(
                  generateUniqueSku({
                    config: skuConfig,
                    existingSkus: [skuSamplePreview],
                    category: 'Industrial Gloves',
                  })
                )
              }
              className="liquid-btn-ghost px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Test New SKU</span>
            </button>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                SKU Prefix (<code className="font-mono-num">[PREFIX]</code>)
              </label>
              <input
                type="text"
                data-testid="settings-sku-prefix-input"
                value={skuConfig.prefix}
                onChange={(e) => updateSkuConfig({ prefix: e.target.value })}
                placeholder="WINGS"
                className="liquid-input w-full px-3.5 py-2 rounded-full text-xs font-mono-num uppercase"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Optional Suffix (<code className="font-mono-num">[SUFFIX]</code>)
              </label>
              <input
                type="text"
                data-testid="settings-sku-suffix-input"
                value={skuConfig.suffix}
                onChange={(e) => updateSkuConfig({ suffix: e.target.value })}
                placeholder="e.g. LK or V2"
                className="liquid-input w-full px-3.5 py-2 rounded-full text-xs font-mono-num uppercase"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                SKU Format Pattern
              </label>
              <input
                type="text"
                data-testid="settings-sku-pattern-input"
                value={skuConfig.pattern}
                onChange={(e) => updateSkuConfig({ pattern: e.target.value })}
                placeholder="[PREFIX]-PROD-[RANDOM]-[DATE]"
                className="liquid-input w-full px-3.5 py-2 rounded-full text-xs font-mono-num"
              />
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                {(['[PREFIX]', '[CAT]', '[RANDOM]', '[SEQ]', '[DATE]', '[YEAR]', '[SUFFIX]'] as const).map(
                  (token) => (
                    <button
                      key={token}
                      type="button"
                      onClick={() =>
                        updateSkuConfig({
                          pattern: skuConfig.pattern
                            ? `${skuConfig.pattern}-${token}`
                            : token,
                        })
                      }
                      className="px-2.5 py-1 rounded-full text-[10.5px] font-mono-num font-semibold bg-sky-500/12 text-sky-800 dark:text-sky-200 border border-sky-500/20 hover:bg-sky-500/20 cursor-pointer"
                    >
                      + {token}
                    </button>
                  )
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Random Segment Length ({skuConfig.randomLength} chars)
              </label>
              <input
                type="range"
                min={2}
                max={8}
                step={1}
                value={skuConfig.randomLength}
                onChange={(e) => updateSkuConfig({ randomLength: Number(e.target.value) })}
                className="w-full accent-sky-600 cursor-pointer"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Date Token Format (<code className="font-mono-num">[DATE]</code>)
              </label>
              <LiquidSelect
                ariaLabel="SKU Date Token Format"
                size="sm"
                value={skuConfig.dateFormat}
                onChange={(val) => updateSkuConfig({ dateFormat: val as SkuDateFormat })}
                options={[
                  { value: 'YYMM', label: 'YYMM (e.g. 2612)' },
                  { value: 'YYYYMM', label: 'YYYYMM (e.g. 202612)' },
                  { value: 'YYMMDD', label: 'YYMMDD (e.g. 261203)' },
                  { value: 'MMDD', label: 'MMDD (e.g. 1203)' },
                ]}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {SKU_PATTERN_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => updateSkuConfig({ pattern: preset.pattern })}
                className={`px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer border transition-all ${
                  skuConfig.pattern === preset.pattern
                    ? 'liquid-btn-primary border-white/60'
                    : 'liquid-btn-ghost border-white/70 dark:border-sky-200/15'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Public QR & Cross-Device Link Origin */}
        <div className="lg:col-span-5 liquid-glass rounded-[28px] p-6 space-y-4">
          <div className="flex items-center gap-2 text-slate-900 dark:text-white">
            <Globe className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <h2 className="text-base font-display font-bold">
              Public QR &amp; Document Share URL
            </h2>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300">
            All Quotation, Invoice, and Note QR links automatically resolve to a live, verified server URL (never an unpublished 404 preview host). You can optionally point QR codes to your own Vercel or custom company domain below.
          </p>

          <div className="rounded-2xl p-3.5 bg-white/45 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 space-y-1">
            <span className="block text-[10.5px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
              Active Public QR Base URL
            </span>
            <p className="text-xs font-mono-num font-semibold text-sky-800 dark:text-sky-300 break-all">
              {resolvePublicShareOrigin(
                typeof window !== 'undefined' ? window.location.origin : '',
                customShareOrigin
              )}
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Custom Public Domain (Optional — e.g. Vercel or Company Domain)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="url"
                value={customShareOrigin}
                onChange={(e) => setCustomShareOrigin(e.target.value)}
                placeholder="https://quotes.wingsenterprises.lk"
                className="liquid-input flex-1 px-3.5 py-2 rounded-full text-xs font-mono-num"
              />
              <button
                type="button"
                onClick={() => {
                  const saved = saveCustomPublicShareOrigin(customShareOrigin);
                  setCustomShareOrigin(saved);
                  setShareOriginNotice(
                    saved ? `Saved public domain: ${saved}` : 'Reset to automatic public URL'
                  );
                  setTimeout(() => setShareOriginNotice(null), 2400);
                }}
                className="liquid-btn-primary px-3.5 py-2 rounded-full text-xs font-semibold cursor-pointer shrink-0"
              >
                Save
              </button>
            </div>
            {shareOriginNotice && (
              <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 mt-1.5">
                {shareOriginNotice}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Multi-Owner Team, Security Telemetry & Access Approvals */}
      {isAuthenticated && (
        <div className="liquid-glass rounded-[28px] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-slate-900 dark:text-white">
              <Users className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-base font-display font-bold">
                Multi-Owner Team &amp; Access Approvals
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-1 rounded-full text-[11px] font-semibold bg-sky-500/12 text-sky-800 dark:text-sky-200 border border-sky-500/20">
                {pendingAccessRequests.length} Pending · {approvedUsers.length} Approved ·{' '}
                {blockedUsers.length} Blocked
              </span>
              {onOpenApprovalModal && (
                <button
                  type="button"
                  onClick={() => onOpenApprovalModal()}
                  className="liquid-btn-ghost px-3.5 py-1.5 rounded-full text-xs font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1.5 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Approval Center</span>
                </button>
              )}
            </div>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 max-w-2xl">
            New users verify their email once, triggering multi-owner notifications with full
            security telemetry (device, IP, browser, location, and timestamp). Approved owners can
            grant Member or Owner roles, or decline to automatically block and revoke access.
          </p>

          {/* Pending Requests */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Pending Sign-In Requests
            </h3>
            {pendingAccessRequests.length === 0 ? (
              <div className="rounded-2xl p-4 bg-white/40 dark:bg-slate-900/35 border border-white/70 dark:border-sky-200/15 text-xs text-slate-500 dark:text-slate-400">
                No pending access requests right now.
              </div>
            ) : (
              <div className="space-y-2.5">
                {pendingAccessRequests.map((req) => (
                  <div
                    key={req.uid}
                    className="rounded-2xl p-4 bg-white/60 dark:bg-slate-900/45 border border-sky-300/40 dark:border-sky-400/20 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {req.displayName}
                          </span>
                          {(() => {
                            const badge = formatVerificationChannelBadge(
                              req.verificationChannel,
                              req.maskedDestination
                            );
                            const ChannelIcon =
                              req.verificationChannel === 'authenticator' ? QrCode : Mail;
                            return (
                              <span
                                title={badge.detail ? `Verified destination: ${badge.detail}` : undefined}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20"
                              >
                                <ChannelIcon className="w-3 h-3" />
                                <span>{badge.label}</span>
                                {badge.detail && req.verificationChannel && req.verificationChannel !== 'email' && (
                                  <span className="font-mono-num opacity-80">· {badge.detail}</span>
                                )}
                              </span>
                            );
                          })()}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 truncate mt-0.5">
                          {req.email}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-1">
                          <Clock className="w-3 h-3" />
                          Verified {new Date(req.securityDetails?.verifiedAt || req.requestedAt).toLocaleString()}
                        </p>
                      </div>

                      {isCurrentUserOwner && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={reviewingUid === req.uid}
                            onClick={async () => {
                              if (!onApproveAccessRequest) return;
                              setReviewingUid(req.uid);
                              try {
                                await onApproveAccessRequest(req, 'member');
                              } finally {
                                setReviewingUid(null);
                              }
                            }}
                            className="liquid-btn-primary px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Approve Member</span>
                          </button>
                          <button
                            type="button"
                            disabled={reviewingUid === req.uid}
                            onClick={async () => {
                              if (!onApproveAccessRequest) return;
                              setReviewingUid(req.uid);
                              try {
                                await onApproveAccessRequest(req, 'owner');
                              } finally {
                                setReviewingUid(null);
                              }
                            }}
                            className="liquid-btn-ghost px-3.5 py-2 rounded-full text-xs font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            <Crown className="w-3.5 h-3.5" />
                            <span>Approve Owner</span>
                          </button>
                          <button
                            type="button"
                            disabled={reviewingUid === req.uid}
                            onClick={async () => {
                              if (!onDeclineAccessRequest) return;
                              setReviewingUid(req.uid);
                              try {
                                await onDeclineAccessRequest(req);
                              } finally {
                                setReviewingUid(null);
                              }
                            }}
                            className="liquid-btn-ghost px-3.5 py-2 rounded-full text-xs font-semibold text-red-600 dark:text-red-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>Decline &amp; Block</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {req.securityDetails && (
                      <div className="flex flex-wrap gap-2 pt-1 text-[11px] text-slate-600 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-900/5 dark:bg-white/5">
                          <Monitor className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                          {req.securityDetails.device}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-900/5 dark:bg-white/5">
                          <Globe className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                          {req.securityDetails.browser}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-900/5 dark:bg-white/5 font-mono-num">
                          <Cpu className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                          {req.securityDetails.ipAddress}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-900/5 dark:bg-white/5">
                          <MapPin className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                          {req.securityDetails.location}
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Approved Team Members & Multi-Owner Controls */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Approved Workspace Accounts
            </h3>
            {approvedUsers.length === 0 ? (
              <div className="rounded-2xl p-4 bg-white/40 dark:bg-slate-900/35 border border-white/70 dark:border-sky-200/15 text-xs text-slate-500 dark:text-slate-400">
                Your owner account is active and automatically approved.
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-2.5">
                {approvedUsers.map((member) => {
                  const isSelf = member.uid === (currentUserUid || profile.uid);
                  const demoteCheck = canDemoteOwnerRole(approvedUsers, member.uid);
                  return (
                    <div
                      key={member.uid}
                      className="rounded-2xl p-3.5 bg-white/45 dark:bg-slate-900/40 border border-white/75 dark:border-sky-200/15 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {member.displayName} {isSelf ? '(You)' : ''}
                          </p>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                            {member.email}
                          </p>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold shrink-0 ${
                            member.role === 'owner'
                              ? 'bg-sky-500/15 text-sky-800 dark:text-sky-200 border border-sky-500/20'
                              : 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border border-emerald-500/20'
                          }`}
                        >
                          {member.role === 'owner' && <Crown className="w-3 h-3" />}
                          {member.role === 'owner' ? 'Owner' : 'Approved Member'}
                        </span>
                      </div>

                      {isCurrentUserOwner && !isSelf && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-900/8 dark:border-white/10">
                          {member.role === 'member' ? (
                            <button
                              type="button"
                              disabled={reviewingUid === member.uid}
                              onClick={async () => {
                                if (!onUpdateUserRole) return;
                                setReviewingUid(member.uid);
                                try {
                                  await onUpdateUserRole(member, 'owner');
                                } finally {
                                  setReviewingUid(null);
                                }
                              }}
                              className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[11px] font-semibold text-sky-700 dark:text-sky-300 cursor-pointer disabled:opacity-50"
                            >
                              Make Owner
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={reviewingUid === member.uid || !demoteCheck.allowed}
                              title={demoteCheck.reason}
                              onClick={async () => {
                                if (!onUpdateUserRole) return;
                                setReviewingUid(member.uid);
                                try {
                                  await onUpdateUserRole(member, 'member');
                                } finally {
                                  setReviewingUid(null);
                                }
                              }}
                              className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-45"
                            >
                              Set Member
                            </button>
                          )}

                          {onRemoveApprovedUser && (
                            <button
                              type="button"
                              disabled={
                                reviewingUid === member.uid ||
                                (member.role === 'owner' && !demoteCheck.allowed)
                              }
                              title="Remove workspace access without blocking — user can request access again"
                              onClick={async () => {
                                setReviewingUid(member.uid);
                                try {
                                  await onRemoveApprovedUser(member);
                                } finally {
                                  setReviewingUid(null);
                                }
                              }}
                              className="liquid-btn-ghost ml-auto px-2.5 py-1 rounded-full text-[11px] font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1 cursor-pointer disabled:opacity-45"
                            >
                              <UserMinus className="w-3 h-3" />
                              <span>Remove</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={
                              reviewingUid === member.uid ||
                              (member.role === 'owner' && !demoteCheck.allowed)
                            }
                            title="Revoke access and permanently block this account"
                            onClick={async () => {
                              if (!onBlockApprovedUser) return;
                              setReviewingUid(member.uid);
                              try {
                                await onBlockApprovedUser(member);
                              } finally {
                                setReviewingUid(null);
                              }
                            }}
                            className={`liquid-btn-ghost ${onRemoveApprovedUser ? '' : 'ml-auto'} px-2.5 py-1 rounded-full text-[11px] font-semibold text-red-600 dark:text-red-300 flex items-center gap-1 cursor-pointer disabled:opacity-45`}
                          >
                            <XCircle className="w-3 h-3" />
                            <span>Revoke &amp; Block</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Blocked Accounts */}
          {blockedUsers.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-red-600 dark:text-red-400">
                Blocked Accounts ({blockedUsers.length})
              </h3>
              <div className="space-y-2">
                {blockedUsers.map((blocked) => (
                  <div
                    key={blocked.uid}
                    className="rounded-2xl p-3.5 bg-red-500/[0.06] dark:bg-red-950/25 border border-red-500/20 flex flex-wrap items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {blocked.displayName} · {blocked.email}
                      </p>
                      <p className="text-[11px] text-red-700 dark:text-red-300">
                        {blocked.reason} — blocked by {blocked.blockedBy}
                      </p>
                    </div>
                    {isCurrentUserOwner && onUnblockUser && (
                      <button
                        type="button"
                        disabled={reviewingUid === blocked.uid}
                        title="Remove from Blocked Accounts and allow fresh access requests"
                        onClick={async () => {
                          setReviewingUid(blocked.uid);
                          try {
                            await onUnblockUser(blocked);
                          } finally {
                            setReviewingUid(null);
                          }
                        }}
                        className="liquid-btn-ghost px-3 py-1.5 rounded-full text-xs font-semibold text-red-700 dark:text-red-200 border border-red-500/25 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove Blocked</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
      )}

      {/* Owner-Only Activity & Security Audit Log */}
      {isAuthenticated && isCurrentUserOwner && (() => {
        const term = auditSearch.trim().toLowerCase();
        const filteredLogs = workspaceAuditLogs.filter((entry) => {
          const meta = AUDIT_ACTION_META[entry.action];
          if (auditCategoryFilter !== 'all' && meta?.category !== auditCategoryFilter) {
            return false;
          }
          if (!term) return true;
          return (
            entry.targetLabel.toLowerCase().includes(term) ||
            entry.details.toLowerCase().includes(term) ||
            entry.actorEmail.toLowerCase().includes(term) ||
            entry.actorName.toLowerCase().includes(term) ||
            (meta?.label || entry.action).toLowerCase().includes(term)
          );
        });

        const anchoredPolicy: AuditLogRetentionPolicy = auditRetentionPersisted
          ? effectiveAuditRetention
          : {
              ...effectiveAuditRetention,
              lastResetAt:
                workspaceAuditLogs.reduce<string>((oldest, entry) => {
                  const curMs = Date.parse(entry.createdAt);
                  const oldMs = Date.parse(oldest);
                  return Number.isFinite(curMs) && (!Number.isFinite(oldMs) || curMs < oldMs)
                    ? entry.createdAt
                    : oldest;
                }, effectiveAuditRetention.lastResetAt) || effectiveAuditRetention.lastResetAt,
            };
        const resetEval = evaluateAuditLogReset(workspaceAuditLogs, anchoredPolicy);
        const scheduleLabel = formatRetentionWindowLabel(anchoredPolicy);

        const handleSelectPreset = (presetId: AuditLogResetPreset) => {
          setRetentionPresetDraft(presetId);
          setRetentionStatusMsg(null);
          if (presetId === 'never') {
            setRetentionEnabledDraft(false);
            return;
          }
          setRetentionEnabledDraft(true);
          const presetObj = AUDIT_RETENTION_PRESET_OPTIONS.find((p) => p.id === presetId);
          if (presetObj?.days) {
            setRetentionDaysDraft(presetObj.days);
            if (presetObj.days % 30 === 0) {
              setCustomValueDraft(presetObj.days / 30);
              setCustomUnitDraft('months');
            } else {
              setCustomValueDraft(presetObj.days);
              setCustomUnitDraft('days');
            }
          }
        };

        const handleSaveRetention = async () => {
          if (!onSaveAuditRetentionPolicy) return;
          setSavingRetention(true);
          setRetentionStatusMsg(null);
          try {
            const finalEnabled = retentionEnabledDraft && retentionPresetDraft !== 'never';
            const finalDays = clampRetentionDays(
              retentionPresetDraft === 'custom'
                ? convertDurationToDays(customValueDraft, customUnitDraft)
                : retentionDaysDraft
            );
            await onSaveAuditRetentionPolicy({
              autoResetEnabled: finalEnabled,
              preset: finalEnabled ? retentionPresetDraft : 'never',
              retentionDays: finalDays,
              resetMode: retentionModeDraft,
              lastResetAt: anchoredPolicy.lastResetAt,
            });
            setRetentionStatusMsg('Retention schedule saved to cloud.');
            setTimeout(() => setRetentionStatusMsg(null), 3200);
          } catch (err) {
            setRetentionStatusMsg(
              err instanceof Error ? err.message : 'Unable to save retention schedule.'
            );
          } finally {
            setSavingRetention(false);
          }
        };

        const handleExportAuditCsv = () => {
          const csv = buildAuditLogsCsv(workspaceAuditLogs);
          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `wings-audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        };

        const handleConfirmResetNow = async () => {
          if (!onResetAuditLogsNow) return;
          setResettingAuditLog(true);
          try {
            await onResetAuditLogsNow({ recordMarker: true });
            setConfirmingAuditReset(false);
          } finally {
            setResettingAuditLog(false);
          }
        };

        return (
          <div
            data-testid="owner-audit-log-panel"
            className="liquid-glass rounded-[28px] p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-slate-900 dark:text-white flex-wrap">
                <Activity className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                <h2 className="text-base font-display font-bold">
                  Owner Activity &amp; Audit Log
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25">
                  Owners Only
                </span>
                <span
                  data-testid="audit-retention-status-badge"
                  className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold border ${
                    anchoredPolicy.autoResetEnabled && anchoredPolicy.preset !== 'never'
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                      : 'bg-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-500/25'
                  }`}
                >
                  Auto-Reset: {scheduleLabel}
                </span>
              </div>
              <span className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
                {filteredLogs.length} of {workspaceAuditLogs.length} events
              </span>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
              Workspace activity trail recording account approvals, declines, blocks, quotation
              deletions, document conversions, and online client acceptances. Automatically resets
              after 1 month by default — fully customizable below.
            </p>

            {/* Compact Auto-Reset Schedule Bar */}
            <div
              data-testid="audit-retention-summary-bar"
              className="rounded-2xl p-3.5 bg-white/55 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/20 flex items-center justify-center shrink-0">
                  <CalendarClock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                    <span>{resetEval.remainingLabel}</span>
                    {resetEval.nextResetAtIso && (
                      <span className="text-[11px] font-mono-num font-normal text-slate-500 dark:text-slate-400">
                        · Next: {new Date(resetEval.nextResetAtIso).toLocaleDateString()}
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Mode:{' '}
                    {anchoredPolicy.resetMode === 'rolling_expiry'
                      ? 'Rolling window (prunes entries older than window)'
                      : 'Scheduled full reset (clears log each cycle)'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="audit-retention-toggle-btn"
                  onClick={() => setRetentionPanelOpen((v) => !v)}
                  className="liquid-btn-ghost px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  <span>{retentionPanelOpen ? 'Hide Schedule' : 'Customize Auto-Reset'}</span>
                </button>

                {workspaceAuditLogs.length > 0 && (
                  <button
                    type="button"
                    data-testid="audit-export-csv-btn"
                    onClick={handleExportAuditCsv}
                    className="liquid-btn-ghost px-3 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export CSV</span>
                  </button>
                )}

                {onResetAuditLogsNow && !confirmingAuditReset && (
                  <button
                    type="button"
                    data-testid="audit-reset-now-btn"
                    onClick={() => setConfirmingAuditReset(true)}
                    className="liquid-btn-ghost px-3 py-1.5 rounded-full text-[11px] font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Now</span>
                  </button>
                )}

                {confirmingAuditReset && (
                  <div
                    data-testid="audit-reset-confirm-bar"
                    className="flex items-center gap-1.5 bg-rose-500/10 border border-rose-500/25 rounded-full px-2.5 py-1"
                  >
                    <span className="text-[11px] font-semibold text-rose-800 dark:text-rose-200 px-1">
                      Clear all {workspaceAuditLogs.length} events?
                    </span>
                    <button
                      type="button"
                      disabled={resettingAuditLog}
                      data-testid="audit-reset-confirm-btn"
                      onClick={() => void handleConfirmResetNow()}
                      className="px-2.5 py-1 rounded-full text-[10.5px] font-semibold bg-rose-600 text-white hover:bg-rose-700 cursor-pointer disabled:opacity-50"
                    >
                      {resettingAuditLog ? 'Clearing…' : 'Confirm Reset'}
                    </button>
                    <button
                      type="button"
                      disabled={resettingAuditLog}
                      onClick={() => setConfirmingAuditReset(false)}
                      className="px-2 py-1 rounded-full text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Expandable Customizable Retention Policy Controls */}
            {retentionPanelOpen && (
              <div
                data-testid="audit-retention-panel"
                className="rounded-2xl p-4 sm:p-5 bg-white/65 dark:bg-slate-900/55 border border-sky-500/20 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-slate-900 dark:text-white">
                      Automatic Audit Log Reset Policy
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Applies across all workspace owners. Default is 1 Month (30 days).
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      {retentionEnabledDraft && retentionPresetDraft !== 'never'
                        ? 'Auto-Reset Active'
                        : 'Auto-Reset Paused'}
                    </span>
                    <LiquidToggleSwitch
                      checked={retentionEnabledDraft && retentionPresetDraft !== 'never'}
                      ariaLabel="Enable automatic audit log reset"
                      onChange={(nextChecked) => {
                        setRetentionEnabledDraft(nextChecked);
                        if (nextChecked && retentionPresetDraft === 'never') {
                          setRetentionPresetDraft('30_days');
                          setRetentionDaysDraft(30);
                        } else if (!nextChecked) {
                          setRetentionPresetDraft('never');
                        }
                      }}
                    />
                  </div>
                </div>

                {/* Preset Pills */}
                <div className="space-y-1.5">
                  <p className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                    Reset Interval Preset
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {AUDIT_RETENTION_PRESET_OPTIONS.map((opt) => {
                      const active = retentionPresetDraft === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`audit-preset-${opt.id}`}
                          onClick={() => handleSelectPreset(opt.id)}
                          className={`px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer transition-all ${
                            active
                              ? 'liquid-btn-primary'
                              : 'liquid-btn-ghost text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {opt.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Custom Duration Picker */}
                {retentionPresetDraft === 'custom' && (
                  <div
                    data-testid="audit-custom-duration-controls"
                    className="grid sm:grid-cols-3 gap-2.5 items-end rounded-2xl p-3 bg-sky-500/[0.06] border border-sky-500/20"
                  >
                    <div>
                      <label className="block text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Custom Duration
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={3650}
                        data-testid="audit-custom-duration-input"
                        value={customValueDraft}
                        onChange={(e) => {
                          const val = Math.max(1, Number(e.target.value) || 1);
                          setCustomValueDraft(val);
                          setRetentionDaysDraft(convertDurationToDays(val, customUnitDraft));
                        }}
                        className="liquid-input w-full px-3 py-1.5 rounded-full text-xs font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Unit
                      </label>
                      <LiquidSelect
                        ariaLabel="Custom retention unit"
                        testId="audit-custom-unit-select"
                        value={customUnitDraft}
                        size="sm"
                        minMenuWidth={152}
                        onChange={(nextVal) => {
                          const nextUnit = nextVal as CustomDurationUnit;
                          setCustomUnitDraft(nextUnit);
                          setRetentionDaysDraft(convertDurationToDays(customValueDraft, nextUnit));
                        }}
                        options={[
                          { value: 'days', label: 'Days' },
                          { value: 'weeks', label: 'Weeks' },
                          { value: 'months', label: 'Months (30d)' },
                        ]}
                        className="w-full"
                      />
                    </div>
                    <div className="text-xs font-mono-num text-sky-800 dark:text-sky-200 pb-1.5">
                      ={' '}
                      <span className="font-bold">
                        {convertDurationToDays(customValueDraft, customUnitDraft)} days
                      </span>
                    </div>
                  </div>
                )}

                {/* Reset Mode Selector */}
                {retentionEnabledDraft && retentionPresetDraft !== 'never' && (
                  <div className="space-y-1.5">
                    <p className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                      Reset Behavior
                    </p>
                    <div className="grid sm:grid-cols-2 gap-2">
                      {(
                        [
                          {
                            id: 'full_cycle_reset' as const,
                            title: 'Scheduled Full Reset',
                            desc: 'Clears the full audit log once each cycle completes and restarts the timer.',
                          },
                          {
                            id: 'rolling_expiry' as const,
                            title: 'Rolling Retention Window',
                            desc: 'Continuously removes only entries older than the selected duration while keeping recent logs.',
                          },
                        ] as const
                      ).map((modeOpt) => {
                        const selected = retentionModeDraft === modeOpt.id;
                        return (
                          <button
                            key={modeOpt.id}
                            type="button"
                            data-testid={`audit-mode-${modeOpt.id}`}
                            onClick={() => setRetentionModeDraft(modeOpt.id)}
                            className={`text-left p-3 rounded-2xl border transition-all cursor-pointer ${
                              selected
                                ? 'bg-sky-500/10 border-sky-500/35'
                                : 'bg-white/55 dark:bg-slate-900/45 border-slate-900/10 dark:border-white/10 hover:border-sky-500/25'
                            }`}
                          >
                            <p className="text-xs font-bold text-slate-900 dark:text-white">
                              {modeOpt.title}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                              {modeOpt.desc}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Save Footer */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-900/8 dark:border-white/10">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRetentionEnabledDraft(true);
                        setRetentionPresetDraft('30_days');
                        setRetentionDaysDraft(30);
                        setCustomValueDraft(1);
                        setCustomUnitDraft('months');
                        setRetentionModeDraft('full_cycle_reset');
                      }}
                      className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer"
                    >
                      Restore 1 Month Default
                    </button>
                    {retentionStatusMsg && (
                      <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                        {retentionStatusMsg}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={savingRetention || !onSaveAuditRetentionPolicy}
                    data-testid="audit-retention-save-btn"
                    onClick={() => void handleSaveRetention()}
                    className="liquid-btn-primary px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingRetention ? 'Saving…' : 'Save Auto-Reset Schedule'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Filter Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 rounded-full liquid-glass">
                {(
                  [
                    { id: 'all', label: 'All Events' },
                    { id: 'security', label: 'Access & Security' },
                    { id: 'documents', label: 'Quotes & Conversions' },
                    { id: 'approvals', label: 'Client Approvals' },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    data-testid={`audit-filter-${cat.id}`}
                    onClick={() => setAuditCategoryFilter(cat.id)}
                    className={`px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer transition-all ${
                      auditCategoryFilter === cat.id
                        ? 'liquid-seg-active text-slate-900 dark:text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="relative flex-1 min-w-[200px] max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Filter by actor, quote #, or detail…"
                  data-testid="audit-log-search-input"
                  className="liquid-input w-full pl-8 pr-3 py-1.5 rounded-full text-xs"
                />
              </div>
            </div>

            {/* Log Entries */}
            {filteredLogs.length === 0 ? (
              <div className="rounded-2xl p-5 text-center bg-white/50 dark:bg-slate-900/40 border border-slate-900/8 dark:border-white/10">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {workspaceAuditLogs.length === 0
                    ? 'No security or business audit events recorded yet.'
                    : 'No audit events match the active filter.'}
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {filteredLogs.map((entry) => {
                  const meta = AUDIT_ACTION_META[entry.action] || {
                    label: entry.action,
                    category: 'documents',
                    badgeClass:
                      'bg-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-500/25',
                  };
                  return (
                    <div
                      key={entry.id}
                      data-testid={`audit-entry-${entry.action}`}
                      className="rounded-2xl p-3.5 bg-white/60 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 flex flex-wrap items-start justify-between gap-2.5"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {entry.targetLabel}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {entry.details}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Actor: {entry.actorName || entry.actorEmail}
                          {entry.actorEmail && entry.actorName !== entry.actorEmail
                            ? ` (${entry.actorEmail})`
                            : ''}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 shrink-0">
                        {new Date(entry.createdAt).toLocaleString()}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* Security & Verification Channels — Email (6-Digit Code + Link) & Google Authenticator */}
      <div
        data-testid="security-verification-channels-card"
        className="liquid-glass rounded-[28px] p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-slate-900 dark:text-white">
            <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <h2 className="text-base font-display font-bold">
              Security &amp; Verification Channels
            </h2>
          </div>
          <span
            data-testid="settings-verification-channels-badge"
            className="px-3 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25"
          >
            2 Free Channels · Zero Extra Secrets
          </span>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
          New accounts complete one-time Step 1 verification using either Email Verification
          (6-digit code primary + optional clickable link) or Google Authenticator / Authy TOTP
          before entering Step 2 (Owner Approval). Both channels are 100% free with zero extra
          secrets, and approved members enter directly on every future sign-in.
        </p>

        <div className="grid md:grid-cols-2 gap-3.5">
          {/* Channel 1: Email Verification (Primary) */}
          <div
            data-testid="settings-channel-email"
            className="rounded-2xl p-4 bg-white/55 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 flex items-start gap-3"
          >
            <div className="w-9 h-9 rounded-xl bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/20 flex items-center justify-center shrink-0">
              <Mail className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  Email: 6-Digit Code + Link
                </p>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                  {channelsChecked && channelsStatus.email.mode === 'smtp_otp'
                    ? 'Active · SMTP 6-Digit Code + Link'
                    : 'Active · Firebase Email Link Fallback'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                Sends a 6-digit verification code as the primary method with an optional one-click
                verification link inside the same email when SMTP is configured, or falls back
                automatically to Firebase&apos;s built-in email link portal.
              </p>
            </div>
          </div>

          {/* Channel 2: Optional Google Authenticator / Authy (TOTP) */}
          <div
            data-testid="settings-channel-authenticator"
            className="rounded-2xl p-4 bg-white/55 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 flex items-start gap-3"
          >
            <div className="w-9 h-9 rounded-xl bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 flex items-center justify-center shrink-0">
              <QrCode className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  Google Authenticator / Authy
                </p>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                  Active · Zero Setup
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                Standard RFC 6238 TOTP QR code and copyable Base32 manual setup key. Works offline
                with Google Authenticator or Authy with replay protection and zero third-party
                configuration.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Multi-Model BYOK — AI Providers & Custom API Keys (Local Browser Storage Only) */}
      <div
        data-testid="ai-providers-byok-card"
        className="liquid-glass rounded-[28px] p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-slate-900 dark:text-white">
            <KeyRound className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <h2 className="text-base font-display font-bold">
              AI Providers &amp; Custom API Keys
            </h2>
          </div>
          <span className="px-3 py-1 rounded-full text-[11px] font-semibold bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25">
            Local Browser Only · Never Synced to Cloud
          </span>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 max-w-3xl leading-relaxed">
          Wings Gemini works out of the box with zero setup. Optionally add your own API key from{' '}
          <strong className="text-slate-800 dark:text-slate-100">
            Anthropic Claude, Google Gemini, OpenAI, Groq, or OpenRouter
          </strong>{' '}
          to unlock extra models in the AI Assistant &amp; Live Voice switcher. Keys stay strictly
          in this browser&apos;s local storage and are sent only over HTTPS when you choose that model.
        </p>

        <div className="rounded-2xl p-4 bg-white/55 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 space-y-3">
          <div className="grid md:grid-cols-12 gap-3 items-start">
            <div className="md:col-span-7 space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Paste API Key (Auto-Detects Provider)
              </label>
              <div className="relative">
                <input
                  type={showApiKeyPlain ? 'text' : 'password'}
                  value={newApiKeyInput}
                  onChange={(e) => {
                    setNewApiKeyInput(e.target.value);
                    setApiKeyNotice(null);
                  }}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="sk-ant-..., AIza..., sk-proj-..., gsk_..., or sk-or-..."
                  data-testid="byok-api-key-input"
                  className="liquid-input w-full pl-4 pr-10 py-2.5 rounded-2xl text-xs font-mono-num"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKeyPlain((v) => !v)}
                  aria-label={showApiKeyPlain ? 'Hide API key' : 'Show API key'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                >
                  {showApiKeyPlain ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {newApiKeyInput.trim().length >= 4 && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {detectedNewProvider ? (
                    <>
                      <span
                        data-testid="byok-detected-provider-badge"
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Detected: {detectedNewProvider.label}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Unlocks: {detectedNewProvider.models.map((m) => m.label).join(', ')}
                      </span>
                    </>
                  ) : (
                    <span className="text-[11px] text-amber-700 dark:text-amber-300">
                      Waiting for recognized key prefix (sk-ant-, AIza, sk-, gsk_, sk-or-)…
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="md:col-span-5 space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Optional Nickname
              </label>
              <input
                type="text"
                value={newApiKeyNickname}
                onChange={(e) => setNewApiKeyNickname(e.target.value)}
                placeholder={
                  detectedNewProvider ? `e.g. Work ${detectedNewProvider.shortLabel}` : 'e.g. Executive Key'
                }
                maxLength={40}
                className="liquid-input w-full px-4 py-2.5 rounded-2xl text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={!detectedNewProvider || testingApiKey}
              onClick={() => void handleSaveCustomAiKey(true)}
              data-testid="byok-test-save-btn"
              className="liquid-btn-primary px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {testingApiKey ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5" />
              )}
              <span>{testingApiKey ? 'Testing Connection…' : 'Test & Save Key'}</span>
            </button>
            <button
              type="button"
              disabled={!detectedNewProvider || testingApiKey}
              onClick={() => void handleSaveCustomAiKey(false)}
              data-testid="byok-save-only-btn"
              className="liquid-btn-ghost px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Save Locally</span>
            </button>
          </div>

          {apiKeyNotice && (
            <p
              className={`text-xs font-medium ${
                apiKeyNotice.type === 'ok'
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-rose-600 dark:text-rose-300'
              }`}
            >
              {apiKeyNotice.text}
            </p>
          )}
        </div>

        {/* Saved Custom Keys List */}
        {customAiKeys.length > 0 ? (
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Saved Keys in This Browser ({customAiKeys.length})
            </p>
            <div className="grid md:grid-cols-2 gap-2.5">
              {customAiKeys.map((k) => {
                const def = AI_PROVIDER_DEFINITIONS[k.provider];
                const isRevealed = Boolean(revealedSavedKeyIds[k.id]);
                return (
                  <div
                    key={k.id}
                    data-testid={`byok-saved-key-${k.provider}`}
                    className="rounded-2xl p-3.5 bg-white/65 dark:bg-slate-900/55 border border-slate-900/10 dark:border-white/10 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25">
                          {def?.label || k.provider}
                        </span>
                        <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {k.nickname}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono-num text-slate-600 dark:text-slate-300 break-all">
                        {isRevealed ? k.apiKey : maskApiKey(k.apiKey)}
                      </p>
                      <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                        Models: {def?.models.map((m) => m.label).join(' · ')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedSavedKeyIds((prev) => ({
                            ...prev,
                            [k.id]: !prev[k.id],
                          }))
                        }
                        aria-label={isRevealed ? `Hide ${k.nickname} key` : `Show ${k.nickname} key`}
                        title={isRevealed ? 'Hide key' : 'Show key'}
                        className="p-2 rounded-full text-slate-500 hover:text-sky-600 hover:bg-sky-500/10 transition-colors cursor-pointer"
                      >
                        {isRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomAiKey(k.id)}
                        aria-label={`Remove ${k.nickname} key`}
                        title="Remove key"
                        className="p-2 rounded-full text-slate-500 hover:text-rose-600 hover:bg-rose-500/10 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            No custom keys added yet — the AI Assistant currently uses the built-in{' '}
            <strong className="text-slate-700 dark:text-slate-200">Wings Gemini (Default)</strong>{' '}
            engine.
          </p>
        )}
      </div>

      {/* Automated Encrypted Database Backup Utility */}
      <div className="liquid-glass rounded-[28px] p-6 space-y-4">
        <div className="flex items-center gap-2 text-slate-900 dark:text-white">
          <Lock className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          <h2 className="text-base font-display font-bold">
            Encrypted Database Backup &amp; Restore (AES-256-GCM)
          </h2>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300 max-w-2xl">
          Export your entire private account workspace (Catalog, CRM, A4 Presets, Brand Assets, and
          Saved Quotations) into a passphrase-encrypted `.wingsbak` file (PBKDF2-SHA256 · 600,000
          iterations) for offline archiving, or restore a previous V1/V2 encrypted archive.
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="password"
            value={backupPassphrase}
            onChange={(e) => setBackupPassphrase(e.target.value)}
            placeholder="Enter encryption passphrase (min 12 chars)…"
            className="liquid-input px-4 py-2.5 rounded-full text-xs w-80"
          />

          <button
            type="button"
            onClick={() => void handleEncryptedExport()}
            className="liquid-btn-primary px-4 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Export Encrypted Backup</span>
          </button>

          <label className="liquid-btn-ghost px-4 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2 cursor-pointer">
            <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <span>Import &amp; Decrypt Backup</span>
            <input
              type="file"
              accept=".wingsbak,application/json"
              onChange={handleEncryptedImport}
              className="hidden"
            />
          </label>
        </div>

        {backupNotice && (
          <p
            className={`text-xs font-medium ${
              backupNotice.type === 'ok'
                ? 'text-emerald-700 dark:text-emerald-300'
                : 'text-red-600 dark:text-red-300'
            }`}
          >
            {backupNotice.text}
          </p>
        )}
      </div>
    </div>
  );
};
