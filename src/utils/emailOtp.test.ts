import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMAIL_OTP_MAX_ATTEMPTS,
  EMAIL_OTP_RESEND_COOLDOWN_MS,
  EMAIL_OTP_TTL_MS,
  EmailOtpStore,
  buildEmailOtpMessage,
  buildOwnerApprovalAlertMessage,
  classifySmtpError,
  createEmailLinkToken,
  createOtpChallengeToken,
  extractRequestSecurityContext,
  hashEmailOtp,
  normalizeSmtpConfig,
  resolveDesignatedOwnerEmails,
  verifyEmailLinkToken,
  verifyEmailOtpHash,
  verifyOtpChallengeToken,
} from '../../server/emailOtpStore';
import { resolveEmailVerificationDeliveryMode } from './accessApproval';

test('cryptographic 6-digit OTP generation always produces valid 6-digit codes and never stores plaintext', () => {
  const generatedCodes = new Set<string>();
  const generatedSalts = new Set<string>();
  const baseTime = 1_750_000_000_000;

  for (let i = 0; i < 150; i += 1) {
    const store = new EmailOtpStore();
    const uid = `uid_crypto_${i}`;
    const issued = store.issue(uid, `user${i}@example.com`, baseTime + i);
    assert.equal(issued.ok, true);
    if (!issued.ok) continue;

    assert.match(issued.code, /^\d{6}$/);
    const numeric = Number(issued.code);
    assert.ok(numeric >= 100000 && numeric <= 999999);
    generatedCodes.add(issued.code);

    const record = store.getRecordForDebug(uid);
    assert.ok(record);
    assert.equal(record.codeHash.length, 64);
    assert.match(record.codeHash, /^[a-f0-9]{64}$/);
    assert.notEqual(record.codeHash, issued.code);
    assert.equal(record.salt.length, 32);
    generatedSalts.add(record.salt);
  }

  // With 150 independent draws from 900,000 possibilities, randomness should produce wide spread
  assert.ok(generatedCodes.size >= 140, `Expected high entropy across 150 codes, got ${generatedCodes.size}`);
  assert.equal(generatedSalts.size, 150);
});

test('SHA-256 constant-time comparison verifies exact matches and safely rejects mismatches or malformed hashes', () => {
  const uid = 'uid_timing_check';
  const salt = '0123456789abcdef0123456789abcdef';
  const code = '492817';
  const digest = hashEmailOtp(uid, code, salt);

  assert.equal(digest.length, 64);
  assert.equal(verifyEmailOtpHash(uid, code, digest, salt), true);
  assert.equal(verifyEmailOtpHash(uid, '  492817  ', digest, salt), true);

  // Off-by-one digit, wrong uid, wrong salt must fail
  assert.equal(verifyEmailOtpHash(uid, '492818', digest, salt), false);
  assert.equal(verifyEmailOtpHash('other_uid', code, digest, salt), false);
  assert.equal(verifyEmailOtpHash(uid, code, digest, 'fedcba9876543210fedcba9876543210'), false);

  // Non-6-digit inputs and mismatched hash lengths must return false without throwing
  assert.equal(verifyEmailOtpHash(uid, '49281', digest, salt), false);
  assert.equal(verifyEmailOtpHash(uid, '4928179', digest, salt), false);
  assert.equal(verifyEmailOtpHash(uid, 'abcdef', digest, salt), false);
  assert.equal(verifyEmailOtpHash(uid, code, 'short_hash', salt), false);
  assert.equal(verifyEmailOtpHash(uid, code, '', salt), false);
  assert.equal(verifyEmailOtpHash(uid, code, digest, ''), false);
});

