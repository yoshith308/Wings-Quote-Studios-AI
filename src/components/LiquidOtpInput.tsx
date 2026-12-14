import React, { useRef } from 'react';

interface LiquidOtpInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  disabled?: boolean;
  ariaLabelPrefix?: string;
  testIdPrefix?: string;
}

const DIGIT_SLOTS = [0, 1, 2, 3, 4, 5] as const;

/**
 * WhatsApp-style 6-box segmented OTP input styled in Liquid Glass (zero neon colors).
 * Supports single-digit auto-advance, backspace reverse navigation, arrow keys, and full 6-digit paste.
 */
export const LiquidOtpInput: React.FC<LiquidOtpInputProps> = ({
  value,
  onChange,
  disabled = false,
  ariaLabelPrefix = 'Verification code digit',
  testIdPrefix = 'otp-digit',
}) => {
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const cleanDigits = String(value || '')
    .replace(/\D/g, '')
    .slice(0, 6);

  const digits = DIGIT_SLOTS.map((idx) => cleanDigits[idx] || '');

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
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    onChange(pasted);
    focusSlot(Math.min(5, Math.max(0, pasted.length - 1)));
  };

  return (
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
  );
};
