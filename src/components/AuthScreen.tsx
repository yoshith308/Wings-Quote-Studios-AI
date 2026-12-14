import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  KeyRound,
  Ban,
  Smartphone,
  PhoneCall,
  MessageCircle,
  Volume2,
  ExternalLink,
  Eye,
  EyeOff,
} from 'lucide-react';
import { OFFICIAL_WINGS_LOGO_PATH } from '../utils/defaultPresets';
import { authFetch, readJsonResponse } from '../utils/safeFetchJson';
import {
  clearMfaRecaptcha,
  clearVerificationLinkCooldown,
  confirmStandaloneSmsVerification,
  getVerificationLinkCooldownRemaining,
  reloadCurrentUserEmailVerified,
  sendFirebaseVerificationEmail,
  startStandaloneSmsVerification,
  type StandaloneSmsSession,
} from '../services/firebase';
import {
  DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC,
  VERIFICATION_CHANNEL_OPTIONS,
  createInitialChannelCooldowns,
  formatCountdownTimer,
  formatSpokenVerificationCode,
  formatVerificationChannelBadge,
  setChannelCooldownValue,
  tickChannelCooldowns,
  type ChannelCooldownMap,
  type EmailVerificationDeliveryMode,
  type NonEmailVerificationChannel,
  type RequestSecurityDetails,
  type VerificationChannel,
} from '../utils/accessApproval';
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

  // 2-Step Verification state (one-time for brand-new users — 4 optional channels)
  const [selectedChannel, setSelectedChannel] = useState<VerificationChannel>('email');
  const [deliveryMode, setDeliveryMode] = useState<'checking' | EmailVerificationDeliveryMode>(
    'checking'
  );
  const [otpCode, setOtpCode] = useState('');
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [otpCooldownTotal, setOtpCooldownTotal] = useState(DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC);
  const [otpChallengeToken, setOtpChallengeToken] = useState<string | null>(null);
  const [emailVerifiedDetected, setEmailVerifiedDetected] = useState(false);
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpInfo, setOtpInfo] = useState<string | null>(null);
  const autoSentEmailRef = useRef<string | null>(null);
  const confirmingVerificationRef = useRef(false);

  // SMS, Phone Call, and WhatsApp channel state (zero new environment variables)
  const [phoneInput, setPhoneInput] = useState('');
  const [channelCode, setChannelCode] = useState('');
  const [channelSending, setChannelSending] = useState(false);
  const [channelVerifying, setChannelVerifying] = useState(false);
  const [channelCooldowns, setChannelCooldowns] = useState<ChannelCooldownMap>(() =>
    createInitialChannelCooldowns(0)
  );
  const [channelCooldownTotals, setChannelCooldownTotals] = useState<ChannelCooldownMap>(() =>
    createInitialChannelCooldowns(DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC)
  );
  const [channelError, setChannelError] = useState<string | null>(null);
  const [channelInfo, setChannelInfo] = useState<string | null>(null);
  const [channelMaskedDest, setChannelMaskedDest] = useState<string | null>(null);
  const [channelChallengeToken, setChannelChallengeToken] = useState<string | null>(null);
  const [smsSession, setSmsSession] = useState<StandaloneSmsSession | null>(null);
  const [voiceSpokenCode, setVoiceSpokenCode] = useState<string | null>(null);
  const [voiceSpeaking, setVoiceSpeaking] = useState(false);
  const [showVoiceCodeHint, setShowVoiceCodeHint] = useState(false);
  const [whatsappLaunchUrl, setWhatsappLaunchUrl] = useState<string | null>(null);
  const [whatsappCodeHint, setWhatsappCodeHint] = useState<string | null>(null);
  const [showWhatsappCodeHint, setShowWhatsappCodeHint] = useState(false);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = window.setInterval(() => {
      setOtpCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [otpCooldown]);

  const hasActiveChannelCooldown =
    channelCooldowns.sms > 0 ||
    channelCooldowns.phone_call > 0 ||
    channelCooldowns.whatsapp > 0;

  useEffect(() => {
    if (!hasActiveChannelCooldown) return;
    const t = window.setInterval(() => {
      setChannelCooldowns((prev) => tickChannelCooldowns(prev));
    }, 1000);
    return () => window.clearInterval(t);
  }, [hasActiveChannelCooldown]);

  useEffect(() => {
    return () => {
      try {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
        }
      } catch {
        // Ignore speech synthesis cleanup restrictions
      }
      clearMfaRecaptcha();
    };
  }, []);

  const startCooldownTimer = useCallback((seconds: number) => {
    const safeSec = Math.max(1, Math.ceil(seconds));
    setOtpCooldownTotal((prev) => (safeSec > prev ? safeSec : DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC));
    setOtpCooldown(safeSec);
  }, []);

  const startChannelCooldownTimer = useCallback(
    (channel: NonEmailVerificationChannel, seconds: number) => {
      const safeSec = Math.max(1, Math.ceil(seconds));
      setChannelCooldownTotals((prev) => ({
        ...prev,
        [channel]: safeSec > prev[channel] ? safeSec : DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC,
      }));
      setChannelCooldowns((prev) => setChannelCooldownValue(prev, channel, safeSec));
    },
    []
  );

  const speakVerificationCode = useCallback((code: string) => {
    const phrase = formatSpokenVerificationCode(code);
    if (!phrase || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return false;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(phrase);
      utterance.lang = 'en-US';
      utterance.rate = 0.86;
      utterance.pitch = 1.0;
      utterance.onstart = () => setVoiceSpeaking(true);
      utterance.onend = () => setVoiceSpeaking(false);
      utterance.onerror = () => setVoiceSpeaking(false);
      window.speechSynthesis.speak(utterance);
      return true;
    } catch {
      setVoiceSpeaking(false);
      return false;
    }
  }, []);

  const handleSelectChannel = useCallback((nextChannel: VerificationChannel) => {
    setSelectedChannel(nextChannel);
    setChannelError(null);
    setChannelInfo(null);
    setChannelCode('');
    setChannelChallengeToken(null);
    setChannelMaskedDest(null);
    setSmsSession(null);
    setVoiceSpokenCode(null);
    setVoiceSpeaking(false);
    setShowVoiceCodeHint(false);
    setWhatsappLaunchUrl(null);
    setWhatsappCodeHint(null);
    setShowWhatsappCodeHint(false);
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignore
    }
    if (nextChannel !== 'sms') {
      clearMfaRecaptcha();
    }
  }, []);

  const handleSendFirebaseLink = useCallback(async () => {
    if (otpSending || otpCooldown > 0) return;
    setOtpSending(true);
    setOtpError(null);
    setOtpInfo(null);
    try {
      const result = await sendFirebaseVerificationEmail();
      startCooldownTimer(result.cooldownRemainingSec || DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC);
      setOtpInfo(
        result.alreadySentRecently
          ? `A verification link was already sent to ${approvalGate?.email || 'your email'}. Check your inbox or spam folder, or resend once the countdown finishes.`
          : `A fresh verification link was sent to ${approvalGate?.email || 'your email'}. Open the link in your inbox (or spam folder) — this portal will detect verification automatically.`
      );
    } catch (err) {
      const remaining = getVerificationLinkCooldownRemaining(approvalGate?.email);
      if (remaining > 0) {
        startCooldownTimer(remaining);
      }
      setOtpError(
        err instanceof Error ? err.message : 'Unable to send verification link right now.'
      );
    } finally {
      setOtpSending(false);
    }
  }, [approvalGate?.email, otpCooldown, otpSending, startCooldownTimer]);

  const handleConfirmFirebaseVerification = useCallback(async () => {
    if (!approvalGate || confirmingVerificationRef.current || otpVerifying) return;
    confirmingVerificationRef.current = true;
    setOtpVerifying(true);
    setOtpError(null);
    setOtpInfo(null);
    let wasEmailVerified = false;
    try {
      const { emailVerified, freshIdToken } = await reloadCurrentUserEmailVerified();
      if (!emailVerified) {
        setEmailVerifiedDetected(false);
        setDeliveryMode((prev) => (prev === 'checking' ? 'firebase_email_link' : prev));
        setOtpError(
          'Your email is not verified yet. Open the verification email in your inbox, click the link, then click "I\'ve Verified My Email" again.'
        );
        return;
      }
      wasEmailVerified = true;
      setEmailVerifiedDetected(true);
      clearVerificationLinkCooldown(approvalGate.email);
      const clientTimezone =
        typeof Intl !== 'undefined'
          ? Intl.DateTimeFormat().resolvedOptions().timeZone || ''
          : '';
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (freshIdToken) {
        headers.Authorization = `Bearer ${freshIdToken}`;
      }
      const resp = await authFetch('/api/auth/confirm-firebase-email-verification', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          displayName: approvalGate.displayName,
          timezone: clientTimezone,
        }),
      });
      const data = await readJsonResponse<{
        ok?: boolean;
        emailOtpVerified?: boolean;
        verificationChannel?: VerificationChannel;
        maskedDestination?: string;
        securityDetails?: RequestSecurityDetails;
      }>(resp, 'Unable to confirm email verification');
      await approvalGate.onOtpVerified(data.securityDetails, {
        verificationChannel: data.verificationChannel || 'email',
        maskedDestination: data.maskedDestination || approvalGate.email,
      });
    } catch (err) {
      setDeliveryMode((prev) =>
        prev === 'checking'
          ? wasEmailVerified
            ? 'firebase_verified'
            : 'firebase_email_link'
          : prev
      );
      setOtpError(
        err instanceof Error ? err.message : 'Unable to confirm email verification right now.'
      );
    } finally {
      confirmingVerificationRef.current = false;
      setOtpVerifying(false);
    }
  }, [approvalGate, otpVerifying]);

  const handleSendOtp = useCallback(async () => {
    if (otpSending || otpCooldown > 0) return;
    setOtpSending(true);
    setOtpError(null);
    setOtpInfo(null);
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
          startCooldownTimer(Number(parsed.retryAfterSec));
        }
        throw new Error(
          parsed?.error || `Unable to send verification code (HTTP ${resp.status})`
        );
      }
      const data = await readJsonResponse<{
        ok?: boolean;
        deliveryMethod?: EmailVerificationDeliveryMode;
        maskedEmail?: string;
        cooldownSec?: number;
        retryAfterSec?: number;
        challengeToken?: string;
        error?: string;
      }>(resp, 'Unable to send verification code');

      const method: EmailVerificationDeliveryMode = data.deliveryMethod || 'smtp_otp';
      setDeliveryMode(method);
      setOtpSentTo(data.maskedEmail || approvalGate?.email || 'your email');

      if (method === 'smtp_otp') {
        setOtpChallengeToken(typeof data.challengeToken === 'string' ? data.challengeToken : null);
        startCooldownTimer(Number(data.cooldownSec) || DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC);
        setOtpInfo(
          `A 6-digit verification code was sent to ${data.maskedEmail || approvalGate?.email}.`
        );
      } else if (method === 'firebase_verified') {
        setOtpChallengeToken(null);
        setEmailVerifiedDetected(true);
        setOtpCooldown(0);
        setOtpInfo(null);
      } else if (method === 'firebase_email_link') {
        setOtpChallengeToken(null);
        const existingCooldown = getVerificationLinkCooldownRemaining(approvalGate?.email);
        if (existingCooldown > 0) {
          startCooldownTimer(existingCooldown);
          setOtpInfo(
            `A verification link was sent to ${approvalGate?.email || data.maskedEmail}. Open your inbox, click the link, and this portal will update automatically.`
          );
        } else {
          try {
            const linkRes = await sendFirebaseVerificationEmail();
            startCooldownTimer(
              linkRes.cooldownRemainingSec || DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC
            );
            setOtpInfo(
              `A verification link was sent to ${approvalGate?.email || data.maskedEmail}. Open your inbox, click the link, and this portal will update automatically.`
            );
          } catch (linkErr) {
            const remaining = getVerificationLinkCooldownRemaining(approvalGate?.email);
            if (remaining > 0) {
              startCooldownTimer(remaining);
            }
            setOtpError(
              linkErr instanceof Error
                ? linkErr.message
                : 'Wait for the countdown timer to finish, then click "Resend Verification Link".'
            );
          }
        }
      }
    } catch (err) {
      setDeliveryMode('smtp_otp');
      setOtpError(
        err instanceof Error ? err.message : 'Unable to send 6-digit verification code.'
      );
    } finally {
      setOtpSending(false);
    }
  }, [approvalGate?.email, otpCooldown, otpSending, startCooldownTimer]);

  // Auto-initiate Step 1 verification (or auto-confirm immediately when returning from email verification deep link)
  useEffect(() => {
    if (approvalGate?.step === 'email_otp' && approvalGate.email) {
      if (autoSentEmailRef.current !== approvalGate.email) {
        autoSentEmailRef.current = approvalGate.email;
        setDeliveryMode('checking');
        setEmailVerifiedDetected(false);
        if (approvalGate.autoVerifyFromDeepLink) {
          void (async () => {
            try {
              const { emailVerified } = await reloadCurrentUserEmailVerified();
              if (emailVerified) {
                setEmailVerifiedDetected(true);
                await handleConfirmFirebaseVerification();
                return;
              }
            } catch {
              // Fall back to standard send/check flow
            }
            await handleSendOtp();
          })();
        } else {
          void handleSendOtp();
        }
      }
    } else {
      autoSentEmailRef.current = null;
      confirmingVerificationRef.current = false;
      setSelectedChannel('email');
      setDeliveryMode('checking');
      setOtpCode('');
      setOtpChallengeToken(null);
      setEmailVerifiedDetected(false);
      setOtpError(null);
      setOtpInfo(null);
      setOtpSentTo(null);
      setOtpCooldown(0);
      setPhoneInput('');
      setChannelCode('');
      setChannelChallengeToken(null);
      setChannelMaskedDest(null);
      setChannelError(null);
      setChannelInfo(null);
      setChannelCooldowns(createInitialChannelCooldowns(0));
      setChannelCooldownTotals(
        createInitialChannelCooldowns(DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC)
      );
      setSmsSession(null);
      setVoiceSpokenCode(null);
      setWhatsappLaunchUrl(null);
      setWhatsappCodeHint(null);
    }
  }, [approvalGate, handleConfirmFirebaseVerification, handleSendOtp]);

  // Live "Email Verified" auto-detection while waiting on a Firebase verification link
  // (checks on window focus, tab visibility change, and gently every 5s while tab is visible)
  useEffect(() => {
    if (
      approvalGate?.step !== 'email_otp' ||
      selectedChannel !== 'email' ||
      deliveryMode !== 'firebase_email_link'
    ) {
      return;
    }
    let cancelled = false;
    const checkNow = async () => {
      if (
        cancelled ||
        confirmingVerificationRef.current ||
        otpVerifying ||
        emailVerifiedDetected
      ) {
        return;
      }
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const { emailVerified } = await reloadCurrentUserEmailVerified();
        if (!cancelled && emailVerified && !confirmingVerificationRef.current) {
          setEmailVerifiedDetected(true);
          void handleConfirmFirebaseVerification();
        }
      } catch {
        // Ignore transient network reload errors
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkNow();
      }
    };
    window.addEventListener('focus', checkNow);
    document.addEventListener('visibilitychange', handleVisibility);
    const pollTimer = window.setInterval(() => {
      void checkNow();
    }, 5000);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', checkNow);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(pollTimer);
    };
  }, [
    approvalGate?.step,
    selectedChannel,
    deliveryMode,
    emailVerifiedDetected,
    handleConfirmFirebaseVerification,
    otpVerifying,
  ]);

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approvalGate || otpVerifying) return;
    const cleanCode = otpCode.replace(/\D/g, '').slice(0, 6);
    if (cleanCode.length !== 6) {
      setOtpError('Please enter the 6-digit verification code sent to your email.');
      return;
    }
    setOtpVerifying(true);
    setOtpError(null);
    setOtpInfo(null);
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
          ...(otpChallengeToken ? { challengeToken: otpChallengeToken } : {}),
        }),
      });
      const data = await readJsonResponse<{
        ok?: boolean;
        emailOtpVerified?: boolean;
        verificationChannel?: VerificationChannel;
        maskedDestination?: string;
        securityDetails?: RequestSecurityDetails;
      }>(resp, 'Code verification failed');
      await approvalGate.onOtpVerified(data.securityDetails, {
        verificationChannel: data.verificationChannel || 'email',
        maskedDestination: data.maskedDestination || otpSentTo || approvalGate.email,
      });
    } catch (err) {
      setOtpError(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleSendSmsCode = async () => {
    if (channelSending || channelCooldowns.sms > 0) return;
    setChannelSending(true);
    setChannelError(null);
    setChannelInfo(null);
    try {
      const session = await startStandaloneSmsVerification(
        phoneInput,
        'auth-sms-recaptcha-container'
      );
      setSmsSession(session);
      setChannelMaskedDest(session.maskedPhone);
      setChannelCode('');
      startChannelCooldownTimer('sms', DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC);
      setChannelInfo(
        `A 6-digit SMS verification code was sent to ${session.maskedPhone} via Firebase Phone Auth.`
      );
    } catch (err) {
      const errCode = (err as { code?: string } | null)?.code || '';
      const errMsg =
        err instanceof Error
          ? err.message
          : 'Unable to send SMS code right now. Switch to Email, Phone Call, or WhatsApp below.';
      if (errCode === 'auth/too-many-requests' || /too-many-requests|too many sms/i.test(errMsg)) {
        startChannelCooldownTimer('sms', DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC);
      }
      setChannelError(errMsg);
    } finally {
      setChannelSending(false);
    }
  };

  const handleVerifySmsCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approvalGate || !smsSession || channelVerifying) return;
    const cleanCode = channelCode.replace(/\D/g, '').slice(0, 6);
    if (cleanCode.length !== 6) {
      setChannelError('Enter the exact 6-digit SMS verification code.');
      return;
    }
    setChannelVerifying(true);
    setChannelError(null);
    setChannelInfo(null);
    try {
      const { freshIdToken } = await confirmStandaloneSmsVerification(smsSession, cleanCode);
      const clientTimezone =
        typeof Intl !== 'undefined'
          ? Intl.DateTimeFormat().resolvedOptions().timeZone || ''
          : '';
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (freshIdToken) {
        headers.Authorization = `Bearer ${freshIdToken}`;
      }
      const resp = await authFetch('/api/auth/confirm-firebase-sms-verification', {
        method: 'POST',
        headers,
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
      }>(resp, 'Unable to confirm SMS verification');
      await approvalGate.onOtpVerified(data.securityDetails, {
        verificationChannel: data.verificationChannel || 'sms',
        maskedDestination: data.maskedDestination || smsSession.maskedPhone,
      });
    } catch (err) {
      setChannelError(err instanceof Error ? err.message : 'SMS verification failed.');
    } finally {
      setChannelVerifying(false);
    }
  };

  const handleSendSystemChannelOtp = async (channel: 'phone_call' | 'whatsapp') => {
    if (channelSending || channelCooldowns[channel] > 0) return;
    setChannelSending(true);
    setChannelError(null);
    setChannelInfo(null);
    try {
      const resp = await authFetch('/api/auth/send-verification-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel,
          phoneNumber: phoneInput,
        }),
      });
      if (!resp.ok) {
        let parsed: { error?: string; retryAfterSec?: number } | null = null;
        try {
          parsed = (await resp.json()) as { error?: string; retryAfterSec?: number };
        } catch {
          parsed = null;
        }
        if (parsed?.retryAfterSec && Number(parsed.retryAfterSec) > 0) {
          startChannelCooldownTimer(channel, Number(parsed.retryAfterSec));
        }
        throw new Error(parsed?.error || `Unable to initiate verification (HTTP ${resp.status})`);
      }

      const data = await readJsonResponse<{
        ok?: boolean;
        channel?: 'phone_call' | 'whatsapp';
        maskedDestination?: string;
        cooldownSec?: number;
        challengeToken?: string;
        spokenCode?: string;
        whatsappUrl?: string;
        whatsappCode?: string;
      }>(resp, 'Unable to initiate verification');

      setChannelMaskedDest(data.maskedDestination || phoneInput);
      setChannelChallengeToken(typeof data.challengeToken === 'string' ? data.challengeToken : null);
      setChannelCode('');
      startChannelCooldownTimer(
        channel,
        Number(data.cooldownSec) || DEFAULT_VERIFICATION_RESEND_COOLDOWN_SEC
      );

      if (channel === 'phone_call') {
        const code = typeof data.spokenCode === 'string' ? data.spokenCode : '';
        setVoiceSpokenCode(code || null);
        setShowVoiceCodeHint(false);
        const spoke = code ? speakVerificationCode(code) : false;
        setChannelInfo(
          spoke
            ? `Automated voice call active for ${data.maskedDestination || 'your number'}. Listen to the 6-digit code and enter it below.`
            : `Voice verification code ready for ${data.maskedDestination || 'your number'}. Tap "Replay Voice Code" or reveal the audio-muted fallback below.`
        );
      } else {
        setWhatsappLaunchUrl(typeof data.whatsappUrl === 'string' ? data.whatsappUrl : null);
        setWhatsappCodeHint(typeof data.whatsappCode === 'string' ? data.whatsappCode : null);
        setShowWhatsappCodeHint(false);
        setChannelInfo(
          `WhatsApp verification handshake ready for ${data.maskedDestination || 'your WhatsApp number'}. Open WhatsApp below to dispatch your 6-digit code, then enter it here.`
        );
      }
    } catch (err) {
      setChannelError(
        err instanceof Error ? err.message : 'Unable to send verification code right now.'
      );
    } finally {
      setChannelSending(false);
    }
  };

  const handleVerifySystemChannelOtp = async (
    e: React.FormEvent,
    channel: 'phone_call' | 'whatsapp'
  ) => {
    e.preventDefault();
    if (!approvalGate || channelVerifying) return;
    const cleanCode = channelCode.replace(/\D/g, '').slice(0, 6);
    if (cleanCode.length !== 6) {
      setChannelError('Enter the exact 6-digit verification code.');
      return;
    }
    setChannelVerifying(true);
    setChannelError(null);
    setChannelInfo(null);
    try {
      const clientTimezone =
        typeof Intl !== 'undefined'
          ? Intl.DateTimeFormat().resolvedOptions().timeZone || ''
          : '';
      const resp = await authFetch('/api/auth/verify-verification-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel,
          code: cleanCode,
          displayName: approvalGate.displayName,
          timezone: clientTimezone,
          ...(channelChallengeToken ? { challengeToken: channelChallengeToken } : {}),
          ...(channelMaskedDest ? { maskedDestination: channelMaskedDest } : {}),
        }),
      });
      const data = await readJsonResponse<{
        ok?: boolean;
        verificationChannel?: VerificationChannel;
        maskedDestination?: string;
        securityDetails?: RequestSecurityDetails;
      }>(resp, 'Verification code check failed');
      try {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
        }
      } catch {
        // Ignore
      }
      await approvalGate.onOtpVerified(data.securityDetails, {
        verificationChannel: data.verificationChannel || channel,
        maskedDestination: data.maskedDestination || channelMaskedDest || undefined,
      });
    } catch (err) {
      setChannelError(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setChannelVerifying(false);
    }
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
          'Account created! Complete the one-time email verification code to request workspace access.'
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
                  ? '2-Step Verification'
                  : approvalGate.step === 'waiting_approval'
                    ? 'Waiting for Approval'
                    : 'Account Blocked'}
              </h1>
              <p className="mt-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {approvalGate.step === 'email_otp'
                  ? selectedChannel === 'email'
                    ? deliveryMode === 'firebase_verified'
                      ? `Your email (${approvalGate.email}) is verified via Google Authentication. Continue to request one-time workspace approval.`
                      : deliveryMode === 'firebase_email_link'
                        ? `Open the verification email sent to ${approvalGate.email} and click the link, or pick SMS, Phone Call, or WhatsApp below.`
                        : deliveryMode === 'checking'
                          ? `Preparing one-time verification for ${approvalGate.email}…`
                          : `Enter the 6-digit code sent to ${otpSentTo || approvalGate.email} to verify once.`
                    : selectedChannel === 'sms'
                      ? 'Verify with a 6-digit SMS code delivered via Firebase Phone Auth.'
                      : selectedChannel === 'phone_call'
                        ? 'Listen to an automated voice call speaking your 6-digit security code.'
                        : 'Verify quickly with a 6-digit WhatsApp verification handshake.'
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

        {/* One-Time 2-Step Verification Card (4 Optional Channels) */}
        {approvalGate?.step === 'email_otp' && (
          <div className="mt-6 space-y-4">
            {/* 2x2 Liquid Glass Verification Channel Selector */}
            <div className="space-y-1.5">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 text-left px-1">
                Choose Verification Method
              </p>
              <div
                role="radiogroup"
                aria-label="2-Step Verification Method"
                className="grid grid-cols-2 gap-2"
              >
                {VERIFICATION_CHANNEL_OPTIONS.map((opt) => {
                  const active = selectedChannel === opt.id;
                  const ChannelIcon =
                    opt.id === 'email'
                      ? Mail
                      : opt.id === 'sms'
                        ? Smartphone
                        : opt.id === 'phone_call'
                          ? PhoneCall
                          : MessageCircle;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-testid={`verify-channel-${opt.id}`}
                      onClick={() => handleSelectChannel(opt.id)}
                      className={`rounded-2xl px-3 py-2.5 text-left transition-all border cursor-pointer flex items-center gap-2.5 ${
                        active
                          ? 'bg-sky-500/14 dark:bg-sky-400/18 border-sky-500/45 text-slate-900 dark:text-white shadow-sm'
                          : 'bg-white/55 dark:bg-slate-900/40 border-white/75 dark:border-sky-200/15 text-slate-600 dark:text-slate-300 hover:bg-white/75 dark:hover:bg-slate-900/55'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 border ${
                          active
                            ? 'bg-sky-600 text-white border-sky-500/40'
                            : 'bg-slate-900/[0.04] dark:bg-white/[0.06] text-sky-700 dark:text-sky-300 border-slate-900/8 dark:border-white/10'
                        }`}
                      >
                        <ChannelIcon className="w-3.5 h-3.5" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[11.5px] font-semibold leading-tight truncate">
                          {opt.label}
                        </span>
                        <span className="block text-[9.5px] text-slate-500 dark:text-slate-400 leading-tight truncate mt-0.5">
                          {opt.id === 'email' ? 'Default' : 'Optional'}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {selectedChannel === 'email' && deliveryMode === 'checking' && (
              <div className="rounded-2xl bg-white/55 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 p-5 flex flex-col items-center gap-2.5 text-center">
                <RefreshCw className="w-5 h-5 text-sky-600 dark:text-sky-400 animate-spin" />
                <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  Verifying email delivery channel…
                </p>
              </div>
            )}

            {selectedChannel === 'email' && deliveryMode === 'firebase_verified' && (
              <div className="space-y-3">
                <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 p-4 text-left space-y-1.5">
                  <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Email Verified via Google / Firebase Auth</span>
                  </div>
                  <p className="text-[11.5px] text-slate-700 dark:text-slate-300 leading-relaxed">
                    Google has already confirmed ownership of{' '}
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {approvalGate.email}
                    </span>
                    . Proceed to Step 2 so an existing workspace owner can approve your one-time
                    access.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={otpVerifying}
                  onClick={() => void handleConfirmFirebaseVerification()}
                  className="liquid-btn-primary w-full h-11 rounded-2xl text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <span>{otpVerifying ? 'Confirming…' : 'Continue to Owner Approval'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => void approvalGate.onSignOut()}
                  className="liquid-btn-ghost w-full h-10 px-3.5 rounded-2xl text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            )}

            {selectedChannel === 'email' && deliveryMode === 'firebase_email_link' && (
              <div className="space-y-3">
                <div
                  className={`rounded-2xl p-4 text-left space-y-2.5 border transition-colors ${
                    emailVerifiedDetected
                      ? 'bg-emerald-500/12 border-emerald-500/30'
                      : 'bg-sky-500/10 border-sky-500/25'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className={`flex items-center gap-2 text-xs font-semibold ${
                        emailVerifiedDetected
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-sky-700 dark:text-sky-300'
                      }`}
                    >
                      {emailVerifiedDetected ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <Mail className="w-4 h-4 shrink-0" />
                      )}
                      <span>
                        {emailVerifiedDetected
                          ? 'Email Verified!'
                          : 'Firebase Verification Link Sent'}
                      </span>
                    </div>
                    {emailVerifiedDetected ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 shrink-0">
                        <CheckCircle2 className="w-3 h-3" />
                        Verified
                      </span>
                    ) : (
                      <span
                        data-testid="resend-countdown-badge"
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-mono-num font-semibold border shrink-0 ${
                          otpCooldown > 0
                            ? 'bg-white/65 dark:bg-slate-900/55 text-slate-700 dark:text-slate-200 border-sky-500/25'
                            : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                        }`}
                      >
                        <Clock className="w-3 h-3" />
                        {otpCooldown > 0
                          ? `Resend in ${formatCountdownTimer(otpCooldown)}`
                          : 'Ready to resend'}
                      </span>
                    )}
                  </div>

                  <p className="text-[11.5px] text-slate-700 dark:text-slate-300 leading-relaxed">
                    {emailVerifiedDetected ? (
                      <>
                        Your address{' '}
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {approvalGate.email}
                        </span>{' '}
                        has been confirmed. Proceeding to Owner Approval…
                      </>
                    ) : (
                      <>
                        Click the verification link sent to{' '}
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {approvalGate.email}
                        </span>
                        . This portal automatically detects verification, or press the button below
                        once you&apos;ve clicked the link.
                      </>
                    )}
                  </p>

                  {!emailVerifiedDetected && (
                    <div className="pt-0.5 space-y-1">
                      <div className="h-1.5 w-full rounded-full bg-slate-900/10 dark:bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-sky-600 dark:bg-sky-400 transition-[width] duration-1000 ease-linear"
                          style={{
                            width:
                              otpCooldown > 0
                                ? `${Math.max(
                                    2,
                                    Math.min(
                                      100,
                                      Math.round(
                                        (otpCooldown /
                                          Math.max(1, otpCooldownTotal)) *
                                          100
                                      )
                                    )
                                  )}%`
                                : '0%',
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[10.5px] text-slate-500 dark:text-slate-400">
                        <span>
                          {otpCooldown > 0
                            ? `Resend unlocks in ${otpCooldown}s (default ${otpCooldownTotal}s cooldown)`
                            : 'Timer finished — you can safely resend the verification link now.'}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={otpVerifying}
                  onClick={() => void handleConfirmFirebaseVerification()}
                  className="liquid-btn-primary w-full h-11 rounded-2xl text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {otpVerifying
                      ? 'Checking Verification…'
                      : emailVerifiedDetected
                        ? 'Email Verified · Continue to Approval'
                        : "I've Verified My Email · Continue"}
                  </span>
                </button>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={otpSending || otpCooldown > 0 || emailVerifiedDetected}
                    onClick={() => void handleSendFirebaseLink()}
                    className="liquid-btn-ghost flex-1 h-10 px-3 rounded-2xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${otpSending ? 'animate-spin' : ''}`} />
                    <span>
                      {otpSending
                        ? 'Sending…'
                        : otpCooldown > 0
                          ? `Resend Link (${formatCountdownTimer(otpCooldown)})`
                          : 'Resend Verification Link'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void approvalGate.onSignOut()}
                    className="liquid-btn-ghost h-10 px-3.5 rounded-2xl text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            )}

            {selectedChannel === 'email' && deliveryMode === 'smtp_otp' && (
              <>
                <form onSubmit={handleVerifyOtp} className="space-y-3">
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="Enter 6-digit code"
                      aria-label="6-Digit Email Verification Code"
                      className="liquid-input w-full pl-10 pr-4 py-3 rounded-2xl text-center text-lg font-mono-num font-bold tracking-[0.32em]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={otpVerifying || otpCode.length !== 6}
                    className="liquid-btn-primary w-full h-11 rounded-2xl text-sm font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {otpVerifying ? 'Verifying Code…' : 'Verify 6-Digit Code'}
                  </button>
                </form>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={otpSending || otpCooldown > 0}
                    onClick={() => void handleSendOtp()}
                    className="liquid-btn-ghost flex-1 h-10 px-3 rounded-2xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${otpSending ? 'animate-spin' : ''}`} />
                    <span>
                      {otpSending
                        ? 'Sending…'
                        : otpCooldown > 0
                          ? `Resend Code (${otpCooldown}s)`
                          : otpSentTo
                            ? 'Resend 6-Digit Code'
                            : 'Send 6-Digit Code'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void approvalGate.onSignOut()}
                    className="liquid-btn-ghost h-10 px-3.5 rounded-2xl text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </>
            )}

            {selectedChannel === 'email' && otpInfo && (
              <div className="rounded-2xl bg-emerald-500/12 border border-emerald-500/25 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2 leading-relaxed">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{otpInfo}</span>
              </div>
            )}

            {selectedChannel === 'email' && otpError && (
              <div
                role="alert"
                className="rounded-2xl bg-red-500/10 border border-red-500/25 px-4 py-3 text-xs text-red-700 dark:text-red-300 flex items-start gap-2 leading-relaxed"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{otpError}</span>
              </div>
            )}

            {/* CHANNEL 2: SMS Verification (Firebase Phone Auth — Zero New Secrets) */}
            {selectedChannel === 'sms' && (
              <div className="space-y-3">
                <div id="auth-sms-recaptcha-container" className="min-h-0" />
                <div className="rounded-2xl bg-white/55 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 p-4 text-left space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-sky-700 dark:text-sky-300">
                      <Smartphone className="w-4 h-4 shrink-0" />
                      <span>SMS 6-Digit Verification</span>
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
                  <div className="space-y-2">
                    <input
                      type="tel"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="+94 77 123 4567"
                      aria-label="Mobile number with country code"
                      className="liquid-input w-full px-3.5 py-2.5 rounded-2xl text-sm font-mono-num"
                    />
                    <button
                      type="button"
                      disabled={channelSending || channelCooldowns.sms > 0 || !phoneInput.trim()}
                      onClick={() => void handleSendSmsCode()}
                      className="liquid-btn-primary w-full h-10 rounded-2xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>
                        {channelSending
                          ? 'Sending SMS…'
                          : channelCooldowns.sms > 0
                            ? `Resend SMS (${formatCountdownTimer(channelCooldowns.sms)})`
                            : smsSession
                              ? 'Resend 6-Digit SMS Code'
                              : 'Send 6-Digit SMS Code'}
                      </span>
                    </button>
                  </div>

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
                                (channelCooldowns.sms / Math.max(1, channelCooldownTotals.sms)) *
                                  100
                              )
                            )
                          )}%`,
                        }}
                      />
                    </div>
                  )}
                </div>

                {smsSession && (
                  <form onSubmit={handleVerifySmsCode} className="space-y-2.5">
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={channelCode}
                        onChange={(e) => setChannelCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Enter 6-digit SMS code"
                        aria-label="6-Digit SMS Verification Code"
                        className="liquid-input w-full pl-10 pr-4 py-3 rounded-2xl text-center text-lg font-mono-num font-bold tracking-[0.32em]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={channelVerifying || channelCode.length !== 6}
                      className="liquid-btn-primary w-full h-11 rounded-2xl text-sm font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {channelVerifying ? 'Verifying SMS Code…' : 'Verify SMS Code & Continue'}
                    </button>
                  </form>
                )}

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectChannel('email')}
                    className="liquid-btn-ghost flex-1 h-10 px-3 rounded-2xl text-xs font-semibold text-sky-700 dark:text-sky-300 cursor-pointer"
                  >
                    Switch to Email Verification
                  </button>
                  <button
                    type="button"
                    onClick={() => void approvalGate.onSignOut()}
                    className="liquid-btn-ghost h-10 px-3.5 rounded-2xl text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            )}

            {/* CHANNEL 3: Automated Phone Call Verification (System Voice Playback — Zero New Secrets) */}
            {selectedChannel === 'phone_call' && (
              <div className="space-y-3">
                <div className="rounded-2xl bg-white/55 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 p-4 text-left space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-sky-700 dark:text-sky-300">
                      <PhoneCall className="w-4 h-4 shrink-0" />
                      <span>Automated Voice Call Verification</span>
                    </div>
                    {channelCooldowns.phone_call > 0 && (
                      <span
                        data-testid="phone-call-cooldown-badge"
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-mono-num font-semibold bg-white/65 dark:bg-slate-900/55 text-slate-700 dark:text-slate-200 border border-sky-500/25"
                      >
                        <Clock className="w-3 h-3" />
                        {formatCountdownTimer(channelCooldowns.phone_call)}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    Enter your phone number to start an automated voice call that clearly speaks
                    your one-time 6-digit security code twice.
                  </p>
                  <div className="space-y-2">
                    <input
                      type="tel"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="+94 77 123 4567"
                      aria-label="Phone number for voice call verification"
                      className="liquid-input w-full px-3.5 py-2.5 rounded-2xl text-sm font-mono-num"
                    />
                    <button
                      type="button"
                      disabled={
                        channelSending || channelCooldowns.phone_call > 0 || !phoneInput.trim()
                      }
                      onClick={() => void handleSendSystemChannelOtp('phone_call')}
                      className="liquid-btn-primary w-full h-10 rounded-2xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                      <span>
                        {channelSending
                          ? 'Connecting Voice Call…'
                          : channelCooldowns.phone_call > 0
                            ? `Call Again in ${formatCountdownTimer(channelCooldowns.phone_call)}`
                            : voiceSpokenCode
                              ? 'Request New Voice Code'
                              : 'Call & Speak 6-Digit Code'}
                      </span>
                    </button>
                  </div>

                  {channelCooldowns.phone_call > 0 && (
                    <div className="h-1.5 w-full rounded-full bg-slate-900/10 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-sky-600 dark:bg-sky-400 transition-[width] duration-1000 ease-linear"
                        style={{
                          width: `${Math.max(
                            2,
                            Math.min(
                              100,
                              Math.round(
                                (channelCooldowns.phone_call /
                                  Math.max(1, channelCooldownTotals.phone_call)) *
                                  100
                              )
                            )
                          )}%`,
                        }}
                      />
                    </div>
                  )}

                  {voiceSpokenCode && (
                    <div className="rounded-xl bg-sky-500/10 border border-sky-500/20 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sky-800 dark:text-sky-200">
                          <Volume2 className={`w-3.5 h-3.5 ${voiceSpeaking ? 'animate-pulse' : ''}`} />
                          {voiceSpeaking ? 'Speaking 6-digit code…' : 'Voice code ready'}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => speakVerificationCode(voiceSpokenCode)}
                            className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[11px] font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1 cursor-pointer"
                          >
                            <Volume2 className="w-3 h-3" />
                            <span>Replay Voice Code</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowVoiceCodeHint((v) => !v)}
                            className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[11px] font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1 cursor-pointer"
                            title="Accessible visual fallback if device audio is muted"
                          >
                            {showVoiceCodeHint ? (
                              <EyeOff className="w-3 h-3" />
                            ) : (
                              <Eye className="w-3 h-3" />
                            )}
                            <span>{showVoiceCodeHint ? 'Hide' : 'Audio Muted?'}</span>
                          </button>
                        </div>
                      </div>
                      {showVoiceCodeHint && (
                        <div className="rounded-xl bg-white/75 dark:bg-slate-950/55 border border-sky-500/20 px-3 py-2 text-center">
                          <span className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                            Spoken Code Transcript
                          </span>
                          <span className="text-base font-mono-num font-bold tracking-[0.28em] text-slate-900 dark:text-white">
                            {voiceSpokenCode}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {channelChallengeToken && (
                  <form
                    onSubmit={(e) => void handleVerifySystemChannelOtp(e, 'phone_call')}
                    className="space-y-2.5"
                  >
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={channelCode}
                        onChange={(e) => setChannelCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Enter spoken 6-digit code"
                        aria-label="6-Digit Phone Call Verification Code"
                        className="liquid-input w-full pl-10 pr-4 py-3 rounded-2xl text-center text-lg font-mono-num font-bold tracking-[0.32em]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={channelVerifying || channelCode.length !== 6}
                      className="liquid-btn-primary w-full h-11 rounded-2xl text-sm font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {channelVerifying ? 'Verifying Voice Code…' : 'Verify Voice Code & Continue'}
                    </button>
                  </form>
                )}

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectChannel('email')}
                    className="liquid-btn-ghost flex-1 h-10 px-3 rounded-2xl text-xs font-semibold text-sky-700 dark:text-sky-300 cursor-pointer"
                  >
                    Switch to Email Verification
                  </button>
                  <button
                    type="button"
                    onClick={() => void approvalGate.onSignOut()}
                    className="liquid-btn-ghost h-10 px-3.5 rounded-2xl text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            )}

            {/* CHANNEL 4: WhatsApp Verification (System Handshake — Zero New Secrets) */}
            {selectedChannel === 'whatsapp' && (
              <div className="space-y-3">
                <div className="rounded-2xl bg-white/55 dark:bg-slate-900/45 border border-white/75 dark:border-sky-200/15 p-4 text-left space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      <MessageCircle className="w-4 h-4 shrink-0" />
                      <span>WhatsApp 6-Digit Verification</span>
                    </div>
                    {channelCooldowns.whatsapp > 0 && (
                      <span
                        data-testid="whatsapp-cooldown-badge"
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-mono-num font-semibold bg-white/65 dark:bg-slate-900/55 text-slate-700 dark:text-slate-200 border border-sky-500/25"
                      >
                        <Clock className="w-3 h-3" />
                        {formatCountdownTimer(channelCooldowns.whatsapp)}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    Enter your WhatsApp number with country code to generate a secure 6-digit
                    WhatsApp verification code.
                  </p>
                  <div className="space-y-2">
                    <input
                      type="tel"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="+94 77 123 4567"
                      aria-label="WhatsApp number with country code"
                      className="liquid-input w-full px-3.5 py-2.5 rounded-2xl text-sm font-mono-num"
                    />
                    <button
                      type="button"
                      disabled={
                        channelSending || channelCooldowns.whatsapp > 0 || !phoneInput.trim()
                      }
                      onClick={() => void handleSendSystemChannelOtp('whatsapp')}
                      className="liquid-btn-primary w-full h-10 rounded-2xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>
                        {channelSending
                          ? 'Preparing WhatsApp Code…'
                          : channelCooldowns.whatsapp > 0
                            ? `Resend in ${formatCountdownTimer(channelCooldowns.whatsapp)}`
                            : whatsappLaunchUrl
                              ? 'Generate Fresh WhatsApp Code'
                              : 'Send WhatsApp Code'}
                      </span>
                    </button>
                  </div>

                  {channelCooldowns.whatsapp > 0 && (
                    <div className="h-1.5 w-full rounded-full bg-slate-900/10 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-emerald-600 dark:bg-emerald-400 transition-[width] duration-1000 ease-linear"
                        style={{
                          width: `${Math.max(
                            2,
                            Math.min(
                              100,
                              Math.round(
                                (channelCooldowns.whatsapp /
                                  Math.max(1, channelCooldownTotals.whatsapp)) *
                                  100
                              )
                            )
                          )}%`,
                        }}
                      />
                    </div>
                  )}

                  {whatsappLaunchUrl && (
                    <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <a
                          href={whatsappLaunchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="liquid-btn-ghost px-3 py-1.5 rounded-full text-[11.5px] font-semibold text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 inline-flex items-center gap-1.5"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>Open WhatsApp Handshake</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        {whatsappCodeHint && (
                          <button
                            type="button"
                            onClick={() => setShowWhatsappCodeHint((v) => !v)}
                            className="liquid-btn-ghost px-2.5 py-1 rounded-full text-[11px] font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1 cursor-pointer"
                          >
                            {showWhatsappCodeHint ? (
                              <EyeOff className="w-3 h-3" />
                            ) : (
                              <Eye className="w-3 h-3" />
                            )}
                            <span>{showWhatsappCodeHint ? 'Hide Code' : 'View Code'}</span>
                          </button>
                        )}
                      </div>
                      {showWhatsappCodeHint && whatsappCodeHint && (
                        <div className="rounded-xl bg-white/75 dark:bg-slate-950/55 border border-emerald-500/20 px-3 py-2 text-center">
                          <span className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                            WhatsApp Verification Code
                          </span>
                          <span className="text-base font-mono-num font-bold tracking-[0.28em] text-slate-900 dark:text-white">
                            {whatsappCodeHint}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {channelChallengeToken && (
                  <form
                    onSubmit={(e) => void handleVerifySystemChannelOtp(e, 'whatsapp')}
                    className="space-y-2.5"
                  >
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={channelCode}
                        onChange={(e) => setChannelCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Enter 6-digit WhatsApp code"
                        aria-label="6-Digit WhatsApp Verification Code"
                        className="liquid-input w-full pl-10 pr-4 py-3 rounded-2xl text-center text-lg font-mono-num font-bold tracking-[0.32em]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={channelVerifying || channelCode.length !== 6}
                      className="liquid-btn-primary w-full h-11 rounded-2xl text-sm font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {channelVerifying
                        ? 'Verifying WhatsApp Code…'
                        : 'Verify WhatsApp Code & Continue'}
                    </button>
                  </form>
                )}

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectChannel('email')}
                    className="liquid-btn-ghost flex-1 h-10 px-3 rounded-2xl text-xs font-semibold text-sky-700 dark:text-sky-300 cursor-pointer"
                  >
                    Switch to Email Verification
                  </button>
                  <button
                    type="button"
                    onClick={() => void approvalGate.onSignOut()}
                    className="liquid-btn-ghost h-10 px-3.5 rounded-2xl text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            )}

            {selectedChannel !== 'email' && channelInfo && (
              <div className="rounded-2xl bg-emerald-500/12 border border-emerald-500/25 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2 leading-relaxed">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{channelInfo}</span>
              </div>
            )}

            {selectedChannel !== 'email' && channelError && (
              <div
                role="alert"
                className="rounded-2xl bg-red-500/10 border border-red-500/25 px-4 py-3 text-xs text-red-700 dark:text-red-300 space-y-2.5 leading-relaxed"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{channelError}</span>
                </div>
                {selectedChannel === 'sms' && (
                  <button
                    type="button"
                    data-testid="sms-error-switch-email"
                    onClick={() => handleSelectChannel('email')}
                    className="liquid-btn-ghost w-full h-9 px-3 rounded-xl text-xs font-semibold text-sky-700 dark:text-sky-300 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Switch to Email Verification</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Waiting for Existing-User Approval / Blocked & Revoked Card */}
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
                      Listening live for owner approval… Your workspace will unlock automatically the
                      moment any designated owner approves your request.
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
                ? 'This verification and owner approval check happens only once per new account — approved members enter directly on every future sign-in.'
                : 'New accounts verify their email once and await one-time owner approval. Approved accounts enter directly and remember your session automatically.'}
          </p>
        </div>
      </motion.div>
      </AnimatePresence>
    </div>
  );
};