test('expiry enforcement accepts codes right before TTL and rejects/purges expired codes', () => {
  const store = new EmailOtpStore();
  const t0 = 1_750_100_000_000;

  const first = store.issue('uid_exp_ok', 'ok@example.com', t0, () => '314159');
  assert.equal(first.ok, true);
  const justInTime = store.verify('uid_exp_ok', '314159', t0 + EMAIL_OTP_TTL_MS - 1);
  assert.equal(justInTime.ok, true);
  // One-time use: replaying the same code after verification must fail
  const replay = store.verify('uid_exp_ok', '314159', t0 + EMAIL_OTP_TTL_MS - 1);
  assert.equal(replay.ok, false);

  const second = store.issue('uid_exp_late', 'late@example.com', t0, () => '271828');
  assert.equal(second.ok, true);
  const atExpiry = store.verify('uid_exp_late', '271828', t0 + EMAIL_OTP_TTL_MS);
  assert.equal(atExpiry.ok, false);
  if (!atExpiry.ok) {
    assert.equal(atExpiry.status, 400);
    assert.match(atExpiry.error, /expired/i);
  }
  assert.equal(store.getRecordForDebug('uid_exp_late'), undefined);
});

test('attempt rate limiting locks out after max failures and enforces resend cooldown', () => {
  const store = new EmailOtpStore();
  const t0 = 1_750_200_000_000;

  const issued = store.issue('uid_rate', 'rate@example.com', t0, () => '808080');
  assert.equal(issued.ok, true);

  // Resend cooldown enforced for 60s
  const tooSoon = store.issue('uid_rate', 'rate@example.com', t0 + 15_000);
  assert.equal(tooSoon.ok, false);
  if (!tooSoon.ok) {
    assert.equal(tooSoon.retryAfterSec, 45);
  }

  // Wrong attempts decrement remainingAttempts and revoke on attempt #5 with HTTP 429
  for (let attempt = 1; attempt < EMAIL_OTP_MAX_ATTEMPTS; attempt += 1) {
    const res = store.verify('uid_rate', '000000', t0 + attempt * 1000);
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 400);
      assert.equal(res.remainingAttempts, EMAIL_OTP_MAX_ATTEMPTS - attempt);
    }
  }

  const finalFail = store.verify('uid_rate', '000000', t0 + EMAIL_OTP_MAX_ATTEMPTS * 1000);
  assert.equal(finalFail.ok, false);
  if (!finalFail.ok) {
    assert.equal(finalFail.status, 429);
    assert.equal(finalFail.remainingAttempts, 0);
  }

  // Even the original valid code is now permanently invalidated
  const afterLockout = store.verify('uid_rate', '808080', t0 + EMAIL_OTP_MAX_ATTEMPTS * 1000 + 500);
  assert.equal(afterLockout.ok, false);
  assert.equal(store.getRecordForDebug('uid_rate'), undefined);

  // Fresh code can be issued after cooldown elapses
  const reissued = store.issue('uid_rate', 'rate@example.com', t0 + EMAIL_OTP_RESEND_COOLDOWN_MS, () => '919191');
  assert.equal(reissued.ok, true);
  assert.equal(store.verify('uid_rate', '919191', t0 + EMAIL_OTP_RESEND_COOLDOWN_MS + 1000).ok, true);
});

test('SMTP secret normalization strips quotes and Gmail App Password spaces and classifies 535 cleanly', () => {
  const cfg = normalizeSmtpConfig({
    SMTP_HOST: '"smtp.gmail.com"',
    SMTP_PORT: '"465"',
    SMTP_USER: ' "owner@gmail.com" ',
    SMTP_PASS: '"abcd efgh ijkl mnop"',
    SMTP_FROM: '""',
  });
  assert.ok(cfg);
  assert.equal(cfg.host, 'smtp.gmail.com');
  assert.equal(cfg.port, 465);
  assert.equal(cfg.secure, true);
  assert.equal(cfg.isGmail, true);
  assert.equal(cfg.user, 'owner@gmail.com');
  assert.equal(cfg.pass, 'abcdefghijklmnop');
  assert.equal(cfg.from, 'Wings Quote Studio <owner@gmail.com>');

  const gmail535 = classifySmtpError(
    {
      code: 'EAUTH',
      responseCode: 535,
      message:
        'Invalid login: 535-5.7.8 Username and Password not accepted. https://support.google.com/mail/?p=BadCredentials trace123 - gsmtp',
    },
    cfg
  );
  assert.equal(gmail535.status, 502);
  assert.equal(gmail535.code, 'SMTP_AUTH_FAILED');
  assert.match(gmail535.message, /Google App Password/i);
  assert.doesNotMatch(gmail535.message, /trace123|gsmtp/);
});

