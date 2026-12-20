import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTH_SYNC_CHANNEL_NAME,
  DEFAULT_VERIFICATION_CHANNELS_STATUS,
  DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC,
  INITIAL_OWNER_EMAIL,
  VERIFICATION_CHANNELS,
  canDemoteOwnerRole,
  computeCooldownRemainingSec,
  createInitialChannelCooldowns,
  extractSixDigitOtp,
  formatCountdownTimer,
  formatVerificationChannelBadge,
  isApprovedOwnerAccount,
  isValidVerificationChannel,
  parseApprovalDeepLink,
  parseCrossTabEmailVerifiedEvent,
  parseFirebaseAuthActionLink,
  parseUserAgentSummary,
  resolveApprovalGateStep,
  resolveClientOsFromHints,
  sanitizeAuthContinueUrl,
  setChannelCooldownValue,
  tickChannelCooldowns,
  type ApprovedUserRecord,
} from './accessApproval';
import {
  LIQUID_CARD_ELEVATION_SPRING,
  LIQUID_CARD_HOVER_ELEVATION,
  LIQUID_MODAL_SPRING,
  LIQUID_MODAL_VARIANTS,
} from './liquidModalMotion';

test('Already approved user enters immediately without OTP or approval prompt', () => {
  assert.equal(
    resolveApprovalGateStep({
      hasApprovedRecord: true,
      isApproved: true,
      hasExistingUserProfile: false,
      userEmail: 'member@example.com',
      emailVerified: true,
    }),
    'allow'
  );
});

test('Blocked account overrides prior approval, existing profile, and pending requests', () => {
  assert.equal(
    resolveApprovalGateStep({
      hasApprovedRecord: true,
      isApproved: true,
      isBlocked: true,
      hasExistingUserProfile: true,
      userEmail: INITIAL_OWNER_EMAIL,
      emailVerified: true,
    }),
    'blocked'
  );

  assert.equal(
    resolveApprovalGateStep({
      hasApprovedRecord: false,
      isApproved: false,
      hasExistingUserProfile: false,
      userEmail: 'declined@example.com',
      emailVerified: true,
      existingRequest: { status: 'declined', emailOtpVerified: true, blocked: true },
    }),
    'blocked'
  );
});

test('Existing user with /users/{uid} profile is auto-bootstrapped as owner', () => {
  assert.equal(
    resolveApprovalGateStep({
      hasApprovedRecord: false,
      isApproved: false,
      hasExistingUserProfile: true,
      userEmail: 'legacy-user@example.com',
      emailVerified: true,
    }),
    'bootstrap_owner'
  );
});

test('Initial owner email with verified email is auto-bootstrapped as owner', () => {
  assert.equal(
    resolveApprovalGateStep({
      hasApprovedRecord: false,
      isApproved: false,
      hasExistingUserProfile: false,
      userEmail: INITIAL_OWNER_EMAIL.toUpperCase(),
      emailVerified: true,
    }),
    'bootstrap_owner'
  );
});

test('Brand-new user starts at email_otp, moves to waiting_approval, and respects declined state', () => {
  assert.equal(
    resolveApprovalGateStep({
      hasApprovedRecord: false,
      isApproved: false,
      hasExistingUserProfile: false,
      userEmail: 'new-staff@example.com',
      emailVerified: true,
      existingRequest: null,
    }),
    'email_otp'
  );

  assert.equal(
    resolveApprovalGateStep({
      hasApprovedRecord: false,
      isApproved: false,
      hasExistingUserProfile: false,
      userEmail: 'new-staff@example.com',
      emailVerified: true,
      existingRequest: { status: 'pending', emailOtpVerified: true },
    }),
    'waiting_approval'
  );

  assert.equal(
    resolveApprovalGateStep({
      hasApprovedRecord: false,
      isApproved: false,
      hasExistingUserProfile: false,
      userEmail: 'new-staff@example.com',
      emailVerified: true,
      existingRequest: { status: 'declined', emailOtpVerified: true },
    }),
    'declined'
  );
});

