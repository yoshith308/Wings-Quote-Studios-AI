export const INITIAL_OWNER_EMAIL = 'yoshithvihansa9@gmail.com';

export type ApprovalRole = 'owner' | 'member';
export type AccessRequestStatus = 'pending' | 'approved' | 'declined' | 'removed';
export type VerificationChannel = 'email' | 'authenticator';

export const VERIFICATION_CHANNELS: readonly VerificationChannel[] = [
  'email',
  'authenticator',
] as const;

export interface VerificationChannelMeta {
  id: VerificationChannel;
  label: string;
  shortLabel: string;
  badgeLabel: string;
  subtitle: string;
}

export const VERIFICATION_CHANNEL_OPTIONS: readonly VerificationChannelMeta[] = [
  {
    id: 'email',
    label: 'Email Verification',
    shortLabel: 'Email',
    badgeLabel: 'Verified via Email',
    subtitle: '6-digit email code (primary) + optional one-click verification link',
  },
  {
    id: 'authenticator',
    label: 'Google Authenticator',
    shortLabel: 'Authenticator',
    badgeLabel: 'Verified via Google Authenticator',
    subtitle: 'Free TOTP QR code & 6-digit code (Google Authenticator / Authy)',
  },
] as const;

export interface VerificationChannelsStatus {
  email: {
    available: true;
    mode: 'smtp_otp' | 'firebase_email_link';
    supportsDualLink: boolean;
  };
  authenticator: {
    available: true;
    provider: 'rfc6238_totp';
    zeroSetup: true;
  };
}

export const DEFAULT_VERIFICATION_CHANNELS_STATUS: VerificationChannelsStatus = {
  email: { available: true, mode: 'firebase_email_link', supportsDualLink: false },
  authenticator: { available: true, provider: 'rfc6238_totp', zeroSetup: true },
};

export interface RequestSecurityDetails {
  ipAddress: string;
  browser: string;
  os: string;
  device: string;
  location: string;
  timezone: string;
  userAgent: string;
  verifiedAt: string;
}

