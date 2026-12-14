import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  computeDirectionalCaretPhysics,
  findAdjacentFieldByArrow,
  resolveActiveCaretIndex,
  resolveVerticalColumnIndex,
  type ArrowDirection,
  type SpatialFieldCandidate,
} from '../utils/caretNavigation';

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

const ARROW_KEY_TO_DIR: Record<string, ArrowDirection> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};

const NAV_IMPULSE_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Backspace',
  'Delete',
  'Enter',
]);

/** Prismatic refractive neon Liquid Glass palettes cycled smoothly as the cursor moves */
const PRISM_PALETTES = [
  { top: '#ffffff', mid: '#38bdf8', bot: '#0284c7', glow: 'rgba(56, 189, 248, 0.82)' },
  { top: '#ffffff', mid: '#2dd4bf', bot: '#0d9488', glow: 'rgba(45, 212, 191, 0.80)' },
  { top: '#ffffff', mid: '#818cf8', bot: '#4f46e5', glow: 'rgba(129, 140, 248, 0.82)' },
  { top: '#ffffff', mid: '#f472b6', bot: '#db2777', glow: 'rgba(244, 114, 182, 0.78)' },
  { top: '#ffffff', mid: '#22d3ee', bot: '#6366f1', glow: 'rgba(34, 211, 238, 0.82)' },
] as const;

interface CaretRect {
  x: number;
  y: number;
  height: number;
  isMoving: boolean;
  bendPx: number;
  tiltDeg: number;
  scaleX: number;
  scaleY: number;
  direction: ArrowDirection | 'idle';
  caretIndex: number;
  paletteIndex: number;
}

type TrackableField = HTMLInputElement | HTMLTextAreaElement;

function isTrackableInputOrTextarea(el: Element | null): el is TrackableField {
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

function isTrackableContentEditable(el: Element | null): el is HTMLElement {
  return Boolean(
    el &&
      el instanceof HTMLElement &&
      el.isContentEditable &&
      el.getAttribute('aria-readonly') !== 'true'
  );
}

function isTrackableField(el: Element | null): el is TrackableField | HTMLElement {
  return isTrackableInputOrTextarea(el) || isTrackableContentEditable(el);
}

function collectVisibleTrackableFields(): SpatialFieldCandidate<TrackableField>[] {
  const nodes = document.querySelectorAll('input, textarea');
  const results: SpatialFieldCandidate<TrackableField>[] = [];
  for (const node of nodes) {
    if (!isTrackableInputOrTextarea(node)) continue;
    const rect = node.getBoundingClientRect();
    if (rect.width < 12 || rect.height < 12) continue;
    if (rect.bottom < 0 || rect.top > window.innerHeight) continue;
    const style = window.getComputedStyle(node);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') {
      continue;
    }
    results.push({
      id: node,
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    });
  }
  return results;
}

function measureContentEditableCaret(
  el: HTMLElement
): { x: number; y: number; height: number; caretIndex: number } | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0).cloneRange();
  range.collapse(sel.focusOffset <= sel.anchorOffset);

  let rect = range.getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) {
    const rects = range.getClientRects();
    if (rects.length > 0) rect = rects[0];
  }
  const hostRect = el.getBoundingClientRect();
  if (hostRect.width === 0 || hostRect.height === 0) return null;

  const fontSize = parseFloat(window.getComputedStyle(el).fontSize) || 14;
  const caretHeight = Math.max(18, Math.round((rect?.height || fontSize * 1.35)));
  const x = rect && rect.left > 0 ? rect.left : hostRect.left + 8;
  const y = rect && rect.top > 0 ? rect.top : hostRect.top + 4;

  return {
    x: Math.max(hostRect.left + 2, Math.min(x, hostRect.right - 2)),
    y: Math.max(hostRect.top + 2, Math.min(y, hostRect.bottom - caretHeight - 2)),
    height: caretHeight,
    caretIndex: sel.focusOffset,
  };
}