test('Multi-owner RBAC enforces owner checks and protects last remaining owner from demotion', () => {
  const mkUser = (uid: string, role: 'owner' | 'member', approved = true): ApprovedUserRecord => ({
    uid,
    email: `${uid}@example.com`,
    displayName: uid,
    role,
    approved,
    emailOtpVerified: true,
    approvedBy: 'owner@example.com',
    approvedAt: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  });

  const singleOwnerTeam = [mkUser('owner_1', 'owner'), mkUser('member_1', 'member')];
  assert.equal(isApprovedOwnerAccount(singleOwnerTeam, 'owner_1'), true);
  assert.equal(isApprovedOwnerAccount(singleOwnerTeam, 'member_1'), false);
  assert.equal(canDemoteOwnerRole(singleOwnerTeam, 'owner_1').allowed, false);
  assert.equal(canDemoteOwnerRole(singleOwnerTeam, 'member_1').allowed, true);

  const multiOwnerTeam = [
    mkUser('owner_1', 'owner'),
    mkUser('owner_2', 'owner'),
    mkUser('member_1', 'member'),
  ];
  assert.equal(isApprovedOwnerAccount(multiOwnerTeam, 'owner_2'), true);
  assert.equal(canDemoteOwnerRole(multiOwnerTeam, 'owner_1').allowed, true);
  assert.equal(canDemoteOwnerRole(multiOwnerTeam, 'owner_2').allowed, true);
});

test('parseApprovalDeepLink parses email verification redirects and owner review deep links safely', () => {
  assert.deepEqual(parseApprovalDeepLink('?approval_portal=1'), {
    isEmailVerificationReturn: true,
    isOwnerReviewPortal: false,
    targetRequestUid: null,
  });

  assert.deepEqual(parseApprovalDeepLink('?mode=verifyEmail&oobCode=xyz'), {
    isEmailVerificationReturn: true,
    isOwnerReviewPortal: false,
    targetRequestUid: null,
  });

  assert.deepEqual(parseApprovalDeepLink('?review_access=uid_req_42'), {
    isEmailVerificationReturn: false,
    isOwnerReviewPortal: true,
    targetRequestUid: 'uid_req_42',
  });

  // Malicious query values should not become targetRequestUid
  assert.deepEqual(parseApprovalDeepLink('?review_access=<script>alert(1)</script>'), {
    isEmailVerificationReturn: false,
    isOwnerReviewPortal: true,
    targetRequestUid: null,
  });
});

test('parseUserAgentSummary classifies desktop, mobile, and tablet devices cleanly', () => {
  const winChrome = parseUserAgentSummary(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  );
  assert.equal(winChrome.browser, 'Google Chrome 131');
  assert.equal(winChrome.os, 'Windows 10/11');
  assert.equal(winChrome.device, 'Desktop (Windows 10/11)');

  const iphoneSafari = parseUserAgentSummary(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
  );
  assert.equal(iphoneSafari.browser, 'Safari 18');
  assert.equal(iphoneSafari.os, 'iOS 18');
  assert.equal(iphoneSafari.device, 'Mobile (iOS 18)');

  assert.equal(LIQUID_MODAL_SPRING.type, 'spring');
  assert.ok(LIQUID_MODAL_VARIANTS.visible.scale === 1);
});

test('Account removed without blocking requires fresh email_otp + approval (not blocked, not auto-bootstrapped as owner)', () => {
  assert.equal(
    resolveApprovalGateStep({
      hasApprovedRecord: false,
      isApproved: false,
      isBlocked: false,
      hasExistingUserProfile: true,
      userEmail: 'removed-member@example.com',
      emailVerified: true,
      existingRequest: { status: 'removed', emailOtpVerified: false, blocked: false },
    }),
    'email_otp'
  );

  // Even without a prior profile, removed status stays unblocked at email_otp
  assert.equal(
    resolveApprovalGateStep({
      hasApprovedRecord: false,
      isApproved: false,
      isBlocked: false,
      hasExistingUserProfile: false,
      userEmail: 'removed-member@example.com',
      emailVerified: false,
      existingRequest: { status: 'removed', emailOtpVerified: false, blocked: false },
    }),
    'email_otp'
  );
});

