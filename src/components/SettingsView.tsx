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
  Plus,
  Smartphone,
  Mail,
} from 'lucide-react';
import type {
  ConflictStrategy,
  CurrencyCode,
  DensityMode,
  GlobalDocumentDefaults,
  UserProfile,
} from '../types';
import {
  canDemoteOwnerRole,
  DEFAULT_VERIFICATION_CHANNELS_STATUS,
  formatVerificationChannelBadge,
  type AccessRequestRecord,
  type ApprovalRole,
  type ApprovedUserRecord,
  type BlockedUserRecord,
  type PhoneDirectoryRecord,
  type VerificationChannelsStatus,
} from '../utils/accessApproval';
import { authFetch, readJsonResponse } from '../utils/safeFetchJson';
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
  phoneDirectory?: PhoneDirectoryRecord[];
  onSavePhoneDirectoryEntry?: (email: string, phoneNumbers: string[]) => Promise<void>;
  onDeletePhoneDirectoryEntry?: (email: string) => Promise<void>;
}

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
  phoneDirectory = [],
  onSavePhoneDirectoryEntry,
  onDeletePhoneDirectoryEntry,
}) => {
  const [reviewingUid, setReviewingUid] = useState<string | null>(null);
  const [channelsStatus, setChannelsStatus] = useState<VerificationChannelsStatus>(
    DEFAULT_VERIFICATION_CHANNELS_STATUS
  );
  const [channelsChecked, setChannelsChecked] = useState(false);
  const [phoneDirEmail, setPhoneDirEmail] = useState('');
  const [phoneDirPhonesInput, setPhoneDirPhonesInput] = useState('');
  const [phoneDirSaving, setPhoneDirSaving] = useState(false);
  const [phoneDirNotice, setPhoneDirNotice] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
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
            sms: data.channels.sms || DEFAULT_VERIFICATION_CHANNELS_STATUS.sms,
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

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setDraft((p) => ({ ...p, photoUrl: String(reader.result || '') }));
    reader.readAsDataURL(file);
  };

  const handleBrandingLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () =>
      setDraft((p) => ({
        ...p,
        pdfBranding: { ...p.pdfBranding, defaultLogoUrl: String(reader.result || '') },
      }));
    reader.readAsDataURL(file);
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
              content="Switches container padding, card padding, toolbar margins, and grid gaps across the Quotation, Invoice, and Notice Builder using global CSS variables."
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
              }}
              className="liquid-btn-ghost lg-pressable px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Control the iOS 27 <code className="font-mono-num">--glass-tint</code> slider (<code className="font-mono-num">0</code> Ultra Clear → <code className="font-mono-num">1</code> Fully Tinted) and global surface opacity across every card, floating dock, sheet, and menu.
          </p>

          {/* iOS 27 --glass-tint Slider (0 Ultra Clear -> 1 Fully Tinted) */}
          <div
            data-testid="settings-glass-tint-card"
            className="rounded-2xl p-4 bg-white/40 dark:bg-slate-900/40 border border-white/75 dark:border-sky-200/15 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="settings-glass-tint-slider"
                className="text-xs font-semibold text-slate-800 dark:text-slate-100"
              >
                iOS 27 Liquid Glass Tint (<code className="font-mono-num">--glass-tint</code>)
              </label>
              <span
                data-testid="settings-glass-tint-value"
                className="text-[11px] font-mono-num font-bold text-sky-700 dark:text-sky-300"
              >
                {glassTint.toFixed(2)} · {glassTint <= 0.15 ? 'Ultra Clear' : glassTint >= 0.7 ? 'Tinted' : 'iOS 27 Crystal'}
              </span>
            </div>
            <input
              id="settings-glass-tint-slider"
              data-testid="settings-glass-tint-slider"
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={glassTint}
              aria-label="iOS 27 Liquid Glass Tint"
              onChange={(e) => onChangeGlassTint?.(Number(e.target.value))}
              className="w-full accent-sky-600 cursor-pointer"
            />
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {(
                [
                  [0.0, 'Ultra Clear (0.0)'],
                  [0.25, 'iOS 27 Crystal (0.25)'],
                  [0.85, 'Tinted Glass (0.85)'],
                ] as const
              ).map(([presetTint, presetLabel]) => {
                const active = Math.abs(glassTint - presetTint) <= 0.04;
                return (
                  <button
                    key={presetLabel}
                    type="button"
                    data-testid={`settings-glass-tint-preset-${presetTint}`}
                    onClick={() => onChangeGlassTint?.(presetTint)}
                    className={`lg-pressable px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer transition-all border ${
                      active
                        ? 'liquid-seg-active text-slate-900 dark:text-white border-white/80'
                        : 'liquid-btn-ghost border-white/70 dark:border-sky-200/15'
                    }`}
                  >
                    {presetLabel}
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
            All Quotation, Invoice, and Notice QR links automatically resolve to a live, verified server URL (never an unpublished 404 preview host). You can optionally point QR codes to your own Vercel or custom company domain below.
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
                              req.verificationChannel === 'sms' ? Smartphone : Mail;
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

      {/* Security & Verification Channels — Email (Default) & Optional Firebase SMS */}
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
            2 Active Firebase-Native Channels
          </span>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
          New accounts complete one-time Step 1 verification using either Email Verification
          (default) or optional SMS 6-digit codes via Firebase Phone Auth before entering Step 2
          (Owner Approval). Both channels run natively with zero extra third-party secrets, and
          approved members enter directly on every future sign-in.
        </p>

        <div className="grid md:grid-cols-2 gap-3.5">
          {/* Channel 1: Email Verification (Default) */}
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
                  Email Verification (Default)
                </p>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                  {channelsChecked && channelsStatus.email.mode === 'smtp_otp'
                    ? 'Active · SMTP 6-Digit OTP'
                    : 'Active · Firebase Email Link'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                Uses your existing SMTP 6-digit code delivery when configured, or automatically
                sends a Firebase verification link opening the Liquid Glass verification portal
                with tab-return detection.
              </p>
            </div>
          </div>

          {/* Channel 2: Optional Firebase SMS Verification */}
          <div
            data-testid="settings-channel-sms"
            className="rounded-2xl p-4 bg-white/55 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 flex items-start gap-3"
          >
            <div className="w-9 h-9 rounded-xl bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  SMS 6-Digit Verification (Optional)
                </p>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                  Active · Firebase Phone Auth
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                Delivers real 6-digit SMS security codes directly through Firebase Phone Auth with
                automatic email-to-mobile detection and zero extra API keys required.
              </p>
            </div>
          </div>
        </div>

        {/* Owner-Only Team Mobile Number Directory for Automatic Email -> SMS Detection */}
        {isAuthenticated && isCurrentUserOwner && onSavePhoneDirectoryEntry && (
          <div
            data-testid="owner-phone-directory-panel"
            className="rounded-2xl p-4 sm:p-5 bg-white/50 dark:bg-slate-900/40 border border-sky-300/35 dark:border-sky-400/20 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-slate-900 dark:text-white">
                <Smartphone className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                <h3 className="text-sm font-display font-bold">
                  Pre-Register Team Mobile Numbers
                </h3>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/20">
                {phoneDirectory.length} {phoneDirectory.length === 1 ? 'Email' : 'Emails'}{' '}
                Registered
              </span>
            </div>

            <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
              Map team email addresses to one or more mobile numbers (E.164 format, e.g.{' '}
              <span className="font-mono-num">+94 77 123 4567</span>). When a team member chooses
              optional SMS verification, their numbers are detected automatically — showing a
              Liquid Glass dropdown when multiple numbers are registered.
            </p>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (phoneDirSaving) return;
                setPhoneDirNotice(null);
                const parsedPhones = phoneDirPhonesInput
                  .split(/[\n,;]+/)
                  .map((p) => p.trim())
                  .filter(Boolean);
                setPhoneDirSaving(true);
                try {
                  await onSavePhoneDirectoryEntry(phoneDirEmail, parsedPhones);
                  setPhoneDirEmail('');
                  setPhoneDirPhonesInput('');
                  setPhoneDirNotice({
                    type: 'ok',
                    text: 'Team mobile number directory entry saved cleanly.',
                  });
                } catch (err) {
                  setPhoneDirNotice({
                    type: 'err',
                    text:
                      err instanceof Error
                        ? err.message
                        : 'Unable to save team mobile numbers.',
                  });
                } finally {
                  setPhoneDirSaving(false);
                }
              }}
              className="grid sm:grid-cols-12 gap-2.5 items-end"
            >
              <div className="sm:col-span-5 space-y-1">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  Team Member Email
                </label>
                <input
                  type="email"
                  required
                  value={phoneDirEmail}
                  onChange={(e) => setPhoneDirEmail(e.target.value)}
                  placeholder="sales.rep@wingsenterprises.lk"
                  className="liquid-input w-full px-3.5 py-2 rounded-2xl text-xs"
                />
              </div>
              <div className="sm:col-span-5 space-y-1">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  Mobile Numbers (comma-separated, up to 10)
                </label>
                <input
                  type="text"
                  required
                  value={phoneDirPhonesInput}
                  onChange={(e) => setPhoneDirPhonesInput(e.target.value)}
                  placeholder="+94 77 123 4567, +94 71 987 6543"
                  className="liquid-input w-full px-3.5 py-2 rounded-2xl text-xs font-mono-num"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={phoneDirSaving || !phoneDirEmail.trim() || !phoneDirPhonesInput.trim()}
                  className="liquid-btn-primary w-full h-[38px] px-3 rounded-2xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-55"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{phoneDirSaving ? 'Saving…' : 'Save'}</span>
                </button>
              </div>
            </form>

            {phoneDirNotice && (
              <p
                className={`text-xs font-medium ${
                  phoneDirNotice.type === 'ok'
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-red-600 dark:text-red-300'
                }`}
              >
                {phoneDirNotice.text}
              </p>
            )}

            {phoneDirectory.length > 0 && (
              <div className="space-y-2 pt-1">
                {phoneDirectory.map((entry) => (
                  <div
                    key={entry.email}
                    className="rounded-2xl p-3 bg-white/55 dark:bg-slate-900/50 border border-white/75 dark:border-sky-200/15 flex flex-wrap items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {entry.email}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {entry.phoneNumbers.map((num) => (
                          <span
                            key={num}
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-mono-num font-medium bg-sky-500/10 text-sky-800 dark:text-sky-200 border border-sky-500/20"
                          >
                            <Smartphone className="w-2.5 h-2.5" />
                            {num}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setPhoneDirEmail(entry.email);
                          setPhoneDirPhonesInput(entry.phoneNumbers.join(', '));
                          setPhoneDirNotice(null);
                        }}
                        className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[11px] font-semibold text-sky-700 dark:text-sky-300 cursor-pointer"
                      >
                        Edit
                      </button>
                      {onDeletePhoneDirectoryEntry && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await onDeletePhoneDirectoryEntry(entry.email);
                              setPhoneDirNotice({
                                type: 'ok',
                                text: `Removed directory entry for ${entry.email}.`,
                              });
                            } catch (err) {
                              setPhoneDirNotice({
                                type: 'err',
                                text:
                                  err instanceof Error
                                    ? err.message
                                    : 'Unable to delete directory entry.',
                              });
                            }
                          }}
                          title={`Delete mobile numbers for ${entry.email}`}
                          className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[11px] font-semibold text-red-600 dark:text-red-300 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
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
