import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TOTP_DIGITS,
  TOTP_ISSUER,
  TOTP_MAX_ATTEMPTS,
  TOTP_PERIOD_SEC,
  TotpVerificationGuard,
  buildTotpOtpauthUri,
  decodeBase32,
  encodeBase32,
  formatManualTotpKey,
  generateTotpCode,
  generateTotpSecret,
  sealTotpSetupToken,
  unsealTotpSetupToken,
  verifyTotpCode,
} from './totpAuth.js';

const RFC_6238_SHA1_SECRET_ASCII = '12345678901234567890';
const RFC_6238_SHA1_SECRET_B32 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const TEST_SIGNING_SECRET = 'test-signing-secret-wings-enterprises-2026';

test('encodeBase32 and decodeBase32 round-trip and normalize formatting', () => {
  const raw = Buffer.from(RFC_6238_SHA1_SECRET_ASCII, 'ascii');
  const encoded = encodeBase32(raw);
  assert.equal(encoded, RFC_6238_SHA1_SECRET_B32);

  const decoded = decodeBase32('gezd gnbv-gy3t qojq=gezd-gnbv gy3t qojq');
  assert.deepEqual(decoded, raw);

  assert.throws(() => decodeBase32(''), /Empty Base32/);
  assert.throws(() => decodeBase32('INVALID0189'), /Invalid Base32/);
});

test('generateTotpSecret, formatManualTotpKey, and buildTotpOtpauthUri produce RFC-compliant values', () => {
  const secret = generateTotpSecret();
  assert.match(secret, /^[A-Z2-7]{32}$/);

  const formatted = formatManualTotpKey(secret);
  assert.equal(formatted.replace(/\s+/g, ''), secret);
  assert.equal(formatted.split(' ').length, 8);

  const uri = buildTotpOtpauthUri({
    secret,
    accountEmail: 'buyer@wings.lk',
  });
  assert.ok(uri.startsWith('otpauth://totp/'));
  assert.ok(uri.includes(encodeURIComponent(TOTP_ISSUER)));
  assert.ok(uri.includes(encodeURIComponent('buyer@wings.lk')));
  assert.ok(uri.includes(`secret=${secret}`));
  assert.ok(uri.includes(`issuer=${encodeURIComponent(TOTP_ISSUER)}`));
  assert.ok(uri.includes(`algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_PERIOD_SEC}`));
});

test('generateTotpCode matches RFC 6238 SHA-1 reference vectors (6 digits)', () => {
  // RFC 6238 Appendix B: SHA-1 8-digit vectors are 94287082 (t=59) and 07081804 (t=1111111109)
  // Truncated to 6 digits: 287082 and 081804.
  assert.equal(generateTotpCode(RFC_6238_SHA1_SECRET_B32, 59_000), '287082');
  assert.equal(generateTotpCode(RFC_6238_SHA1_SECRET_B32, 1_111_111_109_000), '081804');
});

test('verifyTotpCode accepts -1, 0, +1 step drift and rejects +/-2 steps or malformed input', () => {
  const nowMs = 1_760_000_000_000;
  const secret = generateTotpSecret();

  for (const offset of [-1, 0, 1]) {
    const code = generateTotpCode(secret, nowMs, offset);
    const result = verifyTotpCode(secret, code, nowMs, 1);
    assert.equal(result.valid, true, `expected offset ${offset} to validate`);
  }

  for (const offset of [-2, 2]) {
    const code = generateTotpCode(secret, nowMs, offset);
    const result = verifyTotpCode(secret, code, nowMs, 1);
    assert.equal(result.valid, false, `expected offset ${offset} to fail`);
  }

  assert.equal(verifyTotpCode(secret, '12345', nowMs).valid, false);
  assert.equal(verifyTotpCode(secret, 'abcdef', nowMs).valid, false);
});

test('sealTotpSetupToken and unsealTotpSetupToken enforce integrity, account binding, and expiry', () => {
  const nowMs = 1_760_000_000_000;
  const secret = generateTotpSecret();
  const sealed = sealTotpSetupToken({
    uid: 'uid-alice',
    email: 'Alice@Example.com',
    secret,
    signingSecret: TEST_SIGNING_SECRET,
    nowMs,
    ttlMs: 60_000,
  });

  const valid = unsealTotpSetupToken({
    token: sealed.token,
    uid: 'uid-alice',
    email: 'alice@example.com',
    signingSecret: TEST_SIGNING_SECRET,
    nowMs: nowMs + 10_000,
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.secret, secret);
    assert.ok(valid.nonce.length >= 16);
  }

  // Tampered signature
  const tamperedSig = `${sealed.token.slice(0, -2)}AA`;
  const badSig = unsealTotpSetupToken({
    token: tamperedSig,
    uid: 'uid-alice',
    email: 'alice@example.com',
    signingSecret: TEST_SIGNING_SECRET,
    nowMs: nowMs + 10_000,
  });
  assert.equal(badSig.ok, false);
  if (!badSig.ok) {
    assert.equal(badSig.status, 400);
  }

  // Wrong UID / account binding (AAD failure)
  const wrongUid = unsealTotpSetupToken({
    token: sealed.token,
    uid: 'uid-bob',
    email: 'alice@example.com',
    signingSecret: TEST_SIGNING_SECRET,
    nowMs: nowMs + 10_000,
  });
  assert.equal(wrongUid.ok, false);
  if (!wrongUid.ok) {
    assert.equal(wrongUid.status, 403);
  }

  // Wrong email
  const wrongEmail = unsealTotpSetupToken({
    token: sealed.token,
    uid: 'uid-alice',
    email: 'bob@example.com',
    signingSecret: TEST_SIGNING_SECRET,
    nowMs: nowMs + 10_000,
  });
  assert.equal(wrongEmail.ok, false);
  if (!wrongEmail.ok) {
    assert.equal(wrongEmail.status, 403);
  }

  // Expired token
  const expired = unsealTotpSetupToken({
    token: sealed.token,
    uid: 'uid-alice',
    email: 'alice@example.com',
    signingSecret: TEST_SIGNING_SECRET,
    nowMs: nowMs + 61_000,
  });
  assert.equal(expired.ok, false);
  if (!expired.ok) {
    assert.equal(expired.status, 400);
  }
});