export interface ApprovedUserRecord {
  uid: string;
  email: string;
  displayName: string;
  role: ApprovalRole;
  approved: boolean;
  emailOtpVerified: boolean;
  approvedBy: string;
  approvedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AccessRequestRecord {
  uid: string;
  email: string;
  displayName: string;
  status: AccessRequestStatus;
  emailOtpVerified: boolean;
  requestedAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
  blocked?: boolean;
  declineReason?: string;
  verificationChannel?: VerificationChannel;
  maskedDestination?: string;
  securityDetails?: RequestSecurityDetails;
}

export interface BlockedUserRecord {
  uid: string;
  email: string;
  displayName: string;
  blockedBy: string;
  blockedAt: string;
  reason: string;
  securityDetails?: RequestSecurityDetails;
}

export type ApprovalGateStep =
  | 'allow'
  | 'bootstrap_owner'
  | 'email_otp'
  | 'waiting_approval'
  | 'declined'
  | 'blocked';

export interface ApprovalGateInput {
  hasApprovedRecord: boolean;
  isApproved: boolean;
  isBlocked?: boolean;
  hasExistingUserProfile: boolean;
  userEmail: string;
  emailVerified: boolean;
  existingRequest?: {
    status: AccessRequestStatus;
    emailOtpVerified: boolean;
    blocked?: boolean;
  } | null;
  initialOwnerEmail?: string;
}

/**
 * Pure decision function for one-time Email 2-Step Verification + Multi-Owner Approval + Auto-Block.
 * - Blocked accounts ALWAYS resolve to 'blocked' first (pending/prior access is immediately revoked).
 * - Already approved users ALWAYS enter immediately (never asked again).
 * - Accounts explicitly removed without blocking (`status === 'removed'`) are NOT blocked and do NOT
 *   auto-bootstrap as owner; they restart cleanly at 'email_otp' to request fresh approval.
 * - Existing legacy users with a `/users/{uid}` profile (and no removal marker) or the initial owner
 *   email are automatically bootstrapped as `owner` so nobody is ever locked out.
 * - Brand-new users complete Step 1 (Email verification) -> Step 2 (Waiting for Owner Approval).
 */
export function resolveApprovalGateStep(input: ApprovalGateInput): ApprovalGateStep {
  if (input.isBlocked || input.existingRequest?.blocked) {
    return 'blocked';
  }

  if (input.hasApprovedRecord && input.isApproved) {
    return 'allow';
  }

  const normalizedEmail = String(input.userEmail || '').trim().toLowerCase();
  const ownerEmail = String(input.initialOwnerEmail || INITIAL_OWNER_EMAIL)
    .trim()
    .toLowerCase();

  if (normalizedEmail && normalizedEmail === ownerEmail && input.emailVerified) {
    return 'bootstrap_owner';
  }

  if (input.existingRequest?.status === 'removed') {
    return 'email_otp';
  }

  if (input.hasExistingUserProfile) {
    return 'bootstrap_owner';
  }

  if (input.existingRequest?.emailOtpVerified) {
    if (input.existingRequest.status === 'declined') {
      return 'declined';
    }
    if (input.existingRequest.status === 'pending') {
      return 'waiting_approval';
    }
  }

  return 'email_otp';
}

export type EmailVerificationDeliveryMode =
  | 'smtp_otp'
  | 'firebase_verified'
  | 'firebase_email_link';

/**
 * Resolves which Step 1 email verification mechanism should be used:
 * - If custom SMTP delivered the 6-digit OTP, use 'smtp_otp'.
 * - If custom SMTP is unavailable or rejected by the mail host, fall back cleanly to
 *   Firebase's built-in email verification (zero SMTP secrets required):
 *   - 'firebase_verified' if Google/Firebase already verified the email address.
 *   - 'firebase_email_link' if the user still needs to click Firebase's verification link.
 */
export function resolveEmailVerificationDeliveryMode(params: {
  smtpSucceeded: boolean;
  emailVerified: boolean;
}): EmailVerificationDeliveryMode {
  if (params.smtpSucceeded) return 'smtp_otp';
  return params.emailVerified ? 'firebase_verified' : 'firebase_email_link';
}

/**
 * Multi-owner RBAC helpers: only approved owners can review access requests,
 * promote/demote other owners, or block/unblock accounts.
 */
export function isApprovedOwnerAccount(
  approvedUsers: ApprovedUserRecord[],
  uid: string | undefined | null
): boolean {
  if (!uid) return false;
  const rec = approvedUsers.find((u) => u.uid === uid);
  return Boolean(rec && rec.approved && rec.role === 'owner');
}

export function canDemoteOwnerRole(
  approvedUsers: ApprovedUserRecord[],
  targetUid: string
): { allowed: boolean; reason?: string } {
  const owners = approvedUsers.filter((u) => u.approved && u.role === 'owner');
  if (owners.length <= 1 && owners.some((o) => o.uid === targetUid)) {
    return {
      allowed: false,
      reason: 'At least one approved workspace owner must remain active.',
    };
  }
  return { allowed: true };
}

export interface ApprovalDeepLinkState {
  isEmailVerificationReturn: boolean;
  isOwnerReviewPortal: boolean;
  targetRequestUid: string | null;
}

/**
 * Parses approval deep links from email verification redirects and owner alert emails:
 * - `?approval_portal=1` -> user returning after clicking Firebase verification email link
 * - `?review_access=1` or `?review_access=<uid>` -> owner opening approval interface directly
 */
export function parseApprovalDeepLink(search: string): ApprovalDeepLinkState {
  const params = new URLSearchParams(search || '');
  const portalFlag = params.get('approval_portal');
  const reviewVal = params.get('review_access');
  const modeVal = params.get('mode');

  const isEmailVerificationReturn =
    portalFlag === '1' || portalFlag === 'true' || modeVal === 'verifyEmail';
  const isOwnerReviewPortal = Boolean(reviewVal && reviewVal.trim().length > 0);
  const trimmedReview = (reviewVal || '').trim();
  const targetRequestUid =
    isOwnerReviewPortal &&
    trimmedReview !== '1' &&
    trimmedReview !== 'true' &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(trimmedReview)
      ? trimmedReview
      : null;

  return {
    isEmailVerificationReturn,
    isOwnerReviewPortal,
    targetRequestUid,
  };
}

export interface ClientOsHints {
  platform?: string;
  platformVersion?: string;
  mobile?: boolean;
}

/**
 * Resolves exact Windows 11 vs Windows 10 using Chromium User-Agent Client Hints
 * (`platform === 'Windows'` and major `platformVersion >= 13` => Windows 11).
 */
export function resolveClientOsFromHints(
  fallbackOs: string,
  clientHints?: ClientOsHints | null
): string {
  if (!clientHints || typeof clientHints !== 'object') return fallbackOs;
  const platform = String(clientHints.platform || '').trim();
  const rawVersion = String(clientHints.platformVersion || '').trim();
  if (!platform) return fallbackOs;

  if (platform.toLowerCase() === 'windows') {
    if (rawVersion) {
      const major = Number.parseInt(rawVersion.split('.')[0] || '', 10);
      if (Number.isFinite(major)) {
        if (major >= 13) return 'Windows 11';
        if (major >= 1) return 'Windows 10';
      }
    }
    return fallbackOs;
  }

  return fallbackOs;
}

/**
 * Dependency-free User-Agent parser used by both client fallback and server security telemetry.
 */
export function parseUserAgentSummary(
  rawUserAgent: string,
  clientHints?: ClientOsHints | null
): {
  browser: string;
  os: string;
  device: string;
} {
  const ua = String(rawUserAgent || '').trim();
  if (!ua) {
    const hintedOs = resolveClientOsFromHints('Unknown OS', clientHints);
    return {
      browser: 'Unknown Browser',
      os: hintedOs,
      device: hintedOs !== 'Unknown OS' ? `Desktop (${hintedOs})` : 'Unknown Device',
    };
  }

  let browser = 'Unknown Browser';
  const edgeMatch = ua.match(/Edg(?:A|iOS)?\/([\d.]+)/i);
  const oprMatch = ua.match(/(?:OPR|Opera)\/([\d.]+)/i);
  const chromeMatch = ua.match(/(?:Chrome|CriOS)\/([\d.]+)/i);
  const firefoxMatch = ua.match(/(?:Firefox|FxiOS)\/([\d.]+)/i);
  const safariMatch = ua.match(/Version\/([\d.]+).*Safari/i);

  if (/\bWhatsApp\b/i.test(ua)) browser = 'WhatsApp In-App Browser';
  else if (edgeMatch) browser = `Microsoft Edge ${edgeMatch[1].split('.')[0]}`;
  else if (oprMatch) browser = `Opera ${oprMatch[1].split('.')[0]}`;
  else if (chromeMatch && !/Edg|OPR/i.test(ua))
    browser = `Google Chrome ${chromeMatch[1].split('.')[0]}`;
  else if (firefoxMatch) browser = `Mozilla Firefox ${firefoxMatch[1].split('.')[0]}`;
  else if (safariMatch) browser = `Safari ${safariMatch[1].split('.')[0]}`;
  else if (/Safari/i.test(ua)) browser = 'Safari';

  let os = 'Unknown OS';
  if (/Windows NT 10\.0/i.test(ua)) os = 'Windows 10/11';
  else if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/iPhone|iPad|iPod/i.test(ua)) {
    const iosVer = ua.match(/OS (\d+[_.\d]*)/i);
    os = iosVer ? `iOS ${iosVer[1].replace(/_/g, '.').split('.')[0]}` : 'iOS';
  } else if (/Android/i.test(ua)) {
    const andVer = ua.match(/Android ([\d.]+)/i);
    os = andVer ? `Android ${andVer[1].split('.')[0]}` : 'Android';
  } else if (/Mac OS X/i.test(ua)) {
    os = 'macOS';
  } else if (/CrOS/i.test(ua)) {
    os = 'ChromeOS';
  } else if (/Linux/i.test(ua)) {
    os = 'Linux';
  }