function measureCaretCoordinates(
  el: TrackableField | HTMLElement,
  mirror: HTMLDivElement
): { x: number; y: number; height: number; caretIndex: number } | null {
  if (!isTrackableInputOrTextarea(el)) {
    return measureContentEditableCaret(el);
  }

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
  const caretIndex = resolveActiveCaretIndex(
    el.selectionStart,
    el.selectionEnd,
    el.selectionDirection,
    rawValue.length
  );
  const displayBefore =
    el instanceof HTMLInputElement && el.type === 'password'
      ? '•'.repeat(caretIndex)
      : rawValue.slice(0, caretIndex);

  mirror.textContent = displayBefore;
  const marker = document.createElement('span');
  // Zero-width inline-block ensures blank lines after a trailing '\n' measure on the new line
  marker.style.display = 'inline-block';
  marker.style.width = '1px';
  marker.textContent = '\u200b';
  mirror.appendChild(marker);

  const fontSize = parseFloat(style.fontSize) || 14;
  const lineHeightParsed = parseFloat(style.lineHeight);
  const lineHeight = Number.isFinite(lineHeightParsed) ? lineHeightParsed : fontSize * 1.42;
  const caretHeight = Math.max(
    18,
    Math.min(Math.round(isTextarea ? Math.max(fontSize * 1.38, lineHeight * 0.96) : fontSize * 1.42), rect.height - 6)
  );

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
 * Global glowing Neon Liquid Glass active typing element.
 * Responds instantaneously to keyboard arrow keys (Left, Right, Up, Down, Home, End,
 * Shift+Arrows, Ctrl/Cmd+Arrows, and Alt+Arrows across fields), clicking/dragging text,
 * and typing — with organic 4-way curved glass bending and prismatic neon glow.
 */
export const LiquidGlassCaret: React.FC = () => {
  const gradId = useId().replace(/:/g, '');
  const [caret, setCaret] = useState<CaretRect | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const activeElRef = useRef<TrackableField | HTMLElement | null>(null);
  const mirrorRef = useRef<HTMLDivElement | null>(null);
  const motionTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const pointerDraggingRef = useRef(false);
  const prevPosRef = useRef<{ x: number; y: number } | null>(null);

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
      prevPosRef.current = null;
    };

    const syncCaret = (motionImpulse = false, forcedDirection?: ArrowDirection) => {
      const target = document.activeElement;
      if (!isTrackableField(target) || !mirrorRef.current) {
        clearHostClass();
        setCaret(null);
        return;
      }

      if (activeElRef.current !== target) {
        if (activeElRef.current) {
          activeElRef.current.classList.remove('liquid-caret-host');
        }
        activeElRef.current = target;
        target.classList.add('liquid-caret-host');
      }

      const measured = measureCaretCoordinates(target, mirrorRef.current);
      if (!measured) {
        setCaret(null);
        return;
      }

      const prev = prevPosRef.current;
      const dx = prev === null ? 0 : measured.x - prev.x;
      const dy = prev === null ? 0 : measured.y - prev.y;
      prevPosRef.current = { x: measured.x, y: measured.y };

      const physics = computeDirectionalCaretPhysics(dx, dy);
      const effectiveDir =
        physics.direction !== 'idle' ? physics.direction : forcedDirection || 'idle';
      const paletteIndex =
        Math.abs(
          Math.floor(measured.caretIndex / 2) +
            Math.floor(measured.x / 48) +
            Math.floor(measured.y / 44)
        ) % PRISM_PALETTES.length;

      if (motionImpulse || physics.direction !== 'idle') {
        if (motionTimerRef.current) window.clearTimeout(motionTimerRef.current);
        motionTimerRef.current = window.setTimeout(() => {
          setCaret((p) =>
            p
              ? {
                  ...p,
                  isMoving: false,
                  bendPx: 0,
                  tiltDeg: 0,
                  scaleX: 1,
                  scaleY: 1,
                  direction: 'idle',
                }
              : null
          );
        }, 210);
      }

      setCaret({
        x: measured.x,
        y: measured.y,
        height: measured.height,
        isMoving: motionImpulse || physics.direction !== 'idle',
        bendPx: physics.bendPx,
        tiltDeg: physics.tiltDeg,
        scaleX: motionImpulse ? Math.max(physics.scaleX, 1.12) : physics.scaleX,
        scaleY: motionImpulse ? Math.max(physics.scaleY, 1.12) : physics.scaleY,
        direction: effectiveDir,
        caretIndex: measured.caretIndex,
        paletteIndex,
      });
    };

    const scheduleSync = (motionImpulse = false, forcedDirection?: ArrowDirection) => {
      if (rafRef.current) window.clearTimeout(rafRef.current);
      rafRef.current = window.setTimeout(() => {
        rafRef.current = null;
        syncCaret(motionImpulse, forcedDirection);
      }, 0);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = document.activeElement;
      if (!isTrackableField(target)) return;

      const arrowDir = ARROW_KEY_TO_DIR[e.key];

      // Allow effortless 4-way arrow navigation across form fields on a computer:
      // 1) Up/Down inside a single-line <input> (when not an open combobox) glides cleanly to the input above/below
      // 2) Alt + Left/Right/Up/Down glides spatially across adjacent fields in any direction
      if (
        arrowDir &&
        isTrackableInputOrTextarea(target) &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey
      ) {
        const isSingleLineInput = target instanceof HTMLInputElement;
        const isCombobox =
          target.getAttribute('role') === 'combobox' ||
          target.getAttribute('aria-expanded') === 'true' ||
          (isSingleLineInput && Boolean(target.list));
        const shouldJumpSpatially =
          e.altKey ||
          (isSingleLineInput && !isCombobox && (arrowDir === 'up' || arrowDir === 'down'));

        if (shouldJumpSpatially) {
          const candidates = collectVisibleTrackableFields();
          const curRect = target.getBoundingClientRect();
          const nextCandidate = findAdjacentFieldByArrow(
            {
              id: target,
              left: curRect.left,
              top: curRect.top,
              width: curRect.width,
              height: curRect.height,
            },
            candidates,
            arrowDir
          );

          if (nextCandidate) {
            e.preventDefault();
            const currentLen = target.value.length;
            const curIndex = resolveActiveCaretIndex(
              target.selectionStart,
              target.selectionEnd,
              target.selectionDirection,
              currentLen
            );
            const ratio = currentLen > 0 ? curIndex / currentLen : 1;
            const nextField = nextCandidate.id;
            nextField.focus({ preventScroll: false });
            try {
              const nextIdx =
                arrowDir === 'left'
                  ? nextField.value.length
                  : arrowDir === 'right'
                    ? 0
                    : resolveVerticalColumnIndex(nextField.value, ratio);
              nextField.setSelectionRange(nextIdx, nextIdx);
            } catch {
              // ignore non-selectable input types
            }
            scheduleSync(true, arrowDir);
            return;
          }
        }
      }

      const keyStr = typeof e.key === 'string' ? e.key : '';
      // Track every keydown & held arrow key repeat tick at 60fps
      if (arrowDir || (keyStr && (NAV_IMPULSE_KEYS.has(keyStr) || keyStr.length === 1))) {
        scheduleSync(true, arrowDir);
      }
    };

    const onFocusIn = () => scheduleSync(false);
    const onFocusOut = () => {
      window.setTimeout(() => {
        if (!isTrackableField(document.activeElement)) {
          clearHostClass();
          setCaret(null);
        }
      }, 0);
    };
    const onInput = () => scheduleSync(true);
    const onKeyUp = (e: KeyboardEvent) => {
      const arrowDir = ARROW_KEY_TO_DIR[e.key];
      scheduleSync(Boolean(arrowDir || NAV_IMPULSE_KEYS.has(e.key)), arrowDir);
    };
    const onSelectionChange = () => {
      if (isTrackableField(document.activeElement)) {
        scheduleSync(true);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 0 && isTrackableField(e.target as Element | null)) {
        pointerDraggingRef.current = true;
        scheduleSync(true);
      }
    };
    const onPointerMove = () => {
      if (pointerDraggingRef.current && isTrackableField(document.activeElement)) {
        scheduleSync(true);
      }
    };
    const onPointerUp = () => {
      pointerDraggingRef.current = false;
      if (isTrackableField(document.activeElement)) {
        scheduleSync(false);
      }
    };
    const onScrollOrResize = () => {
      if (activeElRef.current) scheduleSync(false);
    };

    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('input', onInput, true);
    document.addEventListener('keyup', onKeyUp, true);
    document.addEventListener('selectionchange', onSelectionChange);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointermove', onPointerMove, true);
    document.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);

    return () => {
      clearHostClass();
      if (motionTimerRef.current) window.clearTimeout(motionTimerRef.current);
      if (rafRef.current) window.clearTimeout(rafRef.current);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('selectionchange', onSelectionChange);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointermove', onPointerMove, true);
      document.removeEventListener('pointerup', onPointerUp, true);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
      if (mirror.parentNode) mirror.parentNode.removeChild(mirror);
    };
  }, [reducedMotion]);

  if (reducedMotion || !caret || typeof document === 'undefined') return null;

  const palette = PRISM_PALETTES[caret.paletteIndex ?? 0];
  const h = caret.height ?? 20;
  const cx = 10;
  const bend = caret.bendPx ?? 0;
  const spinePath = `M ${cx} 2 Q ${(cx + bend).toFixed(2)} ${(h / 2).toFixed(2)} ${cx} ${h - 2}`;

  return createPortal(
    <div
      data-testid="liquid-glass-caret"
      data-caret-index={caret.caretIndex}
      data-caret-direction={caret.direction}
      data-caret-x={Math.round(caret.x)}
      data-caret-y={Math.round(caret.y)}
      aria-hidden="true"
      style={{
        position: 'fixed',
        left: `${(caret.x - cx).toFixed(1)}px`,
        top: `${caret.y.toFixed(1)}px`,
        width: 20,
        height: h,
        zIndex: 9999,
        pointerEvents: 'none',
        transformOrigin: 'center center',
        transform: `skewX(${caret.tiltDeg.toFixed(2)}deg) rotate(${(caret.tiltDeg * 0.35).toFixed(2)}deg) scale(${caret.scaleX.toFixed(3)}, ${caret.scaleY.toFixed(3)})`,
        transition:
          'left 75ms cubic-bezier(0.22, 1, 0.36, 1), top 75ms cubic-bezier(0.22, 1, 0.36, 1), transform 110ms cubic-bezier(0.22, 1, 0.36, 1), filter 160ms ease-out',
        filter: `drop-shadow(0 0 9px ${palette.glow}) drop-shadow(0 0 3px rgba(255,255,255,0.92))`,
        willChange: 'left, top, transform',
      }}
      className="liquid-glass-caret-wrap"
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
            <stop offset="0%" stopColor={palette.top} stopOpacity="0.99" />
            <stop offset="46%" stopColor={palette.mid} stopOpacity="0.96" />
            <stop offset="100%" stopColor={palette.bot} stopOpacity="0.98" />
          </linearGradient>
        </defs>
        {/* Outer luminous neon plasma aura */}
        <path
          d={spinePath}
          stroke={palette.glow}
          strokeWidth={caret.isMoving ? 8.2 : 6.4}
          strokeLinecap="round"
          opacity={caret.isMoving ? 0.56 : 0.42}
        />
        {/* Main neon liquid glass bending filament */}
        <path
          d={spinePath}
          stroke={`url(#${gradId})`}
          strokeWidth={3.8}
          strokeLinecap="round"
        />
        {/* Specular crystal white inner caustic */}
        <path
          d={spinePath}
          stroke="#ffffff"
          strokeWidth={1.35}
          strokeLinecap="round"
          opacity={0.96}
        />
        {/* Luminous neon droplet tips */}
        <circle cx={cx} cy={2.2} r={caret.isMoving ? 2.1 : 1.5} fill="#ffffff" opacity={0.92} />
        <circle cx={cx} cy={h - 2.2} r={caret.isMoving ? 2.1 : 1.5} fill={palette.mid} opacity={0.9} />
      </svg>
    </div>,
    document.body
  );
};
