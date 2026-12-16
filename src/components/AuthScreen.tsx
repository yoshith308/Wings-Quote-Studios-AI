import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import QRCode from 'qrcode';
import {
  ShieldCheck,
  Sun,
  Moon,
  AlertCircle,
  Mail,
  Lock,
  User as UserIcon,
  CheckCircle2,
  Clock,
  LogOut,
  RefreshCw,
  Ban,
  QrCode,
  Copy,
  Check,
  ExternalLink,
} from 'lucide-react';
import { OFFICIAL_WINGS_LOGO_PATH } from '../utils/defaultPresets';
import { authFetch, readJsonResponse } from '../utils/safeFetchJson';
import { LiquidOtpInput } from './LiquidOtpInput';
import {
  DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC,
  createInitialChannelCooldowns,
  formatCountdownTimer,
  formatVerificationChannelBadge,
  setChannelCooldownValue,
  tickChannelCooldowns,
  type ChannelCooldownMap,
  type EmailVerificationDeliveryMode,
  type RequestSecurityDetails,
  type VerificationChannel,
} from '../utils/accessApproval';
import {
  getVerificationLinkCooldownRemaining,
  reloadCurrentUserEmailVerified,
  sendFirebaseVerificationEmail,
} from '../services/firebase';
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
  onReplayGuide: () => void;
  approvalGate?: ApprovalGateProps | null;
  isDark: boolean;
  onToggleTheme: () => void;
}