test('parseFirebaseAuthActionLink detects Firebase verifyEmail action URLs and dedicated Liquid Glass routes', () => {
  const firebaseStyle = parseFirebaseAuthActionLink(
    '?mode=verifyEmail&oobCode=XtPvk99fVjdYb7oyWbrliZSo9G11ffr&apiKey=AIzaTest&continueUrl=https%3A%2F%2Fwings-enterprises-liquid-glass-quotation-erp-suit.ai.studio%2F%3Fapproval_portal%3D1&lang=en',
    '/__/auth/action'
  );
  assert.equal(firebaseStyle.isAuthActionPage, true);
  assert.equal(firebaseStyle.mode, 'verifyEmail');
  assert.equal(firebaseStyle.oobCode, 'XtPvk99fVjdYb7oyWbrliZSo9G11ffr');
  assert.equal(
    firebaseStyle.continueUrl,
    'https://wings-enterprises-liquid-glass-quotation-erp-suit.ai.studio/?approval_portal=1'
  );
  assert.equal(firebaseStyle.lang, 'en');
  assert.equal(firebaseStyle.isPreview, false);

  const customRoute = parseFirebaseAuthActionLink('?preview=1', '/verify-email');
  assert.equal(customRoute.isAuthActionPage, true);
  assert.equal(customRoute.mode, 'verifyEmail');
  assert.equal(customRoute.isPreview, true);

  const rootWithCode = parseFirebaseAuthActionLink(
    '?mode=verifyEmail&oobCode=sample_code_123',
    '/'
  );
  assert.equal(rootWithCode.isAuthActionPage, true);
  assert.equal(rootWithCode.oobCode, 'sample_code_123');

  const dualEmailToken = parseFirebaseAuthActionLink(
    '?mode=emailToken&token=v1.abc.def',
    '/verify-email'
  );
  assert.equal(dualEmailToken.isAuthActionPage, true);
  assert.equal(dualEmailToken.mode, 'emailToken');
  assert.equal(dualEmailToken.emailToken, 'v1.abc.def');

  const normalAppRoute = parseFirebaseAuthActionLink('?approval_portal=1', '/');
  assert.equal(normalAppRoute.isAuthActionPage, false);
});

test('sanitizeAuthContinueUrl allows trusted origins and blocks open redirects', () => {
  assert.equal(
    sanitizeAuthContinueUrl(
      'https://wings-enterprises-liquid-glass-quotation-erp-suit.ai.studio/?approval_portal=1',
      'http://localhost:3000'
    ),
    'https://wings-enterprises-liquid-glass-quotation-erp-suit.ai.studio/?approval_portal=1'
  );

  assert.equal(
    sanitizeAuthContinueUrl('http://localhost:3000/?approval_portal=1', 'http://localhost:3000'),
    '/?approval_portal=1'
  );

  assert.equal(
    sanitizeAuthContinueUrl('/?approval_portal=1', 'http://localhost:3000'),
    '/?approval_portal=1'
  );

  // Untrusted external or javascript: URLs must safely fall back
  assert.equal(
    sanitizeAuthContinueUrl('https://evil.example.com/steal', 'http://localhost:3000'),
    '/?approval_portal=1'
  );
  assert.equal(
    sanitizeAuthContinueUrl('javascript:alert(1)', 'http://localhost:3000'),
    '/?approval_portal=1'
  );
  assert.equal(
    sanitizeAuthContinueUrl('//evil.example.com/steal', 'http://localhost:3000'),
    '/?approval_portal=1'
  );
});