test('resolveEmailVerificationDeliveryMode falls back seamlessly to Firebase verification when SMTP is unavailable', () => {
  assert.equal(
    resolveEmailVerificationDeliveryMode({ smtpSucceeded: true, emailVerified: false }),
    'smtp_otp'
  );
  assert.equal(
    resolveEmailVerificationDeliveryMode({ smtpSucceeded: true, emailVerified: true }),
    'smtp_otp'
  );
  assert.equal(
    resolveEmailVerificationDeliveryMode({ smtpSucceeded: false, emailVerified: true }),
    'firebase_verified'
  );
  assert.equal(
    resolveEmailVerificationDeliveryMode({ smtpSucceeded: false, emailVerified: false }),
    'firebase_email_link'
  );
});

test('extractRequestSecurityContext captures normalized IP, device, browser, geo location, and timestamp', () => {
  const sec = extractRequestSecurityContext({
    ip: '::ffff:203.0.113.42',
    headers: {
      'user-agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Edg/131.0.0.0 Safari/537.36',
      'x-vercel-ip-city': 'Colombo',
      'x-vercel-ip-country-region': 'WP',
      'x-vercel-ip-country': 'LK',
    },
    clientTimezone: 'Asia/Colombo',
    nowIso: '2026-04-01T10:30:00.000Z',
  });

  assert.equal(sec.ipAddress, '203.0.113.42');
  assert.equal(sec.browser, 'Microsoft Edge 131');
  assert.equal(sec.os, 'macOS');
  assert.equal(sec.device, 'Desktop (macOS)');
  assert.equal(sec.location, 'Colombo, WP, LK (Asia/Colombo)');
  assert.equal(sec.timezone, 'Asia/Colombo');
  assert.equal(sec.verifiedAt, '2026-04-01T10:30:00.000Z');
});

test('resolveDesignatedOwnerEmails deduplicates multi-owner env lists and builds security alert email with deep link', () => {
  const recipients = resolveDesignatedOwnerEmails({
    NOTIFY_OWNER_EMAILS: 'owner1@wings.lk, OWNER2@wings.lk ; owner1@wings.lk',
    NOTIFY_OWNER_EMAIL: 'owner3@wings.lk',
  });
  assert.deepEqual(recipients, [
    'owner1@wings.lk',
    'owner2@wings.lk',
    'owner3@wings.lk',
    'yoshithvihansa9@gmail.com',
  ]);

  const sec = extractRequestSecurityContext({
    ip: '198.51.100.8',
    headers: {
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
      'cf-ipcountry': 'LK',
    },
    clientTimezone: 'Asia/Colombo',
    nowIso: '2026-04-01T12:00:00.000Z',
  });

  const msg = buildOwnerApprovalAlertMessage({
    requesterEmail: 'newuser@wings.lk',
    requesterName: 'New <script>User</script>',
    appUrl: 'https://wings.example.com',
    requesterUid: 'uid_new_99',
    securityDetails: sec,
  });

  assert.match(msg.subject, /newuser@wings\.lk/);
  assert.match(msg.html, /https:\/\/wings\.example\.com\/\?review_access=uid_new_99/);
  assert.match(msg.html, /198\.51\.100\.8/);
  assert.match(msg.html, /Google Chrome 131/);
  assert.match(msg.html, /Desktop \(Windows 10\/11\)/);
  assert.match(msg.html, /2026-04-01T12:00:00\.000Z/);
  assert.doesNotMatch(msg.html, /<script>/);
  assert.match(msg.text, /review_access=uid_new_99/);
});

