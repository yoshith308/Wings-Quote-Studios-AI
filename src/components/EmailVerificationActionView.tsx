import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  MailCheck,
  Moon,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { OFFICIAL_WINGS_LOGO_PATH } from '../utils/defaultPresets';
import { auth, verifyFirebaseEmailActionCode } from '../services/firebase';
import { authFetch, readJsonResponse } from '../utils/safeFetchJson';
import {
  broadcastEmailVerifiedAcrossTabs,
  sanitizeAuthContinueUrl,
  type FirebaseAuthActionLinkState,
  type RequestSecurityDetails,
} from '../utils/accessApproval';
import { LIQUID_BUTTON_SPRING, LIQUID_MODAL_SPRING } from '../utils/liquidModalMotion';

interface EmailVerificationActionViewProps {
  actionLink: FirebaseAuthActionLinkState;
  isDark: boolean;
  onToggleTheme: () => void;
  onNavigateToApp: (targetUrl: string) => void;
  onEmailLinkTokenVerified?: (payload: {
    securityDetails?: RequestSecurityDetails;
    maskedDestination?: string;
  }) => Promise<void>;
}

type VerificationStatus = 'verifying' | 'success' | 'error' | 'preview';

export const EmailVerificationActionView: React.FC<EmailVerificationActionViewProps> = ({
  actionLink,
  isDark,
  onToggleTheme,
  onNavigateToApp,
  onEmailLinkTokenVerified,
}) => {
  const safeContinueUrl = useMemo(
    () =>
      sanitizeAuthContinueUrl(
        actionLink.continueUrl,
        typeof window !== 'undefined' ? window.location.origin : ''
      ),
    [actionLink.continueUrl]
  );

  const isFirebaseEmailLink = actionLink.mode === 'verifyEmail' && Boolean(actionLink.oobCode);
  const isSignedEmailTokenLink =
    actionLink.mode === 'emailToken' && Boolean(actionLink.emailToken);
  const hasVerifiableCode = isFirebaseEmailLink || isSignedEmailTokenLink;
  const actionExecutionKey = isSignedEmailTokenLink
    ? `emailToken:${actionLink.emailToken}`
    : isFirebaseEmailLink
      ? `oob:${actionLink.oobCode}`
      : '';

  const [status, setStatus] = useState<VerificationStatus>(() =>
    hasVerifiableCode && !actionLink.isPreview ? 'verifying' : 'preview'
  );
  const [verifiedEmail, setVerifiedEmail] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number>(5);
  const [autoRedirectPaused, setAutoRedirectPaused] = useState(false);

  const attemptedCodeRef = useRef<string | null>(null);

  const runVerification = useCallback(async () => {
    if (!hasVerifiableCode) {
      setStatus('preview');
      return;
    }
    setStatus('verifying');
    setErrorMessage(null);
    setErrorCode(null);
    try {
      if (isSignedEmailTokenLink) {
        if (typeof auth.authStateReady === 'function') {
          await auth.authStateReady();
        }
        const currentUser = auth.currentUser;
        if (!currentUser) {
          setStatus('error');
          setErrorCode('auth/sign-in-required');
          setErrorMessage(
            'Please open this link in the same browser where you are signed in to Wings Enterprises — or return to your sign-in tab and enter the 6-digit code from this email.'
          );
          return;
        }
        const clientTimezone =
          typeof Intl !== 'undefined'
            ? Intl.DateTimeFormat().resolvedOptions().timeZone || ''
            : '';
        const resp = await authFetch('/api/auth/verify-email-link-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            token: actionLink.emailToken,
            displayName: currentUser.displayName || '',
            timezone: clientTimezone,
          }),
        });
        const data = await readJsonResponse<{
          ok?: boolean;
          maskedDestination?: string;
          securityDetails?: RequestSecurityDetails;
        }>(resp, 'Unable to confirm email verification link');

        if (onEmailLinkTokenVerified) {
          await onEmailLinkTokenVerified({
            securityDetails: data.securityDetails,
            maskedDestination: data.maskedDestination || currentUser.email || undefined,
          });
        }

        broadcastEmailVerifiedAcrossTabs({
          uid: currentUser.uid,
          email: data.maskedDestination || currentUser.email || undefined,
        });

        setVerifiedEmail(data.maskedDestination || currentUser.email || null);
        setStatus('success');
        setCountdown(5);
        setAutoRedirectPaused(false);
        return;
      }

      const result = await verifyFirebaseEmailActionCode(actionLink.oobCode);
      if (auth.currentUser?.uid) {
        broadcastEmailVerifiedAcrossTabs({
          uid: auth.currentUser.uid,
          email: result.email || auth.currentUser.email || undefined,
        });
      }
      setVerifiedEmail(result.email);
      setStatus('success');
      setCountdown(5);
      setAutoRedirectPaused(false);
    } catch (err) {
      setStatus('error');
      const code =
        err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
          ? err.code
          : null;
      setErrorCode(code);
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'This email verification link could not be confirmed. It may have expired or already been used.'
      );
    }
  }, [
    actionLink.emailToken,
    actionLink.oobCode,
    hasVerifiableCode,
    isSignedEmailTokenLink,
    onEmailLinkTokenVerified,
  ]);

  useEffect(() => {
    if (!hasVerifiableCode || actionLink.isPreview || !actionExecutionKey) return;
    if (attemptedCodeRef.current === actionExecutionKey) return;
    attemptedCodeRef.current = actionExecutionKey;
    void runVerification();
  }, [actionExecutionKey, actionLink.isPreview, hasVerifiableCode, runVerification]);

  useEffect(() => {
    if (status !== 'success' || autoRedirectPaused) return;
    if (countdown <= 0) {
      onNavigateToApp(safeContinueUrl);
      return;
    }
    const timer = window.setTimeout(() => {
      setCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [autoRedirectPaused, countdown, onNavigateToApp, safeContinueUrl, status]);

  const handleContinue = () => {
    onNavigateToApp(safeContinueUrl);
  };

  const isUnsupportedMode =
    actionLink.mode !== 'verifyEmail' &&
    actionLink.mode !== 'emailToken' &&
    actionLink.mode !== 'unknown' &&
    Boolean(actionLink.oobCode);

  return (
    <div className="min-h-screen liquid-canvas text-slate-900 dark:text-slate-100 flex flex-col items-center justify-center px-4 py-8 relative overflow-hidden">
      {/* Soft ambient frosted radial highlights (strictly zero neon) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute -top-28 -left-24 w-[420px] h-[420px] rounded-full bg-sky-300/25 dark:bg-sky-500/12 blur-3xl" />
        <div className="absolute -bottom-32 -right-24 w-[460px] h-[460px] rounded-full bg-cyan-200/30 dark:bg-slate-600/20 blur-3xl" />
      </div>

      {/* Top Bar: Theme Switch */}
      <div className="fixed top-4 right-4 sm:top-6 sm:right-6 z-20">
        <motion.button
          type="button"
          whileHover={{ scale: 1.03 }}
          whileTap={{ scale: 0.96 }}
          transition={LIQUID_BUTTON_SPRING}
          onClick={onToggleTheme}
          aria-label="Toggle Light or Dark Liquid Glass theme"
          className="liquid-glass px-3.5 py-2 rounded-full flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer shadow-sm"
        >
          {isDark ? (
            <>
              <Moon className="w-3.5 h-3.5 text-sky-300" />
              <span>Dark</span>
            </>
          ) : (
            <>
              <Sun className="w-3.5 h-3.5 text-amber-500" />
              <span>Light</span>
            </>
          )}
        </motion.button>
      </div>

      {/* Main Liquid Glass Card */}
      <motion.main
        initial={{ opacity: 0, y: 18, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={LIQUID_MODAL_SPRING}
        className="relative z-10 w-full max-w-[460px]"
      >
        <div className="liquid-glass-strong rounded-[38px] p-6 sm:p-8 shadow-2xl border border-white/80 dark:border-sky-200/15 space-y-6 text-center">
          {/* Official Wings Enterprises Emblem */}
          <div className="flex flex-col items-center gap-3">
            <div className="w-24 h-20 rounded-[24px] bg-white/90 dark:bg-white/95 shadow-md border border-white/90 flex items-center justify-center px-3 py-2">
              <img
                src={OFFICIAL_WINGS_LOGO_PATH}
                alt="Wings Enterprises"
                referrerPolicy="no-referrer"
                className="max-h-14 w-auto object-contain"
              />
            </div>

            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold bg-sky-500/12 text-sky-800 dark:text-sky-200 border border-sky-500/20">
              <ShieldCheck className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>Wings Enterprises · Secure Email Verification</span>
            </div>
          </div>

          {/* 2-Step Verification Journey Pill Bar */}
          <div className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl bg-slate-900/[0.045] dark:bg-white/[0.05] border border-slate-900/8 dark:border-white/10 text-[11px]">
            <div
              className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl font-semibold transition-all ${
                status === 'success'
                  ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border border-emerald-500/25'
                  : 'bg-white/80 dark:bg-slate-900/60 text-slate-900 dark:text-white shadow-sm'
              }`}
            >
              {status === 'success' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <span className="w-4 h-4 rounded-full bg-sky-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                  1
                </span>
              )}
              <span className="truncate">Verify Email</span>
            </div>

            <div
              className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl font-semibold transition-all ${
                status === 'success'
                  ? 'bg-sky-500/15 text-sky-900 dark:text-sky-200 border border-sky-500/25'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <span className="w-4 h-4 rounded-full bg-slate-900/10 dark:bg-white/15 text-[10px] font-bold flex items-center justify-center shrink-0">
                2
              </span>
              <span className="truncate">Owner Approval</span>
            </div>
          </div>

          {/* Dynamic State Content */}
          <AnimatePresence mode="wait">
            {status === 'verifying' && (
              <motion.div
                key="state-verifying"
                initial={{ opacity: 0, y: 10, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.98 }}
                transition={LIQUID_MODAL_SPRING}
                className="space-y-4 py-2"
              >
                <div className="relative w-16 h-16 mx-auto flex items-center justify-center">
                  <div className="absolute inset-0 rounded-3xl bg-sky-500/15 border border-sky-500/25 animate-pulse" />
                  <Loader2 className="w-8 h-8 text-sky-600 dark:text-sky-400 animate-spin relative z-10" />
                </div>
                <div className="space-y-1.5">
                  <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-white tracking-tight">
                    Verifying Your Email…
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Confirming your encrypted Firebase verification token and preparing your
                    one-time approval portal.
                  </p>
                </div>
              </motion.div>
            )}

            {status === 'success' && (
              <motion.div
                key="state-success"
                initial={{ opacity: 0, y: 10, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.98 }}
                transition={LIQUID_MODAL_SPRING}
                className="space-y-5"
              >
                <div className="w-16 h-16 rounded-3xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto shadow-sm">
                  <MailCheck className="w-8 h-8 text-emerald-600 dark:text-emerald-400" />
                </div>

                <div className="space-y-2">
                  <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-white tracking-tight">
                    Email Address Verified
                  </h1>
                  {verifiedEmail && (
                    <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-white/75 dark:bg-slate-900/60 border border-emerald-500/25 text-xs font-semibold text-slate-800 dark:text-slate-100 max-w-full">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="truncate">{verifiedEmail}</span>
                    </div>
                  )}
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed pt-1">
                    Your email is now confirmed. Continue to the Wings Approval Portal so a
                    workspace owner can approve your account once.
                  </p>
                </div>

                {/* Primary CTA + Auto-Redirect Indicator */}
                <div className="space-y-3 pt-1">
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.015 }}
                    whileTap={{ scale: 0.97 }}
                    transition={LIQUID_BUTTON_SPRING}
                    onClick={handleContinue}
                    className="liquid-btn-primary w-full py-3.5 px-5 rounded-full text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>Continue to Approval Portal</span>
                    <ArrowRight className="w-4 h-4" />
                  </motion.button>

                  {!autoRedirectPaused ? (
                    <div className="space-y-1.5">
                      <div className="h-1.5 w-full rounded-full bg-slate-900/8 dark:bg-white/10 overflow-hidden">
                        <motion.div
                          initial={{ width: '100%' }}
                          animate={{ width: '0%' }}
                          transition={{ duration: 5, ease: 'linear' }}
                          className="h-full bg-sky-600 dark:bg-sky-400 rounded-full"
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 px-1">
                        <span>Redirecting automatically in {countdown}s…</span>
                        <button
                          type="button"
                          onClick={() => setAutoRedirectPaused(true)}
                          className="font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer"
                        >
                          Stay here
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Automatic redirect paused. Click the button above whenever you are ready.
                    </p>
                  )}
                </div>
              </motion.div>
            )}

            {status === 'error' && (
              <motion.div
                key="state-error"
                initial={{ opacity: 0, y: 10, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.98 }}
                transition={LIQUID_MODAL_SPRING}
                className="space-y-5"
              >
                <div className="w-16 h-16 rounded-3xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto">
                  <ShieldAlert className="w-8 h-8 text-amber-600 dark:text-amber-400" />
                </div>

                <div className="space-y-2">
                  <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-white tracking-tight">
                    {errorCode === 'auth/expired-action-code'
                      ? 'Verification Link Expired'
                      : errorCode === 'auth/sign-in-required'
                        ? 'Sign In Required to Confirm'
                        : 'Verification Link Already Used or Invalid'}
                  </h1>
                  <div className="rounded-2xl p-3.5 bg-amber-500/[0.08] dark:bg-amber-950/30 border border-amber-500/25 text-xs text-amber-900 dark:text-amber-200 leading-relaxed text-left">
                    {errorMessage}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-2.5">
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.015 }}
                    whileTap={{ scale: 0.97 }}
                    transition={LIQUID_BUTTON_SPRING}
                    onClick={handleContinue}
                    className="liquid-btn-primary w-full sm:flex-1 py-3 px-4 rounded-full text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>Open Approval Portal</span>
                    <ArrowRight className="w-4 h-4" />
                  </motion.button>

                  {hasVerifiableCode && (
                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.015 }}
                      whileTap={{ scale: 0.97 }}
                      transition={LIQUID_BUTTON_SPRING}
                      onClick={() => {
                        attemptedCodeRef.current = null;
                        void runVerification();
                      }}
                      className="liquid-btn-ghost w-full sm:w-auto py-3 px-4 rounded-full text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Retry</span>
                    </motion.button>
                  )}
                </div>
              </motion.div>
            )}

            {status === 'preview' && (
              <motion.div
                key="state-preview"
                initial={{ opacity: 0, y: 10, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.98 }}
                transition={LIQUID_MODAL_SPRING}
                className="space-y-5"
              >
                <div className="w-16 h-16 rounded-3xl bg-sky-500/15 border border-sky-500/25 flex items-center justify-center mx-auto">
                  <MailCheck className="w-8 h-8 text-sky-600 dark:text-sky-400" />
                </div>

                <div className="space-y-2">
                  <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-white tracking-tight">
                    {isUnsupportedMode
                      ? 'Unsupported Email Action'
                      : actionLink.isPreview
                        ? 'Liquid Glass Verification Portal'
                        : 'Open Your Verification Email'}
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {isUnsupportedMode
                      ? 'This link is for a different account action. Please return to the Wings Enterprises sign-in portal to continue.'
                      : actionLink.isPreview
                        ? 'This is the modern Liquid Glass email verification website shown to new users when they click their Firebase verification link. Once confirmed, they are routed straight to the Wings Approval Portal.'
                        : 'Click the verification button inside the email sent by Wings Enterprises to confirm your address automatically on this secure page.'}
                  </p>
                </div>

                <motion.button
                  type="button"
                  whileHover={{ scale: 1.015 }}
                  whileTap={{ scale: 0.97 }}
                  transition={LIQUID_BUTTON_SPRING}
                  onClick={handleContinue}
                  className="liquid-btn-primary w-full py-3.5 px-5 rounded-full text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Continue to Wings Enterprises</span>
                  <ArrowRight className="w-4 h-4" />
                </motion.button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Subtle Security Footer */}
          <div className="pt-4 border-t border-slate-900/8 dark:border-white/10 flex items-center justify-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
            <span>Protected by Wings Enterprises One-Time Verification &amp; Multi-Owner Approval</span>
          </div>
        </div>
      </motion.main>
    </div>
  );
};