test('TotpVerificationGuard prevents replay, enforces 5-attempt lockout, and resets on revokeForUid', () => {
  const guard = new TotpVerificationGuard();
  const nowMs = 1_760_000_000_000;
  const secret1 = generateTotpSecret();
  const sealed1 = sealTotpSetupToken({
    uid: 'uid-user1',
    email: 'user1@wings.lk',
    secret: secret1,
    signingSecret: TEST_SIGNING_SECRET,
    nowMs,
  });

  const validCode1 = generateTotpCode(secret1, nowMs);
  const firstOk = guard.verifyAndRecord({
    uid: 'uid-user1',
    email: 'user1@wings.lk',
    code: validCode1,
    setupToken: sealed1.token,
    signingSecret: TEST_SIGNING_SECRET,
    nowMs,
  });
  assert.equal(firstOk.ok, true);

  // Reusing the same setup token/nonce must be rejected
  const replaySameNonce = guard.verifyAndRecord({
    uid: 'uid-user1',
    email: 'user1@wings.lk',
    code: validCode1,
    setupToken: sealed1.token,
    signingSecret: TEST_SIGNING_SECRET,
    nowMs: nowMs + 1_000,
  });
  assert.equal(replaySameNonce.ok, false);
  if (!replaySameNonce.ok) {
    assert.equal(replaySameNonce.status, 400);
  }

  // Even with a fresh setup token, replaying the same 30-second step for the same UID must be rejected
  const secret2 = generateTotpSecret();
  const sealed2 = sealTotpSetupToken({
    uid: 'uid-user1',
    email: 'user1@wings.lk',
    secret: secret2,
    signingSecret: TEST_SIGNING_SECRET,
    nowMs: nowMs + 1_000,
  });
  const validCode2SameStep = generateTotpCode(secret2, nowMs + 1_000);
  const replaySameStep = guard.verifyAndRecord({
    uid: 'uid-user1',
    email: 'user1@wings.lk',
    code: validCode2SameStep,
    setupToken: sealed2.token,
    signingSecret: TEST_SIGNING_SECRET,
    nowMs: nowMs + 1_000,
  });
  assert.equal(replaySameStep.ok, false);
  if (!replaySameStep.ok) {
    assert.equal(replaySameStep.status, 400);
  }

  // Brute-force 5-attempt lockout on a new UID
  const secret3 = generateTotpSecret();
  const sealed3 = sealTotpSetupToken({
    uid: 'uid-brute',
    email: 'brute@wings.lk',
    secret: secret3,
    signingSecret: TEST_SIGNING_SECRET,
    nowMs,
  });
  const goodCode3 = generateTotpCode(secret3, nowMs);
  const badCode3 = goodCode3 === '000000' ? '999999' : '000000';

  for (let i = 1; i <= TOTP_MAX_ATTEMPTS; i += 1) {
    const res = guard.verifyAndRecord({
      uid: 'uid-brute',
      email: 'brute@wings.lk',
      code: badCode3,
      setupToken: sealed3.token,
      signingSecret: TEST_SIGNING_SECRET,
      nowMs: nowMs + i * 100,
    });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, i < TOTP_MAX_ATTEMPTS ? 400 : 429);
    }
  }

  // Even a valid code must be blocked while locked out
  const lockedRes = guard.verifyAndRecord({
    uid: 'uid-brute',
    email: 'brute@wings.lk',
    code: goodCode3,
    setupToken: sealed3.token,
    signingSecret: TEST_SIGNING_SECRET,
    nowMs: nowMs + 1_000,
  });
  assert.equal(lockedRes.ok, false);
  if (!lockedRes.ok) {
    assert.equal(lockedRes.status, 429);
  }

  // revokeForUid clears failure lockout and used steps
  guard.revokeForUid('uid-brute');
  const afterRevoke = guard.verifyAndRecord({
    uid: 'uid-brute',
    email: 'brute@wings.lk',
    code: goodCode3,
    setupToken: sealed3.token,
    signingSecret: TEST_SIGNING_SECRET,
    nowMs: nowMs + 2_000,
  });
  assert.equal(afterRevoke.ok, true);
});
