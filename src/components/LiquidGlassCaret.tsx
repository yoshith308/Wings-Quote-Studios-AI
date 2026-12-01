import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';

const SUPPORTED_INPUT_TYPES = new Set([
  'text',
  'search',
  'email',
  'url',
  'tel',
  'password',
  '',
]);

const MIRROR_STYLE_PROPS = [
  'boxSizing',
  'width',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'fontVariant',
  'letterSpacing',
  'textTransform',
  'textIndent',
  'lineHeight',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'textAlign',
] as const;

interface CaretRect {
  x: number;
  y: number;
  height: number;
  isTyping: boolean;
  tiltDeg: number;
  hueShift: number;
}

function isTrackableField(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) {
    return !el.readOnly && !el.disabled;
  }
  if (el instanceof HTMLInputElement) {
    const t = (el.type || 'text').toLowerCase();
    return SUPPORTED_INPUT_TYPES.has(t) && !el.readOnly && !el.disabled;
  }
  return false;
}

function measureCaretCoordinates(
  el: HTMLInputElement | HTMLTextAreaElement,
  mirror: HTMLDivElement
): Omit<CaretRect, 'isTyping' | 'tiltDeg' | 'hueShift'> | null {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;

  const style = window.getComputedStyle(el);
  for (const prop of MIRROR_STYLE_PROPS) {
    mirror.style[prop] = style[prop];
  }
  const isTextarea = el instanceof HTMLTextAreaElement;
  mirror.style.whiteSpace = isTextarea ? 'pre-wrap' : 'pre';
  mirror.style.wordWrap = isTextarea ? 'break-word' : 'normal';
  mirror.style.overflow = 'hidden';

  const rawValue = el.value ?? '';
  const caretIndex = Math.min(el.selectionStart ?? rawValue.length, rawValue.length);
  const displayBefore =
    el instanceof HTMLInputElement && el.type === 'password'
      ? '•'.repeat(caretIndex)
      : rawValue.slice(0, caretIndex);

  mirror.textContent = displayBefore;
  const marker = document.createElement('span');
  marker.textContent = '\u200b';
  mirror.appendChild(marker);

  const fontSize = parseFloat(style.fontSize) || 14;
  const caretHeight = Math.max(16, Math.min(Math.round(fontSize * 1.38), rect.height - 8));

  const rawX = rect.left + marker.offsetLeft - el.scrollLeft;
  const rawY = isTextarea
    ? rect.top + marker.offsetTop - el.scrollTop
    : rect.top + (rect.height - caretHeight) / 2;

  const padLeft = parseFloat(style.paddingLeft) || 6;
  const padRight = parseFloat(style.paddingRight) || 6;
  const clampedX = Math.max(rect.left + padLeft - 1, Math.min(rawX, rect.right - padRight + 2));
  const clampedY = Math.max(rect.top + 3, Math.min(rawY, rect.bottom - caretHeight - 3));

  return {
    x: clampedX,
    y: clampedY,
    height: caretHeight,
  };
}

/**
 * Global hyper-realistic Liquid Glass typing cursor overlay.
 * Organically tilts/bends in the direction of motion, shifts prismatic cyan-iridescent hue
 * while traversing text, and cleanly falls back to native browser caret under reduced motion.
 */
