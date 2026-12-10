export type ArrowDirection = 'left' | 'right' | 'up' | 'down';

export interface CaretPhysics {
  bendPx: number;
  tiltDeg: number;
  scaleX: number;
  scaleY: number;
  direction: ArrowDirection | 'idle';
}

export interface SpatialFieldCandidate<T = string> {
  id: T;
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Resolves the live moving caret index inside an input or textarea.
 * Honors `selectionDirection === 'backward'` so Shift+ArrowLeft tracks the
 * leading edge and Shift+ArrowRight tracks the trailing edge smoothly.
 */
export function resolveActiveCaretIndex(
  selectionStart: number | null | undefined,
  selectionEnd: number | null | undefined,
  selectionDirection: 'forward' | 'backward' | 'none' | null | undefined,
  valueLength: number
): number {
  const safeLen = Math.max(0, Math.floor(valueLength || 0));
  const start =
    typeof selectionStart === 'number' && Number.isFinite(selectionStart)
      ? Math.max(0, Math.min(selectionStart, safeLen))
      : safeLen;
  const end =
    typeof selectionEnd === 'number' && Number.isFinite(selectionEnd)
      ? Math.max(0, Math.min(selectionEnd, safeLen))
      : start;

  if (selectionDirection === 'backward') {
    return start;
  }
  return end;
}

/**
 * Computes organic neon Liquid Glass filament deformation for 4-way movement
 * (ArrowLeft, ArrowRight, ArrowUp, ArrowDown, or typing).
 */
export function computeDirectionalCaretPhysics(dx: number, dy: number): CaretPhysics {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);

  if (absX < 0.5 && absY < 0.5) {
    return {
      bendPx: 0,
      tiltDeg: 0,
      scaleX: 1,
      scaleY: 1,
      direction: 'idle',
    };
  }

  let direction: ArrowDirection;
  if (absY > absX * 1.15) {
    direction = dy < 0 ? 'up' : 'down';
  } else {
    direction = dx < 0 ? 'left' : 'right';
  }

  // Horizontal movement bends the glass spine opposite the travel vector (trailing arc)
  const bendPx = Math.max(-6.4, Math.min(6.4, -dx * 0.32));
  const tiltDeg = Math.max(-13, Math.min(13, dx * 0.46));

  // Vertical arrow movement produces an elastic liquid stretch/squash pulse
  const verticalImpulse = Math.min(0.28, absY * 0.008);
  const horizontalImpulse = Math.min(0.18, absX * 0.006);

  return {
    bendPx: Number(bendPx.toFixed(2)),
    tiltDeg: Number(tiltDeg.toFixed(2)),
    scaleX: Number((1 + horizontalImpulse - verticalImpulse * 0.25).toFixed(3)),
    scaleY: Number((1 + verticalImpulse + horizontalImpulse * 0.35).toFixed(3)),
    direction,
  };
}

/**
 * Maps a horizontal caret ratio (0..1) from the departing field onto a clean
 * character index in the destination field when gliding vertically via Up/Down arrows.
 */
export function resolveVerticalColumnIndex(targetValue: string, ratio: number): number {
  const len = (targetValue || '').length;
  if (len === 0) return 0;
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 1));
  return Math.max(0, Math.min(len, Math.round(len * clamped)));
}

/**
 * Finds the best adjacent trackable field in the requested arrow direction
 * (`up` | `down` | `left` | `right`) using directional cone filtering +
 * weighted primary/secondary axis distance.
 */
export function findAdjacentFieldByArrow<T>(
  current: SpatialFieldCandidate<T>,
  candidates: ReadonlyArray<SpatialFieldCandidate<T>>,
  direction: ArrowDirection
): SpatialFieldCandidate<T> | null {
  const curCx = current.left + current.width / 2;
  const curCy = current.top + current.height / 2;

  let best: SpatialFieldCandidate<T> | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const cand of candidates) {
    if (cand.id === current.id) continue;
    if (cand.width <= 0 || cand.height <= 0) continue;

    const cx = cand.left + cand.width / 2;
    const cy = cand.top + cand.height / 2;
    const dx = cx - curCx;
    const dy = cy - curCy;

    let primary = 0;
    let secondary = 0;

    if (direction === 'down') {
      if (dy <= 6) continue;
      primary = dy;
      secondary = Math.abs(dx);
    } else if (direction === 'up') {
      if (dy >= -6) continue;
      primary = -dy;
      secondary = Math.abs(dx);
    } else if (direction === 'right') {
      if (dx <= 6) continue;
      primary = dx;
      secondary = Math.abs(dy);
    } else {
      if (dx >= -6) continue;
      primary = -dx;
      secondary = Math.abs(dy);
    }

    // Strongly prefer aligned columns (for up/down) or aligned rows (for left/right)
    const alignedBonus =
      direction === 'up' || direction === 'down'
        ? cand.left < current.left + current.width && cand.left + cand.width > current.left
          ? 0.55
          : 1
        : cand.top < current.top + current.height && cand.top + cand.height > current.top
          ? 0.55
          : 1;

    const score = (primary + secondary * 2.15) * alignedBonus;
    if (score < bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return best;
}