test('stateless HMAC-SHA256 OTP challenge token verifies across cold starts and rejects tampering, wrong account, or expiry', () => {
  const store = new EmailOtpStore();
  const t0 = 1_750_500_000_000;
  const secret = 'test-signing-secret-wings-2026';
  const issued = store.issue('uid_serverless_1', 'Staff@Wings.lk', t0, () => '642918');
  assert.equal(issued.ok, true);
  if (!issued.ok) return;

  const token = createOtpChallengeToken({
    uid: 'uid_serverless_1',
    email: 'Staff@Wings.lk',
    codeHash: issued.codeHash,
    salt: issued.salt,
    expiresAt: issued.expiresAt,
    secret,
  });

  // Never leaks plaintext 6-digit OTP inside token payload
  const decodedPayload = Buffer.from(token.split('.')[0], 'base64url').toString('utf8');
  assert.doesNotMatch(decodedPayload, /642918/);

  // Valid verification succeeds even without in-memory store
  const okRes = verifyOtpChallengeToken({
    token,
    uid: 'uid_serverless_1',
    email: 'staff@wings.lk',
    candidateCode: '642918',
    secret,
    nowMs: t0 + 30_000,
  });
  assert.equal(okRes.ok, true);

  // Wrong code fails
  const wrongCode = verifyOtpChallengeToken({
    token,
    uid: 'uid_serverless_1',
    email: 'staff@wings.lk',
    candidateCode: '111111',
    secret,
    nowMs: t0 + 30_000,
  });
  assert.equal(wrongCode.ok, false);

  // Wrong UID or email returns 403
  const wrongUid = verifyOtpChallengeToken({
    token,
    uid: 'uid_attacker',
    email: 'staff@wings.lk',
    candidateCode: '642918',
    secret,
    nowMs: t0 + 30_000,
  });
  assert.equal(wrongUid.ok, false);
  if (!wrongUid.ok) assert.equal(wrongUid.status, 403);

  // Tampered signature fails
  const tampered = `${token.slice(0, -4)}AAAA`;
  const tamperedRes = verifyOtpChallengeToken({
    token: tampered,
    uid: 'uid_serverless_1',
    email: 'staff@wings.lk',
    candidateCode: '642918',
    secret,
    nowMs: t0 + 30_000,
  });
  assert.equal(tamperedRes.ok, false);

  // Expired token fails
  const expiredRes = verifyOtpChallengeToken({
    token,
    uid: 'uid_serverless_1',
    email: 'staff@wings.lk',
    candidateCode: '642918',
    secret,
    nowMs: t0 + EMAIL_OTP_TTL_MS + 1,
  });
  assert.equal(expiredRes.ok, false);
  if (!expiredRes.ok) assert.match(expiredRes.error, /expired/i);
});

