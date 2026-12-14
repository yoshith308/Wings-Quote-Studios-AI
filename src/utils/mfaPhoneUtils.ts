/**
 * Pure utilities for international phone number validation, normalization,
 * privacy masking, 6-digit SMS OTP code validation, and browser-session
 * SMS 2FA verification state tracking.
 */

export const SMS_2FA_SESSION_KEY = 'wings_sms_2fa_verified_v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function normalizeInternationalPhone(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  return hasPlus ? `+${digits}` : `+${digits}`;
}

export function validateInternationalPhone(raw: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return 'Please enter your mobile number in international format (for example, +94 77 123 4567).';
  }
  if (!trimmed.startsWith('+')) {
    return 'Include your country code starting with "+" (for example, +94 77 123 4567).';
  }
  const normalized = normalizeInternationalPhone(trimmed);
  const digitCount = normalized.slice(1).length;
  if (digitCount < 8 || digitCount > 15) {
    return 'Mobile number must be a valid international E.164 number (8–15 digits including country code).';
  }
  return null;
}

export function maskPhoneNumber(phone: string | null | undefined): string {
  const cleaned = (phone || '').trim();
  if (!cleaned) return 'Enrolled mobile phone';
  if (cleaned.includes('*') || cleaned.includes('•')) return cleaned;
  const normalized = normalizeInternationalPhone(cleaned);
  if (normalized.length <= 6) return normalized;
  const prefix = normalized.slice(0, 4);
  const suffix = normalized.slice(-3);
  const hiddenCount = Math.max(3, normalized.length - prefix.length - suffix.length);
  return `${prefix}${'•'.repeat(hiddenCount)}${suffix}`;
}

export function sanitizeSmsOtpCode(raw: string): string {
  return (raw || '').replace(/\D/g, '').slice(0, 6);
}

export function validateSmsOtpCode(raw: string): string | null {
  const cleaned = sanitizeSmsOtpCode(raw);
  if (cleaned.length !== 6) {
    return 'Please enter the 6-digit SMS verification code sent to your mobile phone.';
  }
  return null;
}

function getDefaultSessionStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // Ignore restricted storage contexts
  }
  return null;
}

export function markSessionSms2FaVerifiedInStorage(
  uid: string,
  storage: StorageLike | null = getDefaultSessionStorage()
): void {
  const cleanedUid = (uid || '').trim();
  if (!cleanedUid || !storage) return;
  try {
    storage.setItem(
      SMS_2FA_SESSION_KEY,
      JSON.stringify({ uid: cleanedUid, verifiedAt: Date.now() })
    );
  } catch {
    // Ignore quota errors
  }
}

export function isSessionSms2FaVerifiedInStorage(
  uid: string | null | undefined,
  storage: StorageLike | null = getDefaultSessionStorage()
): boolean {
  const cleanedUid = (uid || '').trim();
  if (!cleanedUid || !storage) return false;
  try {
    const raw = storage.getItem(SMS_2FA_SESSION_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { uid?: unknown; verifiedAt?: unknown };
    return (
      typeof parsed.uid === 'string' &&
      parsed.uid === cleanedUid &&
      typeof parsed.verifiedAt === 'number' &&
      Number.isFinite(parsed.verifiedAt) &&
      parsed.verifiedAt > 0
    );
  } catch {
    return false;
  }
}

export function clearSessionSms2FaVerifiedInStorage(
  storage: StorageLike | null = getDefaultSessionStorage()
): void {
  if (!storage) return;
  try {
    storage.removeItem(SMS_2FA_SESSION_KEY);
  } catch {
    // Ignore
  }
}

export type AuthAccessGateState =
  | 'signed_out'
  | 'verify_email'
  | 'enroll_mfa'
  | 'authorized';

export function resolveAuthAccessGateState(params: {
  isSignedIn: boolean;
  emailVerified: boolean;
  enrolledSmsFactorCount: number;
}): AuthAccessGateState {
  if (!params.isSignedIn) return 'signed_out';
  if (!params.emailVerified) return 'verify_email';
  if (params.enrolledSmsFactorCount < 1) return 'enroll_mfa';
  return 'authorized';
}

export function canUnenrollSmsMfaFactor(enrolledSmsFactorCount: number): boolean {
  return enrolledSmsFactorCount >= 2;
}