  os = resolveClientOsFromHints(os, clientHints);

  let device = `Desktop (${os})`;
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) {
    device = `Tablet (${os})`;
  } else if (/Mobile|iPhone|iPod|Android.*Mobile/i.test(ua)) {
    device = `Mobile (${os})`;
  }

  return { browser, os, device };
}

export type FirebaseAuthActionMode =
  | 'verifyEmail'
  | 'emailToken'
  | 'resetPassword'
  | 'recoverEmail'
  | 'unknown';

export interface FirebaseAuthActionLinkState {
  isAuthActionPage: boolean;
  mode: FirebaseAuthActionMode;
  oobCode: string;
  emailToken: string;
  continueUrl: string | null;
  lang: string;
  isPreview: boolean;
}

/**
 * Sanitizes Firebase `continueUrl` query parameters to prevent open-redirect attacks.
 * Allows relative paths, same-origin URLs, or trusted AI Studio / Cloud Run deployment hosts.
 */
export function sanitizeAuthContinueUrl(
  rawUrl: string | null | undefined,
  currentOrigin: string
): string {
  const fallback = '/?approval_portal=1';
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return fallback;

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return fallback;
    }
    const normalizedCurrent = currentOrigin ? new URL(currentOrigin) : null;
    if (normalizedCurrent && parsed.origin === normalizedCurrent.origin) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}` || fallback;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host.endsWith('.ai.studio') ||
      host === 'aistudio.google.com' ||
      host.endsWith('.run.app') ||
      host.endsWith('.vercel.app') ||
      host.endsWith('.web.app') ||
      host.endsWith('.firebaseapp.com')
    ) {
      return parsed.toString();
    }
    return fallback;
  } catch {
    return fallback;
  }
}

/**
 * Detects Firebase Auth and signed dual-email verification action URLs served directly by our
 * Liquid Glass verification page:
 * - `/__/auth/action?mode=verifyEmail&oobCode=...&continueUrl=...&lang=en`
 * - `/verify-email?mode=verifyEmail&oobCode=...&continueUrl=...`
 * - `/verify-email?mode=emailToken&token=...`
 * - `/?mode=verifyEmail&oobCode=...` or `/?mode=emailToken&token=...`
 */
export function parseFirebaseAuthActionLink(
  search: string,
  pathname: string
): FirebaseAuthActionLinkState {
  const cleanPath = String(pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search || '');
  const rawMode = (params.get('mode') || '').trim();
  const oobCode = (params.get('oobCode') || '').trim();
  const emailToken = (params.get('token') || '').trim();
  const continueUrl = params.get('continueUrl');
  const lang = (params.get('lang') || 'en').trim() || 'en';
  const isPreview = params.get('preview') === '1' || params.get('preview') === 'true';

  const isDedicatedRoute = cleanPath === '/verify-email' || cleanPath === '/__/auth/action';
  const hasFirebaseActionParams =
    Boolean(oobCode) &&
    (rawMode === 'verifyEmail' || rawMode === 'resetPassword' || rawMode === 'recoverEmail');
  const hasSignedEmailTokenParams = rawMode === 'emailToken' && Boolean(emailToken);

  const mode: FirebaseAuthActionMode =
    rawMode === 'emailToken'
      ? 'emailToken'
      : rawMode === 'verifyEmail' || rawMode === 'resetPassword' || rawMode === 'recoverEmail'
        ? rawMode
        : isDedicatedRoute
          ? 'verifyEmail'
          : 'unknown';

  return {
    isAuthActionPage: isDedicatedRoute || hasFirebaseActionParams || hasSignedEmailTokenParams,
    mode,
    oobCode,
    emailToken,
    continueUrl,
    lang,
    isPreview,
  };
}

export const DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC = 60;

/**
 * Pure calculation of remaining resend cooldown seconds from a sent timestamp.
 * Returns 0 once the cooldown window has elapsed or if no valid timestamp exists.
 */
export function computeCooldownRemainingSec(
  sentAtMs: number | null | undefined,
  nowMs: number = Date.now(),
  cooldownSec: number = DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC
): number {
  if (typeof sentAtMs !== 'number' || !Number.isFinite(sentAtMs) || sentAtMs <= 0) {
    return 0;
  }
  const safeCooldown = Math.max(1, Math.floor(cooldownSec));
  const elapsedMs = nowMs - sentAtMs;
  if (elapsedMs < 0) {
    return safeCooldown;
  }
  const remainingMs = safeCooldown * 1000 - elapsedMs;
  if (remainingMs <= 0) return 0;
  return Math.min(safeCooldown, Math.ceil(remainingMs / 1000));
}

/**
 * Formats countdown seconds into a crisp readable timer (e.g., "0:45" or "1:00").
 */
export function formatCountdownTimer(seconds: number): string {
  const safe = Math.max(0, Math.ceil(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export type ChannelCooldownMap = Record<VerificationChannel, number>;

export function createInitialChannelCooldowns(initialValue = 0): ChannelCooldownMap {
  const safe = Math.max(0, Math.floor(Number.isFinite(initialValue) ? initialValue : 0));
  return {
    email: safe,
    authenticator: safe,
  };
}

export function setChannelCooldownValue(
  prev: ChannelCooldownMap,
  channel: VerificationChannel,
  seconds: number
): ChannelCooldownMap {
  const safeSec = Math.max(0, Math.ceil(Number.isFinite(seconds) ? seconds : 0));
  return {
    ...prev,
    [channel]: safeSec,
  };
}

export function tickChannelCooldowns(prev: ChannelCooldownMap): ChannelCooldownMap {
  const nextEmail = prev.email <= 1 ? 0 : prev.email - 1;
  const nextAuth = prev.authenticator <= 1 ? 0 : prev.authenticator - 1;
  if (nextEmail === prev.email && nextAuth === prev.authenticator) {
    return prev;
  }
  return {
    email: nextEmail,
    authenticator: nextAuth,
  };
}

export function isValidVerificationChannel(val: unknown): val is VerificationChannel {
  return val === 'email' || val === 'authenticator';
}

export function formatVerificationChannelBadge(
  channel?: VerificationChannel | null,
  maskedDestination?: string | null
): { label: string; detail: string | null } {
  const normalized: VerificationChannel = isValidVerificationChannel(channel) ? channel : 'email';
  const found = VERIFICATION_CHANNEL_OPTIONS.find((opt) => opt.id === normalized);
  const label = found ? found.badgeLabel : 'Verified via Email';
  const cleanDetail = typeof maskedDestination === 'string' ? maskedDestination.trim() : '';
  return {
    label,
    detail: cleanDetail ? cleanDetail.slice(0, 120) : null,
  };
}

/**
 * Extracts the first 6-digit verification code from raw clipboard text,
 * tolerating spaces, tabs, newlines, hyphens, or surrounding email text.
 */
export function extractSixDigitOtp(raw: string | null | undefined): string {
  const text = String(raw || '');
  if (!text) return '';
  const compact = text.replace(/[\s-]+/g, '');
  const groupedMatch = compact.match(/\d{6}/);
  if (groupedMatch) return groupedMatch[0];
  return text.replace(/\D/g, '').slice(0, 6);
}

export const AUTH_SYNC_CHANNEL_NAME = 'wings-auth-sync';
export const AUTH_SYNC_STORAGE_KEY = 'wings_auth_sync_event_v1';

export interface CrossTabEmailVerifiedEvent {
  type: 'wings_email_verified';
  uid: string;
  email?: string;
  verifiedAt: string;
  nonce: string;
}

export function parseCrossTabEmailVerifiedEvent(
  raw: unknown
): CrossTabEmailVerifiedEvent | null {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;
  const candidate = obj as Record<string, unknown>;
  if (candidate.type !== 'wings_email_verified') return null;
  const uid = typeof candidate.uid === 'string' ? candidate.uid.trim() : '';
  if (!uid) return null;
  const email =
    typeof candidate.email === 'string' && candidate.email.trim()
      ? candidate.email.trim().slice(0, 180)
      : undefined;
  const verifiedAt =
    typeof candidate.verifiedAt === 'string' && candidate.verifiedAt.trim()
      ? candidate.verifiedAt.trim()
      : new Date().toISOString();
  const nonce =
    typeof candidate.nonce === 'string' && candidate.nonce.trim()
      ? candidate.nonce.trim()
      : `${uid}:${verifiedAt}`;
  return {
    type: 'wings_email_verified',
    uid,
    ...(email ? { email } : {}),
    verifiedAt,
    nonce,
  };
}

/**
 * Broadcasts email verification completion across same-origin tabs using
 * BroadcastChannel('wings-auth-sync') plus a localStorage storage-event fallback.
 */
export function broadcastEmailVerifiedAcrossTabs(payload: {
  uid: string;
  email?: string;
  verifiedAt?: string;
}): void {
  const uid = String(payload.uid || '').trim();
  if (!uid || typeof window === 'undefined') return;

  const event: CrossTabEmailVerifiedEvent = {
    type: 'wings_email_verified',
    uid,
    ...(payload.email ? { email: String(payload.email).trim().slice(0, 180) } : {}),
    verifiedAt: payload.verifiedAt || new Date().toISOString(),
    nonce: `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
  };

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(AUTH_SYNC_CHANNEL_NAME);
      channel.postMessage(event);
      channel.close();
    }
  } catch {
    // Ignore restricted contexts where BroadcastChannel is unavailable
  }

  try {
    window.localStorage.setItem(AUTH_SYNC_STORAGE_KEY, JSON.stringify(event));
  } catch {
    // Ignore storage quota or sandboxed iframe restrictions
  }
}

