import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC,
  INITIAL_OWNER_EMAIL,
  VERIFICATION_CHANNELS,
  buildWhatsAppVerificationUrl,
  canDemoteOwnerRole,
  computeCooldownRemainingSec,
  createInitialChannelCooldowns,
  formatCountdownTimer,
  formatSpokenVerificationCode,
  formatVerificationChannelBadge,
  isApprovedOwnerAccount,
  isValidVerificationChannel,
  parseApprovalDeepLink,
  parseFirebaseAuthActionLink,
  parseUserAgentSummary,
  resolveApprovalGateStep,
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

test('4-channel verification badges, spoken voice phrase, and sanitized WhatsApp handshake URL work safely', () => {
  assert.deepEqual([...VERIFICATION_CHANNELS], ['email', 'sms', 'phone_call', 'whatsapp']);
  assert.equal(isValidVerificationChannel('email'), true);
  assert.equal(isValidVerificationChannel('sms'), true);
  assert.equal(isValidVerificationChannel('phone_call'), true);
  assert.equal(isValidVerificationChannel('whatsapp'), true);
  assert.equal(isValidVerificationChannel('telegram'), false);

  assert.deepEqual(formatVerificationChannelBadge('sms', '+94 •••• 4567'), {
    label: 'Verified via SMS',
    detail: '+94 •••• 4567',
  });
  assert.deepEqual(formatVerificationChannelBadge('phone_call', '+94 •••• 1122'), {
    label: 'Verified via Phone Call',
    detail: '+94 •••• 1122',
  });
  assert.deepEqual(formatVerificationChannelBadge('whatsapp', '+94 •••• 8899'), {
    label: 'Verified via WhatsApp',
    detail: '+94 •••• 8899',
  });
  assert.deepEqual(formatVerificationChannelBadge(undefined, null), {
    label: 'Verified via Email',
    detail: null,
  });

  // Spoken voice code formats digits clearly twice
  const spoken = formatSpokenVerificationCode('482915');
  assert.match(spoken, /4, 8, 2, 9, 1, 5/);
  assert.equal(formatSpokenVerificationCode('123'), '');

  // WhatsApp handshake URL builds strict https://wa.me/<digits>?text=... and rejects invalid phones/codes
  const waUrl = buildWhatsAppVerificationUrl('+94 77 123 4567', '654321', 'client@wings.lk');
  assert.ok(waUrl.startsWith('https://wa.me/94771234567?text='));
  assert.ok(decodeURIComponent(waUrl).includes('654321'));
  assert.equal(buildWhatsAppVerificationUrl('javascript:alert(1)', '654321'), '');
  assert.equal(buildWhatsAppVerificationUrl('12345', '654321'), '');
  assert.equal(buildWhatsAppVerificationUrl('+94771234567', 'abc'), '');
});

test('per-channel cooldown state isolates SMS, Phone Call, and WhatsApp timers independently', () => {
  const initial = createInitialChannelCooldowns(0);
  assert.deepEqual(initial, { sms: 0, phone_call: 0, whatsapp: 0 });

  // Starting a 60s cooldown on SMS must NOT disable Phone Call or WhatsApp
  const afterSms = setChannelCooldownValue(initial, 'sms', 60);
  assert.equal(afterSms.sms, 60);
  assert.equal(afterSms.phone_call, 0);
  assert.equal(afterSms.whatsapp, 0);

  // Starting a 30s cooldown on WhatsApp keeps SMS at 60 and Phone Call at 0
  const afterWa = setChannelCooldownValue(afterSms, 'whatsapp', 30);
  assert.deepEqual(afterWa, { sms: 60, phone_call: 0, whatsapp: 30 });

  // Ticking decrements only active channels and clamps cleanly at 0
  const afterTick = tickChannelCooldowns(afterWa);
  assert.deepEqual(afterTick, { sms: 59, phone_call: 0, whatsapp: 29 });

  const oneSecLeft = { sms: 1, phone_call: 0, whatsapp: 2 };
  assert.deepEqual(tickChannelCooldowns(oneSecLeft), { sms: 0, phone_call: 0, whatsapp: 1 });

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





