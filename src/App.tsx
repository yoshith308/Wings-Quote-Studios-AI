/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { User as FirebaseAuthUser } from 'firebase/auth';
import { Loader2, CheckCircle2, AlertCircle, ShieldCheck, XCircle } from 'lucide-react';
import type {
  AuditLogRetentionPolicy,
  BrandAsset,
  CatalogItem,
  CurrencyCode,
  CursorAction,
  Customer,
  DensityMode,
  DocumentMode,
  EmailTemplate,
  GlobalDocumentDefaults,
  NavTab,
  PublicViewTelemetry,
  QrVerificationConfig,
  Quotation,
  QuotationLineItem,
  QuotationStatus,
  TemplatePreset,
  UserProfile,
  WorkspaceAuditLogEntry,
} from './types';
import {
  buildDefaultAuditLogRetentionPolicy,
  evaluateAuditLogReset,
  formatRetentionWindowLabel,
} from './utils/auditLogRetention';
import {
  DENSITY_MORPH_DURATION_MS,
  getDensityCssVariables,
  normalizeDensityMode,
} from './utils/densityConfig';
import {
  calculateQuotationTotals,
  createSafeId,
  formatMoney,
} from './utils/calculations';
import {
  applyCursorActionToQuotation,
  buildCatalogItemInput,
  buildCrmCustomerInput,
} from './utils/cursorActionReducer';
import { authFetch } from './utils/safeFetchJson';
import {
  advanceNumberGeneratorCounter,
  buildMergedPresetConfig,
  computeValidUntilDate,
  generateConfiguredDocumentNumber,
  generateConfiguredInvoicePoNumber,
  hasPerDocumentOverrides,
  inferValidityPreset,
  normalizeGlobalDocumentDefaults,
  reformatDocumentNumberWithPattern,
} from './utils/documentSettings';
import {
  clampGlassBlurPx,
  clampGlassRefractionPct,
  clampGlassTint,
  computeLiquidGlass2Variables,
  DEFAULT_GLASS_BLUR_PX,
  DEFAULT_GLASS_REFRACTION_PCT,
  GLASS_BLUR_STORAGE_KEY,
  GLASS_REFRACTION_EVENT,
  GLASS_REFRACTION_STORAGE_KEY,
  loadLongTermWorkspaceConfig,
  saveLongTermWorkspaceConfig,
} from './utils/liquidGlassTokens';
import { runLiquidMorph } from './utils/viewTransitionMorph';
import { syncCompanyContactsIntoQrConfig } from './utils/qrPortalSync';
import {
  buildDefaultEmailTemplates,
  buildDefaultPresets,
  DEFAULT_SIGNATURE_TRANSFORM,
  OFFICIAL_WINGS_LOGO_PATH,
} from './utils/defaultPresets';
import {
  auth,
  signInWithEmail,
  signInWithGoogleOneClick,
  signOutAccount,
  signUpWithEmail,
} from './services/firebase';
import {
  approveAccessRequest,
  blockApprovedUserAccount,
  buildDefaultUserProfile,
  clearOfflineMutations,
  clearPrivateLocalCaches,
  declineAccessRequest,
  deleteAssetFromFirestore,
  deleteCustomerFromFirestore,
  deleteEmailTemplateFromFirestore,
  deletePresetFromFirestore,
  deleteQuotationFromFirestore,
  enqueueOfflineMutation,
  fetchOwnerQuoteTelemetry,
  fetchPublicQuoteSnapshot,
  loadLocalWorkspace,
  loadOfflineMutations,
  propagateQrVerificationConfigToAllPublicDocs,
  publishPublicQuoteSnapshot,
  purgeWorkspaceAuditLogs,
  recordWorkspaceAuditLog,
  removeApprovedUserWithoutBlocking,
  removeBlockedUserAccount,
  revokePublicQuoteSnapshot,
  saveAuditLogRetentionPolicy,
  saveLocalWorkspace,
  saveProfileToFirestore,
  submitAccessRequest,
  subscribeActiveUserApprovalStatus,
  subscribeActiveUserBlockedStatus,
  subscribeApprovedUsers,
  subscribeAuditLogRetentionPolicy,
  subscribeBlockedUsers,
  subscribePendingAccessRequests,
  subscribeUserApprovalGate,
  subscribeWorkspaceAuditLogs,
  updateApprovedUserRole,
  upsertAssetToFirestore,
  upsertCustomerToFirestore,
  upsertEmailTemplateToFirestore,
  upsertItemToFirestore,
  upsertPresetToFirestore,
  upsertQuotationToFirestore,
  WorkspaceDataManager,
  type PublishPublicQuoteResult,
} from './services/dataManager';
import {
  applyClientApprovalToQuotation,
  buildWhatsAppQuoteShareUrl,
  convertQuotationToDocument,
  resolveDocumentSubtypeLabel,
  type DocumentConversionTarget,
} from './utils/quoteWorkflows';
import {
  isApprovedOwnerAccount,
  parseApprovalDeepLink,
  parseFirebaseAuthActionLink,
  subscribeEmailVerifiedAcrossTabs,
  type AccessRequestRecord,
  type ApprovalRole,
  type ApprovedUserRecord,
  type BlockedUserRecord,
  type FirebaseAuthActionLinkState,
  type RequestSecurityDetails,
  type VerificationChannel,
} from './utils/accessApproval';
import { LIQUID_BUTTON_SPRING } from './utils/liquidModalMotion';
import { normalizeQrVerificationConfig } from './utils/publicQuoteNormalizer';
import type { BackupBundle } from './utils/cryptoBackup';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OnboardingFlow } from './components/OnboardingFlow';
import { AuthScreen } from './components/AuthScreen';
import { AccessApprovalModal } from './components/AccessApprovalModal';
import { EmailVerificationActionView } from './components/EmailVerificationActionView';
import { FloatingDock, NAV_ITEMS, TopHeader } from './components/FloatingDock';
import { DetachedTabWindow } from './components/DetachedTabWindow';
import { QuotationBuilder } from './components/QuotationBuilder';
import { SavedQuotationsView } from './components/SavedQuotationsView';
import { KanbanPipelineView } from './components/KanbanPipelineView';
import { CatalogView } from './components/CatalogView';
import { CrmView } from './components/CrmView';
import { PresetsStudioView } from './components/PresetsStudioView';
import { AnalyticsView } from './components/AnalyticsView';
import { Studio3DView } from './components/Studio3DView';
import { SettingsView } from './components/SettingsView';
import { PublicQuoteView } from './components/PublicQuoteView';
import { AiAssistantOverlay } from './components/AiAssistantOverlay';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { LiquidGlassFilters } from './components/LiquidGlassFilters';
import { LiquidGlassCaret } from './components/LiquidGlassCaret';
import {
  buildPublicShareUrl,
  probePublicShareOriginStatus,
  resolveAppRouteLock,
  resolveDocumentMode,
  resolveStrictPersistentShareId,
  type PublicRouteKind,
} from './utils/quoteShareState';
import {
  focusDetachedWindow,
  moveDetachedWindow,
  openOrFocusDetachedWindow,
  reattachDetachedWindow,
  type DetachedTabWindowState,
} from './utils/tabDockEngine';

const THEME_STORAGE_KEY = 'wings_theme_v1';
const GLASS_MODE_KEY = 'wings_glass_mode_v1';
const GLASS_OPACITY_KEY = 'wings_glass_opacity_v1';
const GLASS_TINT_KEY = 'wings_glass_tint_v1';
const DENSITY_MODE_KEY = 'wings_density_mode_v1';
const ONBOARDING_KEY = 'wings_onboarding_seen_v1';
const LOCAL_GUEST_UID = 'local_guest_workspace';

const DEFAULT_EXCHANGE_RATES_FROM_LKR: Record<CurrencyCode, number> = {
  LKR: 1,
  USD: 0.00338,
  EUR: 0.00312,
  GBP: 0.00266,
  AED: 0.0124,
  INR: 0.285,
  SGD: 0.00452,
  AUD: 0.00518,
  JPY: 0.51,
};

