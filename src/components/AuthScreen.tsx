import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ShieldCheck,
  Sun,
  Moon,
  ArrowRight,
  Sparkles,
  AlertCircle,
  Mail,
  Lock,
  User as UserIcon,
  CheckCircle2,
  Clock,
  LogOut,
  RefreshCw,
  Ban,
  Smartphone,
} from 'lucide-react';
import { OFFICIAL_WINGS_LOGO_PATH } from '../utils/defaultPresets';
import { authFetch, readJsonResponse } from '../utils/safeFetchJson';
import { LiquidOtpInput } from './LiquidOtpInput';
import { LiquidSelect, type LiquidSelectOption } from './LiquidSelect';
import {
  DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC,
  createInitialChannelCooldowns,
  formatCountdownTimer,
  formatVerificationChannelBadge,
  setChannelCooldownValue,
  tickChannelCooldowns,
  type ChannelCooldownMap,
  type DetectedPhoneNumber,
  type EmailVerificationDeliveryMode,
  type RequestSecurityDetails,
  type VerificationChannel,
} from '../utils/accessApproval';
import {
  clearMfaRecaptcha,
  confirmStandaloneSmsVerification,
  getFirebaseErrorCode,
  getVerificationLinkCooldownRemaining,
  reloadCurrentUserEmailVerified,
  sendFirebaseVerificationEmail,
  startStandaloneSmsVerification,
  type StandaloneSmsSession,
} from '../services/firebase';
import { normalizeInternationalPhone, validateInternationalPhone } from '../utils/mfaPhoneUtils';
import { LIQUID_MODAL_SPRING } from '../utils/liquidModalMotion';

export interface ApprovalGateProps {
  step: 'email_otp' | 'waiting_approval' | 'declined' | 'blocked';
  email: string;
  displayName: string;
  blockedReason?: string;
  blockedBy?: string;
  blockedAt?: string;
  verificationChannel?: VerificationChannel;
  maskedDestination?: string;
  autoVerifyFromDeepLink?: boolean;
  onOtpVerified: (
    securityDetails?: RequestSecurityDetails,
    channelMeta?: {
      verificationChannel?: VerificationChannel;
      maskedDestination?: string;
    }
  ) => Promise<void>;
  onSignOut: () => Promise<void>;
}

interface AuthScreenProps {
  onGoogleSignIn: () => Promise<void>;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onEmailSignUp: (email: string, password: string, displayName: string) => Promise<void>;
  onContinueLocal: () => void;
  onReplayGuide: () => void;
  approvalGate?: ApprovalGateProps | null;
  isDark: boolean;
  onToggleTheme: () => void;
}

type UiEmailDeliveryMode = 'checking' | EmailVerificationDeliveryMode;

