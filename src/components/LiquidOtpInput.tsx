import React, { useEffect, useRef, useState } from 'react';
import { ClipboardPaste } from 'lucide-react';
import { extractSixDigitOtp } from '../utils/accessApproval';

interface LiquidOtpInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  disabled?: boolean;
  ariaLabelPrefix?: string;
  testIdPrefix?: string;
  showPasteButton?: boolean;
}

const DIGIT_SLOTS = [0, 1, 2, 3, 4, 5] as const;

/**
 * 6-box segmented OTP input styled in Liquid Glass (zero neon colors).
 * Supports single-digit auto-advance, backspace reverse navigation, arrow keys,
 * full 6-digit paste, and a one-tap "Paste Code" clipboard pill button.
 */
export const LiquidOtpInput: React.FC<LiquidOtpInputProps> = ({
  value,
  onChange,
  disabled = false,
  ariaLabelPrefix = 'Verification code digit',
  testIdPrefix = 'otp-digit',
  showPasteButton = true,
}) => {
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const hintTimerRef = useRef<number | null>(null);
  const [pasteHint, setPasteHint] = useState<string | null>(null);

  const cleanDigits = String(value || '')
    .replace(/\D/g, '')
    .slice(0, 6);

  const digits = DIGIT_SLOTS.map((idx) => cleanDigits[idx] || '');

  useEffect(() => {
    return () => {
      if (hintTimerRef.current !== null) {
        window.clearTimeout(hintTimerRef.current);
      }
    };
  }, []);

  const showTransientHint = (msg: string) => {
    setPasteHint(msg);
    if (hintTimerRef.current !== null) {
      window.clearTimeout(hintTimerRef.current);
    }
    hintTimerRef.current = window.setTimeout(() => {
      setPasteHint(null);
      hintTimerRef.current = null;
    }, 4500);
  };

  const focusSlot = (slotIdx: number) => {
    const clamped = Math.max(0, Math.min(5, slotIdx));
    const el = inputRefs.current[clamped];
    if (el) {
      el.focus();
      el.select();
    }
  };

  const commitDigits = (nextChars: string[]) => {
    const joined = nextChars
      .map((c) => (c || '').replace(/\D/g, '').slice(0, 1))
      .join('')
      .slice(0, 6);
    if (pasteHint) setPasteHint(null);
    onChange(joined);
  };

  const handleChange = (slotIdx: number, raw: string) => {
    const incoming = raw.replace(/\D/g, '');
    if (!incoming) {
      const next = [...digits];
      next[slotIdx] = '';
      commitDigits(next);
      return;
    }

    if (incoming.length > 1) {
      // Handle autofill or multi-character input cleanly from current slot (or from slot 0 if full 6-digit code)
      const startAt = incoming.length >= 6 ? 0 : slotIdx;
      const next = [...digits];
      for (let i = 0; i < incoming.length && startAt + i < 6; i += 1) {
        next[startAt + i] = incoming[i];
      }
      commitDigits(next);
      focusSlot(Math.min(5, startAt + incoming.length));
      return;
    }

    const next = [...digits];
    next[slotIdx] = incoming[0];
    commitDigits(next);
    if (slotIdx < 5) {
      focusSlot(slotIdx + 1);
    }
  };

  const handleKeyDown = (slotIdx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (digits[slotIdx]) {
        e.preventDefault();
        const next = [...digits];
        next[slotIdx] = '';
        commitDigits(next);
      } else if (slotIdx > 0) {
        e.preventDefault();
        const next = [...digits];
        next[slotIdx - 1] = '';
        commitDigits(next);
        focusSlot(slotIdx - 1);
      }
    } else if (e.key === 'ArrowLeft' && slotIdx > 0) {
      e.preventDefault();
      focusSlot(slotIdx - 1);
    } else if (e.key === 'ArrowRight' && slotIdx < 5) {
      e.preventDefault();
      focusSlot(slotIdx + 1);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = extractSixDigitOtp(e.clipboardData.getData('text'));
    if (!pasted) return;
    e.preventDefault();
    if (pasteHint) setPasteHint(null);
    onChange(pasted);
    focusSlot(Math.min(5, Math.max(0, pasted.length - 1)));
  };

  const handleOneTapPaste = async () => {
    if (disabled) return;
    try {
      if (
        typeof navigator === 'undefined' ||
        !navigator.clipboard ||
        typeof navigator.clipboard.readText !== 'function'
      ) {
        showTransientHint('Clipboard read unavailable — click the first box and press Ctrl+V / Cmd+V.');
        focusSlot(0);
        return;
      }
      const rawText = await navigator.clipboard.readText();
      const extracted = extractSixDigitOtp(rawText);
      if (extracted.length < 6) {
        showTransientHint(
          extracted.length > 0
            ? `Found only ${extracted.length} digit${extracted.length === 1 ? '' : 's'} in clipboard. Copy the full 6-digit code.`
            : 'No 6-digit code found in your clipboard yet.'
        );
        if (extracted.length > 0) {
          onChange(extracted);
          focusSlot(Math.min(5, extracted.length));
        }
        return;
      }
      setPasteHint(null);
      onChange(extracted);
      focusSlot(5);
    } catch {
      showTransientHint('Clipboard permission blocked — click box 1 and press Ctrl+V / Cmd+V.');
      focusSlot(0);
    }
  };

  return (
    <div className="space-y-2">
      <div
        className="grid grid-cols-6 gap-2"
        role="group"
        aria-label="6-digit verification code"
      >
        {DIGIT_SLOTS.map((slotIdx) => {
          const filled = Boolean(digits[slotIdx]);
          return (
            <input
              key={slotIdx}
              ref={(el) => {
                inputRefs.current[slotIdx] = el;
              }}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete={slotIdx === 0 ? 'one-time-code' : 'off'}
              maxLength={6}
              disabled={disabled}
              value={digits[slotIdx]}
              onChange={(e) => handleChange(slotIdx, e.target.value)}
              onKeyDown={(e) => handleKeyDown(slotIdx, e)}
              onPaste={handlePaste}
              onFocus={(e) => e.currentTarget.select()}
              aria-label={`${ariaLabelPrefix} ${slotIdx + 1} of 6`}
              data-testid={`${testIdPrefix}-${slotIdx}`}
              className={`liquid-input h-12 w-full rounded-2xl text-center text-lg font-mono-num font-bold transition-all focus:ring-2 focus:ring-sky-500/35 disabled:opacity-60 ${
                filled
                  ? 'border-sky-500/45 bg-white/80 dark:bg-slate-900/75 text-slate-900 dark:text-white'
                  : 'text-slate-800 dark:text-slate-100'
              }`}
            />
          );
        })}
      </div>

      {showPasteButton && (
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            disabled={disabled}
            data-testid={`${testIdPrefix}-paste-btn`}
            onClick={() => void handleOneTapPaste()}
            className="liquid-btn-ghost px-3 py-1.5 rounded-full text-[11px] font-semibold text-sky-700 dark:text-sky-300 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55"
          >
            <ClipboardPaste className="w-3.5 h-3.5 shrink-0" />
            <span>Paste Code</span>
          </button>
          {pasteHint ? (
            <span
              role="status"
              data-testid={`${testIdPrefix}-paste-hint`}
              className="text-[11px] text-amber-700 dark:text-amber-300 leading-snug"
            >
              {pasteHint}
            </span>
          ) : (
            <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
              Auto-verifies once all 6 digits are entered
            </span>
          )}
        </div>
      )}
    </div>
  );
};
