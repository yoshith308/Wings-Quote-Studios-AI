import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canUnenrollSmsMfaFactor,
  clearSessionSms2FaVerifiedInStorage,
  isSessionSms2FaVerifiedInStorage,
  markSessionSms2FaVerifiedInStorage,
  maskPhoneNumber,
  normalizeInternationalPhone,
  resolveAuthAccessGateState,
  sanitizeSmsOtpCode,
  validateInternationalPhone,
  validateSmsOtpCode,
  type StorageLike,
} from './mfaPhoneUtils';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('mfaPhoneUtils for SMS 2-Step Verification', () => {
  it('normalizes international phone numbers to E.164 format', () => {
    assert.equal(normalizeInternationalPhone('+94 77 123-4567'), '+94771234567');
    assert.equal(normalizeInternationalPhone(' +1 (415) 555-0199 '), '+14155550199');
    assert.equal(normalizeInternationalPhone(''), '');
  });

  it('validates international phone numbers requiring country code and 8–15 digits', () => {
    assert.ok(validateInternationalPhone(''));
    assert.ok(validateInternationalPhone('0771234567'));
    assert.ok(validateInternationalPhone('+94123'));
    assert.equal(validateInternationalPhone('+94 77 123 4567'), null);
    assert.equal(validateInternationalPhone('+14155550199'), null);
  });

  it('masks enrolled phone numbers while preserving country prefix and last 3 digits', () => {
    assert.equal(maskPhoneNumber('+94771234567'), '+947•••••567');
    assert.equal(maskPhoneNumber('+94 *****4567'), '+94 *****4567');
    assert.equal(maskPhoneNumber(''), 'Enrolled mobile phone');
  });

  it('sanitizes and validates 6-digit SMS OTP codes', () => {
    assert.equal(sanitizeSmsOtpCode('12 3-45678'), '123456');
    assert.ok(validateSmsOtpCode('12345'));
    assert.equal(validateSmsOtpCode('123456'), null);
  });

  it('tracks SMS 2FA session verification per user UID and clears cleanly on sign-out', () => {
    const store = createMemoryStorage();
    assert.equal(isSessionSms2FaVerifiedInStorage('uid_a', store), false);

    markSessionSms2FaVerifiedInStorage('uid_a', store);
    assert.equal(isSessionSms2FaVerifiedInStorage('uid_a', store), true);
    assert.equal(isSessionSms2FaVerifiedInStorage('uid_b', store), false);

    clearSessionSms2FaVerifiedInStorage(store);
    assert.equal(isSessionSms2FaVerifiedInStorage('uid_a', store), false);
  });

  it('enforces mandatory email verification and SMS MFA enrollment before workspace access', () => {
    assert.equal(
      resolveAuthAccessGateState({
        isSignedIn: false,
        emailVerified: false,
        enrolledSmsFactorCount: 0,
      }),
      'signed_out'
    );
    assert.equal(
      resolveAuthAccessGateState({
        isSignedIn: true,
        emailVerified: false,
        enrolledSmsFactorCount: 0,
      }),
      'verify_email'
    );
    assert.equal(
      resolveAuthAccessGateState({
        isSignedIn: true,
        emailVerified: true,
        enrolledSmsFactorCount: 0,
      }),
      'enroll_mfa'
    );
    assert.equal(
      resolveAuthAccessGateState({
        isSignedIn: true,
        emailVerified: true,
        enrolledSmsFactorCount: 1,
      }),
      'authorized'
    );
  });

  it('only permits unenrolling an SMS MFA factor when at least 2 factors are enrolled', () => {
    assert.equal(canUnenrollSmsMfaFactor(0), false);
    assert.equal(canUnenrollSmsMfaFactor(1), false);
    assert.equal(canUnenrollSmsMfaFactor(2), true);
    assert.equal(canUnenrollSmsMfaFactor(3), true);
  });
});
