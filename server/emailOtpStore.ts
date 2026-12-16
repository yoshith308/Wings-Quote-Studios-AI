import crypto from 'crypto';
import {
  formatVerificationChannelBadge,
  isValidVerificationChannel,
  parseUserAgentSummary,
  type VerificationChannel,
} from '../src/utils/accessApproval.js';

export const EMAIL_OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const EMAIL_OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
export const EMAIL_OTP_MAX_ATTEMPTS = 5;

export interface StoredEmailOtpRecord {
  uid: string;
  email: string;
  codeHash: string;
  salt: string;
  createdAt: number;
  expiresAt: number;
  attempts: number;
  maxAttempts: number;
  pairedLinkDigest?: string;
}

export type IssueOtpResult =
  | {
      ok: true;
      code: string;
      codeHash: string;
      salt: string;
      expiresAt: number;
      cooldownSec: number;
    }
  | { ok: false; retryAfterSec: number; error: string };

export type VerifyOtpResult =
  | { ok: true; verifiedAt: string; maskedDestination?: string }
  | { ok: false; status: number; error: string; remainingAttempts?: number };

export function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function hashEmailOtp(uid: string, code: string, salt: string): string {
  return crypto
    .createHash('sha256')
    .update(`wings_email_otp_v1:${uid}:${salt}:${code}`)
    .digest('hex');
}

