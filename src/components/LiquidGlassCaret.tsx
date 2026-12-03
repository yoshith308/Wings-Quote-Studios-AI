import React, { useEffect, useId, useRef, useState } from 'react';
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

/** Prismatic refractive glass palettes cycled smoothly as the cursor traverses text */
const PRISM_PALETTES = [
  { top: '#ffffff', mid: '#38bdf8', bot: '#0284c7', glow: 'rgba(56, 189, 248, 0.68)' },
  { top: '#ffffff', mid: '#2dd4bf', bot: '#0d9488', glow: 'rgba(45, 212, 191, 0.66)' },
  { top: '#ffffff', mid: '#818cf8', bot: '#4f46e5', glow: 'rgba(129, 140, 248, 0.68)' },
  { top: '#ffffff', mid: '#f472b6', bot: '#db2777', glow: 'rgba(244, 114, 182, 0.62)' },
  { top: '#ffffff', mid: '#38bdf8', bot: '#6366f1', glow: 'rgba(99, 102, 241, 0.66)' },
] as const;

interface CaretRect {
  x: number;
  y: number;
  height: number;
  isTyping: boolean;
  bendPx: number;
  tiltDeg: number;
  paletteIndex: number;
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
): { x: number; y: number; height: number; caretIndex: number } | null {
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
  const caretHeight = Math.max(18, Math.min(Math.round(fontSize * 1.42), rect.height - 6));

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
    caretIndex,
  };
}

/**
 * Global glowing Liquid Glass active typing cursor.
 * Organically bends along a curved refractive glass spine in response to typing velocity
 * and smoothly color-shifts across prismatic palettes as it traverses text.
 */
export const LiquidGlassCaret: React.FC = () => {
  const gradId = useId().replace(/:/g, '');
  const [caret, setCaret] = useState<CaretRect | null>(null);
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

      // Organic bend deflection along the glass filament + subtle spring tilt
      const bendPx = Math.max(-5.2, Math.min(5.2, -dx * 0.28));
      const tiltDeg = Math.max(-11, Math.min(11, dx * 0.42));
      const paletteIndex =
        Math.abs(Math.floor(measured.caretIndex / 3) + Math.floor(measured.x / 52)) %
        PRISM_PALETTES.length;

      if (typingImpulse) {
        if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
        typingTimerRef.current = window.setTimeout(() => {
          setCaret((prev) =>
            prev ? { ...prev, isTyping: false, bendPx: 0, tiltDeg: 0 } : null
          );
        }, 230);
      }

      setCaret({
        x: measured.x,
        y: measured.y,
        height: measured.height,
        isTyping: typingImpulse,
        bendPx,
        tiltDeg,
        paletteIndex,
      });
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

  const palette = PRISM_PALETTES[caret?.paletteIndex ?? 0];
  const h = caret?.height ?? 20;
  const cx = 10;
  const bend = caret?.bendPx ?? 0;
  const spinePath = `M ${cx} 2 Q ${(cx + bend).toFixed(2)} ${(h / 2).toFixed(2)} ${cx} ${h - 2}`;

  return (
    <AnimatePresence>
      {caret && (
        <motion.div
          key="liquid-glass-caret-prism"
          data-testid="liquid-glass-caret"
          aria-hidden="true"
          initial={{ opacity: 0, scaleY: 0.65, scaleX: 0.75 }}
          animate={{
            opacity: 1,
            x: caret.x - cx,
            y: caret.y,
            scaleY: caret.isTyping ? 1.14 : 1,
            scaleX: caret.isTyping ? 1.16 : 1,
            skewX: caret.tiltDeg,
            rotate: caret.tiltDeg * 0.35,
          }}
          exit={{ opacity: 0, scaleY: 0.5 }}
          transition={{
            x: { type: 'spring', stiffness: 760, damping: 38, mass: 0.3 },
            y: { type: 'spring', stiffness: 760, damping: 38, mass: 0.3 },
            scaleX: { type: 'spring', stiffness: 500, damping: 18 },
            scaleY: { type: 'spring', stiffness: 500, damping: 18 },
            skewX: { type: 'spring', stiffness: 440, damping: 20 },
            rotate: { type: 'spring', stiffness: 440, damping: 20 },
            opacity: { duration: 0.12 },
          }}
          style={{
            width: 20,
            height: h,
            filter: `drop-shadow(0 0 7px ${palette.glow}) drop-shadow(0 0 2px rgba(255,255,255,0.85))`,
          }}
          className="liquid-glass-caret-wrap fixed top-0 left-0 z-[100] pointer-events-none"
        >
          <svg
            width={20}
            height={h}
            viewBox={`0 0 20 ${h}`}
            fill="none"
            className="overflow-visible"
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={palette.top} stopOpacity="0.98" />
                <stop offset="48%" stopColor={palette.mid} stopOpacity="0.92" />
                <stop offset="100%" stopColor={palette.bot} stopOpacity="0.95" />
              </linearGradient>
            </defs>
            {/* Outer frosted refractive glass halo */}
            <path
              d={spinePath}
              stroke={palette.glow}
              strokeWidth={6}
              strokeLinecap="round"
              opacity={0.42}
            />
            {/* Main liquid glass bending filament */}
            <path
              d={spinePath}
              stroke={`url(#${gradId})`}
              strokeWidth={3.6}
              strokeLinecap="round"
            />
            {/* Specular crystal white inner caustic */}
            <path
              d={spinePath}
              stroke="#ffffff"
              strokeWidth={1.3}
              strokeLinecap="round"
              opacity={0.94}
            />
          </svg>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