function createFreshQuotation(
  ownerId: string,
  profile: UserProfile,
  presets: TemplatePreset[],
  existingQuotes: Quotation[],
  rates: Record<CurrencyCode, number>,
  mode: DocumentMode = 'quotation'
): Quotation {
  const now = new Date();
  const issueDate = now.toISOString().slice(0, 10);
  const globalDefaults = normalizeGlobalDocumentDefaults(profile.documentDefaults);
  const validUntil = computeValidUntilDate(
    issueDate,
    globalDefaults.validityDefaults.defaultPreset,
    globalDefaults.validityDefaults.customDays
  );

  const longTermAll = loadLongTermWorkspaceConfig();
  const longTerm = longTermAll[mode];

  const modePreset =
    (longTerm?.presetId ? presets.find((p) => p.id === longTerm.presetId) : undefined) ||
    presets.find((p) => (p.config.documentMode || 'quotation') === mode && p.isOfficial) ||
    presets.find((p) => (p.config.documentMode || 'quotation') === mode) ||
    presets.find((p) => p.isOfficial) ||
    presets[0];

  const currency: CurrencyCode = profile.defaultCurrency || 'LKR';
  const exchangeRate = rates[currency] || 1;
  const id = createSafeId('qt');
  const shareId = createSafeId('share');

  const sameModeQuotes = existingQuotes.filter(
    (q) => resolveDocumentMode(q.payload.documentMode, undefined, q) === mode
  );
  const existingNums = sameModeQuotes.map((q) => q.quoteNumber);
  const existingPos = sameModeQuotes
    .map((q) => q.payload.invoicePoNumber || q.payload.referencePoNumber || '')
    .filter(Boolean);

  const generatedNumber = generateConfiguredDocumentNumber(
    mode,
    globalDefaults.numberGenerator,
    existingNums,
    now
  ).number;

  const generatedPo =
    mode === 'invoice'
      ? generateConfiguredInvoicePoNumber(globalDefaults.numberGenerator, existingPos, now)
      : undefined;

  const defaultTitle =
    longTerm?.documentTitle ||
    modePreset?.config.documentTitle ||
    (mode === 'invoice' ? 'INVOICE' : mode === 'note' ? 'OFFICIAL NOTE' : 'QUOTATION');

  const defaultPaymentTerms =
    longTerm?.paymentTerms ||
    modePreset?.config.paymentTerms ||
    (mode === 'invoice'
      ? 'Payment due within 14 days of invoice date via wire transfer or cheque.'
      : '50% advance upon order confirmation; balance due prior to dispatch.');

  const defaultFooterDisclaimer =
    mode === 'note'
      ? ''
      : globalDefaults.layoutStyling.footerDisclaimer?.trim() ||
        longTerm?.footerDisclaimer ||
        modePreset?.config.footerDisclaimer ||
        profile.pdfBranding.customFooterText ||
        'Prices quoted in Sri Lankan Rupees (LKR) unless converted above.';

  const mergedOverrides = {
    ...(longTerm?.presetOverrides || {}),
    documentMode: mode,
  };

  return {
    id,
    ownerId,
    quoteNumber: generatedNumber,
    status: 'Draft',
    currency,
    exchangeRate,
    presetId: modePreset?.id || 'preset_wings_official',
    publicShareId: shareId,
    payload: {
      documentMode: mode,
      title: defaultTitle,
      issueDate,
      validUntil,
      invoiceDueDate: mode === 'invoice' ? validUntil : undefined,
      invoicePoNumber: generatedPo,
      showPoNumberOnInvoice: mode === 'invoice' ? true : undefined,
      showDueDateOnInvoice: mode === 'invoice' ? true : undefined,
      customerName: '',
      customerContact: '',
      customerEmail: '',
      customerPhone: '',
      customerAddress: '',
      customerTaxNumber: '',
      companyName: profile.pdfBranding.companyName || profile.companyName,
      companyAddress: profile.pdfBranding.companyAddress || profile.companyAddress,
      companyPhone: profile.pdfBranding.companyPhone || profile.companyPhone,
      companyEmail: profile.pdfBranding.companyEmail || profile.companyEmail,
      companyTaxNumber: profile.pdfBranding.taxNumber || profile.taxNumber,
      bankDetails: { ...globalDefaults.bankDetails },
      lineItems: [],
      taxRatePercent: 18,
      vatEnabled: mode === 'quotation',
      savedQuotationVatEnabled: true,
      savedInvoiceVatEnabled: false,
      freightChargeLkr: 0,
      globalDiscountPercent: 0,
      notes: '',
      noteSubject: mode === 'note' ? 'Official Note — Wings Enterprises' : undefined,
      noteBody: mode === 'note' ? '' : undefined,
      paymentTerms: defaultPaymentTerms,
      footerDisclaimer: defaultFooterDisclaimer,
      signature: {
        mode: 'none',
        drawnDataUrl: '',
        uploadedDataUrl: '',
        signerName: profile.displayName || 'Authorized Signatory',
        signerTitle: profile.companyName || 'Wings Enterprises',
        transform: { ...DEFAULT_SIGNATURE_TRANSFORM },
      },
      presetOverrides: mergedOverrides,
      auditLog: [
        {
          id: createSafeId('aud'),
          timestamp: now.toISOString(),
          actor: profile.displayName || 'Workspace User',
          action: 'Created',
          detail:
            mode === 'invoice'
              ? `Initialized isolated Invoice workspace (${generatedNumber})`
              : mode === 'note'
                ? `Initialized isolated Note workspace (${generatedNumber})`
                : `Initialized isolated Quotation workspace (${generatedNumber})`,
        },
      ],
    },
    grandTotal: 0,
    grandTotalLkr: 0,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

function WingsAppContent() {
  // Public QR Share route check (?quote=<shareId> or ?notice=<shareId>) with strict lock & isolation
  const [publicRoute, setPublicRoute] = useState<{
    shareId: string;
    routeKind: PublicRouteKind;
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    const lock = resolveAppRouteLock(window.location.search, window.location.pathname);
    return lock.isPublicQuotePortal && lock.lockedShareId && lock.routeKind
      ? { shareId: lock.lockedShareId, routeKind: lock.routeKind }
      : null;
  });
  const publicShareId = publicRoute?.shareId || null;

  // Liquid Glass Firebase Email Verification Action page (/__/auth/action or /verify-email or ?mode=verifyEmail&oobCode=...)
  const [authActionRoute, setAuthActionRoute] = useState<FirebaseAuthActionLinkState | null>(() => {
    if (typeof window === 'undefined') return null;
    const parsed = parseFirebaseAuthActionLink(window.location.search, window.location.pathname);
    return parsed.isAuthActionPage ? parsed : null;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      const parsed = parseFirebaseAuthActionLink(window.location.search, window.location.pathname);
      setAuthActionRoute(parsed.isAuthActionPage ? parsed : null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const isAutostart = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') === '1';
  }, []);

  // Light Liquid Glass is strictly the default theme
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  const [glassMode, setGlassMode] = useState<'clear' | 'tinted'>(() => {
    try {
      return localStorage.getItem(GLASS_MODE_KEY) === 'tinted' ? 'tinted' : 'clear';
    } catch {
      return 'clear';
    }
  });

  const [glassTint, setGlassTint] = useState<number>(() => {
    try {
      const saved = parseFloat(localStorage.getItem(GLASS_TINT_KEY) || '');
      if (!Number.isNaN(saved)) {
        return clampGlassTint(saved);
      }
      return 0.25;
    } catch {
      return 0.25;
    }
  });

  const [glassOpacity, setGlassOpacity] = useState<number>(() => {
    try {
      const saved = parseFloat(localStorage.getItem(GLASS_OPACITY_KEY) || '');
      if (!Number.isNaN(saved) && saved >= 0.25 && saved <= 0.95) {
        return Number(saved.toFixed(2));
      }
      return 0.43;
    } catch {
      return 0.43;
    }
  });

  const handleSetGlassOpacity = (nextOpacity: number) => {
    const clampedOp = Number(Math.min(0.95, Math.max(0.25, nextOpacity)).toFixed(2));
    setGlassOpacity(clampedOp);
    const mappedTint = clampGlassTint((clampedOp - 0.25) / 0.7);
    setGlassTint(mappedTint);
    try {
      localStorage.setItem(GLASS_OPACITY_KEY, clampedOp.toFixed(2));
    } catch {
      // ignore
    }
  };

  const handleSetGlassTint = (nextTint: number) => {
    const clampedT = clampGlassTint(nextTint);
    setGlassTint(clampedT);
    const mappedOp = Number((0.25 + clampedT * 0.7).toFixed(2));
    setGlassOpacity(mappedOp);
    try {
      localStorage.setItem(GLASS_OPACITY_KEY, mappedOp.toFixed(2));
    } catch {
      // ignore
    }
  };

  const [densityMode, setDensityMode] = useState<DensityMode>(() => {
    try {
      return normalizeDensityMode(localStorage.getItem(DENSITY_MODE_KEY));
    } catch {
      return 'comfortable';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [isDark]);

  useEffect(() => {
    const root = document.documentElement;
    if (glassMode === 'tinted') {
      root.classList.add('glass-mode-tinted');
    } else {
      root.classList.remove('glass-mode-tinted');
    }
    try {
      localStorage.setItem(GLASS_MODE_KEY, glassMode);
    } catch {
      // ignore
    }
  }, [glassMode]);

  const [glassBlurPx, setGlassBlurPx] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(GLASS_BLUR_STORAGE_KEY);
      if (saved !== null && saved !== '') {
        return clampGlassBlurPx(Number(saved));
      }
      return DEFAULT_GLASS_BLUR_PX;
    } catch {
      return DEFAULT_GLASS_BLUR_PX;
    }
  });

  const [glassRefractionPct, setGlassRefractionPct] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(GLASS_REFRACTION_STORAGE_KEY);
      if (saved !== null && saved !== '') {
        return clampGlassRefractionPct(Number(saved));
      }
      return DEFAULT_GLASS_REFRACTION_PCT;
    } catch {
      return DEFAULT_GLASS_REFRACTION_PCT;
    }
  });

  const handleSetGlassBlurPx = (nextBlur: number) => {
    const clamped = clampGlassBlurPx(nextBlur);
    setGlassBlurPx(clamped);
    try {
      localStorage.setItem(GLASS_BLUR_STORAGE_KEY, String(clamped));
    } catch {
      // ignore
    }
  };

  const handleSetGlassRefractionPct = (nextRefraction: number) => {
    const clamped = clampGlassRefractionPct(nextRefraction);
    setGlassRefractionPct(clamped);
    try {
      localStorage.setItem(GLASS_REFRACTION_STORAGE_KEY, String(clamped));
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(GLASS_REFRACTION_EVENT, { detail: { refractionPct: clamped } })
      );
    }
  };

  // Single authoritative iOS 27 Liquid Glass 2.0 optics synchronization (Blur + Refraction + Tint)
  useEffect(() => {
    const clampedTint = clampGlassTint(glassTint);
    const clampedBlur = clampGlassBlurPx(glassBlurPx);
    const clampedRefraction = clampGlassRefractionPct(glassRefractionPct);
    const rootStyle = document.documentElement.style;
    const vars = computeLiquidGlass2Variables({
      blurPx: clampedBlur,
      refractionPct: clampedRefraction,
      isDark,
      tint: clampedTint,
    });
    (Object.entries(vars) as Array<[string, string]>).forEach(([key, value]) => {
      rootStyle.setProperty(key, value);
    });
    try {
      localStorage.setItem(GLASS_TINT_KEY, clampedTint.toFixed(2));
      localStorage.setItem(GLASS_BLUR_STORAGE_KEY, String(clampedBlur));
      localStorage.setItem(GLASS_REFRACTION_STORAGE_KEY, String(clampedRefraction));
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(GLASS_REFRACTION_EVENT, { detail: { refractionPct: clampedRefraction } })
      );
    }
  }, [glassTint, glassBlurPx, glassRefractionPct, isDark]);

  // Global iOS 27 pointer specular glow (--px/--py) & instant <100ms touch press illumination
  useEffect(() => {
    const SELECTOR = '.liquid-glass, .liquid-btn-primary, .liquid-btn-ghost, .lg-pressable';
    let activePressedEl: HTMLElement | null = null;
    let rafId = 0;

    const handlePointerMove = (e: PointerEvent) => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const target = (e.target as HTMLElement | null)?.closest?.(SELECTOR) as HTMLElement | null;
        if (!target) return;
        const rect = target.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const px = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
        const py = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
        target.style.setProperty('--px', `${px.toFixed(1)}%`);
        target.style.setProperty('--py', `${py.toFixed(1)}%`);
      });
    };

    const handlePointerDown = (e: PointerEvent) => {
      const target = (e.target as HTMLElement | null)?.closest?.(SELECTOR) as HTMLElement | null;
      if (!target) return;
      const rect = target.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const px = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
        const py = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
        target.style.setProperty('--px', `${px.toFixed(1)}%`);
        target.style.setProperty('--py', `${py.toFixed(1)}%`);
      }
      activePressedEl?.removeAttribute('data-lg-pressed');
      target.setAttribute('data-lg-pressed', 'true');
      activePressedEl = target;
    };

    const clearPressed = () => {
      if (activePressedEl) {
        activePressedEl.removeAttribute('data-lg-pressed');
        activePressedEl = null;
      }
    };

    document.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('pointerup', clearPressed, { passive: true });
    window.addEventListener('pointercancel', clearPressed, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      document.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerup', clearPressed);
      window.removeEventListener('pointercancel', clearPressed);
    };
  }, []);

  const hasMountedDensityRef = useRef(false);

  useEffect(() => {
    const normalized = normalizeDensityMode(densityMode);
    const root = document.documentElement;
    const vars = getDensityCssVariables(normalized);
    let morphTimer: number | undefined;

    if (hasMountedDensityRef.current) {
      root.classList.remove('ws-density-morphing');
      // Force single reflow so repeated rapid switches restart the liquid settle cleanly
      void root.offsetWidth;
      root.classList.add('ws-density-morphing');
      morphTimer = window.setTimeout(() => {
        root.classList.remove('ws-density-morphing');
      }, DENSITY_MORPH_DURATION_MS + 60);
    } else {
      hasMountedDensityRef.current = true;
    }

    (Object.entries(vars) as Array<[string, string]>).forEach(([key, value]) => {
      root.style.setProperty(key, value);
    });
    root.dataset.density = normalized;
    try {
      localStorage.setItem(DENSITY_MODE_KEY, normalized);
    } catch {
      // ignore
    }

    return () => {
      if (morphTimer !== undefined) {
        window.clearTimeout(morphTimer);
      }
    };
  }, [densityMode]);

  const initialDeepLink = useMemo(() => {
    if (typeof window === 'undefined') {
      return {
        isEmailVerificationReturn: false,
        isOwnerReviewPortal: false,
        targetRequestUid: null,
      };
    }
    return parseApprovalDeepLink(window.location.search);
  }, []);

  // Onboarding & Auth lifecycle
  const [authResolved, setAuthResolved] = useState<boolean>(isAutostart);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [localSessionActive, setLocalSessionActive] = useState<boolean>(isAutostart);
  const [isHydrating, setIsHydrating] = useState<boolean>(false);
  const [pendingOfflineCount, setPendingOfflineCount] = useState<number>(0);
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => {
    if (
      isAutostart ||
      initialDeepLink.isEmailVerificationReturn ||
      initialDeepLink.isOwnerReviewPortal
    ) {
      return false;
    }
    try {
      return localStorage.getItem(ONBOARDING_KEY) !== '1';
    } catch {
      return true;
    }
  });
  const [approvalGate, setApprovalGate] = useState<{
    user: FirebaseAuthUser;
    step: 'email_otp' | 'waiting_approval' | 'declined' | 'blocked';
    request: AccessRequestRecord | null;
    blockedRecord: BlockedUserRecord | null;
  } | null>(null);
  const [pendingAccessRequests, setPendingAccessRequests] = useState<AccessRequestRecord[]>([]);
  const [approvedUsers, setApprovedUsers] = useState<ApprovedUserRecord[]>([]);
  const [approvedUsersLoaded, setApprovedUsersLoaded] = useState<boolean>(false);
  const [blockedUsers, setBlockedUsers] = useState<BlockedUserRecord[]>([]);
  const [bannerReviewingUid, setBannerReviewingUid] = useState<string | null>(null);
  const [approvalModalOpen, setApprovalModalOpen] = useState<boolean>(false);
  const [focusApprovalUid, setFocusApprovalUid] = useState<string | null>(
    initialDeepLink.targetRequestUid
  );
  const [pendingReviewDeepLink, setPendingReviewDeepLink] = useState<boolean>(
    initialDeepLink.isOwnerReviewPortal
  );
  const [emailVerifyDeepLink, setEmailVerifyDeepLink] = useState<boolean>(
    initialDeepLink.isEmailVerificationReturn
  );

  const dataManagerRef = useRef<WorkspaceDataManager | null>(null);

  // Core workspace state (starts completely clean for items, customers, quotations; preserves editable presets)
  const [profile, setProfile] = useState<UserProfile>(() =>
    buildDefaultUserProfile(LOCAL_GUEST_UID, '', 'Wings Operator', '')
  );
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [presets, setPresets] = useState<TemplatePreset[]>(() =>
    buildDefaultPresets(LOCAL_GUEST_UID)
  );
  const [assets, setAssets] = useState<BrandAsset[]>([]);
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [emailTemplates, setEmailTemplates] = useState<EmailTemplate[]>(() =>
    buildDefaultEmailTemplates(LOCAL_GUEST_UID)
  );

  // Exchange rates (default LKR = 1)
  const [ratesFromLkr, setRatesFromLkr] = useState<Record<CurrencyCode, number>>(
    DEFAULT_EXCHANGE_RATES_FROM_LKR
  );
  const [ratesSource, setRatesSource] = useState<string>('Baseline LKR');

  // Navigation & UI state
  const [activeTab, setActiveTab] = useState<NavTab>('builder');
  const [isPrintPreview, setIsPrintPreview] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [workspaceAuditLogs, setWorkspaceAuditLogs] = useState<WorkspaceAuditLogEntry[]>([]);
  const [auditRetentionPolicy, setAuditRetentionPolicy] = useState<AuditLogRetentionPolicy>(() =>
    buildDefaultAuditLogRetentionPolicy()
  );
  const [auditRetentionPersisted, setAuditRetentionPersisted] = useState(false);
  const autoAuditResetKeyRef = useRef<string | null>(null);
  const autoAuditResetRunningRef = useRef(false);
  const [builderModalTrigger, setBuilderModalTrigger] = useState<'export' | 'qr' | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [activeQuotation, setActiveQuotation] = useState<Quotation>(() => {
    const defProfile = buildDefaultUserProfile(LOCAL_GUEST_UID, '', 'Wings Operator', '');
    const defPresets = buildDefaultPresets(LOCAL_GUEST_UID);
    return createFreshQuotation(
      LOCAL_GUEST_UID,
      defProfile,
      defPresets,
      [],
      DEFAULT_EXCHANGE_RATES_FROM_LKR,
      'quotation'
    );
  });

  const activeQuotationRef = useRef<Quotation>(activeQuotation);
  useEffect(() => {
    activeQuotationRef.current = activeQuotation;
  }, [activeQuotation]);

  const handleSelectTab = useCallback((nextTab: NavTab) => {
    runLiquidMorph(() => {
      setActiveTab(nextTab);
    });
  }, []);

  const notify = useCallback((text: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ text, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3600);
    return () => clearTimeout(t);
  }, [toast]);

  // Fetch live exchange rates from Express backend
  const refreshRates = useCallback(async () => {
    try {
      const resp = await fetch('/api/rates', {
        headers: { Accept: 'application/json' },
      });
      if (!resp.ok) return;
      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) return;
      const data = (await resp.json()) as {
        rates?: Record<CurrencyCode, number>;
        source?: string;
      };
      if (data.rates) {
        setRatesFromLkr({ ...DEFAULT_EXCHANGE_RATES_FROM_LKR, ...data.rates });
        setRatesSource(data.source === 'live' ? 'Live FX' : 'Cached FX');
      }
    } catch {
      // Keep baseline rates silently
    }
  }, []);

  useEffect(() => {
    if (publicShareId) return;
    void refreshRates();
    void probePublicShareOriginStatus();
  }, [publicShareId, refreshRates]);

  // Listen to browser back/forward for ?quote=, ?invoice=, ?notice=, or /quote/:id changes with strict route lock
  useEffect(() => {
    const onPop = () => {
      const lock = resolveAppRouteLock(window.location.search, window.location.pathname);
      setPublicRoute(
        lock.isPublicQuotePortal && lock.lockedShareId && lock.routeKind
          ? { shareId: lock.lockedShareId, routeKind: lock.routeKind }
          : null
      );
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Load saved local workspace if entering guest/autostart mode
  const initializeLocalWorkspace = useCallback(() => {
    const saved = loadLocalWorkspace(LOCAL_GUEST_UID);
    if (saved) {
      setProfile(saved.profile);
      setItems(saved.items || []);
      setCustomers(saved.customers || []);
      setPresets(
        saved.presets && saved.presets.length > 0
          ? saved.presets
          : buildDefaultPresets(LOCAL_GUEST_UID)
      );
      setAssets(saved.assets || []);
      setQuotations(saved.quotations || []);
      setEmailTemplates(
        saved.emailTemplates && saved.emailTemplates.length > 0
          ? saved.emailTemplates
          : buildDefaultEmailTemplates(LOCAL_GUEST_UID)
      );
      setActiveQuotation(
        createFreshQuotation(
          LOCAL_GUEST_UID,
          saved.profile,
          saved.presets && saved.presets.length > 0
            ? saved.presets
            : buildDefaultPresets(LOCAL_GUEST_UID),
          saved.quotations || [],
          ratesFromLkr,
          'quotation'
        )
      );
    } else {
      const freshProfile = buildDefaultUserProfile(LOCAL_GUEST_UID, '', 'Wings Operator', '');
      const freshPresets = buildDefaultPresets(LOCAL_GUEST_UID);
      setProfile(freshProfile);
      setItems([]);
      setCustomers([]);
      setPresets(freshPresets);
      setAssets([]);
      setQuotations([]);
      setEmailTemplates(buildDefaultEmailTemplates(LOCAL_GUEST_UID));
      setActiveQuotation(
        createFreshQuotation(LOCAL_GUEST_UID, freshProfile, freshPresets, [], ratesFromLkr, 'quotation')
      );
    }
    setLocalSessionActive(true);
  }, [ratesFromLkr]);

  useEffect(() => {
    if (publicShareId) return;
    if (isAutostart) {
      initializeLocalWorkspace();
    }
  }, [isAutostart, initializeLocalWorkspace, publicShareId]);

  // Persist local guest workspace automatically
  useEffect(() => {
    if (!localSessionActive || isAuthenticated) return;
    saveLocalWorkspace(LOCAL_GUEST_UID, {
      profile,
      items,
      customers,
      presets,
      assets,
      quotations,
      emailTemplates,
    });
  }, [
    localSessionActive,
    isAuthenticated,
    profile,
    items,
    customers,
    presets,
    assets,
    quotations,
    emailTemplates,
  ]);

  const ratesRef = useRef(ratesFromLkr);
  useEffect(() => {
    ratesRef.current = ratesFromLkr;
  }, [ratesFromLkr]);

  // Centralized WorkspaceDataManager handling AuthStateChanged, token hydration & strict cache clearing
  useEffect(() => {
    if (publicShareId) return;
    const manager = new WorkspaceDataManager();
    dataManagerRef.current = manager;
    let hydrateTimer: number | null = null;

    const stop = manager.start({
      onSignedOut: (hadPreviousUser) => {
        setIsHydrating(false);
        setApprovalGate(null);
        setPendingAccessRequests([]);
        setApprovedUsers([]);
        setBlockedUsers([]);
        setApprovalModalOpen(false);
        if (hadPreviousUser) {
          setItems([]);
          setCustomers([]);
          setAssets([]);
          setQuotations([]);
          const cleanProfile = buildDefaultUserProfile(LOCAL_GUEST_UID, '', 'Wings Operator', '');
          const cleanPresets = buildDefaultPresets(LOCAL_GUEST_UID);
          setProfile(cleanProfile);
          setPresets(cleanPresets);
          setEmailTemplates(buildDefaultEmailTemplates(LOCAL_GUEST_UID));
          setActiveQuotation(
            createFreshQuotation(LOCAL_GUEST_UID, cleanProfile, cleanPresets, [], ratesRef.current, 'quotation')
          );
        }
        setIsAuthenticated(false);
      },
      onApprovalGateRequired: (user, step, existingRequest, blockedRecord = null) => {
        setIsAuthenticated(false);
        setLocalSessionActive(false);
        setIsHydrating(false);
        setShowOnboarding(false);
        setApprovalGate({
          user,
          step,
          request: existingRequest,
          blockedRecord,
        });
      },
      onUserInitialized: (user, ensuredProfile, initialPresets) => {
        setApprovalGate(null);
        setIsAuthenticated(true);
        setLocalSessionActive(false);
        setIsHydrating(true);
        if (hydrateTimer) window.clearTimeout(hydrateTimer);
        hydrateTimer = window.setTimeout(() => setIsHydrating(false), 1400);
        setItems([]);
        setCustomers([]);
        setAssets([]);
        setQuotations([]);
        setProfile(ensuredProfile);
        setPresets(initialPresets);
        setEmailTemplates(buildDefaultEmailTemplates(user.uid));
        setPendingOfflineCount(loadOfflineMutations(user.uid).length);
        setActiveQuotation(
          createFreshQuotation(user.uid, ensuredProfile, initialPresets, [], ratesRef.current, 'quotation')
        );
      },
      onProfile: (p) => setProfile(p),
      onItems: (list) => setItems(list),
      onCustomers: (list) => {
        setCustomers(list);
        setIsHydrating(false);
      },
      onPresets: (list) => setPresets(list),
      onAssets: (list) => setAssets(list),
      onQuotations: (list) => {
        setQuotations(list);
        setIsHydrating(false);
      },
      onEmailTemplates: (list) => {
        if (list.length > 0) setEmailTemplates(list);
      },
      onAuthResolved: () => setAuthResolved(true),
      onError: (friendlyMessage) => notify(friendlyMessage, 'err'),
    });

    return () => {
      if (hydrateTimer) window.clearTimeout(hydrateTimer);
      stop();
      dataManagerRef.current = null;
    };
  }, [notify, publicShareId]);

  // Real-time auto-unlock & auto-block subscription while a user is on the Approval Gate
  useEffect(() => {
    if (!approvalGate || publicShareId) return;
    const gatedUser = approvalGate.user;
    let unlocked = false;
    return subscribeUserApprovalGate(gatedUser.uid, {
      onBlocked: (blockedRec) => {
        clearPrivateLocalCaches();
        setApprovalGate((prev) =>
          prev && prev.user.uid === gatedUser.uid
            ? { ...prev, step: 'blocked', blockedRecord: blockedRec }
            : prev
        );
      },
      onApproved: () => {
        if (unlocked) return;
        unlocked = true;
        setApprovalGate(null);
        void dataManagerRef.current?.completeApprovalAndEnter(gatedUser);
        notify('Workspace access approved! Welcome to Wings Suite.');
      },
      onRequestUpdated: (req) => {
        if (!req) return;
        setApprovalGate((prev) => {
          if (!prev || prev.user.uid !== gatedUser.uid) return prev;
          if (prev.step === 'blocked') return prev;
          if (req.blocked || req.status === 'declined') {
            clearPrivateLocalCaches();
            return { ...prev, step: 'blocked', request: req };
          }
          if (req.status === 'pending' && req.emailOtpVerified && prev.step === 'email_otp') {
            return { ...prev, step: 'waiting_approval', request: req };
          }
          return { ...prev, request: req };
        });
      },
    });
  }, [approvalGate?.user.uid, notify, publicShareId]);

  // Cross-tab auto-unlock: when the user verifies via ?mode=emailToken&token=... in a new tab,
  // BroadcastChannel('wings-auth-sync') + localStorage fallback immediately advances this tab to Step 2.
  useEffect(() => {
    if (!approvalGate || approvalGate.step !== 'email_otp' || publicShareId) return;
    const gatedUser = approvalGate.user;
    let handled = false;
    return subscribeEmailVerifiedAcrossTabs(gatedUser.uid, (ev) => {
      if (handled) return;
      handled = true;
      const nowIso = ev.verifiedAt || new Date().toISOString();
      setApprovalGate((prev) => {
        if (!prev || prev.user.uid !== gatedUser.uid || prev.step !== 'email_otp') {
          return prev;
        }
        return {
          ...prev,
          step: 'waiting_approval',
          request: prev.request
            ? {
                ...prev.request,
                status: 'pending',
                emailOtpVerified: true,
                verificationChannel: 'email',
                maskedDestination:
                  ev.email || prev.request.maskedDestination || prev.user.email || undefined,
              }
            : {
                uid: gatedUser.uid,
                email: ev.email || gatedUser.email || '',
                displayName: gatedUser.displayName || '',
                status: 'pending',
                emailOtpVerified: true,
                requestedAt: nowIso,
                verificationChannel: 'email',
                maskedDestination: ev.email || gatedUser.email || undefined,
              },
        };
      });
      notify('Email verified! Waiting for one-time owner approval.');
    });
  }, [approvalGate?.step, approvalGate?.user.uid, notify, publicShareId]);

  // Instant revocation listeners for active authenticated users:
  // 1) If an owner blocks this user -> lock immediately in 'blocked' state.
  // 2) If an owner removes this user without blocking -> return cleanly to 'email_otp' approval gate.
  useEffect(() => {
    if (!isAuthenticated || publicShareId || !profile.uid || profile.uid === LOCAL_GUEST_UID) {
      return;
    }
    const unsubBlocked = subscribeActiveUserBlockedStatus(profile.uid, (blockedRec) => {
      clearPrivateLocalCaches();
      setIsAuthenticated(false);
      setApprovalModalOpen(false);
      setItems([]);
      setCustomers([]);
      setAssets([]);
      setQuotations([]);
      if (auth.currentUser) {
        setApprovalGate({
          user: auth.currentUser,
          step: 'blocked',
          request: null,
          blockedRecord: blockedRec,
        });
      }
      notify('Your workspace access has been revoked by an owner.', 'err');
    });

    const unsubApproval = subscribeActiveUserApprovalStatus(profile.uid, () => {
      clearPrivateLocalCaches();
      setIsAuthenticated(false);
      setApprovalModalOpen(false);
      setItems([]);
      setCustomers([]);
      setAssets([]);
      setQuotations([]);
      if (auth.currentUser) {
        setApprovalGate((prev) =>
          prev?.step === 'blocked'
            ? prev
            : {
                user: auth.currentUser!,
                step: 'email_otp',
                request: null,
                blockedRecord: null,
              }
        );
      }
      notify('Your workspace access was removed by an owner. You may request access again.', 'err');
    });

    return () => {
      unsubBlocked();
      unsubApproval();
    };
  }, [isAuthenticated, notify, profile.uid, publicShareId]);

  // Subscribe to approved users directory when authenticated so owner status resolves cleanly
  useEffect(() => {
    if (!isAuthenticated || publicShareId) {
      setApprovedUsers([]);
      setApprovedUsersLoaded(false);
      return;
    }
    const unsubApproved = subscribeApprovedUsers((list) => {
      setApprovedUsers(list);
      setApprovedUsersLoaded(true);
    });
    return () => {
      unsubApproved();
    };
  }, [isAuthenticated, publicShareId]);

  const isCurrentUserOwner = useMemo(() => {
    if (!isAuthenticated) return false;
    if (isApprovedOwnerAccount(approvedUsers, profile.uid)) return true;
    return approvedUsersLoaded && approvedUsers.length === 0;
  }, [approvedUsers, approvedUsersLoaded, isAuthenticated, profile.uid]);

  // Owner-only real-time subscriptions for pending access requests, blocked accounts, audit logs, and retention policy
  // (avoids Firestore permission-denied console errors for standard non-owner members)
  useEffect(() => {
    if (!isAuthenticated || publicShareId || !isCurrentUserOwner) {
      setPendingAccessRequests([]);
      setBlockedUsers([]);
      setWorkspaceAuditLogs([]);
      setAuditRetentionPolicy(buildDefaultAuditLogRetentionPolicy());
      setAuditRetentionPersisted(false);
      autoAuditResetKeyRef.current = null;
      return;
    }
    const unsubPending = subscribePendingAccessRequests((list) => {
      setPendingAccessRequests(list);
    });
    const unsubBlocked = subscribeBlockedUsers((list) => {
      setBlockedUsers(list);
    });
    const unsubAudit = subscribeWorkspaceAuditLogs((entries) => {
      setWorkspaceAuditLogs(entries);
    });
    const unsubRetention = subscribeAuditLogRetentionPolicy((policy, persisted) => {
      setAuditRetentionPolicy(policy);
      setAuditRetentionPersisted(persisted);
    });
    return () => {
      unsubPending();
      unsubBlocked();
      unsubAudit();
      unsubRetention();
    };
  }, [isAuthenticated, isCurrentUserOwner, publicShareId]);

  // Automatic Owner Activity & Audit Log reset/prune enforcement (defaults to 1 month / 30 days, customizable)
  useEffect(() => {
    if (
      !isAuthenticated ||
      publicShareId ||
      !isCurrentUserOwner ||
      workspaceAuditLogs.length === 0 ||
      !auditRetentionPolicy.autoResetEnabled ||
      auditRetentionPolicy.preset === 'never' ||
      autoAuditResetRunningRef.current
    ) {
      return;
    }

    // If policy hasn't been explicitly saved yet, anchor default 1-month cycle to the oldest log entry
    const effectivePolicy: AuditLogRetentionPolicy = auditRetentionPersisted
      ? auditRetentionPolicy
      : {
          ...auditRetentionPolicy,
          lastResetAt:
            workspaceAuditLogs.reduce<string>((oldest, entry) => {
              const curMs = Date.parse(entry.createdAt);
              const oldMs = Date.parse(oldest);
              return Number.isFinite(curMs) && (!Number.isFinite(oldMs) || curMs < oldMs)
                ? entry.createdAt
                : oldest;
            }, auditRetentionPolicy.lastResetAt) || auditRetentionPolicy.lastResetAt,
        };

    const evaluation = evaluateAuditLogReset(workspaceAuditLogs, effectivePolicy);
    if (!evaluation.shouldReset || evaluation.entryIdsToDelete.length === 0) return;

    const cycleKey = `${effectivePolicy.resetMode}:${effectivePolicy.retentionDays}:${effectivePolicy.lastResetAt}:${evaluation.entryIdsToDelete.length}`;
    if (autoAuditResetKeyRef.current === cycleKey) return;

    autoAuditResetKeyRef.current = cycleKey;
    autoAuditResetRunningRef.current = true;

    void purgeWorkspaceAuditLogs({
      mode: effectivePolicy.resetMode === 'rolling_expiry' ? 'older_than' : 'all',
      cutoffIso: evaluation.cutoffIso || undefined,
      policy: effectivePolicy,
      reason:
        effectivePolicy.resetMode === 'rolling_expiry'
          ? `Scheduled Rolling Prune (${formatRetentionWindowLabel(effectivePolicy)})`
          : `Scheduled Automatic Reset (${formatRetentionWindowLabel(effectivePolicy)})`,
      recordMarker: true,
    })
      .then(({ deletedCount, updatedPolicy }) => {
        setAuditRetentionPolicy(updatedPolicy);
        setAuditRetentionPersisted(true);
        if (deletedCount > 0) {
          notify(
            `Audit Log auto-reset cleared ${deletedCount} expired event${deletedCount === 1 ? '' : 's'} (${formatRetentionWindowLabel(updatedPolicy)}).`
          );
        }
      })
      .catch(() => {
        // Non-fatal: will retry on next owner session if temporarily offline
      })
      .finally(() => {
        autoAuditResetRunningRef.current = false;
      });
  }, [
    auditRetentionPersisted,
    auditRetentionPolicy,
    isAuthenticated,
    isCurrentUserOwner,
    notify,
    publicShareId,
    workspaceAuditLogs,
  ]);

  const handleSaveAuditLogRetentionPolicy = useCallback(
    async (
      next: Pick<
        AuditLogRetentionPolicy,
        'autoResetEnabled' | 'preset' | 'retentionDays' | 'resetMode' | 'lastResetAt'
      >
    ) => {
      if (!isCurrentUserOwner) return;
      const saved = await saveAuditLogRetentionPolicy(next);
      setAuditRetentionPolicy(saved);
      setAuditRetentionPersisted(true);
      autoAuditResetKeyRef.current = null;
      notify(
        saved.autoResetEnabled && saved.preset !== 'never'
          ? `Audit Log auto-reset updated: ${formatRetentionWindowLabel(saved)}`
          : 'Audit Log automatic reset paused (manual only)'
      );
    },
    [isCurrentUserOwner, notify]
  );

  const handleResetWorkspaceAuditLogsNow = useCallback(
    async (options?: { recordMarker?: boolean }) => {
      if (!isCurrentUserOwner) return { deletedCount: 0 };
      const result = await purgeWorkspaceAuditLogs({
        mode: 'all',
        policy: auditRetentionPolicy,
        reason: 'Manual Owner Audit Log Reset',
        recordMarker: options?.recordMarker ?? true,
      });
      setAuditRetentionPolicy(result.updatedPolicy);
      setAuditRetentionPersisted(true);
      autoAuditResetKeyRef.current = null;
      notify(
        result.deletedCount > 0
          ? `Cleared ${result.deletedCount} audit log event${result.deletedCount === 1 ? '' : 's'} & restarted cycle.`
          : 'Audit log is already empty — reset cycle timestamp refreshed.'
      );
      return { deletedCount: result.deletedCount };
    },
    [auditRetentionPolicy, isCurrentUserOwner, notify]
  );

  // Global Spotlight Command Palette shortcut (Ctrl+K / Cmd+K)
  useEffect(() => {
    if (publicShareId || authActionRoute || (!isAuthenticated && !localSessionActive)) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authActionRoute, isAuthenticated, localSessionActive, publicShareId]);

  // Auto-open Liquid Glass Multi-Owner Approval Modal when an owner arrives via ?review_access=<uid> deep link
  useEffect(() => {
    if (!isAuthenticated || !pendingReviewDeepLink || publicShareId) return;
    setApprovalModalOpen(true);
    setPendingReviewDeepLink(false);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('review_access');
      url.searchParams.delete('approval_portal');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // Ignore history API restrictions
    }
  }, [isAuthenticated, pendingReviewDeepLink, publicShareId]);

  const handleApproveAccessRequest = useCallback(
    async (req: AccessRequestRecord, grantRole: ApprovalRole = 'member') => {
      try {
        await approveAccessRequest(
          req,
          profile.email || profile.displayName || 'Owner',
          grantRole
        );
        notify(
          grantRole === 'owner'
            ? `Approved ${req.email} as a Workspace Owner`
            : `Approved workspace access for ${req.email}`
        );
      } catch (err) {
        notify(
          err instanceof Error ? err.message : 'Unable to approve access request.',
          'err'
        );
      }
    },
    [notify, profile.displayName, profile.email]
  );

  const handleDeclineAccessRequest = useCallback(
    async (req: AccessRequestRecord, reason?: string) => {
      try {
        await declineAccessRequest(
          req,
          profile.email || profile.displayName || 'Owner',
          reason
        );
        notify(`Declined request & automatically blocked ${req.email}`);
      } catch (err) {
        notify(
          err instanceof Error ? err.message : 'Unable to decline and block account.',
          'err'
        );
      }
    },
    [notify, profile.displayName, profile.email]
  );

  const handleUpdateUserRole = useCallback(
    async (member: ApprovedUserRecord, nextRole: ApprovalRole) => {
      try {
        await updateApprovedUserRole(
          member,
          nextRole,
          profile.email || profile.displayName || 'Owner'
        );
        notify(
          nextRole === 'owner'
            ? `Promoted ${member.email} to Workspace Owner`
            : `Updated ${member.email} to Approved Member`
        );
      } catch (err) {
        notify(
          err instanceof Error ? err.message : 'Unable to update user role.',
          'err'
        );
      }
    },
    [notify, profile.displayName, profile.email]
  );

  const handleRemoveApprovedUser = useCallback(
    async (member: ApprovedUserRecord) => {
      try {
        await removeApprovedUserWithoutBlocking(
          member,
          profile.email || profile.displayName || 'Owner'
        );
        notify(
          `Removed ${member.email} from Approved Accounts without blocking. They may request access again.`
        );
      } catch (err) {
        notify(
          err instanceof Error ? err.message : 'Unable to remove approved account.',
          'err'
        );
      }
    },
    [notify, profile.displayName, profile.email]
  );

  const handleBlockApprovedUser = useCallback(
    async (member: ApprovedUserRecord, reason?: string) => {
      try {
        await blockApprovedUserAccount(
          member,
          profile.email || profile.displayName || 'Owner',
          reason
        );
        notify(`Revoked access & blocked ${member.email}`);
      } catch (err) {
        notify(
          err instanceof Error ? err.message : 'Unable to revoke and block user.',
          'err'
        );
      }
    },
    [notify, profile.displayName, profile.email]
  );

  const handleUnblockUser = useCallback(
    async (blocked: BlockedUserRecord) => {
      try {
        await removeBlockedUserAccount(
          blocked,
          profile.email || profile.displayName || 'Owner'
        );
        notify(`Removed ${blocked.email} from Blocked Accounts. They may request access again.`);
      } catch (err) {
        notify(
          err instanceof Error ? err.message : 'Unable to remove blocked account.',
          'err'
        );
      }
    },
    [notify, profile.displayName, profile.email]
  );

  const ownerId = isAuthenticated ? profile.uid : LOCAL_GUEST_UID;

  // Quotation editing with live totals & audit log
  const handleChangeQuotation = useCallback(
    (updated: Quotation, auditAction?: string, auditDetail?: string) => {
      const totals = calculateQuotationTotals(updated.payload, updated.exchangeRate);
      const nextAudit = auditAction
        ? [
            {
              id: createSafeId('aud'),
              timestamp: new Date().toISOString(),
              actor: profile.displayName || 'Operator',
              action: auditAction,
              detail: auditDetail || auditAction,
            },
            ...(updated.payload.auditLog || []),
          ].slice(0, 60)
        : updated.payload.auditLog;

      setActiveQuotation({
        ...updated,
        grandTotal: totals.grandTotalDisplay,
        grandTotalLkr: totals.grandTotalLkr,
        updatedAt: new Date().toISOString(),
        payload: {
          ...updated.payload,
          auditLog: nextAudit,
        },
      });
    },
    [profile.displayName]
  );

  // Save Quotation (persists to Firestore or Local Workspace & strictly preserves existing shareId/QR URL within the same workspace)
  const handleSaveQuotation = useCallback(
    async (quoteToSave: Quotation) => {
      const totals = calculateQuotationTotals(quoteToSave.payload, quoteToSave.exchangeRate);
      const now = new Date().toISOString();
      const savedMode = resolveDocumentMode(quoteToSave.payload.documentMode, undefined, quoteToSave);
      const matchedById = quotations.find((q) => q.id === quoteToSave.id);
      const matchedMode = matchedById
        ? resolveDocumentMode(matchedById.payload.documentMode, undefined, matchedById)
        : null;
      const isCrossWorkspaceCollision = Boolean(matchedById && matchedMode !== savedMode);
      const existingSaved = isCrossWorkspaceCollision ? undefined : matchedById;
      const exists = Boolean(existingSaved);
      const resolvedId = isCrossWorkspaceCollision
        ? createSafeId(savedMode === 'invoice' ? 'inv' : savedMode === 'note' ? 'ntc' : 'quote')
        : quoteToSave.id;
      const persistentShareId = resolveStrictPersistentShareId({
        existingSavedShareId: existingSaved?.publicShareId,
        currentShareId: isCrossWorkspaceCollision ? undefined : quoteToSave.publicShareId,
        isExistingSavedQuotation: exists,
        generateId: () => createSafeId('share'),
      });
      const normalized: Quotation = {
        ...quoteToSave,
        id: resolvedId,
        ownerId,
        publicShareId: persistentShareId,
        grandTotal: totals.grandTotalDisplay,
        grandTotalLkr: totals.grandTotalLkr,
        updatedAt: now,
        createdAt: exists ? existingSaved!.createdAt : now,
      };

      setActiveQuotation(normalized);
      setQuotations((prev) => {
        const filtered = prev.filter((q) => q.id !== normalized.id);
        return [normalized, ...filtered];
      });

      if (isAuthenticated) {
        await upsertQuotationToFirestore(ownerId, normalized, !exists);
      }

      // Auto-increment persisted database number generator counter when saving a new document
      if (!exists) {
        const currentDefaults = normalizeGlobalDocumentDefaults(profile.documentDefaults);
        const advancedGen = advanceNumberGeneratorCounter(
          currentDefaults.numberGenerator,
          savedMode,
          normalized.quoteNumber
        );
        if (
          advancedGen[savedMode].nextSequence !==
          currentDefaults.numberGenerator[savedMode].nextSequence
        ) {
          const updatedProfile: UserProfile = {
            ...profile,
            documentDefaults: {
              ...currentDefaults,
              numberGenerator: advancedGen,
            },
            updatedAt: now,
          };
          setProfile(updatedProfile);
          if (isAuthenticated) {
            void saveProfileToFirestore(updatedProfile).catch(() => {});
          }
        }
      }

      // Keep the public snapshot synchronized in-place under the exact persistent shareId
      const matchedPreset =
        presets.find((p) => p.id === normalized.presetId) ||
        presets.find((p) => p.isOfficial) ||
        presets[0];
      if (matchedPreset && normalized.publicShareId) {
        const effectivePreset: TemplatePreset = {
          ...matchedPreset,
          config: buildMergedPresetConfig(
            matchedPreset.config,
            profile.documentDefaults,
            normalized.payload.presetOverrides
          ),
        };
        await publishPublicQuoteSnapshot(
          {
            shareId: normalized.publicShareId,
            ownerId,
            quoteNumber: normalized.quoteNumber,
            quoteData: normalized,
            presetData: effectivePreset,
            verificationConfig: profile.qrVerificationConfig,
            updatedAt: now,
          },
          isAuthenticated,
          exists
        ).catch(() => {});
      }

      // Permanently persist workspace preset & text edits in long-term config
      saveLongTermWorkspaceConfig(savedMode, {
        presetId: normalized.presetId,
        documentTitle: normalized.payload.title,
        paymentTerms: normalized.payload.paymentTerms,
        footerDisclaimer: normalized.payload.footerDisclaimer,
        presetOverrides: normalized.payload.presetOverrides
          ? { ...normalized.payload.presetOverrides }
          : undefined,
      });

      const savedKind =
        savedMode === 'invoice' ? 'invoice' : savedMode === 'note' ? 'notice' : 'quotation';
      notify(`Saved ${savedKind} ${normalized.quoteNumber}`);
    },
    [isAuthenticated, notify, ownerId, presets, profile, quotations]
  );

  // Publish public QR snapshot & strictly preserve existing quotation's shareId across edits
  const handlePublishPublicQr = useCallback(
    async (
      quote: Quotation,
      preset: TemplatePreset,
      overrideQrConfig?: QrVerificationConfig
    ): Promise<PublishPublicQuoteResult> => {
      const existingSaved = quotations.find((q) => q.id === quote.id);
      const exists = Boolean(existingSaved);
      const shareId = resolveStrictPersistentShareId({
        existingSavedShareId: existingSaved?.publicShareId,
        currentShareId: quote.publicShareId,
        isExistingSavedQuotation: exists,
        generateId: () => createSafeId('share'),
      });
      const totals = calculateQuotationTotals(quote.payload, quote.exchangeRate);
      const now = new Date().toISOString();
      const effectiveQrConfig = overrideQrConfig || profile.qrVerificationConfig;
      const normalized: Quotation = {
        ...quote,
        ownerId,
        publicShareId: shareId,
        grandTotal: totals.grandTotalDisplay,
        grandTotalLkr: totals.grandTotalLkr,
        updatedAt: now,
      };

      setActiveQuotation(normalized);
      setQuotations((prev) => [normalized, ...prev.filter((q) => q.id !== normalized.id)]);

      if (isAuthenticated) {
        try {
          await upsertQuotationToFirestore(ownerId, normalized, !exists);
        } catch {
          const queued = enqueueOfflineMutation(ownerId, {
            collection: 'quotations',
            action: 'upsert',
            recordId: normalized.id,
            payload: normalized,
          });
          setPendingOfflineCount(queued.length);
        }
      }

      const effectivePreset: TemplatePreset = {
        ...preset,
        config: buildMergedPresetConfig(
          preset.config,
          profile.documentDefaults,
          normalized.payload.presetOverrides
        ),
      };

      const publishResult = await publishPublicQuoteSnapshot(
        {
          shareId,
          ownerId,
          quoteNumber: normalized.quoteNumber,
          quoteData: normalized,
          presetData: effectivePreset,
          verificationConfig: effectiveQrConfig,
          createdAt: exists ? existingSaved!.createdAt : now,
          updatedAt: now,
        },
        isAuthenticated,
        exists
      );

      // Only adopt a fresh shareId on first publish if collision occurred; existing quotes keep their permanent URL
      if (!exists && publishResult.shareId !== shareId) {
        const syncedQuote: Quotation = { ...normalized, publicShareId: publishResult.shareId };
        setActiveQuotation(syncedQuote);
        setQuotations((prev) => [syncedQuote, ...prev.filter((q) => q.id !== syncedQuote.id)]);
        if (isAuthenticated) {
          void upsertQuotationToFirestore(ownerId, syncedQuote, false).catch(() => {});
        }
      }

      return publishResult;
    },
    [isAuthenticated, ownerId, profile.documentDefaults, profile.qrVerificationConfig, quotations]
  );

  // Email Templates CRUD
  const handleSaveEmailTemplate = useCallback(
    async (tpl: EmailTemplate) => {
      const normalized: EmailTemplate = {
        ...tpl,
        ownerId,
        updatedAt: new Date().toISOString(),
      };
      setEmailTemplates((prev) => [normalized, ...prev.filter((t) => t.id !== normalized.id)]);
      if (isAuthenticated) {
        await upsertEmailTemplateToFirestore(ownerId, normalized);
      }
      notify(`Saved email template "${normalized.name}"`);
    },
    [isAuthenticated, notify, ownerId]
  );

  const handleDeleteEmailTemplate = useCallback(
    async (templateId: string) => {
      setEmailTemplates((prev) => prev.filter((t) => t.id !== templateId));
      if (isAuthenticated) {
        await deleteEmailTemplateFromFirestore(ownerId, templateId);
      }
      notify('Deleted email template');
    },
    [isAuthenticated, notify, ownerId]
  );

  // Offline Queue Replay
  const handleFlushOfflineQueue = useCallback(async () => {
    if (!isAuthenticated) return;
    const queued = loadOfflineMutations(ownerId);
    if (queued.length === 0) {
      setPendingOfflineCount(0);
      notify('Workspace is already up to date');
      return;
    }
    let replayed = 0;
    for (const mut of queued) {
      try {
        if (mut.collection === 'quotations' && mut.action === 'upsert' && mut.payload) {
          await upsertQuotationToFirestore(ownerId, mut.payload as Quotation, false);
          replayed += 1;
        } else if (mut.collection === 'items' && mut.action === 'upsert' && mut.payload) {
          await upsertItemToFirestore(ownerId, mut.payload as CatalogItem, false);
          replayed += 1;
        } else if (mut.collection === 'customers' && mut.action === 'upsert' && mut.payload) {
          await upsertCustomerToFirestore(ownerId, mut.payload as Customer, false);
          replayed += 1;
        }
      } catch {
        // Keep going for remaining items
      }
    }
    clearOfflineMutations(ownerId);
    setPendingOfflineCount(0);
    notify(`Synced ${replayed} queued offline change(s) to cloud`);
  }, [isAuthenticated, notify, ownerId]);

  useEffect(() => {
    const onOnline = () => {
      if (isAuthenticated && loadOfflineMutations(ownerId).length > 0) {
        void handleFlushOfflineQueue();
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [handleFlushOfflineQueue, isAuthenticated, ownerId]);

  const openPublicPreview = useCallback(
    (shareId: string, documentMode: DocumentMode = 'quotation') => {
      const routeKind: PublicRouteKind =
        documentMode === 'invoice' ? 'invoice' : documentMode === 'note' ? 'notice' : 'quote';
      const param =
        routeKind === 'invoice' ? 'invoice' : routeKind === 'notice' ? 'notice' : 'quote';
      const url = `${window.location.pathname}?${param}=${encodeURIComponent(shareId)}`;
      window.history.pushState({}, '', url);
      setPublicRoute({ shareId, routeKind });
    },
    []
  );

  // Catalog CRUD with live propagation to active & draft quotations
  const handleSaveCatalogItem = useCallback(
    async (
      itemData: Omit<CatalogItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ) => {
      const now = new Date().toISOString();
      const existing = existingId ? items.find((i) => i.id === existingId) : undefined;
      const fullItem: CatalogItem = {
        ...itemData,
        id: existing ? existing.id : createSafeId('item'),
        ownerId,
        deleted: existing?.deleted ?? false,
        createdAt: existing ? existing.createdAt : now,
        updatedAt: now,
      };

      setItems((prev) => [fullItem, ...prev.filter((i) => i.id !== fullItem.id)]);
      if (isAuthenticated) {
        await upsertItemToFirestore(ownerId, fullItem, !existing);
      }

      // Live sync edited catalog item details into active quotation
      if (existing) {
        setActiveQuotation((prev) => {
          const hasMatch = prev.payload.lineItems.some((l) => l.catalogItemId === fullItem.id);
          if (!hasMatch) return prev;
          const updatedLines = prev.payload.lineItems.map((l) =>
            l.catalogItemId === fullItem.id
              ? {
                  ...l,
                  name: fullItem.name,
                  sku: fullItem.sku,
                  unitPriceLkr: fullItem.unitPrice,
                  description: fullItem.description || l.description,
                  imageDataUrl: fullItem.imageDataUrl || l.imageDataUrl,
                }
              : l
          );
          const nextPayload = { ...prev.payload, lineItems: updatedLines };
          const totals = calculateQuotationTotals(nextPayload, prev.exchangeRate);
          return {
            ...prev,
            payload: nextPayload,
            grandTotal: totals.grandTotalDisplay,
            grandTotalLkr: totals.grandTotalLkr,
            updatedAt: now,
          };
        });

        // Also sync matching saved Draft quotations
        setQuotations((prev) =>
          prev.map((q) => {
            if (q.status !== 'Draft') return q;
            const hasMatch = q.payload.lineItems.some((l) => l.catalogItemId === fullItem.id);
            if (!hasMatch) return q;
            const updatedLines = q.payload.lineItems.map((l) =>
              l.catalogItemId === fullItem.id
                ? {
                    ...l,
                    name: fullItem.name,
                    sku: fullItem.sku,
                    unitPriceLkr: fullItem.unitPrice,
                    description: fullItem.description || l.description,
                    imageDataUrl: fullItem.imageDataUrl || l.imageDataUrl,
                  }
                : l
            );
            const nextPayload = { ...q.payload, lineItems: updatedLines };
            const totals = calculateQuotationTotals(nextPayload, q.exchangeRate);
            const nextQ: Quotation = {
              ...q,
              payload: nextPayload,
              grandTotal: totals.grandTotalDisplay,
              grandTotalLkr: totals.grandTotalLkr,
              updatedAt: now,
            };
            if (isAuthenticated) {
              void upsertQuotationToFirestore(ownerId, nextQ, false).catch(() => {});
            }
            return nextQ;
          })
        );
      }

      notify(existing ? `Updated catalog item "${fullItem.name}"` : `Added "${fullItem.name}" to catalog`);
    },
    [isAuthenticated, items, notify, ownerId]
  );

  const handleSoftDeleteItem = useCallback(
    async (itemId: string, deleted: boolean) => {
      const target = items.find((i) => i.id === itemId);
      if (!target) return;
      const updated: CatalogItem = { ...target, deleted, updatedAt: new Date().toISOString() };
      setItems((prev) => prev.map((i) => (i.id === itemId ? updated : i)));
      if (isAuthenticated) {
        await upsertItemToFirestore(ownerId, updated, false);
      }
      notify(deleted ? `Archived "${target.name}"` : `Restored "${target.name}"`);
    },
    [isAuthenticated, items, notify, ownerId]
  );

  const handleAddItemToQuotation = useCallback(
    (item: CatalogItem, quantity = 1) => {
      const newLine: QuotationLineItem = {
        id: createSafeId('ln'),
        catalogItemId: item.id,
        name: item.name,
        sku: item.sku,
        description: [item.material, item.weight, item.description].filter(Boolean).join(' · '),
        quantity,
        unit: item.unit || 'Pair',
        unitMultiplier: 1,
        unitPriceLkr: item.unitPrice,
        discountPercent: 0,
        imageDataUrl: item.imageDataUrl || '',
      };

      setActiveQuotation((prev) => {
        const nextPayload = {
          ...prev.payload,
          lineItems: [...prev.payload.lineItems, newLine],
          auditLog: [
            {
              id: createSafeId('aud'),
              timestamp: new Date().toISOString(),
              actor: profile.displayName || 'Operator',
              action: 'Item Added',
              detail: `${quantity} × ${item.name} (${item.sku})`,
            },
            ...(prev.payload.auditLog || []),
          ].slice(0, 60),
        };
        const totals = calculateQuotationTotals(nextPayload, prev.exchangeRate);
        return {
          ...prev,
          payload: nextPayload,
          grandTotal: totals.grandTotalDisplay,
          grandTotalLkr: totals.grandTotalLkr,
          updatedAt: new Date().toISOString(),
        };
      });

      setActiveTab('builder');
      notify(`Added "${item.name}" to active quotation`);
    },
    [notify, profile.displayName]
  );

  // CRM Customer CRUD with live sync into active & draft quotations
  const handleSaveCustomer = useCallback(
    async (
      customerData: Omit<Customer, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<Customer> => {
      const now = new Date().toISOString();
      const existing = existingId ? customers.find((c) => c.id === existingId) : undefined;
      const fullCustomer: Customer = {
        ...customerData,
        id: existing ? existing.id : createSafeId('cust'),
        ownerId,
        createdAt: existing ? existing.createdAt : now,
        updatedAt: now,
      };

      setCustomers((prev) => [fullCustomer, ...prev.filter((c) => c.id !== fullCustomer.id)]);
      if (isAuthenticated) {
        await upsertCustomerToFirestore(ownerId, fullCustomer, !existing);
      }

      // Live sync edited CRM customer into active quotation & matching draft quotes
      if (existing) {
        setActiveQuotation((prev) => {
          if (prev.customerId !== fullCustomer.id) return prev;
          return {
            ...prev,
            updatedAt: now,
            payload: {
              ...prev.payload,
              customerName: fullCustomer.businessName,
              customerContact: fullCustomer.contactPerson,
              customerEmail: fullCustomer.email,
              customerPhone: fullCustomer.phone,
              customerAddress: fullCustomer.address,
              customerTaxNumber: fullCustomer.taxNumber,
            },
          };
        });

        setQuotations((prev) =>
          prev.map((q) => {
            if (q.customerId !== fullCustomer.id || q.status !== 'Draft') return q;
            const nextQ: Quotation = {
              ...q,
              updatedAt: now,
              payload: {
                ...q.payload,
                customerName: fullCustomer.businessName,
                customerContact: fullCustomer.contactPerson,
                customerEmail: fullCustomer.email,
                customerPhone: fullCustomer.phone,
                customerAddress: fullCustomer.address,
                customerTaxNumber: fullCustomer.taxNumber,
              },
            };
            if (isAuthenticated) {
              void upsertQuotationToFirestore(ownerId, nextQ, false).catch(() => {});
            }
            return nextQ;
          })
        );
      }

      notify(
        existing
          ? `Updated CRM client "${fullCustomer.businessName}"`
          : `Added "${fullCustomer.businessName}" to CRM`
      );
      return fullCustomer;
    },
    [customers, isAuthenticated, notify, ownerId]
  );

  const handleDeleteCustomer = useCallback(
    async (customerId: string) => {
      const previousCustomers = customers;
      setCustomers((prev) => prev.filter((c) => c.id !== customerId));
      if (isAuthenticated) {
        try {
          await deleteCustomerFromFirestore(ownerId, customerId);
        } catch (err) {
          setCustomers(previousCustomers);
          notify(
            err instanceof Error
              ? `Could not remove client from cloud: ${err.message}`
              : 'Could not remove client from cloud database. Changes were restored.',
            'err'
          );
          return;
        }
      }
      notify('Removed client from CRM');
    },
    [customers, isAuthenticated, notify, ownerId]
  );

  // One-click CRM Auto-Fill WITHOUT erasing existing line items
  const handleAutoFillCustomer = useCallback(
    (customer: Customer) => {
      setActiveQuotation((prev) => ({
        ...prev,
        customerId: customer.id,
        updatedAt: new Date().toISOString(),
        payload: {
          ...prev.payload,
          customerName: customer.businessName,
          customerContact: customer.contactPerson,
          customerEmail: customer.email,
          customerPhone: customer.phone,
          customerAddress: customer.address,
          customerTaxNumber: customer.taxNumber,
          auditLog: [
            {
              id: createSafeId('aud'),
              timestamp: new Date().toISOString(),
              actor: profile.displayName || 'Operator',
              action: 'CRM Auto-Fill',
              detail: `Populated client "${customer.businessName}" without modifying line items`,
            },
            ...(prev.payload.auditLog || []),
          ].slice(0, 60),
        },
      }));
      setActiveTab('builder');
      notify(`Auto-filled ${customer.businessName} into Quotation Builder`);
    },
    [notify, profile.displayName]
  );

  // Presets & Assets CRUD
  const handleSavePreset = useCallback(
    async (preset: TemplatePreset, isNew: boolean) => {
      const normalized: TemplatePreset = {
        ...preset,
        ownerId,
        updatedAt: new Date().toISOString(),
      };
      setPresets((prev) => {
        const next = [normalized, ...prev.filter((p) => p.id !== normalized.id)];
        next.sort((a, b) => Number(Boolean(b.isOfficial)) - Number(Boolean(a.isOfficial)));
        return next;
      });
      if (isAuthenticated) {
        await upsertPresetToFirestore(ownerId, normalized, isNew);
      }
      const presetMode: DocumentMode =
        normalized.config.documentMode === 'invoice'
          ? 'invoice'
          : normalized.config.documentMode === 'note'
            ? 'note'
            : 'quotation';
      saveLongTermWorkspaceConfig(presetMode, {
        presetId: normalized.id,
        documentTitle: normalized.config.documentTitle,
        paymentTerms: normalized.config.paymentTerms,
        footerDisclaimer: normalized.config.footerDisclaimer,
      });
      notify(isNew ? `Saved preset "${normalized.name}"` : `Updated preset "${normalized.name}"`);
    },
    [isAuthenticated, notify, ownerId]
  );

  const handleDeletePreset = useCallback(
    async (presetId: string) => {
      setPresets((prev) => prev.filter((p) => p.id !== presetId));
      if (isAuthenticated) {
        await deletePresetFromFirestore(ownerId, presetId);
      }
      notify('Deleted custom preset');
    },
    [isAuthenticated, notify, ownerId]
  );

  const handleAddAsset = useCallback(
    async (assetData: Omit<BrandAsset, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => {
      const now = new Date().toISOString();
      const asset: BrandAsset = {
        ...assetData,
        id: createSafeId('ast'),
        ownerId,
        createdAt: now,
        updatedAt: now,
      };
      setAssets((prev) => [asset, ...prev]);
      if (isAuthenticated) {
        await upsertAssetToFirestore(ownerId, asset);
      }
      notify(`Uploaded asset "${asset.name}"`);
    },
    [isAuthenticated, notify, ownerId]
  );

  const handleDeleteAsset = useCallback(
    async (assetId: string) => {
      setAssets((prev) => prev.filter((a) => a.id !== assetId));
      if (isAuthenticated) {
        await deleteAssetFromFirestore(ownerId, assetId);
      }
      notify('Removed brand asset');
    },
    [isAuthenticated, notify, ownerId]
  );

  // Profile & QR Verification Portal Customization
  const handleSaveProfile = useCallback(
    async (updated: UserProfile) => {
      const resolvedPhone = updated.pdfBranding.companyPhone || updated.companyPhone;
      const resolvedEmail = updated.pdfBranding.companyEmail || updated.companyEmail;
      const syncedQrConfig = syncCompanyContactsIntoQrConfig(
        updated.qrVerificationConfig,
        resolvedPhone,
        resolvedEmail
      );
      const normalized: UserProfile = {
        ...updated,
        qrVerificationConfig: syncedQrConfig,
        updatedAt: new Date().toISOString(),
      };
      setProfile(normalized);
      if (isAuthenticated) {
        await saveProfileToFirestore(normalized);
      }
      // If QR Portal config changed via profile save or auto-sync, propagate live across all existing links
      let syncedLinksCount = 0;
      if (
        JSON.stringify(normalized.qrVerificationConfig) !==
        JSON.stringify(profile.qrVerificationConfig)
      ) {
        const syncStats = await propagateQrVerificationConfigToAllPublicDocs(
          ownerId,
          quotations,
          normalized.qrVerificationConfig,
          isAuthenticated,
          [activeQuotation.publicShareId]
        ).catch(() => null);
        if (syncStats) {
          syncedLinksCount = Math.max(
            syncStats.updatedLocalCount,
            syncStats.updatedServerCount,
            syncStats.updatedCloudCount
          );
        }
      }
      // Sync updated company branding into current draft quotation
      setActiveQuotation((prev) => ({
        ...prev,
        payload: {
          ...prev.payload,
          companyName: normalized.pdfBranding.companyName || normalized.companyName,
          companyAddress: normalized.pdfBranding.companyAddress || normalized.companyAddress,
          companyPhone: normalized.pdfBranding.companyPhone || normalized.companyPhone,
          companyEmail: normalized.pdfBranding.companyEmail || normalized.companyEmail,
          companyTaxNumber: normalized.pdfBranding.taxNumber || normalized.taxNumber,
        },
      }));
      notify(
        syncedLinksCount > 0
          ? `Saved profile & updated contact details across ${syncedLinksCount} live QR link${syncedLinksCount === 1 ? '' : 's'}`
          : 'Saved profile & PDF branding settings'
      );
    },
    [activeQuotation.publicShareId, isAuthenticated, notify, ownerId, profile.qrVerificationConfig, quotations]
  );

  const handleSaveQrVerificationConfig = useCallback(
    async (qrConfig: QrVerificationConfig): Promise<number> => {
      const normalizedQrConfig = normalizeQrVerificationConfig(qrConfig);
      const updatedProfile: UserProfile = {
        ...profile,
        qrVerificationConfig: normalizedQrConfig,
        updatedAt: new Date().toISOString(),
      };
      setProfile(updatedProfile);
      if (isAuthenticated) {
        await saveProfileToFirestore(updatedProfile);
      }
      const syncStats = await propagateQrVerificationConfigToAllPublicDocs(
        ownerId,
        quotations,
        normalizedQrConfig,
        isAuthenticated,
        [activeQuotation.publicShareId]
      );
      const updatedAny = Math.max(
        syncStats.updatedLocalCount,
        syncStats.updatedServerCount,
        syncStats.updatedCloudCount
      );
      notify(
        updatedAny > 0
          ? `Saved & applied Public QR Portal settings live across ${updatedAny} existing link${updatedAny === 1 ? '' : 's'} (URLs & QR codes unchanged)`
          : 'Saved Public QR Portal settings — applies automatically to all Quotes, Invoices & Notes'
      );
      return updatedAny;
    },
    [activeQuotation.publicShareId, isAuthenticated, notify, ownerId, profile, quotations]
  );

  // Centralized Global Document Defaults (Layout/Colors, Section Labels, Bank Transfer, Number Generator, Validity)
  const handleSaveDocumentDefaults = useCallback(
    async (nextRaw: GlobalDocumentDefaults) => {
      const now = new Date().toISOString();
      const prevDefaults = normalizeGlobalDocumentDefaults(profile.documentDefaults);
      const normalized = normalizeGlobalDocumentDefaults(nextRaw);

      const updatedProfile: UserProfile = {
        ...profile,
        documentDefaults: normalized,
        updatedAt: now,
      };
      setProfile(updatedProfile);
      if (isAuthenticated) {
        await saveProfileToFirestore(updatedProfile);
      }

      // Compute dynamically updated active document (preserving its exact publicShareId!)
      const activeMode = resolveDocumentMode(
        activeQuotation.payload.documentMode,
        undefined,
        activeQuotation
      );
      const overrideFlags = hasPerDocumentOverrides(activeQuotation, prevDefaults);

      const shouldReformatNum = normalized.numberGenerator.autoSyncActivePreview !== false;
      const reformattedQuoteNumber = shouldReformatNum
        ? reformatDocumentNumberWithPattern(
            activeQuotation.quoteNumber,
            activeMode,
            normalized.numberGenerator,
            new Date(activeQuotation.payload.issueDate || now)
          )
        : activeQuotation.quoteNumber;

      // Update draft validity if active document is a Draft whose validity matched the previous global default
      const currentValidity = inferValidityPreset(
        activeQuotation.payload.issueDate,
        activeQuotation.payload.validUntil
      );
      const matchedPrevValidity =
        activeQuotation.status === 'Draft' &&
        (currentValidity.preset === prevDefaults.validityDefaults.defaultPreset ||
          (prevDefaults.validityDefaults.defaultPreset === 'custom' &&
            currentValidity.days === prevDefaults.validityDefaults.customDays));

      const nextValidUntil = matchedPrevValidity
        ? computeValidUntilDate(
            activeQuotation.payload.issueDate,
            normalized.validityDefaults.defaultPreset,
            normalized.validityDefaults.customDays
          )
        : activeQuotation.payload.validUntil;

      const nextBankDetails = overrideFlags.hasCustomBank
        ? activeQuotation.payload.bankDetails
        : { ...normalized.bankDetails };

      const nextFooterDisclaimer =
        activeMode === 'note'
          ? activeQuotation.payload.footerDisclaimer
          : !activeQuotation.payload.footerDisclaimer ||
              activeQuotation.payload.footerDisclaimer === prevDefaults.layoutStyling.footerDisclaimer
            ? normalized.layoutStyling.footerDisclaimer || activeQuotation.payload.footerDisclaimer
            : activeQuotation.payload.footerDisclaimer;

      const updatedActive: Quotation = {
        ...activeQuotation,
        quoteNumber: reformattedQuoteNumber,
        updatedAt: now,
        payload: {
          ...activeQuotation.payload,
          validUntil: nextValidUntil,
          invoiceDueDate:
            activeMode === 'invoice' && matchedPrevValidity
              ? nextValidUntil
              : activeQuotation.payload.invoiceDueDate,
          invoiceNumber:
            activeMode === 'invoice'
              ? reformattedQuoteNumber
              : activeQuotation.payload.invoiceNumber,
          savedQuotationNumber:
            activeMode === 'quotation'
              ? reformattedQuoteNumber
              : activeQuotation.payload.savedQuotationNumber,
          noteReference:
            activeMode === 'note'
              ? reformattedQuoteNumber
              : activeQuotation.payload.noteReference,
          bankDetails: nextBankDetails,
          footerDisclaimer: nextFooterDisclaimer,
        },
      };

      setActiveQuotation(updatedActive);

      // Update matching saved record & sync existing published QR portals in-place (ZERO URL/QR regeneration!)
      const activeWasSaved = quotations.some((q) => q.id === updatedActive.id);
      const nextQuotations = activeWasSaved
        ? quotations.map((q) => (q.id === updatedActive.id ? updatedActive : q))
        : quotations;

      if (activeWasSaved) {
        setQuotations(nextQuotations);
        if (isAuthenticated) {
          void upsertQuotationToFirestore(ownerId, updatedActive, false).catch(() => {});
        }
      }

      // Sync active document & all saved published documents in-place under their exact persistent publicShareIds
      const docsToSync: Quotation[] = [];
      const seenShareIds = new Set<string>();
      if (updatedActive.publicShareId) {
        docsToSync.push(updatedActive);
        seenShareIds.add(updatedActive.publicShareId);
      }
      for (const q of nextQuotations) {
        if (q.publicShareId && !seenShareIds.has(q.publicShareId)) {
          const qMode = resolveDocumentMode(q.payload.documentMode, undefined, q);
          const qOverrides = hasPerDocumentOverrides(q, prevDefaults);
          const syncedQ: Quotation = {
            ...q,
            quoteNumber: shouldReformatNum
              ? reformatDocumentNumberWithPattern(
                  q.quoteNumber,
                  qMode,
                  normalized.numberGenerator,
                  new Date(q.payload.issueDate || now)
                )
              : q.quoteNumber,
            payload: {
              ...q.payload,
              bankDetails: qOverrides.hasCustomBank
                ? q.payload.bankDetails
                : { ...normalized.bankDetails },
            },
            updatedAt: now,
          };
          docsToSync.push(syncedQ);
          seenShareIds.add(q.publicShareId);
        }
      }

      if (docsToSync.length > 0) {
        // Also reflect any pattern reformatting in saved quotations list when auto-sync is enabled
        if (shouldReformatNum && nextQuotations.length > 0) {
          const syncedById = new Map(docsToSync.map((d) => [d.id, d]));
          setQuotations((prev) => prev.map((q) => syncedById.get(q.id) || q));
        }

        await Promise.all(
          docsToSync.map(async (docItem) => {
            if (!docItem.publicShareId) return;
            const matchedPreset =
              presets.find((p) => p.id === docItem.presetId) ||
              presets.find((p) => p.isOfficial) ||
              presets[0];
            if (!matchedPreset) return;
            const effectivePreset: TemplatePreset = {
              ...matchedPreset,
              config: buildMergedPresetConfig(
                matchedPreset.config,
                normalized,
                docItem.payload.presetOverrides
              ),
            };
            await publishPublicQuoteSnapshot(
              {
                shareId: docItem.publicShareId,
                ownerId,
                quoteNumber: docItem.quoteNumber,
                quoteData: docItem,
                presetData: effectivePreset,
                verificationConfig: updatedProfile.qrVerificationConfig,
                createdAt: docItem.createdAt,
                updatedAt: now,
              },
              isAuthenticated,
              true
            ).catch(() => {});
          })
        );
      }

      notify(
        'Saved global document settings — updated live preview, numbers & QR links without changing URLs'
      );
    },
    [activeQuotation, isAuthenticated, notify, ownerId, presets, profile, quotations]
  );

  // Saved Quotations / Invoices / Notices Actions (3 isolated workspaces)
  const handleNewQuotation = useCallback(
    (mode: DocumentMode = 'quotation') => {
      const fresh = createFreshQuotation(
        ownerId,
        profile,
        presets,
        quotations,
        ratesFromLkr,
        mode
      );
      runLiquidMorph(() => {
        setActiveQuotation(fresh);
        setActiveTab('builder');
      });
    },
    [ownerId, presets, profile, quotations, ratesFromLkr]
  );

  const handleDuplicateQuotation = useCallback(
    async (quote: Quotation) => {
      const now = new Date().toISOString();
      const nowDate = new Date(now);
      const mode = resolveDocumentMode(quote.payload.documentMode, undefined, quote);
      const globalDefaults = normalizeGlobalDocumentDefaults(profile.documentDefaults);
      const sameMode = quotations.filter(
        (q) => resolveDocumentMode(q.payload.documentMode, undefined, q) === mode
      );
      const existingNums = sameMode.map((q) => q.quoteNumber);
      const existingPos = sameMode
        .map((q) => q.payload.invoicePoNumber || q.payload.referencePoNumber || '')
        .filter(Boolean);
      const nextNum = generateConfiguredDocumentNumber(
        mode,
        globalDefaults.numberGenerator,
        existingNums,
        nowDate
      ).number;
      const nextPo =
        mode === 'invoice'
          ? generateConfiguredInvoicePoNumber(globalDefaults.numberGenerator, existingPos, nowDate)
          : quote.payload.invoicePoNumber;
      const dup: Quotation = {
        ...quote,
        id: createSafeId('qt'),
        publicShareId: createSafeId('share'),
        quoteNumber: nextNum,
        status: 'Draft',
        payload: {
          ...quote.payload,
          documentMode: mode,
          invoicePoNumber: nextPo,
        },
        createdAt: now,
        updatedAt: now,
      };
      setQuotations((prev) => [dup, ...prev]);

      // Advance persisted number generator sequence counter
      const advancedGen = advanceNumberGeneratorCounter(
        globalDefaults.numberGenerator,
        mode,
        nextNum
      );
      const updatedProfile: UserProfile = {
        ...profile,
        documentDefaults: {
          ...globalDefaults,
          numberGenerator: advancedGen,
        },
        updatedAt: now,
      };
      setProfile(updatedProfile);

      if (isAuthenticated) {
        await upsertQuotationToFirestore(ownerId, dup, true);
        void saveProfileToFirestore(updatedProfile).catch(() => {});
      }
      notify(`Duplicated as ${dup.quoteNumber}`);
    },
    [isAuthenticated, notify, ownerId, profile, quotations]
  );

  const handleUpdateQuotationStatus = useCallback(
    async (quoteId: string, status: QuotationStatus) => {
      const target = quotations.find((q) => q.id === quoteId);
      if (!target) return;
      const now = new Date().toISOString();
      const updated: Quotation = { ...target, status, updatedAt: now };
      setQuotations((prev) => prev.map((q) => (q.id === quoteId ? updated : q)));
      if (activeQuotation.id === quoteId) {
        setActiveQuotation(updated);
      }
      if (isAuthenticated) {
        await upsertQuotationToFirestore(ownerId, updated, false);
      }
      if (updated.publicShareId) {
        const matchedPreset =
          presets.find((p) => p.id === updated.presetId) ||
          presets.find((p) => p.isOfficial) ||
          presets[0];
        if (matchedPreset) {
          const effectivePreset: TemplatePreset = {
            ...matchedPreset,
            config: buildMergedPresetConfig(
              matchedPreset.config,
              profile.documentDefaults,
              updated.payload.presetOverrides
            ),
          };
          await publishPublicQuoteSnapshot(
            {
              shareId: updated.publicShareId,
              ownerId,
              quoteNumber: updated.quoteNumber,
              quoteData: updated,
              presetData: effectivePreset,
              verificationConfig: profile.qrVerificationConfig,
              createdAt: updated.createdAt,
              updatedAt: now,
            },
            isAuthenticated,
            true
          ).catch(() => {});
        }
      }
    },
    [
      activeQuotation.id,
      isAuthenticated,
      ownerId,
      presets,
      profile.documentDefaults,
      profile.qrVerificationConfig,
      quotations,
    ]
  );

  const handleDeleteQuotation = useCallback(
    async (quoteId: string) => {
      const previousQuotations = quotations;
      const target = quotations.find((q) => q.id === quoteId);
      const mode = target?.payload?.documentMode;
      setQuotations((prev) => prev.filter((q) => q.id !== quoteId));
      try {
        if (isAuthenticated) {
          await deleteQuotationFromFirestore(ownerId, quoteId);
        }
        if (target?.publicShareId) {
          await revokePublicQuoteSnapshot(target.publicShareId, isAuthenticated);
        }
      } catch (err) {
        setQuotations(previousQuotations);
        notify(
          err instanceof Error
            ? `Could not delete document from cloud: ${err.message}`
            : 'Could not delete document from cloud database. Changes were restored.',
          'err'
        );
        return;
      }
      if (isAuthenticated && target) {
        void recordWorkspaceAuditLog({
          action: 'quotation_deleted',
          targetId: quoteId,
          targetLabel: target.quoteNumber,
          details: `Deleted ${resolveDocumentSubtypeLabel(target)} ${target.quoteNumber} (${target.payload.customerName || 'Unspecified Client'}) and revoked public portal link.`,
        });
      }
      notify(
        mode === 'invoice'
          ? 'Deleted saved invoice & revoked public link'
          : mode === 'note'
            ? 'Deleted saved notice & revoked public link'
            : 'Deleted saved quotation & revoked public link'
      );
    },
    [isAuthenticated, notify, ownerId, quotations]
  );

  // 1-Click Document Conversion (Quotation -> Tax Invoice / Proforma Invoice / Delivery Note)
  const handleConvertDocument = useCallback(
    async (source: Quotation, target: DocumentConversionTarget) => {
      const converted = convertQuotationToDocument(source, target, quotations);
      await handleSaveQuotation(converted);
      setActiveQuotation(converted);
      setActiveTab('builder');
      const targetLabel = resolveDocumentSubtypeLabel(converted);
      if (isAuthenticated) {
        void recordWorkspaceAuditLog({
          action: 'quotation_converted',
          targetId: converted.id,
          targetLabel: converted.quoteNumber,
          details: `Converted ${source.quoteNumber} into ${targetLabel} ${converted.quoteNumber}.`,
        });
      }
      notify(`Converted ${source.quoteNumber} to ${targetLabel} (${converted.quoteNumber})`);
    },
    [handleSaveQuotation, isAuthenticated, notify, quotations]
  );

  // Sync online Client Approvals from public quote snapshots back into saved workspace quotations
  const [publicTelemetryByShareId, setPublicTelemetryByShareId] = useState<
    Record<string, PublicViewTelemetry>
  >({});
  const syncedApprovalShareIdsRef = useRef<Set<string>>(new Set());
  const inFlightApprovalShareIdsRef = useRef<Set<string>>(new Set());
  const lastApprovalPollAtRef = useRef<number>(0);
  const quotationsRef = useRef<Quotation[]>(quotations);
  quotationsRef.current = quotations;

  useEffect(() => {
    syncedApprovalShareIdsRef.current.clear();
    inFlightApprovalShareIdsRef.current.clear();
    lastApprovalPollAtRef.current = 0;
    setPublicTelemetryByShareId({});
  }, [ownerId]);

  const sharedPublicDocsKey = useMemo(
    () =>
      quotations
        .filter((q) => Boolean(q.publicShareId))
        .map((q) => q.publicShareId!)
        .sort()
        .join('|'),
    [quotations]
  );

  const syncSinglePublicSnapshot = useCallback(
    async (q: Quotation) => {
      const shareId = q.publicShareId;
      if (!shareId || inFlightApprovalShareIdsRef.current.has(shareId)) {
        return;
      }
      inFlightApprovalShareIdsRef.current.add(shareId);
      try {
        const [snap, ownerTelemetry] = await Promise.all([
          fetchPublicQuoteSnapshot(shareId),
          isAuthenticated ? fetchOwnerQuoteTelemetry(ownerId, shareId) : Promise.resolve(null),
        ]);

        if (ownerTelemetry) {
          setPublicTelemetryByShareId((prev) => ({
            ...prev,
            [shareId]: ownerTelemetry,
          }));
        }

        if (!snap) return;

        if (
          snap.clientApproval?.approved &&
          !q.clientApproval?.approved &&
          !syncedApprovalShareIdsRef.current.has(shareId)
        ) {
          syncedApprovalShareIdsRef.current.add(shareId);
          const approvedRecord = snap.clientApproval;
          const latestQuote =
            quotationsRef.current.find((item) => item.id === q.id) ?? q;
          const updatedQuote = applyClientApprovalToQuotation(
            latestQuote,
            approvedRecord
          );
          setQuotations((prev) =>
            prev.map((item) => (item.id === q.id ? updatedQuote : item))
          );
          setActiveQuotation((prev) => (prev.id === q.id ? updatedQuote : prev));
          if (isAuthenticated) {
            void upsertQuotationToFirestore(ownerId, updatedQuote, false).catch(() => {});
            void recordWorkspaceAuditLog({
              action: 'client_quote_accepted',
              targetId: q.id,
              targetLabel: q.quoteNumber,
              details: `Client ${approvedRecord.signerName}${approvedRecord.signerTitle ? ` (${approvedRecord.signerTitle})` : ''} digitally signed and accepted ${q.quoteNumber}.`,
            });
          }
          notify(
            `Client Approved: ${q.quoteNumber} signed by ${approvedRecord.signerName}`
          );
        }
      } catch {
        // Non-fatal sync poll
      } finally {
        inFlightApprovalShareIdsRef.current.delete(shareId);
      }
    },
    [isAuthenticated, notify, ownerId]
  );

  const handleRefreshPublicTelemetry = useCallback(
    async (shareId: string) => {
      const cleanId = shareId.trim();
      if (!cleanId) return;
      const targetQuote = quotationsRef.current.find((q) => q.publicShareId === cleanId);
      if (targetQuote) {
        await syncSinglePublicSnapshot(targetQuote);
        return;
      }
      if (!isAuthenticated) return;
      try {
        const ownerTelemetry = await fetchOwnerQuoteTelemetry(ownerId, cleanId);
        if (ownerTelemetry) {
          setPublicTelemetryByShareId((prev) => ({
            ...prev,
            [cleanId]: ownerTelemetry,
          }));
        }
      } catch {
        // Ignore transient refresh failure
      }
    },
    [isAuthenticated, ownerId, syncSinglePublicSnapshot]
  );

  const pollPendingClientApprovals = useCallback(
    async (force: boolean) => {
      if (publicShareId || (!isAuthenticated && !localSessionActive)) {
        return;
      }
      const now = Date.now();
      if (!force && now - lastApprovalPollAtRef.current < 20_000) {
        return;
      }
      const sharedQuotes = [...quotationsRef.current]
        .filter(
          (q) =>
            Boolean(q.publicShareId) &&
            !inFlightApprovalShareIdsRef.current.has(q.publicShareId!)
        )
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
        .slice(0, 16);
      if (sharedQuotes.length === 0) return;

      lastApprovalPollAtRef.current = now;

      for (const q of sharedQuotes) {
        await syncSinglePublicSnapshot(q);
      }
    },
    [isAuthenticated, localSessionActive, publicShareId, syncSinglePublicSnapshot]
  );

  useEffect(() => {
    if (!sharedPublicDocsKey) return;
    void pollPendingClientApprovals(true);
  }, [sharedPublicDocsKey, pollPendingClientApprovals]);

  useEffect(() => {
    if (publicShareId || (!isAuthenticated && !localSessionActive)) {
      return;
    }
    const handleFocus = () => {
      void pollPendingClientApprovals(false);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void pollPendingClientApprovals(false);
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isAuthenticated, localSessionActive, pollPendingClientApprovals, publicShareId]);

  // Encrypted Backup Export / Restore
  const handleExportBackupBundle = useCallback((): BackupBundle => {
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      accountEmail: profile.email || 'local@wingsenterprises.lk',
      data: {
        profile,
        items,
        customers,
        presets,
        assets,
        quotations,
      },
    };
  }, [assets, customers, items, presets, profile, quotations]);

  const handleRestoreBackupBundle = useCallback(
    async (bundle: BackupBundle) => {
      const payload = bundle.data;
      if (!payload) return;

      if (payload.profile) {
        const mergedProfile: UserProfile = {
          ...(payload.profile as UserProfile),
          uid: ownerId,
        };
        setProfile(mergedProfile);
        if (isAuthenticated) {
          await saveProfileToFirestore(mergedProfile);
        }
      }
      const nextItems = ((payload.items || []) as CatalogItem[]).map((i) => ({ ...i, ownerId }));
      const nextCustomers = ((payload.customers || []) as Customer[]).map((c) => ({
        ...c,
        ownerId,
      }));
      const nextPresets = ((payload.presets || []) as TemplatePreset[]).map((p) => ({
        ...p,
        ownerId,
      }));
      const nextAssets = ((payload.assets || []) as BrandAsset[]).map((a) => ({ ...a, ownerId }));
      const nextQuotes = ((payload.quotations || []) as Quotation[]).map((q) => ({
        ...q,
        ownerId,
      }));

      setItems(nextItems);
      setCustomers(nextCustomers);
      if (nextPresets.length > 0) setPresets(nextPresets);
      setAssets(nextAssets);
      setQuotations(nextQuotes);

      if (isAuthenticated) {
        await Promise.all([
          ...nextItems.map((i) => upsertItemToFirestore(ownerId, i, true)),
          ...nextCustomers.map((c) => upsertCustomerToFirestore(ownerId, c, true)),
          ...nextPresets.map((p) => upsertPresetToFirestore(ownerId, p, true)),
          ...nextAssets.map((a) => upsertAssetToFirestore(ownerId, a)),
          ...nextQuotes.map((q) => upsertQuotationToFirestore(ownerId, q, true)),
        ]);
      }
      notify('Restored encrypted workspace backup successfully');
    },
    [isAuthenticated, notify, ownerId]
  );

  // Autonomous AI Virtual Cursor Executor (Functional updates prevent stale overwrites during chained actions)
  const handleExecuteCursorAction = useCallback(
    async (action: CursorAction): Promise<string> => {
      const reducerCtx = {
        customers,
        items,
        presets,
        actorName: 'Wings AI Agent',
        createFreshModeDoc: (mode: DocumentMode) =>
          createFreshQuotation(ownerId, profile, presets, quotations, ratesFromLkr, mode),
      };

      const applyFunctional = (act: CursorAction): string => {
        let summaryText = act.label || act.type;
        setActiveQuotation((prev) => {
          const result = applyCursorActionToQuotation(prev, act, reducerCtx);
          summaryText = result.summary;
          activeQuotationRef.current = result.nextQuotation;
          return result.nextQuotation;
        });
        return summaryText;
      };

      const triggerSafeLinkNavigation = (href: string, newTab: boolean) => {
        if (typeof document === 'undefined') return;
        const a = document.createElement('a');
        a.href = href;
        if (newTab) {
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
        }
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        window.setTimeout(() => a.remove(), 120);
      };

      const findSavedQuote = (ref?: string): Quotation | undefined => {
        const clean = (ref || '').trim().toLowerCase();
        if (!clean) return undefined;
        return quotations.find(
          (q) =>
            q.id.toLowerCase() === clean ||
            q.quoteNumber.toLowerCase() === clean ||
            q.quoteNumber.toLowerCase().includes(clean) ||
            (q.payload.customerName || '').toLowerCase().includes(clean)
        );
      };

      const resolvePresetForQuote = (q: Quotation): TemplatePreset =>
        presets.find((p) => p.id === q.presetId) || presets[0];

      const ensureLiveShareUrl = async (q: Quotation): Promise<string> => {
        const mode = resolveDocumentMode(q.payload.documentMode, undefined, q);
        if (q.publicShareId && typeof window !== 'undefined') {
          return buildPublicShareUrl(window.location.origin, q.publicShareId, mode);
        }
        const preset = resolvePresetForQuote(q);
        const pub = await handlePublishPublicQr(q, preset);
        if (pub.shareId && typeof window !== 'undefined') {
          return buildPublicShareUrl(window.location.origin, pub.shareId, mode);
        }
        return '';
      };

      switch (action.type) {
        case 'navigate': {
          const rawTarget = (action.targetId || '').trim().toLowerCase();
          const normalizedTarget = rawTarget === 'quotes' ? 'quotations' : rawTarget;
          const validTabs: NavTab[] = [
            'builder',
            'quotations',
            'pipeline',
            'catalog',
            'crm',
            'presets',
            'analytics',
            'studio3d',
            'settings',
          ];
          if (normalizedTarget && validTabs.includes(normalizedTarget as NavTab)) {
            setActiveTab(normalizedTarget as NavTab);
            return `Navigated to ${normalizedTarget}`;
          }
          return 'Navigation skipped';
        }
        case 'switch_workspace_mode': {
          const summary = applyFunctional(action);
          setActiveTab('builder');
          notify(summary);
          return summary;
        }
        case 'select_crm': {
          const summary = applyFunctional(action);
          setActiveTab('builder');
          notify(summary);
          return summary;
        }
        case 'set_manual_customer': {
          const summary = applyFunctional(action);
          setActiveTab('builder');
          const manualData = action.customerData;
          if (manualData?.saveToCrm && manualData.customerName?.trim()) {
            try {
              const savedCust = await handleSaveCustomer({
                businessName: manualData.customerName.trim(),
                contactPerson: (manualData.customerContact || '').trim(),
                email: (manualData.customerEmail || '').trim(),
                phone: (manualData.customerPhone || '').trim(),
                address: (manualData.customerAddress || '').trim(),
                taxNumber: (manualData.customerTaxNumber || '').trim(),
              });
              setActiveQuotation((prev) => {
                const linked = { ...prev, customerId: savedCust.id };
                activeQuotationRef.current = linked;
                return linked;
              });
            } catch {
              // Non-fatal: active document already updated
            }
          }
          notify(summary);
          return summary;
        }
        case 'create_crm_client':
        case 'update_crm_client': {
          const crmPayload = action.crmClientData || action.crmData || {};
          const existingCust =
            action.type === 'update_crm_client'
              ? customers.find(
                  (c) =>
                    c.id === (crmPayload.id || action.targetId) ||
                    (crmPayload.businessName &&
                      c.businessName.toLowerCase() === crmPayload.businessName.trim().toLowerCase())
                )
              : undefined;
          const built = buildCrmCustomerInput(crmPayload, existingCust);
          if (!built.businessName) {
            return 'Business Name is required to save a CRM client.';
          }
          const saved = await handleSaveCustomer(built, existingCust?.id);
          setActiveTab('crm');
          const msg = `${existingCust ? 'Updated' : 'Saved'} CRM client "${saved.businessName}"${saved.address ? ` (${saved.address})` : ''}`;
          notify(msg);
          return msg;
        }
        case 'create_catalog_item':
        case 'update_catalog_item': {
          const catalogPayload = action.catalogItemData || action.catalogData || {};
          const existingItem =
            action.type === 'update_catalog_item'
              ? items.find(
                  (i) =>
                    i.id === (catalogPayload.id || action.targetId) ||
                    (catalogPayload.sku &&
                      i.sku.toLowerCase() === catalogPayload.sku.trim().toLowerCase()) ||
                    (catalogPayload.name &&
                      i.name.toLowerCase() === catalogPayload.name.trim().toLowerCase())
                )
              : undefined;
          const built = buildCatalogItemInput(catalogPayload, existingItem);
          if (!built.name) {
            return 'Product Name is required to save a catalog item.';
          }
          await handleSaveCatalogItem(built, existingItem?.id);
          setActiveTab('catalog');
          const msg = `${existingItem ? 'Updated' : 'Added'} catalog item "${built.name}" (${built.sku}) at ${formatMoney(built.unitPrice, 'LKR')}/${built.unit}`;
          notify(msg);
          return msg;
        }
        case 'set_note_salutation':
        case 'set_note_subject':
        case 'set_note_body':
        case 'set_note_signoff':
        case 'add_item':
        case 'remove_item':
        case 'toggle_item_prices':
        case 'set_commercial_terms':
        case 'set_preset':
        case 'reorder_a4_section': {
          const summary = applyFunctional(action);
          setActiveTab('builder');
          notify(summary);
          return summary;
        }
        case 'toggle_drag_position_mode': {
          setActiveTab('builder');
          window.setTimeout(() => {
            window.dispatchEvent(
              new CustomEvent('wings:builder-drag-mode', {
                detail: {
                  enabled: typeof action.enabled === 'boolean' ? action.enabled : undefined,
                },
              })
            );
          }, 80);
          const label =
            action.enabled === true
              ? 'Enabled Drag & Position Mode'
              : action.enabled === false
                ? 'Disabled Drag & Position Mode'
                : 'Toggled Drag & Position Mode';
          notify(label);
          return label;
        }
        case 'toggle_theme':
          setIsDark((d) => !d);
          return 'Toggled theme';
        case 'save_quote':
          await handleSaveQuotation(activeQuotationRef.current);
          return `Saved ${activeQuotationRef.current.quoteNumber}`;
        case 'open_export':
          setActiveTab('builder');
          setBuilderModalTrigger('export');
          return 'Opened PDF / PNG Export dialog';
        case 'open_qr':
          setActiveTab('builder');
          setBuilderModalTrigger('qr');
          return 'Opened Live QR Share dialog';
        case 'publish_qr_link': {
          const current = activeQuotationRef.current;
          const preset = resolvePresetForQuote(current);
          setActiveTab('builder');
          const pub = await handlePublishPublicQr(current, preset);
          setBuilderModalTrigger('qr');
          const mode = resolveDocumentMode(current.payload.documentMode, undefined, current);
          const url =
            pub.shareId && typeof window !== 'undefined'
              ? buildPublicShareUrl(window.location.origin, pub.shareId, mode)
              : '';
          const msg = url
            ? `Published Live QR Link for ${current.quoteNumber}: ${url}`
            : `Published Live QR Link for ${current.quoteNumber}`;
          notify(`Live QR published for ${current.quoteNumber}`);
          return msg;
        }
        case 'open_saved_document': {
          const target = findSavedQuote(action.targetId || action.value);
          if (!target) {
            return `Could not find saved document "${action.targetId || action.value || ''}".`;
          }
          setActiveQuotation(target);
          activeQuotationRef.current = target;
          setActiveTab('builder');
          const msg = `Opened ${target.quoteNumber} (${target.payload.customerName || 'Client'}) in Builder`;
          notify(msg);
          return msg;
        }
        case 'delete_saved_document': {
          const target = findSavedQuote(action.targetId || action.value);
          if (!target) {
            return `Could not find saved document "${action.targetId || action.value || ''}" to delete.`;
          }
          await handleDeleteQuotation(target.id);
          const msg = `Deleted document ${target.quoteNumber} (${target.payload.customerName || 'Client'})`;
          notify(msg);
          return msg;
        }
        case 'send_document_email': {
          const emailPayload = action.emailData || action.emailShare;
          const targetDoc =
            (emailPayload?.quoteId ? findSavedQuote(emailPayload.quoteId) : undefined) ||
            (action.targetId ? findSavedQuote(action.targetId) : undefined) ||
            activeQuotationRef.current;
          const shareUrl = await ensureLiveShareUrl(targetDoc);
          const to = (emailPayload?.to || targetDoc.payload.customerEmail || '').trim();
          const subtype = resolveDocumentSubtypeLabel(targetDoc);
          const subject = (
            emailPayload?.subject ||
            `${subtype} ${targetDoc.quoteNumber} from ${targetDoc.payload.companyName || 'Wings Enterprises'}`
          ).trim();
          const defaultBody = `Dear ${targetDoc.payload.customerContact || targetDoc.payload.customerName || 'Valued Client'},\n\nPlease find our ${subtype.toLowerCase()} (${targetDoc.quoteNumber}) prepared for you.${shareUrl ? `\n\nView interactive document:\n${shareUrl}` : ''}\n\nBest regards,\n${targetDoc.payload.companyName || 'Wings Enterprises'}`;
          const emailBody = (emailPayload?.body || emailPayload?.message || defaultBody).trim();

          if (!to) {
            return 'No client email address found. Please provide the recipient email address.';
          }

          if (emailPayload?.sendDirectly) {
            try {
              const resp = await authFetch('/api/email/send', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  to,
                  subject,
                  body: emailBody,
                  documentUrl: shareUrl || undefined,
                }),
              });
              const result = (await resp.json()) as {
                sent?: boolean;
                smtpConfigured?: boolean;
                error?: string;
              };
              if (resp.ok && result.sent) {
                const okMsg = `Sent ${subtype} ${targetDoc.quoteNumber} directly to ${to}`;
                notify(okMsg);
                return okMsg;
              }
            } catch {
              // Fall through cleanly to mailto: composer
            }
          }

          const mailtoUrl = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(shareUrl && !emailBody.includes(shareUrl) ? `${emailBody}\n\n${shareUrl}` : emailBody)}`;
          triggerSafeLinkNavigation(mailtoUrl, false);
          const msg = `Opened email composer for ${to} (${targetDoc.quoteNumber})`;
          notify(msg);
          return msg;
        }
        case 'share_document_whatsapp': {
          const waPayload = action.whatsappData || action.whatsappShare;
          const targetDoc =
            (waPayload?.quoteId ? findSavedQuote(waPayload.quoteId) : undefined) ||
            (action.targetId ? findSavedQuote(action.targetId) : undefined) ||
            activeQuotationRef.current;
          const shareUrl = await ensureLiveShareUrl(targetDoc);
          const phone = (waPayload?.phone || targetDoc.payload.customerPhone || '').trim();
          const subtype = resolveDocumentSubtypeLabel(targetDoc);
          let waUrl = '';
          if (waPayload?.message?.trim()) {
            const digits = phone.replace(/[^\d]/g, '');
            const fullMsg =
              shareUrl && !waPayload.message.includes(shareUrl)
                ? `${waPayload.message.trim()}\n\n${shareUrl}`
                : waPayload.message.trim();
            waUrl = digits
              ? `https://wa.me/${digits}?text=${encodeURIComponent(fullMsg)}`
              : `https://wa.me/?text=${encodeURIComponent(fullMsg)}`;
          } else {
            waUrl = buildWhatsAppQuoteShareUrl({
              companyName: targetDoc.payload.companyName || 'Wings Enterprises',
              quoteNumber: targetDoc.quoteNumber,
              customerName: targetDoc.payload.customerName,
              formattedTotal: formatMoney(targetDoc.grandTotal, targetDoc.currency),
              validUntil: targetDoc.payload.validUntil,
              publicQuoteUrl: shareUrl || undefined,
              phone: phone || undefined,
              documentLabel: subtype,
            });
          }
          triggerSafeLinkNavigation(waUrl, true);
          const msg = `Opened WhatsApp share for ${targetDoc.quoteNumber}${phone ? ` (${phone})` : ''}`;
          notify(msg);
          return msg;
        }
        case 'new_quotation':
          handleNewQuotation('quotation');
          notify('Created a new Quotation in the Builder.');
          return 'Created new Quotation';
        case 'new_invoice':
          handleNewQuotation('invoice');
          notify('Created a new Invoice in the Builder.');
          return 'Created new Invoice';
        case 'create_formatted_note':
        case 'apply_note_draft': {
          const summary = applyFunctional(action);
          setActiveTab('builder');
          notify(summary);
          return summary;
        }
        case 'click_ui_element':
        case 'scroll_page':
        case 'search_web':
          return action.label || `Executed ${action.type}`;
        default:
          return `Executed ${action.type}`;
      }
    },
    [
      customers,
      handleDeleteQuotation,
      handleNewQuotation,
      handlePublishPublicQr,
      handleSaveCatalogItem,
      handleSaveCustomer,
      handleSaveQuotation,
      items,
      notify,
      ownerId,
      presets,
      profile,
      quotations,
      ratesFromLkr,
    ]
  );

  // Google + Email/Password Sign-In & Sign-Out handlers
  const handleGoogleSignIn = useCallback(async () => {
    await signInWithGoogleOneClick();
  }, []);

  const handleEmailSignIn = useCallback(async (email: string, password: string) => {
    await signInWithEmail(email, password);
  }, []);

  const handleEmailSignUp = useCallback(
    async (email: string, password: string, displayName: string) => {
      await signUpWithEmail(email, password, displayName);
    },
    []
  );

  // Detachable floating Liquid Glass tab windows (fixed bottom pill dock stays strictly anchored)
  const [detachedWindows, setDetachedWindows] = useState<DetachedTabWindowState[]>([]);
  const [magneticDockHover, setMagneticDockHover] = useState(false);

  const handleDetachTab = useCallback(
    (tab: NavTab, dropX: number, dropY: number) => {
      setDetachedWindows((prev) =>
        openOrFocusDetachedWindow(
          prev,
          tab,
          dropX,
          dropY,
          window.innerWidth,
          window.innerHeight
        )
      );
      const navItem = NAV_ITEMS.find((item) => item.id === tab);
      notify(`Detached ${navItem?.label || tab} into floating Liquid Glass view`);
    },
    [notify]
  );

  const handleFocusDetachedWindow = useCallback((tab: NavTab) => {
    setDetachedWindows((prev) => focusDetachedWindow(prev, tab));
  }, []);

  const handleMoveDetachedWindow = useCallback((tab: NavTab, x: number, y: number) => {
    setDetachedWindows((prev) =>
      moveDetachedWindow(prev, tab, x, y, window.innerWidth, window.innerHeight)
    );
  }, []);

  const handleReattachWindow = useCallback(
    (tab: NavTab, activateInMain = false) => {
      setDetachedWindows((prev) => reattachDetachedWindow(prev, tab));
      setMagneticDockHover(false);
      if (activateInMain) {
        setActiveTab(tab);
      }
      const navItem = NAV_ITEMS.find((item) => item.id === tab);
      notify(`Re-attached ${navItem?.label || tab} to main workspace`);
    },
    [notify]
  );

  const handleSignOut = useCallback(async () => {
    if (isAuthenticated || approvalGate) {
      await signOutAccount();
    }
    clearPrivateLocalCaches();
    setApprovalGate(null);
    setPendingAccessRequests([]);
    setApprovedUsers([]);
    setLocalSessionActive(false);
    setIsAuthenticated(false);
    setDetachedWindows([]);
    setItems([]);
    setCustomers([]);
    setAssets([]);
    setQuotations([]);
    const cleanProfile = buildDefaultUserProfile(LOCAL_GUEST_UID, '', 'Wings Operator', '');
    const cleanPresets = buildDefaultPresets(LOCAL_GUEST_UID);
    setProfile(cleanProfile);
    setPresets(cleanPresets);
    setActiveQuotation(
      createFreshQuotation(LOCAL_GUEST_UID, cleanProfile, cleanPresets, [], ratesFromLkr, 'quotation')
    );
    notify('Signed out and cleared local account caches');
  }, [approvalGate, isAuthenticated, notify, ratesFromLkr]);

  // 0. Modern Liquid Glass Email Verification Action Website (/__/auth/action or /verify-email)
  if (authActionRoute) {
    return (
      <>
        <LiquidGlassFilters />
        <LiquidGlassCaret />
        <EmailVerificationActionView
          actionLink={authActionRoute}
          isDark={isDark}
          onToggleTheme={() => setIsDark((d) => !d)}
          onEmailLinkTokenVerified={async ({ securityDetails, maskedDestination }) => {
            const currentUser = auth.currentUser;
            if (currentUser) {
              await submitAccessRequest(currentUser, securityDetails, {
                verificationChannel: 'email',
                maskedDestination: maskedDestination || currentUser.email || undefined,
              });
            }
          }}
          onNavigateToApp={(targetUrl) => {
            try {
              const resolved = new URL(targetUrl, window.location.origin);
              if (resolved.origin !== window.location.origin) {
                window.location.assign(resolved.toString());
                return;
              }
              const nextPath = `${resolved.pathname}${resolved.search}${resolved.hash}`;
              window.history.replaceState({}, '', nextPath || '/');
              if (resolved.searchParams.get('approval_portal') === '1') {
                setEmailVerifyDeepLink(true);
              }
              setAuthActionRoute(null);
            } catch {
              window.history.replaceState({}, '', '/?approval_portal=1');
              setEmailVerifyDeepLink(true);
              setAuthActionRoute(null);
            }
          }}
        />
      </>
    );
  }

  // 1. Public Read-Only QR Verification Website (strictly isolated ?quote= vs ?notice=, zero back-to-workspace option)
  if (publicRoute) {
    return (
      <>
        <LiquidGlassFilters />
        <LiquidGlassCaret />
        <PublicQuoteView
          shareId={publicRoute.shareId}
          routeKind={publicRoute.routeKind}
          isDark={isDark}
          onToggleTheme={() => setIsDark((d) => !d)}
        />
      </>
    );
  }

  // 2. Brief Auth Resolution Splash
  if (!authResolved) {
    return (
      <>
        <LiquidGlassFilters />
        <div className="min-h-screen liquid-canvas flex items-center justify-center px-4">
          <div className="liquid-glass-strong rounded-3xl px-8 py-7 flex flex-col items-center gap-3 text-center">
            <img
              src={OFFICIAL_WINGS_LOGO_PATH}
              alt="Wings Enterprises"
              referrerPolicy="no-referrer"
              className="h-12 w-auto object-contain"
            />
            <Loader2 className="w-5 h-5 text-sky-600 dark:text-sky-400 animate-spin" />
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Restoring Wings Enterprises Workspace…
            </p>
          </div>
        </div>
      </>
    );
  }

  // 3. First-Launch Onboarding Guide -> Glowing Liquid Glass Sign-In / One-Time Approval Screen
  if (!isAuthenticated && !localSessionActive) {
    if (showOnboarding && !approvalGate) {
      return (
        <>
          <LiquidGlassFilters />
          <LiquidGlassCaret />
          <OnboardingFlow
            isDark={isDark}
            onToggleTheme={() => setIsDark((d) => !d)}
            onComplete={() => {
              try {
                localStorage.setItem(ONBOARDING_KEY, '1');
              } catch {
                // ignore
              }
              setShowOnboarding(false);
            }}
          />
        </>
      );
    }

    return (
      <>
        <LiquidGlassFilters />
        <LiquidGlassCaret />
        <AuthScreen
          isDark={isDark}
          onToggleTheme={() => setIsDark((d) => !d)}
          onGoogleSignIn={handleGoogleSignIn}
          onEmailSignIn={handleEmailSignIn}
          onEmailSignUp={handleEmailSignUp}
          onReplayGuide={() => setShowOnboarding(true)}
          approvalGate={
            approvalGate
              ? {
                  step: approvalGate.step,
                  email: approvalGate.user.email || '',
                  displayName:
                    approvalGate.user.displayName ||
                    approvalGate.user.email?.split('@')[0] ||
                    'New User',
                  blockedReason:
                    approvalGate.blockedRecord?.reason || approvalGate.request?.declineReason,
                  blockedBy:
                    approvalGate.blockedRecord?.blockedBy || approvalGate.request?.reviewedBy,
                  blockedAt:
                    approvalGate.blockedRecord?.blockedAt || approvalGate.request?.reviewedAt,
                  verificationChannel: approvalGate.request?.verificationChannel,
                  maskedDestination: approvalGate.request?.maskedDestination,
                  autoVerifyFromDeepLink: emailVerifyDeepLink,
                  onOtpVerified: async (
                    securityDetails?: RequestSecurityDetails,
                    channelMeta?: {
                      verificationChannel?: VerificationChannel;
                      maskedDestination?: string;
                    }
                  ) => {
                    await submitAccessRequest(approvalGate.user, securityDetails, channelMeta);
                    setEmailVerifyDeepLink(false);
                    try {
                      const url = new URL(window.location.href);
                      if (url.searchParams.has('approval_portal') || url.searchParams.has('mode')) {
                        url.searchParams.delete('approval_portal');
                        url.searchParams.delete('mode');
                        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
                      }
                    } catch {
                      // Ignore history API restrictions
                    }
                    setApprovalGate((prev) =>
                      prev
                        ? {
                            ...prev,
                            step: 'waiting_approval',
                            request: prev.request
                              ? {
                                  ...prev.request,
                                  status: 'pending',
                                  emailOtpVerified: true,
                                  verificationChannel:
                                    channelMeta?.verificationChannel ||
                                    prev.request.verificationChannel ||
                                    'email',
                                  maskedDestination:
                                    channelMeta?.maskedDestination ||
                                    prev.request.maskedDestination,
                                }
                              : {
                                  uid: prev.user.uid,
                                  email: prev.user.email || '',
                                  displayName: prev.user.displayName || 'New User',
                                  status: 'pending',
                                  emailOtpVerified: true,
                                  requestedAt: new Date().toISOString(),
                                  verificationChannel:
                                    channelMeta?.verificationChannel || 'email',
                                  maskedDestination: channelMeta?.maskedDestination,
                                  securityDetails,
                                },
                          }
                        : null
                    );
                  },
                  onSignOut: handleSignOut,
                }
              : null
          }
        />
      </>
    );
  }

  // Shared workspace view renderer for both main canvas and detached floating windows
  const renderWorkspaceView = (tab: NavTab) => {
    switch (tab) {
      case 'builder':
        return (
          <QuotationBuilder
            quotation={activeQuotation}
            onChangeQuotation={handleChangeQuotation}
            onSaveQuotation={handleSaveQuotation}
            onPublishPublicQr={handlePublishPublicQr}
            onSaveQrVerificationConfig={handleSaveQrVerificationConfig}
            onOpenPublicPreview={openPublicPreview}
            presets={presets}
            savedQuotations={quotations}
            customers={customers}
            catalogItems={items}
            assets={assets}
            emailTemplates={emailTemplates}
            onSaveEmailTemplate={handleSaveEmailTemplate}
            onDeleteEmailTemplate={handleDeleteEmailTemplate}
            profile={profile}
            ratesFromLkr={ratesFromLkr}
            ratesSource={ratesSource}
            onRefreshRates={() => void refreshRates()}
            onQuickCreateCustomer={(c) => handleSaveCustomer(c)}
            onSaveSignatureAsset={(name, dataUrl) =>
              handleAddAsset({
                name,
                assetType: 'signature',
                dataUrl,
                defaultOpacity: 1,
              })
            }
            isPrintPreview={isPrintPreview}
            onTogglePrintPreview={() => setIsPrintPreview((v) => !v)}
            densityMode={densityMode}
            onChangeDensityMode={setDensityMode}
            onOpenSettings={() => handleSelectTab('settings')}
            onSaveDocumentDefaults={handleSaveDocumentDefaults}
            onConvertDocument={handleConvertDocument}
            externalModalTrigger={builderModalTrigger}
            onClearModalTrigger={() => setBuilderModalTrigger(null)}
          />
        );

      case 'quotations':
        return (
          <SavedQuotationsView
            quotations={quotations}
            presets={presets}
            pdfBranding={profile.pdfBranding}
            documentDefaults={profile.documentDefaults}
            isLoading={isHydrating}
            onNewQuotation={handleNewQuotation}
            onOpenQuotation={(q) => {
              setActiveQuotation(q);
              setActiveTab('builder');
            }}
            onDuplicateQuotation={handleDuplicateQuotation}
            onUpdateStatus={handleUpdateQuotationStatus}
            onDeleteQuotation={handleDeleteQuotation}
            onShareQr={async (q) => {
              setActiveQuotation(q);
              setActiveTab('builder');
              setBuilderModalTrigger('qr');
            }}
            onOpenPublicQuote={openPublicPreview}
            onConvertDocument={handleConvertDocument}
            onSaveQuotation={handleSaveQuotation}
            publicTelemetryByShareId={publicTelemetryByShareId}
            onRefreshPublicTelemetry={handleRefreshPublicTelemetry}
          />
        );

      case 'pipeline':
        return (
          <KanbanPipelineView
            quotations={quotations}
            publicTelemetryByShareId={publicTelemetryByShareId}
            onRefreshPublicTelemetry={handleRefreshPublicTelemetry}
            onOpenQuotation={(q) => {
              setActiveQuotation(q);
              setActiveTab('builder');
            }}
            onUpdateStatus={handleUpdateQuotationStatus}
            onNewQuotation={handleNewQuotation}
          />
        );

      case 'catalog':
        return (
          <CatalogView
            items={items}
            onSaveItem={handleSaveCatalogItem}
            onSoftDeleteItem={handleSoftDeleteItem}
            onAddToQuotation={(item) => handleAddItemToQuotation(item, 1)}
          />
        );

      case 'crm':
        return (
          <CrmView
            customers={customers}
            quotations={quotations}
            isLoading={isHydrating}
            companyName={profile.companyName}
            defaultCurrency={profile.defaultCurrency}
            onSaveCustomer={async (c, existingId) => {
              await handleSaveCustomer(c, existingId);
            }}
            onDeleteCustomer={handleDeleteCustomer}
            onAutoFillQuote={handleAutoFillCustomer}
          />
        );

      case 'presets':
        return (
          <PresetsStudioView
            presets={presets}
            assets={assets}
            pdfBranding={profile.pdfBranding}
            companyPhone={profile.companyPhone || profile.pdfBranding.companyPhone}
            companyEmail={profile.companyEmail || profile.pdfBranding.companyEmail}
            qrVerificationConfig={profile.qrVerificationConfig}
            sampleQuotation={activeQuotation}
            ownerId={ownerId}
            onSavePreset={handleSavePreset}
            onDeletePreset={handleDeletePreset}
            onApplyPresetToBuilder={(presetId) => {
              const chosen = presets.find((p) => p.id === presetId);
              const nextMode: DocumentMode =
                chosen?.config.documentMode === 'invoice'
                  ? 'invoice'
                  : chosen?.config.documentMode === 'note'
                    ? 'note'
                    : 'quotation';
              setActiveQuotation((prev) => ({
                ...prev,
                presetId,
                payload: {
                  ...prev.payload,
                  documentMode: nextMode,
                  vatEnabled:
                    nextMode === 'invoice'
                      ? (prev.payload.savedInvoiceVatEnabled ?? false)
                      : nextMode === 'quotation'
                        ? (prev.payload.savedQuotationVatEnabled ?? true)
                        : prev.payload.vatEnabled,
                  title:
                    nextMode === 'invoice'
                      ? chosen?.config.documentTitle || 'INVOICE'
                      : nextMode === 'note'
                        ? chosen?.config.documentTitle || 'OFFICIAL NOTE'
                        : chosen?.config.documentTitle || 'QUOTATION',
                  presetOverrides: {
                    ...(prev.payload.presetOverrides || {}),
                    documentMode: nextMode,
                  },
                },
                updatedAt: new Date().toISOString(),
              }));
              saveLongTermWorkspaceConfig(nextMode, {
                presetId,
                documentTitle:
                  nextMode === 'invoice'
                    ? chosen?.config.documentTitle || 'INVOICE'
                    : nextMode === 'note'
                      ? chosen?.config.documentTitle || 'OFFICIAL NOTE'
                      : chosen?.config.documentTitle || 'QUOTATION',
                paymentTerms: chosen?.config.paymentTerms,
                footerDisclaimer: nextMode === 'note' ? '' : chosen?.config.footerDisclaimer,
              });
              handleSelectTab('builder');
              notify(
                nextMode === 'invoice'
                  ? 'Applied Invoice preset & opened Invoice Workspace'
                  : nextMode === 'note'
                    ? 'Applied Note preset & opened Note Workspace'
                    : 'Applied template preset to Quotation Builder'
              );
            }}
            onAddAsset={handleAddAsset}
            onDeleteAsset={handleDeleteAsset}
            onSaveQrVerificationConfig={handleSaveQrVerificationConfig}
          />
        );

      case 'analytics':
        return (
          <AnalyticsView
            quotations={quotations}
            items={items}
            customers={customers}
            onOpenQuotation={(q) => {
              setActiveQuotation(q);
              setActiveTab('builder');
            }}
          />
        );

      case 'studio3d':
        return (
          <Studio3DView
            currency={activeQuotation.currency}
            exchangeRate={activeQuotation.exchangeRate || 1}
            onAddConfiguredToQuote={(configured) => {
              const newItem = {
                id: createSafeId('li'),
                name: configured.name,
                sku: configured.sku,
                description: configured.description,
                quantity: configured.quantity,
                unit: configured.unit || 'Pair',
                unitMultiplier: 1,
                unitPriceLkr: configured.unitPriceLkr,
                discountPercent: 0,
                imageDataUrl: configured.imageDataUrl,
              };
              setActiveQuotation((prev) => {
                const nextPayload = {
                  ...prev.payload,
                  lineItems: [...prev.payload.lineItems, newItem],
                };
                const totals = calculateQuotationTotals(nextPayload, prev.exchangeRate);
                return {
                  ...prev,
                  payload: nextPayload,
                  grandTotal: totals.grandTotalDisplay,
                  grandTotalLkr: totals.grandTotalLkr,
                  updatedAt: new Date().toISOString(),
                };
              });
              setActiveTab('builder');
              notify(`Added ${configured.name} from 3D Studio to quotation`);
            }}
          />
        );

      case 'settings':
        return (
          <SettingsView
            profile={profile}
            isAuthenticated={isAuthenticated}
            isDark={isDark}
            onToggleTheme={() => setIsDark((d) => !d)}
            glassMode={glassMode}
            onChangeGlassMode={(mode) => {
              setGlassMode(mode);
              handleSetGlassTint(mode === 'tinted' ? 0.85 : 0.25);
            }}
            glassOpacity={glassOpacity}
            onChangeGlassOpacity={handleSetGlassOpacity}
            glassTint={glassTint}
            onChangeGlassTint={handleSetGlassTint}
            glassBlurPx={glassBlurPx}
            onChangeGlassBlurPx={handleSetGlassBlurPx}
            glassRefractionPct={glassRefractionPct}
            onChangeGlassRefractionPct={handleSetGlassRefractionPct}
            densityMode={densityMode}
            onChangeDensityMode={setDensityMode}
            pendingOfflineCount={pendingOfflineCount}
            onFlushOfflineQueue={handleFlushOfflineQueue}
            onSaveProfile={handleSaveProfile}
            onSaveDocumentDefaults={handleSaveDocumentDefaults}
            onSignOut={handleSignOut}
            onGoogleSignIn={handleGoogleSignIn}
            onExportBackupBundle={handleExportBackupBundle}
            onRestoreBackupBundle={handleRestoreBackupBundle}
            pendingAccessRequests={pendingAccessRequests}
            approvedUsers={approvedUsers}
            blockedUsers={blockedUsers}
            currentUserUid={profile.uid}
            isCurrentUserOwner={isCurrentUserOwner}
            onOpenApprovalModal={(targetUid?: string) => {
              setFocusApprovalUid(targetUid || null);
              setApprovalModalOpen(true);
            }}
            onApproveAccessRequest={handleApproveAccessRequest}
            onDeclineAccessRequest={handleDeclineAccessRequest}
            onUpdateUserRole={handleUpdateUserRole}
            onRemoveApprovedUser={handleRemoveApprovedUser}
            onBlockApprovedUser={handleBlockApprovedUser}
            onUnblockUser={handleUnblockUser}
            workspaceAuditLogs={workspaceAuditLogs}
            auditRetentionPolicy={auditRetentionPolicy}
            auditRetentionPersisted={auditRetentionPersisted}
            onSaveAuditRetentionPolicy={handleSaveAuditLogRetentionPolicy}
            onResetAuditLogsNow={handleResetWorkspaceAuditLogsNow}
          />
        );
    }
  };

  // 4. Main Authenticated / Clean Local Workspace
  return (
    <div className="min-h-screen liquid-canvas text-slate-900 dark:text-slate-100 pb-28">
      <LiquidGlassFilters refractionPct={glassRefractionPct} />
      <LiquidGlassCaret />
      {!isPrintPreview && (
        <TopHeader
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          isDark={isDark}
          onToggleTheme={() => setIsDark((d) => !d)}
          profile={profile}
          aiOpen={aiOpen}
          onToggleAi={() => setAiOpen((v) => !v)}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        />
      )}

      {/* Subtle Liquid Glass Toast */}
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[90] pointer-events-none max-w-[92vw]">
          <div
            role="status"
            className="liquid-glass-strong pointer-events-auto px-4 py-2.5 rounded-2xl inline-flex items-center gap-2 text-xs font-medium shadow-xl whitespace-nowrap"
          >
            {toast.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
            )}
            <span className="text-slate-900 dark:text-white">{toast.text}</span>
          </div>
        </div>
      )}

      {/* Non-Intrusive Liquid Glass Multi-Owner Sign-In Approval Request Banner */}
      {!isPrintPreview && isAuthenticated && isCurrentUserOwner && (
        <div className="fixed top-20 right-4 sm:right-6 z-[85] max-w-sm w-[calc(100vw-2rem)] space-y-2.5 pointer-events-none">
          <AnimatePresence mode="popLayout">
            {pendingAccessRequests.slice(0, 2).map((req, idx) => (
              <motion.div
                key={req.uid}
                layout
                initial={{ opacity: 0, scale: 0.88, y: -16 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: -12 }}
                transition={{
                  type: 'spring',
                  stiffness: 420,
                  damping: 26,
                  mass: 0.85,
                  delay: idx * 0.05,
                  opacity: { duration: 0.22, ease: [0.16, 1, 0.3, 1] },
                }}
                role="region"
                aria-label="New Sign-In Approval Request"
                className="liquid-glass-strong pointer-events-auto origin-top-right rounded-[26px] p-4 shadow-xl border border-sky-400/30 space-y-3"
              >
                <div className="flex items-start gap-2.5">
                  <motion.div
                    initial={{ scale: 0.7, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{
                      type: 'spring',
                      stiffness: 500,
                      damping: 22,
                      delay: 0.08 + idx * 0.05,
                    }}
                    className="w-8 h-8 rounded-2xl bg-sky-500/15 border border-sky-500/25 flex items-center justify-center shrink-0 mt-0.5"
                  >
                    <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  </motion.div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-display font-bold text-slate-900 dark:text-white">
                      New Sign-In Approval Request
                    </p>
                    <p className="text-[11.5px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                      {req.displayName} · {req.email}
                    </p>
                    <p className="text-[10.5px] text-emerald-700 dark:text-emerald-300 font-medium mt-0.5 truncate">
                      {req.securityDetails
                        ? `${req.securityDetails.device} · ${req.securityDetails.ipAddress} · ${req.securityDetails.location}`
                        : 'Email verification passed · One-time approval'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.015 }}
                    whileTap={{ scale: 0.97 }}
                    transition={LIQUID_BUTTON_SPRING}
                    disabled={bannerReviewingUid === req.uid}
                    onClick={async () => {
                      setBannerReviewingUid(req.uid);
                      try {
                        await handleApproveAccessRequest(req, 'member');
                      } finally {
                        setBannerReviewingUid(null);
                      }
                    }}
                    className="liquid-btn-primary flex-1 py-2 px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Approve</span>
                  </motion.button>
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.015 }}
                    whileTap={{ scale: 0.97 }}
                    transition={LIQUID_BUTTON_SPRING}
                    onClick={() => {
                      setFocusApprovalUid(req.uid);
                      setApprovalModalOpen(true);
                    }}
                    className="liquid-btn-ghost py-2 px-3 rounded-full text-xs font-semibold text-sky-700 dark:text-sky-300 cursor-pointer"
                  >
                    Details
                  </motion.button>
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.015 }}
                    whileTap={{ scale: 0.97 }}
                    transition={LIQUID_BUTTON_SPRING}
                    disabled={bannerReviewingUid === req.uid}
                    onClick={async () => {
                      setBannerReviewingUid(req.uid);
                      try {
                        await handleDeclineAccessRequest(req);
                      } finally {
                        setBannerReviewingUid(null);
                      }
                    }}
                    className="liquid-btn-ghost py-2 px-3 rounded-full text-xs font-semibold text-red-600 dark:text-red-300 flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Block</span>
                  </motion.button>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}

      <main className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-3">
        {renderWorkspaceView(activeTab)}
      </main>

      {/* Detached Floating Liquid Glass Tab Views */}
      {!isPrintPreview &&
        detachedWindows.map((win) => {
          const navMeta = NAV_ITEMS.find((item) => item.id === win.id);
          if (!navMeta) return null;
          return (
            <DetachedTabWindow
              key={win.id}
              win={win}
              title={navMeta.label}
              icon={navMeta.icon}
              onFocus={handleFocusDetachedWindow}
              onMove={handleMoveDetachedWindow}
              onReattach={handleReattachWindow}
              onMagneticHoverChange={setMagneticDockHover}
            >
              {renderWorkspaceView(win.id)}
            </DetachedTabWindow>
          );
        })}

      {!isPrintPreview && (
        <FloatingDock
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          badges={{
            quotations: quotations.length || undefined,
            catalog: items.filter((i) => !i.deleted).length || undefined,
            crm: customers.length || undefined,
          }}
          detachedTabs={detachedWindows.map((w) => w.id)}
          onDetachTab={handleDetachTab}
          magneticReattachActive={magneticDockHover}
        />
      )}

      <AiAssistantOverlay
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        activeTab={activeTab}
        activeQuotation={activeQuotation}
        quotations={quotations}
        customers={customers}
        catalogItems={items}
        presets={presets}
        onExecuteCursorAction={handleExecuteCursorAction}
      />

      {isAuthenticated && (
        <AccessApprovalModal
          open={approvalModalOpen}
          onClose={() => {
            setApprovalModalOpen(false);
            setFocusApprovalUid(null);
          }}
          currentUserUid={profile.uid}
          isCurrentUserOwner={isCurrentUserOwner}
          focusRequestUid={focusApprovalUid}
          pendingRequests={pendingAccessRequests}
          approvedUsers={approvedUsers}
          blockedUsers={blockedUsers}
          onApproveRequest={handleApproveAccessRequest}
          onDeclineRequest={handleDeclineAccessRequest}
          onUpdateUserRole={handleUpdateUserRole}
          onRemoveApprovedUser={handleRemoveApprovedUser}
          onBlockApprovedUser={handleBlockApprovedUser}
          onUnblockUser={handleUnblockUser}
        />
      )}

      <CommandPaletteModal
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        isDark={isDark}
        quotations={quotations}
        customers={customers}
        items={items}
        onNewQuotation={() => handleNewQuotation('quotation')}
        onExportPdf={() => {
          setActiveTab('builder');
          setBuilderModalTrigger('export');
        }}
        onToggleDarkMode={() => setIsDark((d) => !d)}
        onOpenSettings={() => handleSelectTab('settings')}
        onOpenAnalytics={() => handleSelectTab('analytics')}
        onSelectQuotation={(q) => {
          setActiveQuotation(q);
          setActiveTab('builder');
        }}
        onSelectCustomer={handleAutoFillCustomer}
        onSelectItem={(item) => handleAddItemToQuotation(item, 1)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WingsAppContent />
    </ErrorBoundary>
  );
}
