export const INITIAL_OWNER_EMAIL = 'yoshithvihansa9@gmail.com';

export type ApprovalRole = 'owner' | 'member';
export type AccessRequestStatus = 'pending' | 'approved' | 'declined' | 'removed';
export type VerificationChannel = 'email' | 'sms' | 'phone_call' | 'whatsapp';

export const VERIFICATION_CHANNELS: readonly VerificationChannel[] = [
  'email',
  'sms',
  'phone_call',
  'whatsapp',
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
    label: 'Code via Email',
    shortLabel: 'Email',
    badgeLabel: 'Verified via Email',
    subtitle: 'Automatic Firebase link or 6-digit email code',
  },
  {
    id: 'sms',
    label: 'Code via SMS',
    shortLabel: 'SMS',
    badgeLabel: 'Verified via SMS',
    subtitle: '6-digit text via Firebase Phone Auth',
  },
  {
    id: 'phone_call',
    label: 'Code via Phone Call',
    shortLabel: 'Phone Call',
    badgeLabel: 'Verified via Phone Call',
    subtitle: 'Automated voice call code playback',
  },
  {
    id: 'whatsapp',
    label: 'Code via WhatsApp',
    shortLabel: 'WhatsApp',
    badgeLabel: 'Verified via WhatsApp',
    subtitle: 'Instant WhatsApp verification handshake',
  },
] as const;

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

/**
 * Dependency-free User-Agent parser used by both client fallback and server security telemetry.
 */
export function parseUserAgentSummary(rawUserAgent: string): {
  browser: string;
  os: string;
  device: string;
} {
  const ua = String(rawUserAgent || '').trim();
  if (!ua) {
    return { browser: 'Unknown Browser', os: 'Unknown OS', device: 'Unknown Device' };
  }

  let browser = 'Unknown Browser';
  const edgeMatch = ua.match(/Edg(?:A|iOS)?\/([\d.]+)/i);
  const oprMatch = ua.match(/(?:OPR|Opera)\/([\d.]+)/i);
  const chromeMatch = ua.match(/(?:Chrome|CriOS)\/([\d.]+)/i);
  const firefoxMatch = ua.match(/(?:Firefox|FxiOS)\/([\d.]+)/i);
  const safariMatch = ua.match(/Version\/([\d.]+).*Safari/i);

  if (edgeMatch) browser = `Microsoft Edge ${edgeMatch[1].split('.')[0]}`;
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

  let device = `Desktop (${os})`;
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) {
    device = `Tablet (${os})`;
  } else if (/Mobile|iPhone|iPod|Android.*Mobile/i.test(ua)) {
    device = `Mobile (${os})`;
  }

  return { browser, os, device };
}

export type FirebaseAuthActionMode = 'verifyEmail' | 'resetPassword' | 'recoverEmail' | 'unknown';

export interface FirebaseAuthActionLinkState {
  isAuthActionPage: boolean;
  mode: FirebaseAuthActionMode;
  oobCode: string;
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
 * Detects Firebase Auth email action URLs served directly by our Liquid Glass verification page:
 * - `/__/auth/action?mode=verifyEmail&oobCode=...&continueUrl=...&lang=en`
 * - `/verify-email?mode=verifyEmail&oobCode=...&continueUrl=...`
 * - `/?mode=verifyEmail&oobCode=...`
 */
export function parseFirebaseAuthActionLink(
  search: string,
  pathname: string
): FirebaseAuthActionLinkState {
  const cleanPath = String(pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search || '');
  const rawMode = (params.get('mode') || '').trim();
  const oobCode = (params.get('oobCode') || '').trim();
  const continueUrl = params.get('continueUrl');
  const lang = (params.get('lang') || 'en').trim() || 'en';
  const isPreview = params.get('preview') === '1' || params.get('preview') === 'true';

  const isDedicatedRoute = cleanPath === '/verify-email' || cleanPath === '/__/auth/action';
  const hasActionParams =
    Boolean(oobCode) &&
    (rawMode === 'verifyEmail' || rawMode === 'resetPassword' || rawMode === 'recoverEmail');

  const mode: FirebaseAuthActionMode =
    rawMode === 'verifyEmail' || rawMode === 'resetPassword' || rawMode === 'recoverEmail'
      ? rawMode
      : isDedicatedRoute
        ? 'verifyEmail'
        : 'unknown';

  return {
    isAuthActionPage: isDedicatedRoute || hasActionParams,
    mode,
    oobCode,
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

export type NonEmailVerificationChannel = 'sms' | 'phone_call' | 'whatsapp';
export type ChannelCooldownMap = Record<NonEmailVerificationChannel, number>;

export function createInitialChannelCooldowns(initialValue = 0): ChannelCooldownMap {
  const safe = Math.max(0, Math.floor(Number.isFinite(initialValue) ? initialValue : 0));
  return {
    sms: safe,
    phone_call: safe,
    whatsapp: safe,
  };
}

export function setChannelCooldownValue(
  prev: ChannelCooldownMap,
  channel: NonEmailVerificationChannel,
  seconds: number
): ChannelCooldownMap {
  const safeSec = Math.max(0, Math.ceil(Number.isFinite(seconds) ? seconds : 0));
  return {
    ...prev,
    [channel]: safeSec,
  };
}

export function tickChannelCooldowns(prev: ChannelCooldownMap): ChannelCooldownMap {
  const nextSms = prev.sms <= 1 ? 0 : prev.sms - 1;
  const nextCall = prev.phone_call <= 1 ? 0 : prev.phone_call - 1;
  const nextWa = prev.whatsapp <= 1 ? 0 : prev.whatsapp - 1;
  if (nextSms === prev.sms && nextCall === prev.phone_call && nextWa === prev.whatsapp) {
    return prev;
  }
  return {
    sms: nextSms,
    phone_call: nextCall,
    whatsapp: nextWa,
  };
}

export function isValidVerificationChannel(val: unknown): val is VerificationChannel {
  return val === 'email' || val === 'sms' || val === 'phone_call' || val === 'whatsapp';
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
 * Formats a 6-digit security code for crystal-clear digit-by-digit Web Speech API voice playback.
 */
export function formatSpokenVerificationCode(code: string): string {
  const digits = String(code || '')
    .replace(/\D/g, '')
    .slice(0, 6);
  if (digits.length !== 6) return '';
  const spoken = digits.split('').join(', ');
  return `Wings Enterprises one-time security verification code: ${spoken}. Repeating your 6-digit code: ${spoken}.`;
}

/**
 * Builds a strict, sanitized https://wa.me/<digits>?text=... verification handshake URL.
 * Rejects non-digit phone schemes to prevent open-redirect or script injection.
 */
export function buildWhatsAppVerificationUrl(
  phoneNumber: string,
  code: string,
  accountEmail?: string
): string {
  const digits = String(phoneNumber || '').replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) {
    return '';
  }
  const cleanCode = String(code || '')
    .replace(/\D/g, '')
    .slice(0, 6);
  if (cleanCode.length !== 6) {
    return '';
  }
  const safeEmail = String(accountEmail || '').trim().slice(0, 120);
  const messageLines = [
    `Wings Quote Studio · 2-Step Verification`,
    `Verification Code: ${cleanCode}`,
    ...(safeEmail ? [`Account: ${safeEmail}`] : []),
    `Valid for 10 minutes. Enter this 6-digit code in the Wings portal to complete Step 1 verification.`,
  ];
  return `https://wa.me/${digits}?text=${encodeURIComponent(messageLines.join('\n'))}`;
}