test('verifyChallengeTokenFallback blocks replay of consumed tokens and enforces per-UID 5-attempt brute-force lockout', () => {
  const issuer = new EmailOtpStore();
  const coldInstance = new EmailOtpStore();
  const t0 = 1_750_600_000_000;
  const secret = 'test-signing-secret-replay-guard';

  const issued = issuer.issue('uid_replay_1', 'user1@wings.lk', t0, () => '518293');
  assert.equal(issued.ok, true);
  if (!issued.ok) return;

  const token = createOtpChallengeToken({
    uid: 'uid_replay_1',
    email: 'user1@wings.lk',
    codeHash: issued.codeHash,
    salt: issued.salt,
    expiresAt: issued.expiresAt,
    secret,
  });

  // First verification succeeds on cold instance
  const first = coldInstance.verifyChallengeTokenFallback({
    token,
    uid: 'uid_replay_1',
    email: 'user1@wings.lk',
    candidateCode: '518293',
    secret,
    nowMs: t0 + 10_000,
  });
  assert.equal(first.ok, true);

  // Replaying the exact same token immediately fails with "already been used"
  const replay = coldInstance.verifyChallengeTokenFallback({
    token,
    uid: 'uid_replay_1',
    email: 'user1@wings.lk',
    candidateCode: '518293',
    secret,
    nowMs: t0 + 11_000,
  });
  assert.equal(replay.ok, false);
  if (!replay.ok) {
    assert.equal(replay.status, 400);
    assert.match(replay.error, /already been used/i);
  }

  // Per-UID brute-force lockout on stateless path (max 5 failed attempts per 10-minute window)
  const issued2 = issuer.issue('uid_brute_1', 'brute@wings.lk', t0, () => '739104');
  assert.equal(issued2.ok, true);
  if (!issued2.ok) return;
  const token2 = createOtpChallengeToken({
    uid: 'uid_brute_1',
    email: 'brute@wings.lk',
    codeHash: issued2.codeHash,
    salt: issued2.salt,
    expiresAt: issued2.expiresAt,
    secret,
  });

  for (let attempt = 1; attempt < EMAIL_OTP_MAX_ATTEMPTS; attempt += 1) {
    const failRes = coldInstance.verifyChallengeTokenFallback({
      token: token2,
      uid: 'uid_brute_1',
      email: 'brute@wings.lk',
      candidateCode: '000000',
      secret,
      nowMs: t0 + attempt * 1000,
    });
    assert.equal(failRes.ok, false);
    if (!failRes.ok) {
      assert.equal(failRes.status, 400);
      assert.equal(failRes.remainingAttempts, EMAIL_OTP_MAX_ATTEMPTS - attempt);
    }
  }

  // 5th failed attempt triggers HTTP 429 lockout
  const fifthFail = coldInstance.verifyChallengeTokenFallback({
    token: token2,
    uid: 'uid_brute_1',
    email: 'brute@wings.lk',
    candidateCode: '000000',
    secret,
    nowMs: t0 + EMAIL_OTP_MAX_ATTEMPTS * 1000,
  });
  assert.equal(fifthFail.ok, false);
  if (!fifthFail.ok) {
    assert.equal(fifthFail.status, 429);
    assert.equal(fifthFail.remainingAttempts, 0);
  }

  // Even the real code is blocked with HTTP 429 during the lockout window
  const lockedOutValid = coldInstance.verifyChallengeTokenFallback({
    token: token2,
    uid: 'uid_brute_1',
    email: 'brute@wings.lk',
    candidateCode: '739104',
    secret,
    nowMs: t0 + EMAIL_OTP_MAX_ATTEMPTS * 1000 + 2000,
  });
  assert.equal(lockedOutValid.ok, false);
  if (!lockedOutValid.ok) {
    assert.equal(lockedOutValid.status, 429);
  }
});

test('Channel-bound HMAC tokens enforce email and authenticator channel isolation and revokeAllForUid', () => {
  const store = new EmailOtpStore();
  const coldInstance = new EmailOtpStore();
  const t0 = 1_750_700_000_000;
  const secret = 'channel-bound-test-secret';

  const authIssued = store.issue('uid_ch_1:authenticator', 'buyer@wings.lk', t0, () => '482915');
  assert.equal(authIssued.ok, true);
  if (!authIssued.ok) return;

  const authToken = createOtpChallengeToken({
    uid: 'uid_ch_1',
    email: 'buyer@wings.lk',
    codeHash: authIssued.codeHash,
    salt: authIssued.salt,
    expiresAt: authIssued.expiresAt,
    secret,
    channel: 'authenticator',
    maskedDestination: 'Google Authenticator',
  });

  // Attempting to replay an authenticator token on email MUST fail with 403
  const crossChannelEmail = verifyOtpChallengeToken({
    token: authToken,
    uid: 'uid_ch_1',
    email: 'buyer@wings.lk',
    candidateCode: '482915',
    secret,
    expectedChannel: 'email',
    nowMs: t0 + 10_000,
  });
  assert.equal(crossChannelEmail.ok, false);
  if (!crossChannelEmail.ok) {
    assert.equal(crossChannelEmail.status, 403);
    assert.match(crossChannelEmail.error, /different verification channel/i);
  }

  // Verifying with the matching authenticator channel succeeds once and rejects replay
  const validAuth = coldInstance.verifyChallengeTokenFallback({
    token: authToken,
    uid: 'uid_ch_1',
    email: 'buyer@wings.lk',
    candidateCode: '482915',
    secret,
    expectedChannel: 'authenticator',
    nowMs: t0 + 12_000,
  });
  assert.equal(validAuth.ok, true);

  const replayedAuth = coldInstance.verifyChallengeTokenFallback({
    token: authToken,
    uid: 'uid_ch_1',
    email: 'buyer@wings.lk',
    candidateCode: '482915',
    secret,
    expectedChannel: 'authenticator',
    nowMs: t0 + 13_000,
  });
  assert.equal(replayedAuth.ok, false);

  // Email channel issue & revokeAllForUid clears both email and authenticator keys
  const emailIssued = store.issue('uid_ch_1:email', 'buyer@wings.lk', t0, () => '903417');
  assert.equal(emailIssued.ok, true);
  store.revokeAllForUid('uid_ch_1');
  assert.equal(store.getRecordForDebug('uid_ch_1:authenticator'), undefined);
  assert.equal(store.getRecordForDebug('uid_ch_1:email'), undefined);

  // Owner alert email includes Verified via Google Authenticator badge
  const alert = buildOwnerApprovalAlertMessage({
    requesterUid: 'uid_ch_1',
    requesterName: 'Kasun Perera',
    requesterEmail: 'buyer@wings.lk',
    verificationChannel: 'authenticator',
    maskedDestination: 'Google Authenticator',
  });
  assert.match(alert.text, /Verified via Google Authenticator/);
  assert.match(alert.html, /Verified via Google Authenticator/);
});