test('computeCooldownRemainingSec and formatCountdownTimer enforce default 60s verification resend countdown cleanly', () => {
  assert.equal(DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC, 60);
  const sentAt = 1_750_000_000_000;

  // Immediately after send -> full 60s
  assert.equal(computeCooldownRemainingSec(sentAt, sentAt), 60);
  // 15.2s later -> 45s remaining
  assert.equal(computeCooldownRemainingSec(sentAt, sentAt + 15_200), 45);
  // After 60s elapsed -> 0 (unlocked for resend)
  assert.equal(computeCooldownRemainingSec(sentAt, sentAt + 60_000), 0);
  assert.equal(computeCooldownRemainingSec(sentAt, sentAt + 95_000), 0);
  // Missing / invalid timestamps -> 0
  assert.equal(computeCooldownRemainingSec(null, sentAt), 0);
  assert.equal(computeCooldownRemainingSec(undefined, sentAt), 0);

  // Readable timer formatting
  assert.equal(formatCountdownTimer(60), '1:00');
  assert.equal(formatCountdownTimer(45), '0:45');
  assert.equal(formatCountdownTimer(5), '0:05');
  assert.equal(formatCountdownTimer(0), '0:00');
});

test('2-channel verification badges and default channel status support only Email and Google Authenticator', () => {
  assert.deepEqual([...VERIFICATION_CHANNELS], ['email', 'authenticator']);
  assert.equal(isValidVerificationChannel('email'), true);
  assert.equal(isValidVerificationChannel('authenticator'), true);
  assert.equal(isValidVerificationChannel('sms'), false);
  assert.equal(isValidVerificationChannel('phone_call'), false);
  assert.equal(isValidVerificationChannel('whatsapp'), false);
  assert.equal(isValidVerificationChannel('telegram'), false);

  assert.deepEqual(formatVerificationChannelBadge('authenticator', 'Google Authenticator'), {
    label: 'Verified via Google Authenticator',
    detail: 'Google Authenticator',
  });
  assert.deepEqual(formatVerificationChannelBadge('email', 'user@wings.lk'), {
    label: 'Verified via Email',
    detail: 'user@wings.lk',
  });
  assert.deepEqual(formatVerificationChannelBadge(undefined, null), {
    label: 'Verified via Email',
    detail: null,
  });

  // Both free channels are active by default with zero extra secrets
  assert.equal(DEFAULT_VERIFICATION_CHANNELS_STATUS.email.available, true);
  assert.equal(DEFAULT_VERIFICATION_CHANNELS_STATUS.authenticator.available, true);
  assert.equal(DEFAULT_VERIFICATION_CHANNELS_STATUS.authenticator.provider, 'rfc6238_totp');
  assert.equal(DEFAULT_VERIFICATION_CHANNELS_STATUS.authenticator.zeroSetup, true);
});

test('per-channel cooldown state isolates Email and Authenticator timers independently', () => {
  const initial = createInitialChannelCooldowns(0);
  assert.deepEqual(initial, { email: 0, authenticator: 0 });

  // Starting a 60s cooldown on Email must NOT disable Authenticator
  const afterEmail = setChannelCooldownValue(initial, 'email', 60);
  assert.equal(afterEmail.email, 60);
  assert.equal(afterEmail.authenticator, 0);

  // Starting a 30s cooldown on Authenticator keeps Email at 60
  const afterBoth = setChannelCooldownValue(afterEmail, 'authenticator', 30);
  assert.deepEqual(afterBoth, { email: 60, authenticator: 30 });

  // Ticking decrements only active channels and clamps cleanly at 0
  const afterTick = tickChannelCooldowns(afterBoth);
  assert.deepEqual(afterTick, { email: 59, authenticator: 29 });

  const oneSecLeft = { email: 2, authenticator: 1 };
  assert.deepEqual(tickChannelCooldowns(oneSecLeft), { email: 1, authenticator: 0 });

  // No-op tick when all channels are 0 returns identical reference
  assert.strictEqual(tickChannelCooldowns(initial), initial);
});

