import crypto from 'crypto';

export const TOTP_DIGITS = 6;
export const TOTP_PERIOD_SEC = 30;
export const TOTP_SECRET_BYTES = 20;
export const TOTP_SETUP_TTL_MS = 10 * 60 * 1000;
export const TOTP_MAX_ATTEMPTS = 5;
export const TOTP_LOCKOUT_WINDOW_MS = 10 * 60 * 1000;
export const TOTP_ISSUER = 'Wings Enterprises';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BASE32_LOOKUP: Record<string, number> = Object.fromEntries(
  BASE32_ALPHABET.split('').map((ch, idx) => [ch, idx])
);

/**
 * RFC 4648 Base32 encoder (uppercase, unpadded) compatible with Google Authenticator, Authy,
 * and Microsoft Authenticator.
 */
export function encodeBase32(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < buffer.length; i += 1) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

/**
 * RFC 4648 Base32 decoder ignoring optional whitespace, hyphens, and '=' padding.
 */
export function decodeBase32(input: string): Buffer {
  const cleaned = String(input || '')
    .toUpperCase()
    .replace(/[\s=-]+/g, '');
  if (!cleaned) {
    throw new Error('Empty Base32 secret.');
  }

  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    const digit = BASE32_LOOKUP[ch];
    if (digit === undefined) {
      throw new Error(`Invalid Base32 character: ${ch}`);
    }
    value = (value << 5) | digit;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

/**
 * Generates a cryptographically secure 160-bit Base32 TOTP secret.
 */
export function generateTotpSecret(byteLength = TOTP_SECRET_BYTES): string {
  const safeBytes = Math.max(16, Math.min(64, Math.floor(byteLength)));
  return encodeBase32(crypto.randomBytes(safeBytes));
}

/**
 * Formats a Base32 secret into readable 4-character groups for manual entry in authenticator apps.
 */
export function formatManualTotpKey(secretBase32: string): string {
  const clean = String(secretBase32 || '')
    .toUpperCase()
    .replace(/[^A-Z2-7]/g, '');
  return clean.replace(/(.{4})(?=.)/g, '$1 ');
}

/**
 * Builds an RFC-compliant `otpauth://totp/...` URI for QR code scanning.
 */
export function buildTotpOtpauthUri(params: {
  secret: string;
  accountEmail: string;
  issuer?: string;
}): string {
  const issuer = (params.issuer || TOTP_ISSUER).trim() || TOTP_ISSUER;
  const account = String(params.accountEmail || 'user@wingsenterprises.lk').trim();
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const cleanSecret = String(params.secret || '')
    .toUpperCase()
    .replace(/[^A-Z2-7]/g, '');
  return `otpauth://totp/${label}?secret=${encodeURIComponent(
    cleanSecret
  )}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_PERIOD_SEC}`;
}

/**
 * Generates an RFC 6238 6-digit TOTP code (HMAC-SHA1, 30-second step).
 */
export function generateTotpCode(
  secretBase32: string,
  nowMs = Date.now(),
  stepOffset = 0
): string {
  const key = decodeBase32(secretBase32);
  const baseStep = Math.floor(nowMs / 1000 / TOTP_PERIOD_SEC);
  const counter = BigInt(Math.max(0, baseStep + stepOffset));

  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(counter, 0);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binaryCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binaryCode % 10 ** TOTP_DIGITS;
  return String(otp).padStart(TOTP_DIGITS, '0');
}

/**
 * Verifies a 6-digit TOTP code across `[currentStep - window, currentStep + window]` (±1 step = ±30s)
 * using constant-time comparison.
 */
export function verifyTotpCode(
  secretBase32: string,
  candidateCode: string,
  nowMs = Date.now(),
  window = 1
): { valid: true; matchedStep: number } | { valid: false } {
  const normalized = String(candidateCode || '').trim();
  if (!/^\d{6}$/.test(normalized)) {
    return { valid: false };
  }

  const candidateBuf = Buffer.from(normalized, 'utf8');
  const baseStep = Math.floor(nowMs / 1000 / TOTP_PERIOD_SEC);
  const safeWindow = Math.max(0, Math.min(2, Math.floor(window)));

  let matchedStep: number | null = null;
  for (let offset = -safeWindow; offset <= safeWindow; offset += 1) {
    const expected = generateTotpCode(secretBase32, nowMs, offset);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (
      expectedBuf.length === candidateBuf.length &&
      crypto.timingSafeEqual(expectedBuf, candidateBuf) &&
      matchedStep === null
    ) {
      matchedStep = baseStep + offset;
    }
  }

  if (matchedStep !== null) {
    return { valid: true, matchedStep };
  }
  return { valid: false };
}

function deriveTotpKeys(signingSecret: string): { encKey: Buffer; macKey: Buffer } {
  const encKey = crypto
    .createHash('sha256')
    .update(`wings-totp-aes256gcm-v1:${signingSecret}`)
    .digest();
  const macKey = crypto
    .createHash('sha256')
    .update(`wings-totp-hmac-v1:${signingSecret}`)
    .digest();
  return { encKey, macKey };
}

interface SealedTotpPayload {
  uid: string;
  email: string;
  secret: string;
  nonce: string;
  iat: number;
  exp: number;
}

/**
 * Encrypts and HMAC-authenticates a newly generated TOTP setup secret so serverless cold starts
 * (e.g., Vercel) can securely verify the user's code without external databases or extra secrets.
 */
export function sealTotpSetupToken(params: {
  uid: string;
  email: string;
  secret: string;
  signingSecret: string;
  nowMs?: number;
  ttlMs?: number;
}): { token: string; expiresAt: number; expiresInSec: number } {
  const nowMs = params.nowMs ?? Date.now();
  const ttlMs = params.ttlMs ?? TOTP_SETUP_TTL_MS;
  const expiresAt = nowMs + ttlMs;
  const normalizedUid = String(params.uid || '').trim();
  const normalizedEmail = String(params.email || '').trim().toLowerCase();
  const { encKey, macKey } = deriveTotpKeys(params.signingSecret);

  const payload: SealedTotpPayload = {
    uid: normalizedUid,
    email: normalizedEmail,
    secret: params.secret,
    nonce: crypto.randomBytes(16).toString('hex'),
    iat: nowMs,
    exp: expiresAt,
  };

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey, iv);
  cipher.setAAD(Buffer.from(`${normalizedUid}|${normalizedEmail}`, 'utf8'));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  const body = `v1.${iv.toString('base64url')}.${authTag.toString('base64url')}.${ciphertext.toString('base64url')}`;
  const sig = crypto.createHmac('sha256', macKey).update(body).digest('base64url');

  return {
    token: `${body}.${sig}`,
    expiresAt,
    expiresInSec: Math.ceil(ttlMs / 1000),
  };
}

