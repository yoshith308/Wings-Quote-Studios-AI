import React, { useState } from 'react';
import { motion } from 'motion/react';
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
} from 'lucide-react';
import { OFFICIAL_WINGS_LOGO_PATH } from '../utils/defaultPresets';

interface AuthScreenProps {
  onGoogleSignIn: () => Promise<void>;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onEmailSignUp: (email: string, password: string, displayName: string) => Promise<void>;
  onContinueLocal: () => void;
  onReplayGuide: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onGoogleSignIn,
  onEmailSignIn,
  onEmailSignUp,
  onContinueLocal,
  onReplayGuide,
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
          'Account created! A verification email has been sent to activate full cloud sync.'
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
        <button
          type="button"
          onClick={onReplayGuide}
          className="liquid-btn-ghost px-3.5 py-2 rounded-2xl text-xs font-medium whitespace-nowrap cursor-pointer"
        >
          View Guide
        </button>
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

      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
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
        </div>

        {/* Email & Password Form */}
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

        <div className="mt-6 pt-4 border-t border-slate-900/10 dark:border-sky-200/15 flex items-start gap-3 text-xs text-slate-600 dark:text-slate-400">
          <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
          <p>
            New accounts start completely clean (zero sample items or CRM data) while preserving
            your editable A4 template presets. Signing in remembers your session automatically.
          </p>
        </div>
      </motion.div>
    </div>
  );
};