export function verifyEmailOtpHash(
  uid: string,
  candidateCode: string,
  expectedHash: string,
  salt: string
): boolean {
  const normalized = String(candidateCode || '').trim();
  if (!/^\d{6}$/.test(normalized) || !expectedHash || !salt) {
    return false;
  }
  const actualHash = hashEmailOtp(uid, normalized, salt);
  const bufA = Buffer.from(actualHash, 'hex');
  const bufB = Buffer.from(expectedHash, 'hex');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export class EmailOtpStore {
  private readonly records = new Map<string, StoredEmailOtpRecord>();
  private readonly consumedTokenDigests = new Map<string, number>();
  private readonly statelessFailureWindows = new Map<
    string,
    { count: number; resetAt: number }
  >();

  public issue(
    uid: string,
    email: string,
    nowMs = Date.now(),
    codeGenerator: () => string = () => String(crypto.randomInt(100000, 1000000))
  ): IssueOtpResult {
    this.pruneExpired(nowMs);
    const existing = this.records.get(uid);
    if (existing) {
      const elapsed = nowMs - existing.createdAt;
      if (elapsed < EMAIL_OTP_RESEND_COOLDOWN_MS) {
        const retryAfterSec = Math.max(
          1,
          Math.ceil((EMAIL_OTP_RESEND_COOLDOWN_MS - elapsed) / 1000)
        );
        return {
          ok: false,
          retryAfterSec,
          error: `Please wait ${retryAfterSec}s before requesting a new verification code.`,
        };
      }
    }

    const code = codeGenerator();
    const salt = crypto.randomBytes(16).toString('hex');
    const codeHash = hashEmailOtp(uid, code, salt);
    const expiresAt = nowMs + EMAIL_OTP_TTL_MS;

    this.records.set(uid, {
      uid,
      email: email.trim().toLowerCase(),
      codeHash,
      salt,
      createdAt: nowMs,
      expiresAt,
      attempts: 0,
      maxAttempts: EMAIL_OTP_MAX_ATTEMPTS,
    });

    return {
      ok: true,
      code,
      codeHash,
      salt,
      expiresAt,
      cooldownSec: Math.round(EMAIL_OTP_RESEND_COOLDOWN_MS / 1000),
    };
  }

  public revoke(uid: string): void {
    this.records.delete(uid);
    this.statelessFailureWindows.delete(uid);
  }

  public revokeAllForUid(uid: string): void {
    const cleanUid = String(uid || '').trim();
    if (!cleanUid) return;
    const keys = [cleanUid, `${cleanUid}:email`, `${cleanUid}:authenticator`];
    for (const k of keys) {
      const rec = this.records.get(k);
      if (rec?.pairedLinkDigest) {
        this.consumedTokenDigests.set(
          rec.pairedLinkDigest,
          Math.max(Date.now() + 60_000, rec.expiresAt)
        );
      }
      this.records.delete(k);
      this.statelessFailureWindows.delete(k);
    }
  }

  public attachPairedLinkToken(uid: string, rawLinkToken: string): void {
    const rec = this.records.get(uid);
    const trimmed = String(rawLinkToken || '').trim();
    if (!rec || !trimmed) return;
    rec.pairedLinkDigest = crypto.createHash('sha256').update(trimmed).digest('hex');
  }

  public verify(uid: string, candidateCode: string, nowMs = Date.now()): VerifyOtpResult {
    this.pruneExpired(nowMs);
    const record = this.records.get(uid);
    if (!record) {
      return {
        ok: false,
        status: 400,
        error: 'No active verification code found. Please send a new 6-digit code.',
      };
    }

    if (record.expiresAt <= nowMs) {
      this.records.delete(uid);
      return {
        ok: false,
        status: 400,
        error: 'This verification code has expired. Please request a fresh 6-digit code.',
      };
    }

    if (record.attempts >= record.maxAttempts) {
      this.records.delete(uid);
      return {
        ok: false,
        status: 429,
        error: 'Maximum verification attempts reached. Please request a new 6-digit code.',
      };
    }

    const normalized = String(candidateCode || '').trim();
    if (!/^\d{6}$/.test(normalized)) {
      return {
        ok: false,
        status: 400,
        error: 'Please enter the exact 6-digit verification code.',
      };
    }

    const matches = verifyEmailOtpHash(uid, normalized, record.codeHash, record.salt);
    if (!matches) {
      record.attempts += 1;
      const remaining = Math.max(0, record.maxAttempts - record.attempts);
      if (remaining === 0) {
        this.records.delete(uid);
        return {
          ok: false,
          status: 429,
          remainingAttempts: 0,
          error: 'Too many incorrect codes. Please request a new 6-digit code.',
        };
      }
      return {
        ok: false,
        status: 400,
        remainingAttempts: remaining,
        error: `Incorrect verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
      };
    }

    if (record.pairedLinkDigest) {
      this.consumedTokenDigests.set(
        record.pairedLinkDigest,
        Math.max(nowMs + 60_000, record.expiresAt)
      );
    }
    this.records.delete(uid);
    return {
      ok: true,
      verifiedAt: new Date(nowMs).toISOString(),
    };
  }

  public verifyChallengeTokenFallback(params: {
    token: string;
    uid: string;
    email: string;
    candidateCode: string;
    secret: string;
    expectedChannel?: VerificationChannel;
    nowMs?: number;
  }): VerifyOtpResult {
    const nowMs = params.nowMs ?? Date.now();
    this.pruneStatelessGuards(nowMs);

    const normalizedUid = String(params.uid || '').trim();
    const channelScope = params.expectedChannel || 'email';
    const failKey = `${normalizedUid}:${channelScope}`;
    const rawToken = String(params.token || '').trim();
    if (!rawToken) {
      return {
        ok: false,
        status: 400,
        error: 'No active verification code found. Please send a new 6-digit code.',
      };
    }

    const tokenDigest = crypto.createHash('sha256').update(rawToken).digest('hex');
    const consumedUntil = this.consumedTokenDigests.get(tokenDigest);
    if (typeof consumedUntil === 'number' && consumedUntil > nowMs) {
      return {
        ok: false,
        status: 400,
        error: 'This verification code has already been used. Please request a fresh 6-digit code.',
      };
    }

    const failWindow = this.statelessFailureWindows.get(failKey);
    if (failWindow && failWindow.resetAt > nowMs && failWindow.count >= EMAIL_OTP_MAX_ATTEMPTS) {
      return {
        ok: false,
        status: 429,
        remainingAttempts: 0,
        error: 'Too many incorrect verification attempts. Please request a new 6-digit code.',
      };
    }

    const result = verifyOtpChallengeToken({ ...params, nowMs });
    if (!result.ok) {
      const current =
        failWindow && failWindow.resetAt > nowMs
          ? failWindow
          : { count: 0, resetAt: nowMs + EMAIL_OTP_TTL_MS };
      current.count += 1;
      this.statelessFailureWindows.set(failKey, current);
      const remaining = Math.max(0, EMAIL_OTP_MAX_ATTEMPTS - current.count);
      if (remaining === 0) {
        return {
          ok: false,
          status: 429,
          remainingAttempts: 0,
          error: 'Too many incorrect verification attempts. Please request a new 6-digit code.',
        };
      }
      return {
        ...result,
        remainingAttempts: remaining,
      };
    }

    // Extract expiry from verified token payload so the digest stays blocked at least until token expiry
    let tokenExp = nowMs + EMAIL_OTP_TTL_MS;
    try {
      const dotIdx = rawToken.indexOf('.');
      if (dotIdx > 0) {
        const parsed = JSON.parse(
          Buffer.from(rawToken.slice(0, dotIdx), 'base64url').toString('utf8')
        ) as { exp?: unknown };
        if (typeof parsed.exp === 'number' && Number.isFinite(parsed.exp)) {
          tokenExp = Math.max(nowMs + 60_000, Math.min(parsed.exp, nowMs + EMAIL_OTP_TTL_MS * 2));
        }
      }
    } catch {
      // Fallback to default TTL window
    }

    this.consumedTokenDigests.set(tokenDigest, tokenExp);
    this.statelessFailureWindows.delete(failKey);
    return result;
  }

  public markChallengeTokenConsumed(rawToken: string | undefined | null, nowMs = Date.now()): void {
    const trimmed = String(rawToken || '').trim();
    if (!trimmed) return;
    this.pruneStatelessGuards(nowMs);
    const tokenDigest = crypto.createHash('sha256').update(trimmed).digest('hex');
    let tokenExp = nowMs + EMAIL_OTP_TTL_MS;
    try {
      const dotIdx = trimmed.indexOf('.');
      if (dotIdx > 0) {
        const parsed = JSON.parse(
          Buffer.from(trimmed.slice(0, dotIdx), 'base64url').toString('utf8')
        ) as { exp?: unknown };
        if (typeof parsed.exp === 'number' && Number.isFinite(parsed.exp)) {
          tokenExp = Math.max(nowMs + 60_000, Math.min(parsed.exp, nowMs + EMAIL_OTP_TTL_MS * 2));
        }
      }
    } catch {
      // Fallback to default TTL window
    }
    this.consumedTokenDigests.set(tokenDigest, tokenExp);
  }

  public verifyEmailLinkTokenOnce(params: {
    token: string;
    uid: string;
    email: string;
    secret: string;
    nowMs?: number;
  }): VerifyOtpResult {
    const nowMs = params.nowMs ?? Date.now();
    this.pruneStatelessGuards(nowMs);
    const rawToken = String(params.token || '').trim();
    if (!rawToken) {
      return {
        ok: false,
        status: 400,
        error: 'Verification link token is missing. Enter your 6-digit code or request a new email.',
      };
    }

    const tokenDigest = crypto.createHash('sha256').update(rawToken).digest('hex');
    const consumedUntil = this.consumedTokenDigests.get(tokenDigest);
    if (typeof consumedUntil === 'number' && consumedUntil > nowMs) {
      return {
        ok: false,
        status: 400,
        error: 'This email verification link has already been used. Return to the approval portal or request a fresh email.',
      };
    }

    const verified = verifyEmailLinkToken({
      token: rawToken,
      uid: params.uid,
      email: params.email,
      secret: params.secret,
      nowMs,
    });
    if (!verified.ok) {
      return verified;
    }

    const consumeUntil = Math.max(
      nowMs + 60_000,
      Math.min(verified.expiresAt, nowMs + EMAIL_OTP_TTL_MS * 2)
    );
    this.consumedTokenDigests.set(tokenDigest, consumeUntil);
    // Invalidate any paired in-memory 6-digit code for this UID so neither can be replayed
    this.revoke(params.uid);

    return {
      ok: true,
      verifiedAt: verified.verifiedAt,
      maskedDestination: verified.email,
    };
  }

  public getRecordForDebug(uid: string): StoredEmailOtpRecord | undefined {
    return this.records.get(uid);
  }

  private pruneExpired(nowMs: number): void {
    if (this.records.size < 250) return;
    for (const [k, rec] of this.records.entries()) {
      if (rec.expiresAt <= nowMs) {
        this.records.delete(k);
      }
    }
  }

  private pruneStatelessGuards(nowMs: number): void {
    if (this.consumedTokenDigests.size >= 250) {
      for (const [digest, exp] of this.consumedTokenDigests.entries()) {
        if (exp <= nowMs) {
          this.consumedTokenDigests.delete(digest);
        }
      }
    }
    if (this.statelessFailureWindows.size >= 250) {
      for (const [uid, entry] of this.statelessFailureWindows.entries()) {
        if (entry.resetAt <= nowMs) {
          this.statelessFailureWindows.delete(uid);
        }
      }
    }
  }
}

export interface OtpChallengeTokenPayload {
  uid: string;
  email: string;
  codeHash: string;
  salt: string;
  exp: number;
  channel?: VerificationChannel;
  maskedDestination?: string;
}

function signOtpTokenPayload(encodedPayload: string, secret: string): string {
  return crypto
    .createHmac('sha256', `wings_otp_token_v1:${secret}`)
    .update(encodedPayload)
    .digest('base64url');
}

/**
 * Creates a stateless HMAC-SHA256 signed OTP challenge token containing ONLY the salted SHA-256 hash
 * (never the plaintext 6-digit code) bound to UID, email, and verification channel so verification
 * succeeds cleanly across Vercel serverless cold starts and cannot be replayed across channels.
 */
export function createOtpChallengeToken(params: {
  uid: string;
  email: string;
  codeHash: string;
  salt: string;
  expiresAt: number;
  secret: string;
  channel?: VerificationChannel;
  maskedDestination?: string;
}): string {
  const payload: OtpChallengeTokenPayload = {
    uid: String(params.uid || '').trim(),
    email: String(params.email || '').trim().toLowerCase(),
    codeHash: String(params.codeHash || '').trim(),
    salt: String(params.salt || '').trim(),
    exp: Number(params.expiresAt) || 0,
    ...(params.channel ? { channel: params.channel } : {}),
    ...(params.maskedDestination
      ? { maskedDestination: String(params.maskedDestination).trim().slice(0, 120) }
      : {}),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signOtpTokenPayload(encoded, params.secret);
  return `${encoded}.${sig}`;
}

/**
 * Timing-safe stateless fallback verifier for `otpChallengeToken` when a serverless instance
 * does not have the in-memory `EmailOtpStore` record.
 */
export function verifyOtpChallengeToken(params: {
  token: string;
  uid: string;
  email: string;
  candidateCode: string;
  secret: string;
  expectedChannel?: VerificationChannel;
  nowMs?: number;
}): VerifyOtpResult {
  const nowMs = params.nowMs ?? Date.now();
  const rawToken = String(params.token || '').trim();
  const dotIdx = rawToken.indexOf('.');
  if (dotIdx <= 0 || dotIdx === rawToken.length - 1 || rawToken.length > 2048) {
    return {
      ok: false,
      status: 400,
      error: 'No active verification code found. Please send a new 6-digit code.',
    };
  }

  const encoded = rawToken.slice(0, dotIdx);
  const receivedSig = rawToken.slice(dotIdx + 1);
  const expectedSig = signOtpTokenPayload(encoded, params.secret);
  const sigBufA = Buffer.from(receivedSig, 'utf8');
  const sigBufB = Buffer.from(expectedSig, 'utf8');
  if (sigBufA.length !== sigBufB.length || !crypto.timingSafeEqual(sigBufA, sigBufB)) {
    return {
      ok: false,
      status: 400,
      error: 'Verification session is invalid. Please request a fresh 6-digit code.',
    };
  }

  let payload: Partial<OtpChallengeTokenPayload>;
  try {
    payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as Partial<OtpChallengeTokenPayload>;
  } catch {
    return {
      ok: false,
      status: 400,
      error: 'Verification session is corrupted. Please request a fresh 6-digit code.',
    };
  }

  const normalizedUid = String(params.uid || '').trim();
  const normalizedEmail = String(params.email || '').trim().toLowerCase();
  if (
    payload.uid !== normalizedUid ||
    String(payload.email || '').trim().toLowerCase() !== normalizedEmail
  ) {
    return {
      ok: false,
      status: 403,
      error: 'Verification code does not match the signed-in account.',
    };
  }

  const tokenChannel: VerificationChannel = isValidVerificationChannel(payload.channel)
    ? payload.channel
    : 'email';
  const expectedChannel: VerificationChannel = params.expectedChannel || 'email';
  if (tokenChannel !== expectedChannel) {
    return {
      ok: false,
      status: 403,
      error:
        'Verification code was issued for a different verification channel. Please request a fresh 6-digit code.',
    };
  }

  if (typeof payload.exp !== 'number' || payload.exp <= nowMs) {
    return {
      ok: false,
      status: 400,
      error: 'This verification code has expired. Please request a fresh 6-digit code.',
    };
  }

  const normalizedCode = String(params.candidateCode || '').trim();
  if (!/^\d{6}$/.test(normalizedCode)) {
    return {
      ok: false,
      status: 400,
      error: 'Please enter the exact 6-digit verification code.',
    };
  }

  const hashScopeKey =
    tokenChannel === 'email' && !payload.channel
      ? normalizedUid
      : payload.channel && payload.channel !== 'email'
        ? `${normalizedUid}:${tokenChannel}`
        : normalizedUid;

  const hashMatches =
    Boolean(payload.codeHash && payload.salt) &&
    (verifyEmailOtpHash(hashScopeKey, normalizedCode, payload.codeHash!, payload.salt!) ||
      (hashScopeKey !== normalizedUid &&
        verifyEmailOtpHash(normalizedUid, normalizedCode, payload.codeHash!, payload.salt!)));

  if (!hashMatches) {
    return {
      ok: false,
      status: 400,
      error: 'Incorrect verification code. Please double-check the 6-digit code and try again.',
    };
  }

  return {
    ok: true,
    verifiedAt: new Date(nowMs).toISOString(),
    ...(typeof payload.maskedDestination === 'string' && payload.maskedDestination.trim()
      ? { maskedDestination: payload.maskedDestination.trim().slice(0, 120) }
      : {}),
  };
}

export interface EmailLinkTokenPayload {
  v: 1;
  purpose: 'email_link';
  uid: string;
  email: string;
  nonce: string;
  exp: number;
}

function signEmailLinkPayload(encodedPayload: string, secret: string): string {
  return crypto
    .createHmac('sha256', `wings_email_link_v1:${secret}`)
    .update(encodedPayload)
    .digest('base64url');
}

/**
 * Creates a signed, single-use, 10-minute email verification link token bound strictly
 * to the requesting UID and normalized email address (never contains the 6-digit OTP).
 */
export function createEmailLinkToken(params: {
  uid: string;
  email: string;
  expiresAt: number;
  secret: string;
  nonce?: string;
}): string {
  const payload: EmailLinkTokenPayload = {
    v: 1,
    purpose: 'email_link',
    uid: String(params.uid || '').trim(),
    email: String(params.email || '').trim().toLowerCase(),
    nonce: (params.nonce || crypto.randomBytes(16).toString('hex')).trim(),
    exp: Number(params.expiresAt) || 0,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signEmailLinkPayload(encoded, params.secret);
  return `v1.${encoded}.${sig}`;
}

export type VerifyEmailLinkTokenResult =
  | { ok: true; verifiedAt: string; email: string; nonce: string; expiresAt: number }
  | { ok: false; status: number; error: string };

export function verifyEmailLinkToken(params: {
  token: string;
  uid: string;
  email: string;
  secret: string;
  nowMs?: number;
}): VerifyEmailLinkTokenResult {
  const nowMs = params.nowMs ?? Date.now();
  const raw = String(params.token || '').trim();
  if (!raw || raw.length > 2048) {
    return {
      ok: false,
      status: 400,
      error: 'Verification link is invalid. Please enter the 6-digit code or request a new email.',
    };
  }
  const parts = raw.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1' || !parts[1] || !parts[2]) {
    return {
      ok: false,
      status: 400,
      error: 'Verification link format is invalid. Please request a fresh verification email.',
    };
  }

  const [, encoded, receivedSig] = parts;
  const expectedSig = signEmailLinkPayload(encoded, params.secret);
  const sigA = Buffer.from(receivedSig, 'utf8');
  const sigB = Buffer.from(expectedSig, 'utf8');
  if (sigA.length !== sigB.length || !crypto.timingSafeEqual(sigA, sigB)) {
    return {
      ok: false,
      status: 400,
      error: 'Verification link signature is invalid. Please request a fresh verification email.',
    };
  }

  let payload: Partial<EmailLinkTokenPayload>;
  try {
    payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as Partial<EmailLinkTokenPayload>;
  } catch {
    return {
      ok: false,
      status: 400,
      error: 'Verification link payload could not be read. Please request a fresh email.',
    };
  }

  if (payload.v !== 1 || payload.purpose !== 'email_link' || typeof payload.nonce !== 'string') {
    return {
      ok: false,
      status: 400,
      error: 'Verification link is invalid. Please request a fresh verification email.',
    };
  }

  const normalizedUid = String(params.uid || '').trim();
  const normalizedEmail = String(params.email || '').trim().toLowerCase();
  if (
    payload.uid !== normalizedUid ||
    String(payload.email || '').trim().toLowerCase() !== normalizedEmail
  ) {
    return {
      ok: false,
      status: 403,
      error:
        'This verification link belongs to a different account. Sign in with the matching email address or enter the 6-digit code.',
    };
  }

  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= nowMs) {
    return {
      ok: false,
      status: 400,
      error: 'This verification link has expired (10-minute limit). Please request a new email.',
    };
  }

  return {
    ok: true,
    verifiedAt: new Date(nowMs).toISOString(),
    email: normalizedEmail,
    nonce: payload.nonce,
    expiresAt: payload.exp,
  };
}

export function buildEmailOtpMessage(params: {
  code: string;
  recipientName: string;
  appName?: string;
  verificationLinkUrl?: string;
}): { subject: string; text: string; html: string } {
  const appName = params.appName || 'Wings Quote Studio';
  const safeName = escapeHtml(params.recipientName || 'there');
  const safeCode = escapeHtml(params.code);
  const safeApp = escapeHtml(appName);
  const rawLinkUrl = typeof params.verificationLinkUrl === 'string' ? params.verificationLinkUrl.trim() : '';
  const hasValidLink = /^https?:\/\/[^\s"'<>]+$/i.test(rawLinkUrl);
  const safeLinkUrl = hasValidLink ? escapeHtml(rawLinkUrl) : '';

  const subject = `${params.code} is your ${appName} verification code`;
  const textLines = [
    `Hello ${params.recipientName || 'there'},`,
    '',
    `Your 6-digit verification code for ${appName} is: ${params.code}`,
    '',
  ];
  if (hasValidLink) {
    textLines.push(
      `Or verify with one click: ${rawLinkUrl}`,
      ''
    );
  }
  textLines.push(
    'This code and link expire in 10 minutes and can only be used once. Complete either option to verify your email and request one-time workspace approval.',
    'If you did not request this sign-in, you can safely ignore this email.'
  );
  const text = textLines.join('\n');

  const optionalLinkHtml = hasValidLink
    ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0 0;border-collapse:collapse;">
        <tr>
          <td width="42%" style="vertical-align:middle;"><div style="height:1px;background:#e2e8f0;font-size:0;line-height:0;">&nbsp;</div></td>
          <td align="center" style="vertical-align:middle;padding:0 12px;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#94a3b8;white-space:nowrap;">Or</td>
          <td width="42%" style="vertical-align:middle;"><div style="height:1px;background:#e2e8f0;font-size:0;line-height:0;">&nbsp;</div></td>
        </tr>
      </table>
      <div style="padding-top:18px;text-align:center;">
        <p style="margin:0 0 14px;font-size:13px;line-height:1.5;color:#475569;">Prefer a single tap instead of typing the code?</p>
        <a href="${safeLinkUrl}" style="display:inline-block;padding:13px 28px;background:#0284c7;background-image:linear-gradient(135deg,#0ea5e9 0%,#0369a1 100%);color:#ffffff;text-decoration:none;border-radius:999px;font-size:14px;font-weight:700;letter-spacing:0.01em;box-shadow:0 8px 20px rgba(2,132,199,0.22);">Verify with One Click</a>
        <p style="margin:14px 0 0;font-size:12px;line-height:1.5;color:#64748b;">
          Having trouble with the button?
          <a href="${safeLinkUrl}" style="color:#0369a1;font-weight:600;text-decoration:underline;">Open verification link</a>
        </p>
      </div>
    `
    : '';

  const html = `
    <div style="margin:0;padding:28px 16px;background-color:#edf5fb;background-image:linear-gradient(155deg,#e0f2fe 0%,#eef5fb 52%,#f1f5f9 100%);border-radius:24px;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Display','Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
      <div style="max-width:540px;margin:0 auto;background:#ffffff;border:1px solid #dbeafe;border-radius:22px;padding:32px 28px;box-shadow:0 14px 36px rgba(15,23,42,0.07);">
        <div style="text-align:center;margin:0 0 22px;">
          <span style="display:inline-block;padding:7px 14px;background:#f0f9ff;border:1px solid #bae6fd;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.05em;color:#0369a1;line-height:1.2;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="vertical-align:-2px;margin-right:6px;" aria-hidden="true">
              <path d="M12 2L4 5.5V11.5C4 16.75 7.42 21.55 12 23C16.58 21.55 20 16.75 20 11.5V5.5L12 2Z" fill="#0284c7" fill-opacity="0.16" stroke="#0284c7" stroke-width="2" stroke-linejoin="round"/>
              <path d="M9 12.2L11.1 14.3L15.4 9.8" stroke="#0369a1" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>Wings Enterprises &bull; ${safeApp} Security
          </span>
        </div>

        <h1 style="margin:0 0 10px;text-align:center;font-size:22px;font-weight:700;letter-spacing:-0.02em;color:#0f172a;">Verify Your Email Address</h1>
        <p style="margin:0 0 24px;text-align:center;font-size:14px;line-height:1.65;color:#475569;">Hello ${safeName}, enter the one-time verification code below to confirm your account and continue to one-time owner approval.</p>

        <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:18px;padding:22px 18px;text-align:center;box-shadow:inset 0 1px 0 rgba(255,255,255,0.9),0 6px 18px rgba(15,23,42,0.04);">
          <div style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:34px;font-weight:800;letter-spacing:0.32em;padding-left:0.32em;line-height:1.2;color:#0f172a;">${safeCode}</div>
          <p style="margin:10px 0 0;font-size:11px;font-weight:600;letter-spacing:0.04em;color:#64748b;">One-Time Verification Code &bull; Expires in 10 minutes</p>
        </div>

        ${optionalLinkHtml}

        <div style="margin:26px 0 0;padding-top:18px;border-top:1px solid #f1f5f9;text-align:center;">
          <p style="margin:0 0 6px;font-size:12px;line-height:1.55;color:#475569;">This verification session is valid for <strong>10 minutes</strong> and can only be used once.</p>
          <p style="margin:0;font-size:12px;line-height:1.55;color:#94a3b8;">If you did not request sign-in access to ${safeApp}, you can safely ignore this message.</p>
        </div>
      </div>
    </div>
  `.trim();

  return { subject, text, html };
}

export function extractRequestSecurityContext(params: {
  ip?: string;
  userAgent?: string;
  headers?: Record<string, string | string[] | undefined>;
  clientTimezone?: string;
  nowIso?: string;
}): {
  ipAddress: string;
  browser: string;
  os: string;
  device: string;
  location: string;
  timezone: string;
  userAgent: string;
  verifiedAt: string;
} {
  const rawIp = String(params.ip || '').trim().replace(/^::ffff:/i, '');
  const ipAddress = (rawIp || 'Unavailable').slice(0, 64);

  const readHeader = (name: string): string => {
    const val = params.headers?.[name];
    if (Array.isArray(val)) return String(val[0] || '').trim();
    return typeof val === 'string' ? val.trim() : '';
  };

  const userAgent = String(params.userAgent || readHeader('user-agent') || '').slice(0, 320);
  const { browser, os, device } = parseUserAgentSummary(userAgent);

  const rawTz = String(params.clientTimezone || '').trim();
  const timezone = /^[A-Za-z0-9_/+.-]{1,64}$/.test(rawTz) ? rawTz : 'UTC';

  const city = decodeGeoHeader(
    readHeader('x-vercel-ip-city') || readHeader('x-appengine-city') || readHeader('cf-ipcity')
  );
  const region = decodeGeoHeader(
    readHeader('x-vercel-ip-country-region') || readHeader('x-appengine-region')
  );
  const country = decodeGeoHeader(
    readHeader('x-vercel-ip-country') ||
      readHeader('x-appengine-country') ||
      readHeader('cf-ipcountry')
  );

  const geoParts = [city, region, country].filter((p) => p && p.toUpperCase() !== 'ZZ');
  const location =
    geoParts.length > 0
      ? `${geoParts.join(', ')}${timezone !== 'UTC' ? ` (${timezone})` : ''}`.slice(0, 180)
      : timezone !== 'UTC'
        ? `Timezone: ${timezone}`.slice(0, 180)
        : 'Unknown location';

  return {
    ipAddress,
    browser: browser.slice(0, 80),
    os: os.slice(0, 80),
    device: device.slice(0, 100),
    location,
    timezone,
    userAgent,
    verifiedAt: params.nowIso || new Date().toISOString(),
  };
}

function decodeGeoHeader(raw: string): string {
  if (!raw) return '';
  try {
    return decodeURIComponent(raw).replace(/\s+/g, ' ').trim();
  } catch {
    return raw.trim();
  }
}

export function resolveDesignatedOwnerEmails(
  env: Record<string, string | undefined>,
  defaultOwnerEmail = 'yoshithvihansa9@gmail.com'
): string[] {
  const combined = [env.NOTIFY_OWNER_EMAILS, env.NOTIFY_OWNER_EMAIL, defaultOwnerEmail]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(',');

  const unique = new Set<string>();
  for (const part of combined.split(/[\s,;]+/)) {
    const cleaned = part.replace(/^["']|["']$/g, '').trim().toLowerCase();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      unique.add(cleaned);
    }
  }
  return Array.from(unique);
}

export function buildOwnerApprovalAlertMessage(params: {
  requesterUid?: string;
  requesterName: string;
  requesterEmail: string;
  appUrl?: string;
  appName?: string;
  verificationChannel?: VerificationChannel;
  maskedDestination?: string;
  securityDetails?: {
    ipAddress: string;
    browser: string;
    os: string;
    device: string;
    location: string;
    timezone: string;
    verifiedAt: string;
  };
}): { subject: string; text: string; html: string } {
  const appName = params.appName || 'Wings Quote Studio';
  const safeName = escapeHtml(params.requesterName || 'New User');
  const safeEmail = escapeHtml(params.requesterEmail || 'Unknown email');
  const safeApp = escapeHtml(appName);

  const normalizedBaseUrl = (params.appUrl || '').trim().replace(/\/+$/, '');
  const reviewDeepLink = normalizedBaseUrl
    ? `${normalizedBaseUrl}/?review_access=${encodeURIComponent(params.requesterUid || '1')}`
    : '';
  const safeReviewUrl = reviewDeepLink ? escapeHtml(reviewDeepLink) : '';

  const sec = params.securityDetails;
  const deviceLabel = sec?.device || 'Unknown Device';
  const browserLabel = sec?.browser || 'Unknown Browser';
  const ipLabel = sec?.ipAddress || 'Unavailable';
  const locationLabel = sec?.location || 'Unknown location';
  const timestampLabel = sec?.verifiedAt || new Date().toISOString();
  const channelBadge = formatVerificationChannelBadge(
    params.verificationChannel,
    params.maskedDestination
  );
  const channelText = channelBadge.detail
    ? `${channelBadge.label} (${channelBadge.detail})`
    : channelBadge.label;

  const subject = `[${appName}] Security Approval Needed: ${params.requesterEmail}`;
  const text = [
    `A new user completed 2-step verification (${channelText}) and is awaiting one-time owner approval in ${appName}.`,
    '',
    `Name: ${params.requesterName || 'New User'}`,
    `Email: ${params.requesterEmail}`,
    `Verification Channel: ${channelText}`,
    `Device: ${deviceLabel}`,
    `Browser: ${browserLabel}`,
    `IP Address: ${ipLabel}`,
    `Location: ${locationLabel}`,
    `Timestamp (UTC): ${timestampLabel}`,
    '',
    reviewDeepLink
      ? `Review & Approve / Decline directly: ${reviewDeepLink}`
      : `Open ${appName} → Settings → Team & Access Approvals to approve or decline & block.`,
  ].join('\n');

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;padding:28px 24px;background:#f8fafc;color:#0f172a;border-radius:18px;border:1px solid #e2e8f0;">
      <p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#0284c7;">${safeApp} · Multi-Owner Access Control</p>
      <h1 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#0f172a;">New Sign-In Approval Request</h1>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">A new account passed 2-step verification and is waiting for an approved owner to grant or decline access:</p>
      <div style="background:#ffffff;border:1px solid #cbd5e1;border-radius:14px;padding:16px;margin:0 0 18px;font-size:13px;line-height:1.75;">
        <div><strong>Account:</strong> ${safeName} (${safeEmail})</div>
        <div><strong>Verification Method:</strong> ${escapeHtml(channelText)}</div>
        <div><strong>Device:</strong> ${escapeHtml(deviceLabel)}</div>
        <div><strong>Browser:</strong> ${escapeHtml(browserLabel)}</div>
        <div><strong>IP Address:</strong> <span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapeHtml(ipLabel)}</span></div>
        <div><strong>Location:</strong> ${escapeHtml(locationLabel)}</div>
        <div><strong>Verified At:</strong> ${escapeHtml(timestampLabel)}</div>
      </div>
      ${
        safeReviewUrl
          ? `<div style="margin:0 0 18px;text-align:center;">
              <a href="${safeReviewUrl}" style="display:inline-block;padding:12px 24px;background:#0284c7;color:#ffffff;text-decoration:none;border-radius:999px;font-size:14px;font-weight:700;">Open Approval Interface</a>
            </div>`
          : ''
      }
      <p style="margin:0;font-size:12px;color:#64748b;">Approving grants permanent access; declining automatically blocks this account and revokes pending access.</p>
    </div>
  `.trim();

  return { subject, text, html };
}

export interface NormalizedSmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
  user: string;
  pass: string;
  from: string;
  isGmail: boolean;
}

export function stripEnvSecretNoise(raw: string | undefined): string {
  if (!raw) return '';
  let cleaned = String(raw)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
  if (
    cleaned.length >= 2 &&
    ((cleaned.startsWith('"') && cleaned.endsWith('"')) ||
      (cleaned.startsWith("'") && cleaned.endsWith("'")))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

export function normalizeSmtpConfig(
  env: Record<string, string | undefined>
): NormalizedSmtpConfig | null {
  const user = stripEnvSecretNoise(env.SMTP_USER).replace(/\s+/g, '');
  const rawPass = stripEnvSecretNoise(env.SMTP_PASS);
  if (!user || !rawPass) return null;

  const rawHost = stripEnvSecretNoise(env.SMTP_HOST)
    .replace(/^(smtps?|https?):\/\//i, '')
    .replace(/\/.*$/, '')
    .trim();
  const host = rawHost || 'smtp.gmail.com';
  const lowerHost = host.toLowerCase();
  const lowerUser = user.toLowerCase();
  const isGmail =
    lowerHost === 'smtp.gmail.com' ||
    lowerHost === 'smtp.googlemail.com' ||
    (!rawHost && (lowerUser.endsWith('@gmail.com') || lowerUser.endsWith('@googlemail.com')));

  // Google displays 16-char App Passwords in 4-char space-separated groups ("abcd efgh ijkl mnop").
  // Stripping whitespace prevents Gmail 535-5.7.8 BadCredentials failures when users paste directly.
  const pass = isGmail ? rawPass.replace(/\s+/g, '') : rawPass;
  if (!pass) return null;

  const rawPort = stripEnvSecretNoise(env.SMTP_PORT);
  const parsedPort = Number(rawPort);
  const port =
    Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535
      ? parsedPort
      : 465;

  const rawFrom = stripEnvSecretNoise(env.SMTP_FROM);
  const from =
    rawFrom && rawFrom.includes('@')
      ? rawFrom
      : `Wings Quote Studio <${user}>`;

  return {
    host,
    port,
    secure: port === 465,
    requireTLS: port === 587,
    user,
    pass,
    from,
    isGmail,
  };
}

export function classifySmtpError(
  err: unknown,
  config?: Pick<NormalizedSmtpConfig, 'isGmail' | 'host' | 'port'> | null
): { status: number; code: string; message: string } {
  const errObj = (err && typeof err === 'object' ? err : {}) as {
    code?: unknown;
    responseCode?: unknown;
    message?: unknown;
    response?: unknown;
  };
  const rawCode = typeof errObj.code === 'string' ? errObj.code.toUpperCase() : '';
  const responseCode =
    typeof errObj.responseCode === 'number' ? errObj.responseCode : 0;
  const rawMessage = [
    typeof errObj.message === 'string' ? errObj.message : '',
    typeof errObj.response === 'string' ? errObj.response : '',
  ]
    .join(' ')
    .trim();

  const isAuthError =
    responseCode === 535 ||
    responseCode === 534 ||
    rawCode === 'EAUTH' ||
    /535[-\s]|5\.7\.8|BadCredentials|Username and Password not accepted|Invalid login/i.test(
      rawMessage
    );

  if (isAuthError) {
    if (config?.isGmail) {
      return {
        status: 502,
        code: 'SMTP_AUTH_FAILED',
        message:
          'Gmail rejected the SMTP login (535). Set SMTP_USER to your full Gmail address and SMTP_PASS to a 16-character Google App Password (from myaccount.google.com/apppasswords — not your normal Gmail password), without surrounding quotes in Secrets.',
      };
    }
    return {
      status: 502,
      code: 'SMTP_AUTH_FAILED',
      message:
        'SMTP server rejected the username or password (535). Verify SMTP_USER, SMTP_PASS, SMTP_HOST, and SMTP_PORT in Secrets without quotes and try again.',
    };
  }

  const isConnError =
    rawCode === 'ETIMEDOUT' ||
    rawCode === 'ECONNECTION' ||
    rawCode === 'ESOCKET' ||
    rawCode === 'ENOTFOUND' ||
    rawCode === 'ECONNREFUSED' ||
    /ECONNREFUSED|ETIMEDOUT|ENOTFOUND|Greeting never received/i.test(rawMessage);

  if (isConnError) {
    return {
      status: 502,
      code: 'SMTP_CONNECTION_FAILED',
      message:
        'Could not connect to the SMTP email server. Verify SMTP_HOST (e.g. smtp.gmail.com) and SMTP_PORT (465 or 587) in Secrets and try again.',
    };
  }

  return {
    status: 502,
    code: 'SMTP_DELIVERY_FAILED',
    message:
      'Could not deliver the verification email right now. Please verify your SMTP settings in Secrets and try again.',
  };
}