export type UnsealTotpSetupResult =
  | {
      ok: true;
      secret: string;
      nonce: string;
      expiresAt: number;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

export function unsealTotpSetupToken(params: {
  token: string;
  uid: string;
  email: string;
  signingSecret: string;
  nowMs?: number;
}): UnsealTotpSetupResult {
  const nowMs = params.nowMs ?? Date.now();
  const raw = String(params.token || '').trim();
  const parts = raw.split('.');
  if (parts.length !== 5 || parts[0] !== 'v1') {
    return {
      ok: false,
      status: 400,
      error: 'Authenticator setup session is missing or invalid. Please regenerate the QR code.',
    };
  }

  const [version, ivB64, tagB64, cipherB64, sigB64] = parts;
  const body = `${version}.${ivB64}.${tagB64}.${cipherB64}`;
  const normalizedUid = String(params.uid || '').trim();
  const normalizedEmail = String(params.email || '').trim().toLowerCase();
  const { encKey, macKey } = deriveTotpKeys(params.signingSecret);

  const expectedSig = crypto.createHmac('sha256', macKey).update(body).digest();
  let providedSig: Buffer;
  try {
    providedSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return {
      ok: false,
      status: 400,
      error: 'Authenticator setup token could not be verified. Please regenerate the QR code.',
    };
  }

  if (
    providedSig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(providedSig, expectedSig)
  ) {
    return {
      ok: false,
      status: 400,
      error: 'Authenticator setup token signature is invalid. Please regenerate the QR code.',
    };
  }

  let parsed: Partial<SealedTotpPayload>;
  try {
    const iv = Buffer.from(ivB64, 'base64url');
    const authTag = Buffer.from(tagB64, 'base64url');
    const ciphertext = Buffer.from(cipherB64, 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', encKey, iv);
    decipher.setAAD(Buffer.from(`${normalizedUid}|${normalizedEmail}`, 'utf8'));
    decipher.setAuthTag(authTag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString(
      'utf8'
    );
    parsed = JSON.parse(plaintext) as Partial<SealedTotpPayload>;
  } catch {
    return {
      ok: false,
      status: 403,
      error:
        'Authenticator setup token does not belong to this signed-in account. Please regenerate the QR code.',
    };
  }

  if (
    parsed.uid !== normalizedUid ||
    String(parsed.email || '').toLowerCase() !== normalizedEmail ||
    typeof parsed.secret !== 'string' ||
    !parsed.secret ||
    typeof parsed.nonce !== 'string' ||
    !parsed.nonce
  ) {
    return {
      ok: false,
      status: 403,
      error: 'Authenticator setup session mismatch. Please regenerate the QR code.',
    };
  }

  if (typeof parsed.exp !== 'number' || parsed.exp <= nowMs) {
    return {
      ok: false,
      status: 400,
      error: 'Authenticator QR setup session has expired. Click Refresh QR Code and try again.',
    };
  }

  return {
    ok: true,
    secret: parsed.secret,
    nonce: parsed.nonce,
    expiresAt: parsed.exp,
  };
}

export type TotpVerifyGuardResult =
  | {
      ok: true;
      verifiedAt: string;
      matchedStep: number;
    }
  | {
      ok: false;
      status: number;
      error: string;
      remainingAttempts?: number;
    };

/**
 * Enforces TOTP 30-second time-step replay blocking, single-use setup session tracking,
 * and per-UID 5-attempt brute-force lockout.
 */
export class TotpVerificationGuard {
  private readonly usedSteps = new Map<string, number>();
  private readonly consumedNonces = new Map<string, number>();
  private readonly failureWindows = new Map<string, { count: number; resetAt: number }>();

  private prune(nowMs: number) {
    for (const [key, exp] of this.usedSteps.entries()) {
      if (exp <= nowMs) this.usedSteps.delete(key);
    }
    for (const [nonce, exp] of this.consumedNonces.entries()) {
      if (exp <= nowMs) this.consumedNonces.delete(nonce);
    }
    for (const [uid, win] of this.failureWindows.entries()) {
      if (win.resetAt <= nowMs) this.failureWindows.delete(uid);
    }
  }

  public revokeForUid(uid: string) {
    const cleanUid = String(uid || '').trim();
    if (!cleanUid) return;
    this.failureWindows.delete(cleanUid);
    const prefix = `${cleanUid}:`;
    for (const key of this.usedSteps.keys()) {
      if (key.startsWith(prefix)) {
        this.usedSteps.delete(key);
      }
    }
  }

  public verifyAndRecord(params: {
    uid: string;
    email: string;
    code: string;
    setupToken: string;
    signingSecret: string;
    nowMs?: number;
  }): TotpVerifyGuardResult {
    const nowMs = params.nowMs ?? Date.now();
    this.prune(nowMs);

    const normalizedUid = String(params.uid || '').trim();
    const normalizedCode = String(params.code || '').trim();
    if (!/^\d{6}$/.test(normalizedCode)) {
      return {
        ok: false,
        status: 400,
        error: 'Please enter the exact 6-digit code shown in Google Authenticator or Authy.',
      };
    }

    const existingFailure = this.failureWindows.get(normalizedUid);
    if (
      existingFailure &&
      existingFailure.resetAt > nowMs &&
      existingFailure.count >= TOTP_MAX_ATTEMPTS
    ) {
      return {
        ok: false,
        status: 429,
        remainingAttempts: 0,
        error:
          'Too many incorrect Authenticator codes. Please wait 10 minutes or verify via Email instead.',
      };
    }

    const unsealed = unsealTotpSetupToken({
      token: params.setupToken,
      uid: normalizedUid,
      email: params.email,
      signingSecret: params.signingSecret,
      nowMs,
    });
    if (!unsealed.ok) {
      return unsealed;
    }

    const nonceExp = this.consumedNonces.get(unsealed.nonce);
    if (typeof nonceExp === 'number' && nonceExp > nowMs) {
      return {
        ok: false,
        status: 400,
        error:
          'This Authenticator setup session has already been used. Click Refresh QR Code to start a new check.',
      };
    }

    const match = verifyTotpCode(unsealed.secret, normalizedCode, nowMs, 1);
    if (!match.valid) {
      const nextWin =
        existingFailure && existingFailure.resetAt > nowMs
          ? existingFailure
          : { count: 0, resetAt: nowMs + TOTP_LOCKOUT_WINDOW_MS };
      nextWin.count += 1;
      this.failureWindows.set(normalizedUid, nextWin);
      const remaining = Math.max(0, TOTP_MAX_ATTEMPTS - nextWin.count);
      if (remaining === 0) {
        return {
          ok: false,
          status: 429,
          remainingAttempts: 0,
          error:
            'Maximum Authenticator attempts reached. Please wait 10 minutes or verify via Email instead.',
        };
      }
      return {
        ok: false,
        status: 400,
        remainingAttempts: remaining,
        error: `Incorrect 6-digit Authenticator code. ${remaining} attempt${
          remaining === 1 ? '' : 's'
        } remaining. Ensure your device clock is set to automatic.`,
      };
    }

    const stepKey = `${normalizedUid}:${match.matchedStep}`;
    const stepExp = this.usedSteps.get(stepKey);
    if (typeof stepExp === 'number' && stepExp > nowMs) {
      return {
        ok: false,
        status: 400,
        error:
          'That 6-digit Authenticator code was already used. Wait for the next 30-second code and try again.',
      };
    }

    // Record consumed 30-second step (3-minute retention covers full ±1 drift window) + setup nonce
    this.usedSteps.set(stepKey, nowMs + 3 * 60 * 1000);
    this.consumedNonces.set(unsealed.nonce, Math.max(unsealed.expiresAt, nowMs + TOTP_SETUP_TTL_MS));
    this.failureWindows.delete(normalizedUid);

    return {
      ok: true,
      verifiedAt: new Date(nowMs).toISOString(),
      matchedStep: match.matchedStep,
    };
  }
}