const SMS_RECAPTCHA_CONTAINER_ID = 'auth-sms-recaptcha-container';

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onGoogleSignIn,
  onEmailSignIn,
  onEmailSignUp,
  onContinueLocal,
  onReplayGuide,
  approvalGate = null,
  isDark,
  onToggleTheme,
}) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

  // Step 1: 2-Channel Firebase-Native Verification (Email default | Optional SMS via Firebase Phone Auth)
  const [activeChannel, setActiveChannel] = useState<VerificationChannel>('email');
  const [channelCooldowns, setChannelCooldowns] = useState<ChannelCooldownMap>(() =>
    createInitialChannelCooldowns(0)
  );
  const [channelCooldownTotals, setChannelCooldownTotals] = useState<ChannelCooldownMap>(() =>
    createInitialChannelCooldowns(DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC)
  );

  // Email Channel State
  const [emailDeliveryMode, setEmailDeliveryMode] = useState<UiEmailDeliveryMode>('checking');
  const [emailOtpCode, setEmailOtpCode] = useState('');
  const [emailChallengeToken, setEmailChallengeToken] = useState<string | null>(null);
  const [emailSending, setEmailSending] = useState(false);
  const [emailVerifying, setEmailVerifying] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailInfo, setEmailInfo] = useState<string | null>(null);

  // SMS Channel State (Firebase Phone Auth + Email-to-Mobile Auto-Detection)
  const [detectingNumbers, setDetectingNumbers] = useState(false);
  const [detectedNumbers, setDetectedNumbers] = useState<DetectedPhoneNumber[]>([]);
  const [selectedNumberId, setSelectedNumberId] = useState<string>('');
  const [useManualPhone, setUseManualPhone] = useState(false);
  const [manualPhoneInput, setManualPhoneInput] = useState('');
  const [smsSession, setSmsSession] = useState<StandaloneSmsSession | null>(null);
  const [smsOtpCode, setSmsOtpCode] = useState('');
  const [smsSending, setSmsSending] = useState(false);
  const [smsVerifying, setSmsVerifying] = useState(false);
  const [smsError, setSmsError] = useState<string | null>(null);
  const [smsErrorCode, setSmsErrorCode] = useState<string | null>(null);
  const [smsInfo, setSmsInfo] = useState<string | null>(null);

  const autoSentEmailRef = useRef<string | null>(null);
  const confirmingVerificationRef = useRef(false);

  // Independent per-channel 1-second cooldown ticker
  const hasActiveCooldown = channelCooldowns.email > 0 || channelCooldowns.sms > 0;
  useEffect(() => {
    if (!hasActiveCooldown) return;
    const timer = window.setInterval(() => {
      setChannelCooldowns((prev) => tickChannelCooldowns(prev));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveCooldown]);

  const startChannelCooldown = useCallback((channel: VerificationChannel, seconds: number) => {
    const safeSec = Math.max(1, Math.ceil(seconds));
    setChannelCooldownTotals((prev) => ({
      ...prev,
      [channel]:
        safeSec > prev[channel] ? safeSec : DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC,
    }));
    setChannelCooldowns((prev) => setChannelCooldownValue(prev, channel, safeSec));
  }, []);

  const loadDetectedPhoneNumbers = useCallback(async () => {
    setDetectingNumbers(true);
    try {
      const resp = await authFetch('/api/auth/phone-numbers', { method: 'GET' });
      if (!resp.ok) {
        setDetectedNumbers([]);
        setSelectedNumberId('');
        setUseManualPhone(true);
        return;
      }
      const data = await readJsonResponse<{
        ok?: boolean;
        numbers?: DetectedPhoneNumber[];
      }>(resp, 'Unable to detect linked mobile numbers');

      const list = Array.isArray(data.numbers) ? data.numbers : [];
      setDetectedNumbers(list);
      if (list.length > 0) {
        setSelectedNumberId((prev) =>
          list.some((item) => item.id === prev) ? prev : list[0].id
        );
        setUseManualPhone(false);
      } else {
        setSelectedNumberId('');
        setUseManualPhone(true);
      }
    } catch {
      setDetectedNumbers([]);
      setSelectedNumberId('');
      setUseManualPhone(true);
    } finally {
      setDetectingNumbers(false);
    }
  }, []);

  const handleConfirmFirebaseEmailVerification = useCallback(
    async (opts?: { silentIfUnverified?: boolean }) => {
      if (!approvalGate || approvalGate.step !== 'email_otp') return;
      if (confirmingVerificationRef.current) return;
      confirmingVerificationRef.current = true;
      if (!opts?.silentIfUnverified) {
        setEmailVerifying(true);
        setEmailError(null);
      }

      let resolvedEmailVerified = false;
      try {
        const reloaded = await reloadCurrentUserEmailVerified();
        resolvedEmailVerified = reloaded.emailVerified;

        if (!reloaded.emailVerified) {
          setEmailDeliveryMode((prev) => (prev === 'checking' ? 'firebase_email_link' : prev));
          if (!opts?.silentIfUnverified) {
            setEmailError(
              'We have not detected your email confirmation yet. Open the Firebase verification link in your inbox (or spam folder), then click Continue again.'
            );
          }
          return;
        }

        setEmailDeliveryMode('firebase_verified');
        const clientTimezone =
          typeof Intl !== 'undefined'
            ? Intl.DateTimeFormat().resolvedOptions().timeZone || ''
            : '';
        const resp = await authFetch('/api/auth/confirm-firebase-email-verification', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            displayName: approvalGate.displayName,
            timezone: clientTimezone,
          }),
        });
        const data = await readJsonResponse<{
          ok?: boolean;
          verificationChannel?: VerificationChannel;
          maskedDestination?: string;
          securityDetails?: RequestSecurityDetails;
        }>(resp, 'Unable to confirm email verification');

        await approvalGate.onOtpVerified(data.securityDetails, {
          verificationChannel: 'email',
          maskedDestination: data.maskedDestination || approvalGate.email,
        });
      } catch (err) {
        setEmailDeliveryMode((prev) =>
          prev === 'checking'
            ? resolvedEmailVerified
              ? 'firebase_verified'
              : 'firebase_email_link'
            : prev
        );
        if (!opts?.silentIfUnverified) {
          setEmailError(
            err instanceof Error
              ? err.message
              : 'Unable to confirm email verification right now. Please try again.'
          );
        }
      } finally {
        confirmingVerificationRef.current = false;
        if (!opts?.silentIfUnverified) {
          setEmailVerifying(false);
        }
      }
    },
    [approvalGate]
  );

  const triggerEmailVerificationDispatch = useCallback(
    async (opts?: { isResend?: boolean }) => {
      if (!approvalGate || approvalGate.step !== 'email_otp') return;
      if (emailSending) return;
      if (opts?.isResend && channelCooldowns.email > 0) return;

      setEmailSending(true);
      setEmailError(null);
      if (opts?.isResend) {
        setEmailInfo(null);
      }

      try {
        const resp = await authFetch('/api/auth/send-email-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });

        if (!resp.ok) {
          let parsed: { error?: string; retryAfterSec?: number } | null = null;
          try {
            parsed = (await resp.json()) as { error?: string; retryAfterSec?: number };
          } catch {
            parsed = null;
          }
          if (parsed?.retryAfterSec && Number(parsed.retryAfterSec) > 0) {
            startChannelCooldown('email', Number(parsed.retryAfterSec));
          }
          setEmailDeliveryMode((prev) => (prev === 'checking' ? 'firebase_email_link' : prev));
          throw new Error(
            parsed?.error || `Unable to send email verification (HTTP ${resp.status})`
          );
        }

        const data = await readJsonResponse<{
          ok?: boolean;
          deliveryMode?: EmailVerificationDeliveryMode;
          emailVerified?: boolean;
          cooldownSec?: number;
          challengeToken?: string;
        }>(resp, 'Unable to dispatch email verification');

        if (data.deliveryMode === 'smtp_otp' && data.challengeToken) {
          setEmailDeliveryMode('smtp_otp');
          setEmailChallengeToken(data.challengeToken);
          setEmailOtpCode('');
          startChannelCooldown(
            'email',
            Number(data.cooldownSec) || DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC
          );
          setEmailInfo(
            `A 6-digit verification code was sent to ${approvalGate.email}. Enter it below within 10 minutes.`
          );
          return;
        }

        // Firebase built-in Email Verification path (zero SMTP secrets required)
        const reloaded = await reloadCurrentUserEmailVerified();
        if (reloaded.emailVerified || data.emailVerified) {
          setEmailDeliveryMode('firebase_verified');
          setEmailInfo(
            `Your email (${approvalGate.email}) is already verified with Firebase. Click Continue below to request one-time owner approval.`
          );
          return;
        }

        setEmailDeliveryMode('firebase_email_link');
        const sendRes = await sendFirebaseVerificationEmail();
        startChannelCooldown(
          'email',
          sendRes.cooldownRemainingSec || DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC
        );
        setEmailInfo(
          sendRes.alreadySentRecently
            ? `A verification link was already sent to ${approvalGate.email}. Open the link in your inbox or spam folder, then return here.`
            : `A verification link was sent to ${approvalGate.email}. Open it to confirm your email and continue automatically.`
        );
      } catch (err) {
        const rem = getVerificationLinkCooldownRemaining(approvalGate.email);
        if (rem > 0) {
          startChannelCooldown('email', rem);
        }
        setEmailDeliveryMode((prev) => (prev === 'checking' ? 'firebase_email_link' : prev));
        setEmailError(
          err instanceof Error
            ? err.message
            : 'Unable to send the verification email right now. Please try again.'
        );
      } finally {
        setEmailSending(false);
      }
    },
    [approvalGate, channelCooldowns.email, emailSending, startChannelCooldown]
  );

  // Initialize Step 1 once per user email; reset cleanly whenever leaving Step 1
  useEffect(() => {
    if (approvalGate?.step === 'email_otp' && approvalGate.email) {
      if (autoSentEmailRef.current !== approvalGate.email) {
        autoSentEmailRef.current = approvalGate.email;
        setActiveChannel('email');
        setEmailDeliveryMode('checking');
        setEmailError(null);
        setEmailInfo(null);
        setSmsError(null);
        setSmsErrorCode(null);
        setSmsInfo(null);
        setSmsSession(null);
        setSmsOtpCode('');

        const existingRem = getVerificationLinkCooldownRemaining(approvalGate.email);
        if (existingRem > 0) {
          startChannelCooldown('email', existingRem);
        }

        void loadDetectedPhoneNumbers();

        if (approvalGate.autoVerifyFromDeepLink) {
          void handleConfirmFirebaseEmailVerification({ silentIfUnverified: false });
        } else {
          void triggerEmailVerificationDispatch({ isResend: false });
        }
      }
    } else {
      autoSentEmailRef.current = null;
      confirmingVerificationRef.current = false;
      clearMfaRecaptcha(SMS_RECAPTCHA_CONTAINER_ID);
      setActiveChannel('email');
      setEmailDeliveryMode('checking');
      setEmailOtpCode('');
      setEmailChallengeToken(null);
      setEmailError(null);
      setEmailInfo(null);
      setDetectingNumbers(false);
      setDetectedNumbers([]);
      setSelectedNumberId('');
      setUseManualPhone(false);
      setManualPhoneInput('');
      setSmsSession(null);
      setSmsOtpCode('');
      setSmsError(null);
      setSmsErrorCode(null);
      setSmsInfo(null);
      setChannelCooldowns(createInitialChannelCooldowns(0));
    }
  }, [
    approvalGate?.step,
    approvalGate?.email,
    approvalGate?.autoVerifyFromDeepLink,
    handleConfirmFirebaseEmailVerification,
    loadDetectedPhoneNumbers,
    startChannelCooldown,
    triggerEmailVerificationDispatch,
  ]);

  // Automatic tab-return & 5-second background detection when waiting for Firebase email link click
  useEffect(() => {
    if (
      approvalGate?.step !== 'email_otp' ||
      activeChannel !== 'email' ||
      emailDeliveryMode !== 'firebase_email_link'
    ) {
      return;
    }

    const checkOnReturn = () => {
      if (document.visibilityState === 'hidden') return;
      void handleConfirmFirebaseEmailVerification({ silentIfUnverified: true });
    };

    const pollInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void handleConfirmFirebaseEmailVerification({ silentIfUnverified: true });
      }
    }, 5000);

    window.addEventListener('focus', checkOnReturn);
    document.addEventListener('visibilitychange', checkOnReturn);

    return () => {
      window.clearInterval(pollInterval);
      window.removeEventListener('focus', checkOnReturn);
      document.removeEventListener('visibilitychange', checkOnReturn);
    };
  }, [
    activeChannel,
    approvalGate?.step,
    emailDeliveryMode,
    handleConfirmFirebaseEmailVerification,
  ]);

  const handleVerifySmtpEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approvalGate || emailVerifying) return;
    const cleanCode = emailOtpCode.replace(/\D/g, '').slice(0, 6);
    if (cleanCode.length !== 6) {
      setEmailError('Please enter all 6 digits of your email verification code.');
      return;
    }

    setEmailVerifying(true);
    setEmailError(null);
    try {
      const clientTimezone =
        typeof Intl !== 'undefined'
          ? Intl.DateTimeFormat().resolvedOptions().timeZone || ''
          : '';
      const resp = await authFetch('/api/auth/verify-email-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: cleanCode,
          displayName: approvalGate.displayName,
          timezone: clientTimezone,
          ...(emailChallengeToken ? { challengeToken: emailChallengeToken } : {}),
        }),
      });
      const data = await readJsonResponse<{
        ok?: boolean;
        verificationChannel?: VerificationChannel;
        maskedDestination?: string;
        securityDetails?: RequestSecurityDetails;
      }>(resp, 'Email verification failed');

      await approvalGate.onOtpVerified(data.securityDetails, {
        verificationChannel: 'email',
        maskedDestination: data.maskedDestination || approvalGate.email,
      });
    } catch (err) {
      setEmailError(err instanceof Error ? err.message : 'Invalid email verification code.');
    } finally {
      setEmailVerifying(false);
    }
  };

  // SMS Channel helpers
  const selectedDetectedNumber = useMemo(
    () => detectedNumbers.find((n) => n.id === selectedNumberId) || detectedNumbers[0] || null,
    [detectedNumbers, selectedNumberId]
  );

  const dropdownOptions = useMemo<LiquidSelectOption[]>(
    () =>
      detectedNumbers.map((num) => ({
        value: num.id,
        label: num.maskedNumber,
        description: num.sourceLabel,
      })),
    [detectedNumbers]
  );

  const isShowingManualPhone = useManualPhone || detectedNumbers.length === 0;

  const handleSendSmsCode = async () => {
    if (smsSending || channelCooldowns.sms > 0) return;

    let targetPhone = '';
    if (!isShowingManualPhone && selectedDetectedNumber) {
      targetPhone = selectedDetectedNumber.e164;
    } else {
      const trimmed = manualPhoneInput.trim();
      const candidate = trimmed.startsWith('+') ? trimmed : `+${trimmed.replace(/\D/g, '')}`;
      const normalized = normalizeInternationalPhone(candidate);
      const phoneError = validateInternationalPhone(normalized);
      if (phoneError) {
        setSmsError(phoneError);
        setSmsErrorCode('auth/invalid-phone-number');
        return;
      }
      targetPhone = normalized;
    }

    setSmsSending(true);
    setSmsError(null);
    setSmsErrorCode(null);
    setSmsInfo(null);
    try {
      const session = await startStandaloneSmsVerification(
        targetPhone,
        SMS_RECAPTCHA_CONTAINER_ID
      );
      setSmsSession(session);
      setSmsOtpCode('');
      startChannelCooldown('sms', DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC);
      setSmsInfo(
        `A 6-digit SMS code was sent to ${session.maskedPhoneNumber}. Enter it below to verify once.`
      );
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      setSmsErrorCode(code || null);
      setSmsError(
        err instanceof Error
          ? err.message
          : 'Unable to send the SMS verification code right now. You can switch to Email Verification below.'
      );
    } finally {
      setSmsSending(false);
    }
  };

  const handleVerifySmsCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approvalGate || !smsSession || smsVerifying) return;
    const cleanCode = smsOtpCode.replace(/\D/g, '').slice(0, 6);
    if (cleanCode.length !== 6) {
      setSmsError('Please enter all 6 digits of your SMS verification code.');
      return;
    }

    setSmsVerifying(true);
    setSmsError(null);
    setSmsErrorCode(null);
    try {
      const confirmed = await confirmStandaloneSmsVerification(
        smsSession.verificationId,
        cleanCode
      );
      const clientTimezone =
        typeof Intl !== 'undefined'
          ? Intl.DateTimeFormat().resolvedOptions().timeZone || ''
          : '';
      const resp = await authFetch('/api/auth/confirm-firebase-sms-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedPhoneNumber: confirmed.phoneNumber || smsSession.phoneNumber,
          displayName: approvalGate.displayName,
          timezone: clientTimezone,
        }),
      });
      const data = await readJsonResponse<{
        ok?: boolean;
        verificationChannel?: VerificationChannel;
        maskedDestination?: string;
        securityDetails?: RequestSecurityDetails;
      }>(resp, 'Unable to confirm SMS verification');

      await approvalGate.onOtpVerified(data.securityDetails, {
        verificationChannel: 'sms',
        maskedDestination:
          data.maskedDestination || confirmed.maskedPhoneNumber || smsSession.maskedPhoneNumber,
      });
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      setSmsErrorCode(code || null);
      setSmsError(err instanceof Error ? err.message : 'Invalid SMS verification code.');
    } finally {
      setSmsVerifying(false);
    }
  };

  const handleSwitchToEmailChannel = () => {
    setActiveChannel('email');
    setSmsError(null);
    setSmsErrorCode(null);
  };

  const handleGoogle = async () => {
    setError(null);
    setInfoNotice(null);
    setLoading(true);
    try {
      await onGoogleSignIn();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Google sign-in popup was closed or blocked. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoNotice(null);
    if (!email.trim() || !password) {
      setError('Please enter both your email address and password.');
      return;
    }
    if (mode === 'signup' && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    setLoading(true);
    try {
      if (mode === 'signin') {
        await onEmailSignIn(email.trim(), password);
      } else {
        await onEmailSignUp(email.trim(), password, displayName.trim());
        setInfoNotice(
          'Account created! Complete the one-time Email or SMS verification to request workspace access.'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete authentication.');
    } finally {
      setLoading(false);
    }
  };

  const smsSendButtonLabel = useMemo(() => {
    if (smsSending) return 'Sending SMS Code…';
    if (channelCooldowns.sms > 0) return `Resend SMS in ${formatCountdownTimer(channelCooldowns.sms)}`;
    if (smsSession) return 'Resend 6-Digit SMS Code';
    if (!isShowingManualPhone && detectedNumbers.length === 1 && selectedDetectedNumber) {
      return `Send SMS Code to ${selectedDetectedNumber.maskedNumber}`;
    }
    return 'Send 6-Digit SMS Code';
  }, [
    smsSending,
    channelCooldowns.sms,
    smsSession,
    isShowingManualPhone,
    detectedNumbers.length,
    selectedDetectedNumber,
  ]);

  const showSwitchToEmailCta = Boolean(
    smsError &&
      (smsErrorCode === 'auth/operation-not-allowed' ||
        smsErrorCode === 'auth/requires-recent-login' ||
        smsErrorCode === 'auth/too-many-requests' ||
        smsErrorCode === 'auth/captcha-check-failed' ||
        smsErrorCode === 'auth/credential-already-in-use' ||
        smsErrorCode === 'auth/quota-exceeded' ||
        /email verification|not enabled|recent|captcha|too many/i.test(smsError))
  );

  return (
    <div className="min-h-screen liquid-canvas flex items-center justify-center px-4 py-10 relative overflow-hidden">
      <div className="absolute top-5 right-5 flex items-center gap-3 z-20">
        {!approvalGate && (
          <button
            type="button"
            onClick={onReplayGuide}
            className="liquid-btn-ghost px-3.5 py-2 rounded-2xl text-xs font-medium whitespace-nowrap cursor-pointer"
          >
            View Guide
          </button>
        )}
        <button
          type="button"
          role="switch"
          aria-checked={isDark}
          onClick={onToggleTheme}
          aria-label={isDark ? 'Switch to Light theme' : 'Switch to Dark theme'}
          className="liquid-theme-track relative h-9 w-[86px] rounded-full px-2.5 flex items-center cursor-pointer select-none"
        >
          <span
            className={`text-[11px] font-semibold transition-opacity ${
              isDark ? 'opacity-90 text-slate-200 ml-0.5' : 'opacity-0'
            }`}
          >
            Dark
          </span>
          <span
            className={`text-[11px] font-semibold transition-opacity ml-auto ${
              !isDark ? 'opacity-90 text-slate-700 mr-0.5' : 'opacity-0'
            }`}
          >
            Light
          </span>
          <motion.span
            layout
            transition={{ type: 'spring', stiffness: 460, damping: 24 }}
            style={{ left: isDark ? '44px' : '2px' }}
            className="liquid-theme-droplet absolute top-1/2 -translate-y-1/2 h-10 w-10 rounded-full flex items-center justify-center pointer-events-none"
          >
            {isDark ? (
              <Moon className="w-4 h-4 text-white" />
            ) : (
              <Sun className="w-4 h-4 text-amber-500" />
            )}
          </motion.span>
        </button>
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={approvalGate ? `gate_${approvalGate.step}` : 'auth_form'}
          initial={{ opacity: 0, y: 22, scale: 0.93 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.95 }}
          transition={{
            ...LIQUID_MODAL_SPRING,
            opacity: { duration: 0.22, ease: [0.16, 1, 0.3, 1] },
          }}
          className="liquid-glass-strong max-w-md w-full rounded-[34px] p-8 sm:p-9 relative"
        >
          <div className="flex flex-col items-center text-center">
            <div className="p-3.5 rounded-3xl bg-white/90 dark:bg-white/95 border border-sky-200/70 shadow-sm">
              <img
                src={OFFICIAL_WINGS_LOGO_PATH}
                alt="Wings Enterprises"
                referrerPolicy="no-referrer"
                className="h-14 w-auto object-contain"
              />
            </div>

            {approvalGate ? (
              <>
                <div
                  className={`mt-4 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold border ${
                    approvalGate.step === 'blocked' || approvalGate.step === 'declined'
                      ? 'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/25'
                      : 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/20'
                  }`}
                >
                  {approvalGate.step === 'blocked' || approvalGate.step === 'declined' ? (
                    <Ban className="w-3.5 h-3.5" />
                  ) : approvalGate.step === 'email_otp' ? (
                    activeChannel === 'sms' ? (
                      <Smartphone className="w-3.5 h-3.5" />
                    ) : (
                      <Mail className="w-3.5 h-3.5" />
                    )
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {approvalGate.step === 'email_otp'
                      ? 'Step 1 of 2 · One-Time Security Check'
                      : approvalGate.step === 'waiting_approval'
                        ? 'Step 2 of 2 · One-Time Owner Approval'
                        : 'Account Blocked · Access Revoked'}
                  </span>
                </div>

                <h1 className="mt-4 text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-white tracking-tight">
                  {approvalGate.step === 'email_otp'
                    ? activeChannel === 'sms'
                      ? 'SMS 2-Step Verification'
                      : 'Email 2-Step Verification'
                    : approvalGate.step === 'waiting_approval'
                      ? 'Waiting for Approval'
                      : 'Account Blocked'}
                </h1>
                <p className="mt-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {approvalGate.step === 'email_otp'
                    ? activeChannel === 'sms'
                      ? 'Verify your mobile number with a real 6-digit Firebase SMS code before requesting one-time workspace approval.'
                      : 'Confirm your email address once before requesting one-time workspace owner approval.'
                    : approvalGate.step === 'waiting_approval'
                      ? 'Your identity is verified and security details (device, IP, browser, location, and timestamp) have been sent to the workspace owners.'
                      : 'This account has been blocked and all pending or prior workspace access has been automatically revoked by an owner.'}
                </p>
              </>
            ) : (
              <>
                {/* Sign In / Sign Up Mode Switcher */}
                <div className="mt-5 grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-900/5 dark:bg-white/5 w-full">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signin');
                      setError(null);
                      setInfoNotice(null);
                    }}
                    className={`py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                      mode === 'signin'
                        ? 'liquid-jelly-pill text-slate-950 dark:text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signup');
                      setError(null);
                      setInfoNotice(null);
                    }}
                    className={`py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                      mode === 'signup'
                        ? 'liquid-jelly-pill text-slate-950 dark:text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Create Account
                  </button>
                </div>

                <h1 className="mt-5 text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-white tracking-tight">
                  {mode === 'signin' ? 'Sign in to Wings Suite' : 'Create Wings Account'}
                </h1>
                <p className="mt-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {mode === 'signin'
                    ? 'Restore your private quotations, CRM clients, catalog items, and custom A4 templates.'
                    : 'Create a completely clean, private workspace with editable Wings A4 presets ready.'}
                </p>
              </>
            )}
          </div>

          {/* Step 1: 2-Channel Verification (Email Default | Optional Firebase Phone Auth SMS) */}
          {approvalGate?.step === 'email_otp' && (
            <div data-testid="step1-verification-card" className="mt-6 space-y-4">
              {/* 2-Option Liquid Glass Channel Switcher */}
              <div
                role="tablist"
                aria-label="Choose Step 1 verification method"
                className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-900/5 dark:bg-white/5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeChannel === 'email'}
                  data-testid="channel-tab-email"
                  onClick={() => {
                    setActiveChannel('email');
                    setSmsError(null);
                  }}
                  className={`py-2 px-3 rounded-full text-xs font-semibold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    activeChannel === 'email'
                      ? 'liquid-jelly-pill text-slate-950 dark:text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span>Email (Default)</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeChannel === 'sms'}
                  data-testid="channel-tab-sms"
                  onClick={() => {
                    setActiveChannel('sms');
                    setEmailError(null);
                  }}
                  className={`py-2 px-3 rounded-full text-xs font-semibold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    activeChannel === 'sms'
                      ? 'liquid-jelly-pill text-slate-950 dark:text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5 shrink-0" />
                  <span>SMS 6-Digit</span>
                </button>
              </div>

              {/* Signed-In Account Email Banner */}
              <div className="rounded-2xl px-3.5 py-2.5 bg-white/55 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Mail className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                    {approvalGate.email}
                  </span>
                </div>
                {activeChannel === 'sms' && (
                  <button
                    type="button"
                    disabled={detectingNumbers}
                    onClick={() => void loadDetectedPhoneNumbers()}
                    title="Refresh detected mobile numbers"
                    className="liquid-btn-ghost px-2 py-1 rounded-full text-[10.5px] font-semibold text-sky-700 dark:text-sky-300 inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${detectingNumbers ? 'animate-spin' : ''}`} />
                    <span>Detect</span>
                  </button>
                )}
              </div>

              {/* CHANNEL 1: EMAIL VERIFICATION */}
              {activeChannel === 'email' && (
                <div data-testid="email-verification-panel" className="space-y-3.5">
                  {emailDeliveryMode === 'checking' && (
                    <div className="rounded-2xl bg-white/55 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 p-5 flex flex-col items-center gap-2.5 text-center">
                      <RefreshCw className="w-5 h-5 text-sky-600 dark:text-sky-400 animate-spin" />
                      <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                        Preparing secure email verification for {approvalGate.email}…
                      </p>
                    </div>
                  )}

                  {emailDeliveryMode === 'smtp_otp' && (
                    <div className="rounded-2xl bg-white/55 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 p-4 text-left space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                          <Mail className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                          <span>Enter 6-Digit Email Code</span>
                        </div>
                        {channelCooldowns.email > 0 && (
                          <span
                            data-testid="email-cooldown-badge"
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-mono-num font-semibold bg-white/65 dark:bg-slate-900/55 text-slate-700 dark:text-slate-200 border border-sky-500/25"
                          >
                            <Clock className="w-3 h-3" />
                            {formatCountdownTimer(channelCooldowns.email)}
                          </span>
                        )}
                      </div>

                      <form onSubmit={handleVerifySmtpEmailOtp} className="space-y-3">
                        <LiquidOtpInput
                          value={emailOtpCode}
                          onChange={setEmailOtpCode}
                          disabled={emailVerifying}
                          ariaLabelPrefix="Email verification code digit"
                          testIdPrefix="email-otp-digit"
                        />
                        <button
                          type="submit"
                          data-testid="verify-email-otp-btn"
                          disabled={emailVerifying || emailOtpCode.length !== 6}
                          className="liquid-btn-primary w-full h-11 rounded-2xl text-sm font-semibold cursor-pointer disabled:opacity-60"
                        >
                          {emailVerifying
                            ? 'Verifying Email Code…'
                            : 'Verify Email Code & Continue'}
                        </button>
                      </form>

                      <button
                        type="button"
                        data-testid="resend-email-btn"
                        disabled={emailSending || channelCooldowns.email > 0}
                        onClick={() => void triggerEmailVerificationDispatch({ isResend: true })}
                        className="liquid-btn-ghost w-full h-10 rounded-2xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${emailSending ? 'animate-spin' : ''}`} />
                        <span>
                          {emailSending
                            ? 'Sending Code…'
                            : channelCooldowns.email > 0
                              ? `Resend Code in ${formatCountdownTimer(channelCooldowns.email)}`
                              : 'Resend 6-Digit Email Code'}
                        </span>
                      </button>

                      {channelCooldowns.email > 0 && (
                        <div className="h-1.5 w-full rounded-full bg-slate-900/10 dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-sky-600 dark:bg-sky-400 transition-[width] duration-1000 ease-linear"
                            style={{
                              width: `${Math.max(
                                2,
                                Math.min(
                                  100,
                                  Math.round(
                                    (channelCooldowns.email /
                                      Math.max(1, channelCooldownTotals.email)) *
                                      100
                                  )
                                )
                              )}%`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {emailDeliveryMode === 'firebase_email_link' && (
                    <div className="rounded-2xl bg-white/55 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 p-4 text-left space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                          <Mail className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                          <span>Firebase Verification Link Sent</span>
                        </div>
                        {channelCooldowns.email > 0 && (
                          <span
                            data-testid="email-cooldown-badge"
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-mono-num font-semibold bg-white/65 dark:bg-slate-900/55 text-slate-700 dark:text-slate-200 border border-sky-500/25"
                          >
                            <Clock className="w-3 h-3" />
                            {formatCountdownTimer(channelCooldowns.email)}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        Click the verification link sent to{' '}
                        <span className="font-semibold text-slate-800 dark:text-white">
                          {approvalGate.email}
                        </span>
                        , then return here — or press Continue once verified.
                      </p>

                      <button
                        type="button"
                        data-testid="confirm-firebase-email-btn"
                        disabled={emailVerifying}
                        onClick={() =>
                          void handleConfirmFirebaseEmailVerification({
                            silentIfUnverified: false,
                          })
                        }
                        className="liquid-btn-primary w-full h-11 rounded-2xl text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {emailVerifying
                            ? 'Checking Email Status…'
                            : "I've Verified My Email · Continue"}
                        </span>
                      </button>

                      <button
                        type="button"
                        data-testid="resend-email-btn"
                        disabled={emailSending || channelCooldowns.email > 0}
                        onClick={() => void triggerEmailVerificationDispatch({ isResend: true })}
                        className="liquid-btn-ghost w-full h-10 rounded-2xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${emailSending ? 'animate-spin' : ''}`} />
                        <span>
                          {emailSending
                            ? 'Sending Verification Link…'
                            : channelCooldowns.email > 0
                              ? `Resend Link in ${formatCountdownTimer(channelCooldowns.email)}`
                              : 'Resend Verification Link'}
                        </span>
                      </button>

                      {channelCooldowns.email > 0 && (
                        <div className="h-1.5 w-full rounded-full bg-slate-900/10 dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-sky-600 dark:bg-sky-400 transition-[width] duration-1000 ease-linear"
                            style={{
                              width: `${Math.max(
                                2,
                                Math.min(
                                  100,
                                  Math.round(
                                    (channelCooldowns.email /
                                      Math.max(1, channelCooldownTotals.email)) *
                                      100
                                  )
                                )
                              )}%`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {emailDeliveryMode === 'firebase_verified' && (
                    <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 p-4 text-left space-y-3">
                      <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Email Confirmed via Firebase Authentication</span>
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                        Your email address is verified. Continue to submit your one-time workspace
                        approval request to the owners.
                      </p>
                      <button
                        type="button"
                        data-testid="confirm-firebase-email-btn"
                        disabled={emailVerifying}
                        onClick={() =>
                          void handleConfirmFirebaseEmailVerification({
                            silentIfUnverified: false,
                          })
                        }
                        className="liquid-btn-primary w-full h-11 rounded-2xl text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {emailVerifying
                            ? 'Submitting Approval Request…'
                            : 'Continue to Owner Approval'}
                        </span>
                      </button>
                    </div>
                  )}

                  {emailInfo && (
                    <div className="rounded-2xl bg-emerald-500/12 border border-emerald-500/25 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2 leading-relaxed text-left">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{emailInfo}</span>
                    </div>
                  )}

                  {emailError && (
                    <div
                      role="alert"
                      className="rounded-2xl bg-red-500/10 border border-red-500/25 px-4 py-3 text-xs text-red-700 dark:text-red-300 flex items-start gap-2 leading-relaxed text-left"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{emailError}</span>
                    </div>
                  )}
                </div>
              )}

              {/* CHANNEL 2: OPTIONAL FIREBASE PHONE AUTH SMS 6-DIGIT CODE */}
              {activeChannel === 'sms' && (
                <div data-testid="sms-verification-panel" className="space-y-3.5">
                  {detectingNumbers ? (
                    <div className="rounded-2xl bg-white/55 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 p-5 flex flex-col items-center gap-2.5 text-center">
                      <RefreshCw className="w-5 h-5 text-sky-600 dark:text-sky-400 animate-spin" />
                      <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                        Detecting mobile numbers linked to {approvalGate.email}…
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-white/55 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 p-4 text-left space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                          <Smartphone className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                          <span>
                            {!isShowingManualPhone && detectedNumbers.length >= 2
                              ? `Select Registered Mobile (${detectedNumbers.length})`
                              : !isShowingManualPhone && detectedNumbers.length === 1
                                ? 'Detected Mobile Number'
                                : 'Enter Mobile Number for SMS'}
                          </span>
                        </div>
                        {channelCooldowns.sms > 0 && (
                          <span
                            data-testid="sms-cooldown-badge"
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-mono-num font-semibold bg-white/65 dark:bg-slate-900/55 text-slate-700 dark:text-slate-200 border border-sky-500/25"
                          >
                            <Clock className="w-3 h-3" />
                            {formatCountdownTimer(channelCooldowns.sms)}
                          </span>
                        )}
                      </div>

                      {/* Case A: 2+ detected numbers -> Liquid Glass Dropdown */}
                      {!isShowingManualPhone && detectedNumbers.length >= 2 && (
                        <div className="space-y-2">
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                            Multiple mobile numbers were detected for your email. Choose which
                            number should receive your Firebase 6-digit SMS code:
                          </p>
                          <LiquidSelect
                            value={selectedDetectedNumber?.id || ''}
                            onChange={(val) => {
                              setSelectedNumberId(val);
                              setSmsError(null);
                              setSmsErrorCode(null);
                            }}
                            options={dropdownOptions}
                            ariaLabel="Select detected mobile number for SMS"
                            placeholder="Select mobile number…"
                            className="w-full"
                            minMenuWidth={280}
                          />
                        </div>
                      )}

                      {/* Case B: Exactly 1 detected number -> Auto-selected pill */}
                      {!isShowingManualPhone &&
                        detectedNumbers.length === 1 &&
                        selectedDetectedNumber && (
                          <div className="rounded-2xl px-3.5 py-2.5 bg-sky-500/10 border border-sky-500/25 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Smartphone className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                              <div className="min-w-0">
                                <p className="text-xs font-mono-num font-semibold text-slate-900 dark:text-white truncate">
                                  {selectedDetectedNumber.maskedNumber}
                                </p>
                                <p className="text-[10.5px] text-slate-600 dark:text-slate-300 truncate">
                                  {selectedDetectedNumber.sourceLabel}
                                </p>
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-500/15 text-sky-800 dark:text-sky-200 shrink-0">
                              Auto-Selected
                            </span>
                          </div>
                        )}

                      {/* Case C: 0 detected numbers or manual entry */}
                      {isShowingManualPhone && (
                        <div className="space-y-1.5">
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                            Enter your mobile number in international format to receive a real
                            6-digit SMS code via Firebase Phone Auth.
                          </p>
                          <input
                            type="tel"
                            value={manualPhoneInput}
                            onChange={(e) => {
                              setManualPhoneInput(e.target.value);
                              setSmsError(null);
                              setSmsErrorCode(null);
                            }}
                            placeholder="+94 77 123 4567"
                            aria-label="Mobile number with country code"
                            className="liquid-input w-full px-3.5 py-2.5 rounded-2xl text-sm font-mono-num"
                          />
                        </div>
                      )}

                      <button
                        type="button"
                        data-testid="send-sms-otp-btn"
                        disabled={
                          smsSending ||
                          channelCooldowns.sms > 0 ||
                          (isShowingManualPhone && !manualPhoneInput.trim())
                        }
                        onClick={() => void handleSendSmsCode()}
                        className="liquid-btn-primary w-full h-10 rounded-2xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
                      >
                        <Smartphone className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{smsSendButtonLabel}</span>
                      </button>

                      {detectedNumbers.length > 0 && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              setUseManualPhone((prev) => !prev);
                              setSmsError(null);
                              setSmsErrorCode(null);
                            }}
                            className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer"
                          >
                            {isShowingManualPhone
                              ? 'Use detected mobile number'
                              : 'Use a different mobile number'}
                          </button>
                        </div>
                      )}

                      {channelCooldowns.sms > 0 && (
                        <div className="h-1.5 w-full rounded-full bg-slate-900/10 dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-sky-600 dark:bg-sky-400 transition-[width] duration-1000 ease-linear"
                            style={{
                              width: `${Math.max(
                                2,
                                Math.min(
                                  100,
                                  Math.round(
                                    (channelCooldowns.sms /
                                      Math.max(1, channelCooldownTotals.sms)) *
                                      100
                                  )
                                )
                              )}%`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* 6-box segmented OTP entry after SMS is dispatched */}
                  {smsSession && (
                    <form onSubmit={handleVerifySmsCode} className="space-y-3">
                      <LiquidOtpInput
                        value={smsOtpCode}
                        onChange={setSmsOtpCode}
                        disabled={smsVerifying}
                        ariaLabelPrefix="SMS verification code digit"
                        testIdPrefix="sms-otp-digit"
                      />
                      <button
                        type="submit"
                        data-testid="verify-sms-otp-btn"
                        disabled={smsVerifying || smsOtpCode.length !== 6}
                        className="liquid-btn-primary w-full h-11 rounded-2xl text-sm font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {smsVerifying ? 'Verifying SMS Code…' : 'Verify SMS Code & Continue'}
                      </button>
                    </form>
                  )}

                  {smsInfo && (
                    <div className="rounded-2xl bg-emerald-500/12 border border-emerald-500/25 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2 leading-relaxed text-left">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{smsInfo}</span>
                    </div>
                  )}

                  {smsError && (
                    <div
                      role="alert"
                      className="rounded-2xl bg-red-500/10 border border-red-500/25 px-4 py-3 text-xs text-red-700 dark:text-red-300 space-y-2.5 leading-relaxed text-left"
                    >
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{smsError}</span>
                      </div>
                      {showSwitchToEmailCta && (
                        <button
                          type="button"
                          data-testid="switch-to-email-fallback-btn"
                          onClick={handleSwitchToEmailChannel}
                          className="liquid-btn-ghost w-full py-2 px-3 rounded-xl text-xs font-semibold text-sky-800 dark:text-sky-200 border border-sky-500/25 flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>Switch to Email Verification</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Visible (never display:none / hidden) invisible-reCAPTCHA mount container for Firebase Phone Auth */}
              <div id={SMS_RECAPTCHA_CONTAINER_ID} className="min-h-[1px]" />

              <button
                type="button"
                onClick={() => void approvalGate.onSignOut()}
                className="liquid-btn-ghost w-full h-10 px-3.5 rounded-2xl text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out &amp; Use Another Account</span>
              </button>
            </div>
          )}

          {/* Step 2: Waiting for Existing-User Approval / Blocked & Revoked Card */}
          {approvalGate && approvalGate.step !== 'email_otp' && (
            <div className="mt-6 space-y-4">
              <div
                className={`rounded-2xl p-4 space-y-2.5 text-left border ${
                  approvalGate.step === 'blocked' || approvalGate.step === 'declined'
                    ? 'bg-red-500/[0.07] dark:bg-red-950/30 border-red-500/25'
                    : 'bg-white/55 dark:bg-slate-900/45 border-white/75 dark:border-sky-200/15'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {approvalGate.email}
                  </span>
                  {approvalGate.step === 'waiting_approval' ? (
                    <span
                      title={
                        formatVerificationChannelBadge(
                          approvalGate.verificationChannel,
                          approvalGate.maskedDestination
                        ).detail || undefined
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 shrink-0"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      {
                        formatVerificationChannelBadge(
                          approvalGate.verificationChannel,
                          approvalGate.maskedDestination
                        ).label
                      }
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/25 shrink-0">
                      <Ban className="w-3 h-3" />
                      Blocked
                    </span>
                  )}
                </div>
                <div className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                  {approvalGate.step === 'waiting_approval' ? (
                    <>
                      <Clock className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5 animate-pulse" />
                      <span>
                        Listening live for owner approval… Your workspace will unlock automatically
                        the moment any designated owner approves your request.
                      </span>
                    </>
                  ) : (
                    <>
                      <Ban className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="text-red-800 dark:text-red-200 font-medium">
                          {approvalGate.blockedReason ||
                            'Your access request was declined and this account has been blocked.'}
                        </p>
                        {(approvalGate.blockedBy || approvalGate.blockedAt) && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {approvalGate.blockedBy ? `Reviewed by ${approvalGate.blockedBy}` : ''}
                            {approvalGate.blockedBy && approvalGate.blockedAt ? ' · ' : ''}
                            {approvalGate.blockedAt
                              ? new Date(approvalGate.blockedAt).toLocaleString()
                              : ''}
                          </p>
                        )}
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                          Only an approved workspace owner can unblock this account from the Access
                          Approval Center.
                        </p>
                      </div>
                    </>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => void approvalGate.onSignOut()}
                className="liquid-btn-ghost w-full h-11 rounded-2xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out &amp; Use Another Account</span>
              </button>
            </div>
          )}

          {/* Standard Sign-In / Sign-Up Form */}
          {!approvalGate && (
            <>
              <form onSubmit={handleEmailSubmit} className="mt-6 space-y-3">
                {mode === 'signup' && (
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Full Name / Business Contact"
                      aria-label="Full Name"
                      className="liquid-input w-full pl-10 pr-3.5 py-2.5 rounded-2xl text-sm"
                    />
                  </div>
                )}
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Work Email Address"
                    aria-label="Work Email Address"
                    className="liquid-input w-full pl-10 pr-3.5 py-2.5 rounded-2xl text-sm"
                  />
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'signin' ? 'Password' : 'Create Password (min 6 chars)'}
                    aria-label="Password"
                    className="liquid-input w-full pl-10 pr-3.5 py-2.5 rounded-2xl text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="liquid-btn-primary w-full h-11 rounded-2xl text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {loading
                    ? 'Authenticating…'
                    : mode === 'signin'
                      ? 'Sign In with Email'
                      : 'Create Account with Email'}
                </button>
              </form>

              <div className="my-4 flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                <div className="flex-1 h-px bg-slate-900/10 dark:bg-white/10" />
                <span>OR</span>
                <div className="flex-1 h-px bg-slate-900/10 dark:bg-white/10" />
              </div>

              <div className="space-y-3">
                {/* Official Google One-Click Sign-In / Sign-Up Button */}
                <button
                  type="button"
                  onClick={handleGoogle}
                  disabled={loading}
                  className="w-full h-11 px-5 rounded-2xl bg-white hover:bg-slate-50 active:scale-[0.99] text-slate-800 border border-slate-300/90 shadow-sm hover:shadow-md transition-all flex items-center justify-center gap-3 font-medium text-sm cursor-pointer disabled:opacity-60"
                >
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    className="w-5 h-5 shrink-0"
                    aria-hidden="true"
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                    <path fill="none" d="M0 0h48v48H0z" />
                  </svg>
                  <span>
                    {loading
                      ? 'Connecting Google Account…'
                      : mode === 'signin'
                        ? 'Sign in with Google'
                        : 'Sign up with Google'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onContinueLocal}
                  className="w-full h-11 px-5 rounded-2xl liquid-btn-ghost text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  <span>Open Clean Local Workspace</span>
                  <ArrowRight className="w-4 h-4 opacity-70" />
                </button>
              </div>

              {infoNotice && (
                <div className="mt-4 rounded-2xl bg-emerald-500/12 border border-emerald-500/25 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200 leading-relaxed">
                  {infoNotice}
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="mt-4 rounded-2xl bg-red-500/10 border border-red-500/25 px-4 py-3 text-xs text-red-700 dark:text-red-300 flex items-start gap-2.5 leading-relaxed"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
            </>
          )}

          <div className="mt-6 pt-4 border-t border-slate-900/10 dark:border-sky-200/15 flex items-start gap-3 text-xs text-slate-600 dark:text-slate-400">
            <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
            <p>
              {approvalGate?.step === 'blocked' || approvalGate?.step === 'declined'
                ? 'Declined accounts are automatically blocked and all pending workspace access is revoked.'
                : approvalGate
                  ? 'This one-time verification and owner approval check happens only once per new account — approved members enter directly on every future sign-in.'
                  : 'New accounts verify once via Email or optional SMS and await one-time owner approval. Approved accounts enter directly and remember your session automatically.'}
            </p>
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
};
