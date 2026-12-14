import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMAIL_OTP_MAX_ATTEMPTS,
  EMAIL_OTP_RESEND_COOLDOWN_MS,
  EMAIL_OTP_TTL_MS,
  EmailOtpStore,
  buildEmailOtpMessage,
  buildOwnerApprovalAlertMessage,
  hashEmailOtp,
  verifyEmailOtpHash,
} from './emailOtpStore';

test('EmailOtpStore stores only SHA-256 hash, never plaintext code, and verifies with timingSafeEqual', () => {
  const store = new EmailOtpStore();
  const issued = store.issue('uid_1', 'buyer@example.com', 1000, () => '482913');
  assert.equal(issued.ok, true);
  if (!issued.ok) return;
  assert.equal(issued.code, '482913');

  const stored = store.getRecordForDebug('uid_1');
  assert.ok(stored);
  assert.notEqual(stored.codeHash, '482913');
  assert.equal(stored.codeHash, hashEmailOtp('uid_1', '482913', stored.salt));
  assert.equal(verifyEmailOtpHash('uid_1', '482913', stored.codeHash, stored.salt), true);
  assert.equal(verifyEmailOtpHash('uid_1', '000000', stored.codeHash, stored.salt), false);

  const verified = store.verify('uid_1', '482913', 2000);
  assert.equal(verified.ok, true);
  // Single-use: second verification fails
  const second = store.verify('uid_1', '482913', 2500);
  assert.equal(second.ok, false);
});

test('EmailOtpStore enforces 60s resend cooldown', () => {
  const store = new EmailOtpStore();
  const first = store.issue('uid_cool', 'u@example.com', 10_000, () => '123456');
  assert.equal(first.ok, true);

  const tooSoon = store.issue('uid_cool', 'u@example.com', 25_000, () => '654321');
  assert.equal(tooSoon.ok, false);
  if (!tooSoon.ok) {
    assert.equal(tooSoon.retryAfterSec, 45);
  }

  const afterCooldown = store.issue(
    'uid_cool',
    'u@example.com',
    10_000 + EMAIL_OTP_RESEND_COOLDOWN_MS,
    () => '654321'
  );
  assert.equal(afterCooldown.ok, true);
});

test('EmailOtpStore enforces 10-minute expiry and max 5 failed attempts', () => {
  const store = new EmailOtpStore();
  store.issue('uid_exp', 'u@example.com', 1_000, () => '777888');
  const expired = store.verify('uid_exp', '777888', 1_000 + EMAIL_OTP_TTL_MS + 1);
  assert.equal(expired.ok, false);

  store.issue('uid_max', 'u@example.com', 1_000, () => '999000');
  for (let i = 1; i <= EMAIL_OTP_MAX_ATTEMPTS; i += 1) {
    const res = store.verify('uid_max', '111111', 2_000 + i);
    assert.equal(res.ok, false);
    if (!res.ok && i === EMAIL_OTP_MAX_ATTEMPTS) {
      assert.equal(res.status, 429);
    }
  }
  // Even the correct code is now invalidated
  const afterLock = store.verify('uid_max', '999000', 5_000);
  assert.equal(afterLock.ok, false);
});

test('Email message builders escape HTML payloads cleanly', () => {
  const otpMsg = buildEmailOtpMessage({
    code: '123456',
    recipientName: '<script>alert(1)</script>',
  });
  assert.ok(otpMsg.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!otpMsg.html.includes('<script>'));
  assert.ok(otpMsg.text.includes('123456'));

  const alertMsg = buildOwnerApprovalAlertMessage({
    requesterName: '<b>Eve</b>',
    requesterEmail: 'eve@example.com',
    appUrl: 'https://wings.example.com',
  });
  assert.ok(alertMsg.html.includes('&lt;b&gt;Eve&lt;/b&gt;'));
  assert.ok(alertMsg.text.includes('eve@example.com'));
});