/**
 * Subscribes to cross-tab email verification completion broadcasts for a specific UID.
 */
export function subscribeEmailVerifiedAcrossTabs(
  expectedUid: string,
  onVerified: (event: CrossTabEmailVerifiedEvent) => void
): () => void {
  const cleanUid = String(expectedUid || '').trim();
  if (!cleanUid || typeof window === 'undefined') {
    return () => undefined;
  }

  let handled = false;
  const dispatchIfMatch = (raw: unknown) => {
    if (handled) return;
    const parsed = parseCrossTabEmailVerifiedEvent(raw);
    if (!parsed || parsed.uid !== cleanUid) return;
    handled = true;
    onVerified(parsed);
  };

  let channel: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(AUTH_SYNC_CHANNEL_NAME);
      channel.onmessage = (ev: MessageEvent) => {
        dispatchIfMatch(ev.data);
      };
    }
  } catch {
    channel = null;
  }

  const handleStorage = (ev: StorageEvent) => {
    if (ev.key !== AUTH_SYNC_STORAGE_KEY || !ev.newValue) return;
    dispatchIfMatch(ev.newValue);
  };

  try {
    window.addEventListener('storage', handleStorage);
  } catch {
    // Ignore restricted contexts
  }

  return () => {
    try {
      channel?.close();
    } catch {
      // Ignore
    }
    try {
      window.removeEventListener('storage', handleStorage);
    } catch {
      // Ignore
    }
  };
}