test('Dual Email Verification embeds 6-digit code (primary) + optional signed one-click link with single-use replay protection', () => {
  const store = new EmailOtpStore();
  const t0 = 1_750_800_000_000;
  const secret = 'dual-email-link-secret-2026';

  const issued = store.issue('uid_dual_1', 'Staff@Wings.lk', t0, () => '729416');
  assert.equal(issued.ok, true);
  if (!issued.ok) return;

  const linkToken = createEmailLinkToken({
    uid: 'uid_dual_1',
    email: 'Staff@Wings.lk',
    expiresAt: issued.expiresAt,
    secret,
  });
  store.attachPairedLinkToken('uid_dual_1', linkToken);

  const verificationLinkUrl = `https://wings.example.com/verify-email?mode=emailToken&token=${encodeURIComponent(
    linkToken
  )}`;
  const msg = buildEmailOtpMessage({
    code: issued.code,
    recipientName: 'Nimal <Perera>',
    verificationLinkUrl,
  });

  // 6 compact Clear Liquid Glass digit tiles appear before the optional one-click button
  const digitMatches = Array.from(msg.html.matchAll(/<td[^>]*width="44"[^>]*>(\d)<\/td>/g)).map(
    (m) => m[1]
  );
  assert.deepEqual(digitMatches, ['7', '2', '9', '4', '1', '6']);
  const trayIdx = msg.html.indexOf('aria-label="729416"');
  const buttonIdx = msg.html.indexOf('Or Verify with One Click');
  assert.ok(trayIdx > 0 && buttonIdx > trayIdx);
  assert.match(msg.html, /@keyframes wingsBackdropDrift/);
  assert.doesNotMatch(msg.html, /wings-wash-a|wings-wash-b/i);
  assert.doesNotMatch(msg.html, /position\s*:\s*(absolute|relative)|z-index/i);
  assert.match(msg.html, /Quick copy:/);
  assert.match(msg.html, /user-select:all;-webkit-user-select:all;[^>]*>729416<\/span>/);
  assert.match(msg.html, /Wings Enterprises/);
  assert.match(msg.html, /Your 6-Digit Verification Code/);
  assert.match(msg.html, /Prefer a single click instead of typing the code\?/);
  assert.match(msg.html, /Having trouble with the button\?/);
  assert.match(msg.html, /Open verification link/);
  assert.match(msg.html, /href="https:\/\/wings\.example\.com\/verify-email\?mode=emailToken/);
  // Raw wrapped URL text must never clutter the visible HTML body
  assert.doesNotMatch(msg.html, /Or open this link:/i);
  const htmlWithoutHrefValues = msg.html.replace(/href="[^"]*"/g, '');
  assert.doesNotMatch(htmlWithoutHrefValues, /mode=emailToken/);
  // Plain-text fallback still includes the code and raw clickable URL
  assert.match(msg.text, /729416/);
  assert.match(msg.text, /Or verify with one click:/);
  assert.match(msg.text, /mode=emailToken/);
  assert.doesNotMatch(msg.html, /<Perera>/);

  // Tampered or wrong-UID link token is rejected
  const tampered = verifyEmailLinkToken({
    token: `${linkToken.slice(0, -4)}XXXX`,
    uid: 'uid_dual_1',
    email: 'staff@wings.lk',
    secret,
    nowMs: t0 + 5_000,
  });
  assert.equal(tampered.ok, false);

  const wrongUser = verifyEmailLinkToken({
    token: linkToken,
    uid: 'uid_other',
    email: 'staff@wings.lk',
    secret,
    nowMs: t0 + 5_000,
  });
  assert.equal(wrongUser.ok, false);
  if (!wrongUser.ok) assert.equal(wrongUser.status, 403);

  // Expired link token is rejected
  const expired = verifyEmailLinkToken({
    token: linkToken,
    uid: 'uid_dual_1',
    email: 'staff@wings.lk',
    secret,
    nowMs: t0 + EMAIL_OTP_TTL_MS + 1,
  });
  assert.equal(expired.ok, false);
  if (!expired.ok) assert.match(expired.error, /expired/i);

  // Valid single-use link succeeds once, revokes paired 6-digit OTP, and blocks link replay
  const okLink = store.verifyEmailLinkTokenOnce({
    token: linkToken,
    uid: 'uid_dual_1',
    email: 'staff@wings.lk',
    secret,
    nowMs: t0 + 10_000,
  });
  assert.equal(okLink.ok, true);

  const replayLink = store.verifyEmailLinkTokenOnce({
    token: linkToken,
    uid: 'uid_dual_1',
    email: 'staff@wings.lk',
    secret,
    nowMs: t0 + 11_000,
  });
  assert.equal(replayLink.ok, false);
  if (!replayLink.ok) assert.match(replayLink.error, /already been used/i);

  const pairedOtpAfterLink = store.verify('uid_dual_1', '729416', t0 + 12_000);
  assert.equal(pairedOtpAfterLink.ok, false);
});

test('markChallengeTokenConsumed prevents replaying an in-memory-verified OTP through stateless fallback', () => {
  const store = new EmailOtpStore();
  const t0 = 1_750_900_000_000;
  const secret = 'test-signing-secret-inmem-replay';

  const issued = store.issue('uid_inmem_1', 'client@wings.lk', t0, () => '619482');
  assert.equal(issued.ok, true);
  if (!issued.ok) return;

  const token = createOtpChallengeToken({
    uid: 'uid_inmem_1',
    email: 'client@wings.lk',
    codeHash: issued.codeHash,
    salt: issued.salt,
    expiresAt: issued.expiresAt,
    secret,
    channel: 'email',
    maskedDestination: 'cl***@wings.lk',
  });

  // In-memory verification succeeds and marks challengeToken consumed
  const inMemRes = store.verify('uid_inmem_1', '619482', t0 + 5_000);
  assert.equal(inMemRes.ok, true);
  store.markChallengeTokenConsumed(token, t0 + 5_000);

  // Attempting to replay via stateless fallback must be rejected immediately
  const replayRes = store.verifyChallengeTokenFallback({
    token,
    uid: 'uid_inmem_1',
    email: 'client@wings.lk',
    candidateCode: '619482',
    secret,
    expectedChannel: 'email',
    nowMs: t0 + 6_000,
  });
  assert.equal(replayRes.ok, false);
  if (!replayRes.ok) {
    assert.match(replayRes.error, /already been used/i);
  }

  // Fresh cold instance returns signed maskedDestination on first stateless verify
  const cold = new EmailOtpStore();
  const coldRes = cold.verifyChallengeTokenFallback({
    token,
    uid: 'uid_inmem_1',
    email: 'client@wings.lk',
    candidateCode: '619482',
    secret,
    expectedChannel: 'email',
    nowMs: t0 + 7_000,
  });
  assert.equal(coldRes.ok, true);
  if (coldRes.ok) {
    assert.equal(coldRes.maskedDestination, 'cl***@wings.lk');
  }
});