export const LiquidGlassCaret: React.FC = () => {
  const [caret, setCaret] = useState<CaretRect | null>(null);
  const [pulseKey, setPulseKey] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const activeElRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const mirrorRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const prevXRef = useRef<number | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => setReducedMotion(mq.matches);
    apply();
    mq.addEventListener?.('change', apply);
    return () => mq.removeEventListener?.('change', apply);
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      if (activeElRef.current) {
        activeElRef.current.classList.remove('liquid-caret-host');
        activeElRef.current = null;
      }
      setCaret(null);
      return;
    }

    const mirror = document.createElement('div');
    mirror.setAttribute('aria-hidden', 'true');
    Object.assign(mirror.style, {
      position: 'fixed',
      top: '-9999px',
      left: '-9999px',
      visibility: 'hidden',
      pointerEvents: 'none',
    });
    document.body.appendChild(mirror);
    mirrorRef.current = mirror;

    const clearHostClass = () => {
      if (activeElRef.current) {
        activeElRef.current.classList.remove('liquid-caret-host');
        activeElRef.current = null;
      }
      prevXRef.current = null;
    };

    const syncCaret = (typingImpulse = false) => {
      const target = document.activeElement;
      if (!isTrackableField(target) || !mirrorRef.current) {
        clearHostClass();
        setCaret(null);
        return;
      }

      if (activeElRef.current !== target) {
        clearHostClass();
        activeElRef.current = target;
        target.classList.add('liquid-caret-host');
      }

      const measured = measureCaretCoordinates(target, mirrorRef.current);
      if (!measured) {
        setCaret(null);
        return;
      }

      const prevX = prevXRef.current;
      const dx = prevX === null ? 0 : measured.x - prevX;
      prevXRef.current = measured.x;

      // Subtle organic bend in direction of typing & gentle prismatic hue shift across text
      const tiltDeg = Math.max(-9, Math.min(9, dx * 0.45));
      const hueShift = ((measured.x % 180) / 180) * 28 - 10;

      if (typingImpulse) {
        setPulseKey((k) => k + 1);
        if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
        typingTimerRef.current = window.setTimeout(() => {
          setCaret((prev) => (prev ? { ...prev, isTyping: false, tiltDeg: 0 } : null));
        }, 240);
      }

      setCaret({ ...measured, isTyping: typingImpulse, tiltDeg, hueShift });
    };

    const onFocusIn = () => requestAnimationFrame(() => syncCaret(false));
    const onFocusOut = () => {
      requestAnimationFrame(() => {
        if (!isTrackableField(document.activeElement)) {
          clearHostClass();
          setCaret(null);
        }
      });
    };
    const onInput = () => syncCaret(true);
    const onKeyUp = () => syncCaret(true);
    const onPointerUp = () => requestAnimationFrame(() => syncCaret(false));
    const onScrollOrResize = () => {
      if (activeElRef.current) syncCaret(false);
    };

    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('input', onInput, true);
    document.addEventListener('keyup', onKeyUp, true);
    document.addEventListener('mouseup', onPointerUp, true);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);

    return () => {
      clearHostClass();
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('mouseup', onPointerUp, true);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
      if (mirror.parentNode) mirror.parentNode.removeChild(mirror);
    };
  }, [reducedMotion]);

  if (reducedMotion) return null;

  return (
    <AnimatePresence>
      {caret && (
        <motion.div
          key="liquid-glass-caret-prism"
          data-testid="liquid-glass-caret"
          aria-hidden="true"
          initial={{ opacity: 0, scaleY: 0.65, scaleX: 0.7 }}
          animate={{
            opacity: 1,
            x: caret.x - 2.5,
            y: caret.y,
            height: caret.height,
            scaleY: caret.isTyping ? 1.16 : 1,
            scaleX: caret.isTyping ? 1.24 : 1,
            skewX: caret.tiltDeg,
            rotate: caret.tiltDeg * 0.35,
          }}
          exit={{ opacity: 0, scaleY: 0.5 }}
          transition={{
            x: { type: 'spring', stiffness: 820, damping: 42, mass: 0.32 },
            y: { type: 'spring', stiffness: 820, damping: 42, mass: 0.32 },
            scaleX: { type: 'spring', stiffness: 520, damping: 20 },
            scaleY: { type: 'spring', stiffness: 520, damping: 20 },
            skewX: { type: 'spring', stiffness: 460, damping: 22 },
            rotate: { type: 'spring', stiffness: 460, damping: 22 },
            opacity: { duration: 0.12 },
          }}
          style={{
            filter: `hue-rotate(${Math.round(caret.hueShift)}deg)`,
          }}
          className="liquid-glass-caret fixed top-0 left-0 z-[100] pointer-events-none"
        >
          {/* Specular liquid glass core + refractive shimmer */}
          <span key={pulseKey} className="liquid-glass-caret-core" />
        </motion.div>
      )}
    </AnimatePresence>
  );
};