type UiEmailDeliveryMode = 'checking' | EmailVerificationDeliveryMode;

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onGoogleSignIn,
  onEmailSignIn,
  onEmailSignUp,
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

  // Step 1: 2 Free Verification Methods (Email default | Optional Google Authenticator TOTP)
  const [activeChannel, setActiveChannel] = useState<VerificationChannel>('email');
  const [channelCooldowns, setChannelCooldowns] = useState<ChannelCooldownMap>(() =>
    createInitialChannelCooldowns(0)
  );
  const [channelCooldownTotals, setChannelCooldownTotals] = useState<ChannelCooldownMap>(() =>
    createInitialChannelCooldowns(DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC)
  );

  // Channel 1: Email Verification State
  const [emailDeliveryMode, setEmailDeliveryMode] = useState<UiEmailDeliveryMode>('checking');
  const [emailSupportsDualLink, setEmailSupportsDualLink] = useState(false);
  const [emailOtpCode, setEmailOtpCode] = useState('');
  const [emailChallengeToken, setEmailChallengeToken] = useState<string | null>(null);
  const [emailSending, setEmailSending] = useState(false);
  const [emailVerifying, setEmailVerifying] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailInfo, setEmailInfo] = useState<string | null>(null);
  const [emailExpiryRemaining, setEmailExpiryRemaining] = useState<number>(0);

  // Channel 2: Google Authenticator / Authy (RFC 6238 TOTP) State
  const [totpLoading, setTotpLoading] = useState(false);
  const [totpSetupToken, setTotpSetupToken] = useState<string | null>(null);
  const [totpManualKey, setTotpManualKey] = useState<string>('');
  const [totpQrDataUrl, setTotpQrDataUrl] = useState<string>('');
  const [totpCopied, setTotpCopied] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [totpVerifying, setTotpVerifying] = useState(false);
  const [totpError, setTotpError] = useState<string | null>(null);

  const autoSentEmailRef = useRef<string | null>(null);
  const confirmingVerificationRef = useRef(false);
  const totpInitInFlightRef = useRef(false);
  const lastAutoSubmittedEmailCodeRef = useRef<string | null>(null);
  const lastAutoSubmittedTotpCodeRef = useRef<string | null>(null);

  // Independent per-channel 1-second cooldown ticker
  const hasActiveCooldown = channelCooldowns.email > 0 || channelCooldowns.authenticator > 0;
  useEffect(() => {
    if (!hasActiveCooldown) return;
    const timer = window.setInterval(() => {
      setChannelCooldowns((prev) => tickChannelCooldowns(prev));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveCooldown]);

  // Live 10-minute expiry countdown ticker for dispatched Email OTP
  const hasActiveEmailExpiry = emailExpiryRemaining > 0;
  useEffect(() => {
    if (!hasActiveEmailExpiry) return;
    const timer = window.setInterval(() => {
      setEmailExpiryRemaining((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveEmailExpiry]);

  const startChannelCooldown = useCallback((channel: VerificationChannel, seconds: number) => {
    const safeSec = Math.max(1, Math.ceil(seconds));
    setChannelCooldownTotals((prev) => ({
      ...prev,
      [channel]:
        safeSec > prev[channel] ? safeSec : DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC,
    }));
    setChannelCooldowns((prev) => setChannelCooldownValue(prev, channel, safeSec));
  }, []);

  const initializeTotpSetup = useCallback(async () => {
    if (!approvalGate || approvalGate.step !== 'email_otp') return;
    if (totpInitInFlightRef.current) return;
    totpInitInFlightRef.current = true;
    setTotpLoading(true);
    setTotpError(null);
    setTotpCopied(false);
    try {
      const resp = await authFetch('/api/auth/totp/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await readJsonResponse<{
        ok?: boolean;
        totpSetupToken?: string;
        manualKey?: string;
        otpauthUri?: string;
      }>(resp, 'Unable to initialize Authenticator QR code');

      if (!data.totpSetupToken || !data.otpauthUri) {
        throw new Error('Authenticator setup response was incomplete. Please try refreshing.');
      }

      const qrUrl = await QRCode.toDataURL(data.otpauthUri, {
        width: 220,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#0f172a',
          light: '#ffffff',
        },
      });
      setTotpSetupToken(data.totpSetupToken);
      setTotpManualKey(data.manualKey || '');
      setTotpQrDataUrl(qrUrl);
      setTotpCode('');
      lastAutoSubmittedTotpCodeRef.current = null;
    } catch (err) {
      setTotpError(
        err instanceof Error
          ? err.message
          : 'Could not generate Authenticator QR code. Please retry or use Email Verification.'
      );
    } finally {
      totpInitInFlightRef.current = false;
      setTotpLoading(false);
    }
  }, [approvalGate]);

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
          supportsDualLink?: boolean;
          expiresInSec?: number;
          cooldownSec?: number;
          challengeToken?: string;
        }>(resp, 'Unable to dispatch email verification');

        if (data.deliveryMode === 'smtp_otp' && data.challengeToken) {
          setEmailDeliveryMode('smtp_otp');
          setEmailSupportsDualLink(Boolean(data.supportsDualLink));
          setEmailChallengeToken(data.challengeToken);
          setEmailOtpCode('');
          lastAutoSubmittedEmailCodeRef.current = null;
          setEmailExpiryRemaining(Number(data.expiresInSec) || 600);
          startChannelCooldown(
            'email',
            Number(data.cooldownSec) || DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC
          );
          setEmailInfo(
            data.supportsDualLink
              ? `A 6-digit verification code and one-click verification link were sent to ${approvalGate.email}.`
              : `A 6-digit verification code was sent to ${approvalGate.email}. Enter it below within 10 minutes.`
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
        setEmailSupportsDualLink(false);
        setEmailError(null);
        setEmailInfo(null);
        setTotpSetupToken(null);
        setTotpManualKey('');
        setTotpQrDataUrl('');
        setTotpCode('');
        setTotpError(null);
        setTotpCopied(false);

        const existingRem = getVerificationLinkCooldownRemaining(approvalGate.email);
        if (existingRem > 0) {
          startChannelCooldown('email', existingRem);
        }

        if (approvalGate.autoVerifyFromDeepLink) {
          void handleConfirmFirebaseEmailVerification({ silentIfUnverified: false });
        } else {
          void triggerEmailVerificationDispatch({ isResend: false });
        }
      }
    } else {
      autoSentEmailRef.current = null;
      confirmingVerificationRef.current = false;
      totpInitInFlightRef.current = false;
      lastAutoSubmittedEmailCodeRef.current = null;
      lastAutoSubmittedTotpCodeRef.current = null;
      setActiveChannel('email');
      setEmailDeliveryMode('checking');
      setEmailSupportsDualLink(false);
      setEmailOtpCode('');
      setEmailChallengeToken(null);
      setEmailError(null);
      setEmailInfo(null);
      setEmailExpiryRemaining(0);
      setTotpLoading(false);
      setTotpSetupToken(null);
      setTotpManualKey('');
      setTotpQrDataUrl('');
      setTotpCode('');
      setTotpVerifying(false);
      setTotpError(null);
      setTotpCopied(false);
      setChannelCooldowns(createInitialChannelCooldowns(0));
    }
  }, [
    approvalGate?.step,
    approvalGate?.email,
    approvalGate?.autoVerifyFromDeepLink,
    handleConfirmFirebaseEmailVerification,
    startChannelCooldown,
    triggerEmailVerificationDispatch,
  ]);

  // Lazy-initialize TOTP QR code when user opens the optional Google Authenticator tab
  useEffect(() => {
    if (
      approvalGate?.step === 'email_otp' &&
      activeChannel === 'authenticator' &&
      !totpSetupToken &&
      !totpLoading &&
      !totpError
    ) {
      void initializeTotpSetup();
    }
  }, [
    activeChannel,
    approvalGate?.step,
    initializeTotpSetup,
    totpError,
    totpLoading,
    totpSetupToken,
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

  const submitSmtpEmailOtp = useCallback(
    async (codeOverride?: string) => {
      if (!approvalGate || emailVerifying) return;
      const cleanCode = (codeOverride ?? emailOtpCode).replace(/\D/g, '').slice(0, 6);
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
    },
    [approvalGate, emailChallengeToken, emailOtpCode, emailVerifying]
  );

  const handleVerifySmtpEmailOtp = (e: React.FormEvent) => {
    e.preventDefault();
    void submitSmtpEmailOtp();
  };

  // Auto-submit Email OTP once per unique 6-digit value (never loops on error)
  useEffect(() => {
    const clean = emailOtpCode.replace(/\D/g, '');
    if (clean.length < 6) {
      lastAutoSubmittedEmailCodeRef.current = null;
      return;
    }
    if (
      approvalGate?.step === 'email_otp' &&
      activeChannel === 'email' &&
      emailDeliveryMode === 'smtp_otp' &&
      !emailVerifying &&
      lastAutoSubmittedEmailCodeRef.current !== clean
    ) {
      lastAutoSubmittedEmailCodeRef.current = clean;
      void submitSmtpEmailOtp(clean);
    }
  }, [
    activeChannel,
    approvalGate?.step,
    emailDeliveryMode,
    emailOtpCode,
    emailVerifying,
    submitSmtpEmailOtp,
  ]);

  // Channel 2: Google Authenticator / Authy TOTP Verification
  const handleCopyManualTotpKey = async () => {
    if (!totpManualKey) return;
    try {
      await navigator.clipboard.writeText(totpManualKey.replace(/\s+/g, ''));
      setTotpCopied(true);
      window.setTimeout(() => setTotpCopied(false), 2000);
    } catch {
      // Clipboard may be restricted in some iframes; manual key remains selectable
    }
  };

  const submitTotpCode = useCallback(
    async (codeOverride?: string) => {
      if (!approvalGate || !totpSetupToken || totpVerifying) return;
      const cleanCode = (codeOverride ?? totpCode).replace(/\D/g, '').slice(0, 6);
      if (cleanCode.length !== 6) {
        setTotpError('Please enter all 6 digits shown in Google Authenticator or Authy.');
        return;
      }

      setTotpVerifying(true);
      setTotpError(null);
      try {
        const clientTimezone =
          typeof Intl !== 'undefined'
            ? Intl.DateTimeFormat().resolvedOptions().timeZone || ''
            : '';
        const resp = await authFetch('/api/auth/totp/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: cleanCode,
            totpSetupToken,
            displayName: approvalGate.displayName,
            timezone: clientTimezone,
          }),
        });
        const data = await readJsonResponse<{
          ok?: boolean;
          verificationChannel?: VerificationChannel;
          maskedDestination?: string;
          securityDetails?: RequestSecurityDetails;
        }>(resp, 'Authenticator verification failed');

        await approvalGate.onOtpVerified(data.securityDetails, {
          verificationChannel: 'authenticator',
          maskedDestination: data.maskedDestination || 'Google Authenticator',
        });
      } catch (err) {
        setTotpError(
          err instanceof Error
            ? err.message
            : 'Invalid Authenticator code. Check the current 6-digit code and try again.'
        );
      } finally {
        setTotpVerifying(false);
      }
    },
    [approvalGate, totpCode, totpSetupToken, totpVerifying]
  );

  const handleVerifyTotpCode = (e: React.FormEvent) => {
    e.preventDefault();
    void submitTotpCode();
  };

  // Auto-submit Google Authenticator TOTP once per unique 6-digit value (never loops on error)
  useEffect(() => {
    const clean = totpCode.replace(/\D/g, '');
    if (clean.length < 6) {
      lastAutoSubmittedTotpCodeRef.current = null;
      return;
    }
    if (
      approvalGate?.step === 'email_otp' &&
      activeChannel === 'authenticator' &&
      Boolean(totpSetupToken) &&
      !totpVerifying &&
      lastAutoSubmittedTotpCodeRef.current !== clean
    ) {
      lastAutoSubmittedTotpCodeRef.current = clean;
      void submitTotpCode(clean);
    }
  }, [
    activeChannel,
    approvalGate?.step,
    submitTotpCode,
    totpCode,
    totpSetupToken,
    totpVerifying,
  ]);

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
          'Account created! Complete the one-time Email or Google Authenticator verification to request workspace access.'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete authentication.');
    } finally {
      setLoading(false);
    }
  };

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
                    activeChannel === 'authenticator' ? (
                      <QrCode className="w-3.5 h-3.5" />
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
                    ? activeChannel === 'authenticator'
                      ? 'Authenticator Verification'
                      : 'Email 2-Step Verification'
                    : approvalGate.step === 'waiting_approval'
                      ? 'Waiting for Approval'
                      : 'Account Blocked'}
                </h1>
                <p className="mt-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {approvalGate.step === 'email_otp'
                    ? activeChannel === 'authenticator'
                      ? 'Scan the QR code with Google Authenticator or Authy and enter the 6-digit code — 100% free and works offline.'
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

          {/* Step 1: 2 Free Verification Methods (Email Default | Optional Google Authenticator TOTP) */}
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
                    setTotpError(null);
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
                  aria-selected={activeChannel === 'authenticator'}
                  data-testid="channel-tab-authenticator"
                  onClick={() => {
                    setActiveChannel('authenticator');
                    setEmailError(null);
                  }}
                  className={`py-2 px-3 rounded-full text-xs font-semibold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    activeChannel === 'authenticator'
                      ? 'liquid-jelly-pill text-slate-950 dark:text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5 shrink-0" />
                  <span>Authenticator</span>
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
                {activeChannel === 'authenticator' && (
                  <button
                    type="button"
                    disabled={totpLoading}
                    onClick={() => void initializeTotpSetup()}
                    title="Generate a fresh Authenticator QR code"
                    className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[10.5px] font-semibold text-sky-700 dark:text-sky-300 inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${totpLoading ? 'animate-spin' : ''}`} />
                    <span>Refresh QR</span>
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

                      <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                        {emailSupportsDualLink
                          ? 'Enter the 6-digit code from your email, or click the verification link inside the same email.'
                          : 'Enter the 6-digit verification code sent to your inbox.'}
                      </p>

                      {/* Live 10-minute expiry countdown + compact Open Gmail shortcut */}
                      <div className="rounded-xl bg-slate-900/[0.035] dark:bg-white/[0.045] border border-slate-900/8 dark:border-white/10 px-3 py-2 flex items-center justify-between gap-2 flex-wrap">
                        <span
                          data-testid="email-expiry-countdown"
                          className={`inline-flex items-center gap-1.5 text-[11px] font-mono-num font-semibold ${
                            emailExpiryRemaining > 0
                              ? 'text-slate-700 dark:text-slate-200'
                              : 'text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                          {emailExpiryRemaining > 0
                            ? `Code expires in ${formatCountdownTimer(emailExpiryRemaining)}`
                            : 'Code expired — resend below'}
                        </span>
                        <a
                          href="https://mail.google.com"
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="open-gmail-link"
                          className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[11px] font-semibold text-sky-700 dark:text-sky-300 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <span>Open Gmail</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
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

              {/* CHANNEL 2: OPTIONAL GOOGLE AUTHENTICATOR / AUTHY (RFC 6238 TOTP) */}
              {activeChannel === 'authenticator' && (
                <div data-testid="authenticator-verification-panel" className="space-y-3.5">
                  <div className="rounded-2xl bg-white/55 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 p-4 text-left space-y-3.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                        <QrCode className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                        <span>Google Authenticator / Authy</span>
                      </div>
                      <span
                        data-testid="authenticator-zero-setup-badge"
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-sky-500/12 text-sky-800 dark:text-sky-200 border border-sky-500/20"
                      >
                        <ShieldCheck className="w-3 h-3" />
                        No Setup Needed · Works Offline
                      </span>
                    </div>

                    {totpLoading ? (
                      <div className="py-8 flex flex-col items-center justify-center gap-2.5 text-center">
                        <RefreshCw className="w-5 h-5 text-sky-600 dark:text-sky-400 animate-spin" />
                        <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                          Generating your secure TOTP QR code…
                        </p>
                      </div>
                    ) : totpQrDataUrl ? (
                      <div className="space-y-3">
                        <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                          Open <strong>Google Authenticator</strong> or <strong>Authy</strong>, scan
                          this QR code, and enter the 6-digit code below.
                        </p>

                        {/* High-contrast crisp QR container for reliable scanning in Light & Dark themes */}
                        <div className="flex justify-center">
                          <div className="p-3 rounded-2xl bg-white border border-slate-200/90 shadow-sm inline-flex">
                            <img
                              src={totpQrDataUrl}
                              alt="Google Authenticator TOTP QR Code"
                              data-testid="totp-qr-image"
                              className="w-44 h-44 object-contain"
                            />
                          </div>
                        </div>

                        {/* Copyable Manual Base32 Setup Key */}
                        {totpManualKey && (
                          <div className="rounded-xl bg-slate-900/[0.04] dark:bg-white/[0.05] border border-slate-900/10 dark:border-white/10 px-3 py-2 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                                Manual Setup Key
                              </p>
                              <p
                                data-testid="totp-manual-key"
                                className="text-xs font-mono-num font-semibold text-slate-800 dark:text-slate-100 select-all break-all"
                              >
                                {totpManualKey}
                              </p>
                            </div>
                            <button
                              type="button"
                              data-testid="copy-totp-key-btn"
                              onClick={() => void handleCopyManualTotpKey()}
                              className="liquid-btn-ghost px-2.5 py-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                            >
                              {totpCopied ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>
                        )}

                        <form onSubmit={handleVerifyTotpCode} className="space-y-3 pt-1">
                          <LiquidOtpInput
                            value={totpCode}
                            onChange={setTotpCode}
                            disabled={totpVerifying}
                            ariaLabelPrefix="Authenticator code digit"
                            testIdPrefix="totp-otp-digit"
                          />
                          <button
                            type="submit"
                            data-testid="verify-totp-btn"
                            disabled={totpVerifying || totpCode.length !== 6}
                            className="liquid-btn-primary w-full h-11 rounded-2xl text-sm font-semibold cursor-pointer disabled:opacity-60"
                          >
                            {totpVerifying
                              ? 'Verifying Authenticator Code…'
                              : 'Verify Authenticator Code & Continue'}
                          </button>
                        </form>
                      </div>
                    ) : (
                      <div className="py-4 text-center space-y-3">
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          Ready to generate your one-time Google Authenticator QR code.
                        </p>
                        <button
                          type="button"
                          onClick={() => void initializeTotpSetup()}
                          className="liquid-btn-primary px-4 py-2 rounded-2xl text-xs font-semibold cursor-pointer"
                        >
                          Generate Authenticator QR Code
                        </button>
                      </div>
                    )}
                  </div>

                  {totpError && (
                    <div
                      role="alert"
                      className="rounded-2xl bg-red-500/10 border border-red-500/25 px-4 py-3 text-xs text-red-700 dark:text-red-300 flex items-start gap-2 leading-relaxed text-left"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{totpError}</span>
                    </div>
                  )}
                </div>
              )}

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
                  : 'New accounts verify once via Email or optional Google Authenticator and await one-time owner approval. Approved accounts enter directly and remember your session automatically.'}
            </p>
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
};