test('LIQUID_CARD_HOVER_ELEVATION defines smooth spring lift, subtle scale, and non-neon shadow', () => {
  assert.equal(LIQUID_CARD_ELEVATION_SPRING.type, 'spring');
  assert.ok(LIQUID_CARD_ELEVATION_SPRING.stiffness > 0);
  assert.ok(LIQUID_CARD_ELEVATION_SPRING.damping > 0);
  assert.ok(LIQUID_CARD_HOVER_ELEVATION.y < 0);
  assert.ok(LIQUID_CARD_HOVER_ELEVATION.scale > 1 && LIQUID_CARD_HOVER_ELEVATION.scale <= 1.03);
  assert.ok(LIQUID_CARD_HOVER_ELEVATION.boxShadow.includes('rgba('));
});

test('extractSixDigitOtp extracts 6 digits cleanly from spaced, tabbed, or multiline clipboard text', () => {
  assert.equal(extractSixDigitOtp('482916'), '482916');
  assert.equal(extractSixDigitOtp('4\t8\t2\t9\t1\t6'), '482916');
  assert.equal(extractSixDigitOtp('482 916\n'), '482916');
  assert.equal(extractSixDigitOtp('Quick copy: 729-416 (expires in 10 minutes)'), '729416');
  assert.equal(extractSixDigitOtp('12345'), '12345');
  assert.equal(extractSixDigitOtp('no digits here'), '');
});

test('parseCrossTabEmailVerifiedEvent validates wings-auth-sync payloads and rejects invalid events', () => {
  assert.equal(AUTH_SYNC_CHANNEL_NAME, 'wings-auth-sync');
  const parsedObj = parseCrossTabEmailVerifiedEvent({
    type: 'wings_email_verified',
    uid: 'uid_abc123',
    email: 'buyer@wings.lk',
    verifiedAt: '2026-12-16T04:00:00.000Z',
    nonce: 'n1',
  });
  assert.deepEqual(parsedObj, {
    type: 'wings_email_verified',
    uid: 'uid_abc123',
    email: 'buyer@wings.lk',
    verifiedAt: '2026-12-16T04:00:00.000Z',
    nonce: 'n1',
  });

  const parsedJson = parseCrossTabEmailVerifiedEvent(
    JSON.stringify({ type: 'wings_email_verified', uid: 'uid_xyz' })
  );
  assert.equal(parsedJson?.uid, 'uid_xyz');
  assert.equal(parsedJson?.type, 'wings_email_verified');

  assert.equal(parseCrossTabEmailVerifiedEvent({ type: 'other', uid: 'uid_1' }), null);
  assert.equal(parseCrossTabEmailVerifiedEvent({ type: 'wings_email_verified', uid: '' }), null);
  assert.equal(parseCrossTabEmailVerifiedEvent('not-json'), null);
});

test('resolveClientOsFromHints and parseUserAgentSummary accurately distinguish Windows 11 from Windows 10 via Client Hints', () => {
  const win10FrozenUa =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';

  // Windows 11 reports platformVersion major >= 13
  assert.equal(
    resolveClientOsFromHints('Windows 10/11', { platform: 'Windows', platformVersion: '15.0.0' }),
    'Windows 11'
  );
  assert.equal(
    resolveClientOsFromHints('Windows 10/11', { platform: 'Windows', platformVersion: '13.0.0' }),
    'Windows 11'
  );
  // Windows 10 reports platformVersion 1..12
  assert.equal(
    resolveClientOsFromHints('Windows 10/11', { platform: 'Windows', platformVersion: '10.0.0' }),
    'Windows 10'
  );

  const win11Summary = parseUserAgentSummary(win10FrozenUa, {
    platform: 'Windows',
    platformVersion: '15.0.0',
  });
  assert.equal(win11Summary.os, 'Windows 11');
  assert.equal(win11Summary.device, 'Desktop (Windows 11)');

  const win10Summary = parseUserAgentSummary(win10FrozenUa, {
    platform: 'Windows',
    platformVersion: '10.0.0',
  });
  assert.equal(win10Summary.os, 'Windows 10');
  assert.equal(win10Summary.device, 'Desktop (Windows 10)');

  // Without Client Hints, falls back gracefully to Windows 10/11
  const fallbackSummary = parseUserAgentSummary(win10FrozenUa);
  assert.equal(fallbackSummary.os, 'Windows 10/11');
});
