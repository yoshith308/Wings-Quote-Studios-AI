import type { NavTab } from '../types';

export type DockDragPhase = 'idle' | 'scrub' | 'detach';

export interface DockDragMetrics {
  phase: DockDragPhase;
  /** Upward pull progress from 0 to 1 toward detach trigger */
  detachProgress: number;
  /** Elastic jelly stretch factors for active tab indicator / drag lens */
  scaleX: number;
  scaleY: number;
  skewXDeg: number;
}

export interface DetachedTabWindowState {
  id: NavTab;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
}

export const DOCK_SCRUB_THRESHOLD_PX = 8;
export const DOCK_DETACH_UPWARD_PX = 52;
export const DOCK_REATTACH_BOTTOM_ZONE_PX = 128;

/**
 * Classifies pointer gesture deltas on the fixed bottom Liquid Glass pill dock.
 * Strictly supports:
 *  - small movement -> clean click
 *  - horizontal glide -> viscous scrub lens across fixed dock tabs (never customizes bottom dock order)
 *  - upward pull >= DOCK_DETACH_UPWARD_PX -> real-time detach into a floating Liquid Glass view
 */
export function classifyDockPointerGesture(
  dx: number,
  dy: number,
  velocityX = 0
): DockDragMetrics {
  const absX = Math.abs(dx);
  const upwardPull = Math.max(0, -dy);

  if (upwardPull >= DOCK_DETACH_UPWARD_PX) {
    const excess = Math.min(1, (upwardPull - DOCK_DETACH_UPWARD_PX) / 60);
    return {
      phase: 'detach',
      detachProgress: 1,
      scaleX: Number((1.06 - excess * 0.04).toFixed(3)),
      scaleY: Number((1.08 + excess * 0.06).toFixed(3)),
      skewXDeg: Number(Math.max(-8, Math.min(8, velocityX * 0.14)).toFixed(2)),
    };
  }

  if (absX >= DOCK_SCRUB_THRESHOLD_PX || upwardPull >= 18) {
    const detachProgress = Number(
      Math.max(0, Math.min(0.99, upwardPull / DOCK_DETACH_UPWARD_PX)).toFixed(3)
    );
    const stretch = Math.min(0.18, Math.abs(velocityX) * 0.008 + detachProgress * 0.06);
    return {
      phase: 'scrub',
      detachProgress,
      scaleX: Number((1 + stretch - detachProgress * 0.05).toFixed(3)),
      scaleY: Number((1 - stretch * 0.45 + detachProgress * 0.14).toFixed(3)),
      skewXDeg: Number(Math.max(-10, Math.min(10, velocityX * 0.18)).toFixed(2)),
    };
  }

  return {
    phase: 'idle',
    detachProgress: 0,
    scaleX: 1,
    scaleY: 1,
    skewXDeg: 0,
  };
}

/**
 * Clamps a detached floating window inside safe viewport bounds above the bottom pill dock.
 */
export function clampDetachedWindowPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  viewportWidth: number,
  viewportHeight: number
): { x: number; y: number } {
  const safeW = Math.max(320, viewportWidth);
  const safeH = Math.max(420, viewportHeight);
  const minX = 12;
  const maxX = Math.max(minX, safeW - width - 12);
  const minY = 72;
  const maxY = Math.max(minY, safeH - Math.min(height, safeH - 170) - 94);
  return {
    x: Math.round(Math.max(minX, Math.min(maxX, x))),
    y: Math.round(Math.max(minY, Math.min(maxY, y))),
  };
}

/**
 * Determines whether a dragged floating window pointer is over the magnetic bottom dock re-attach zone.
 */
export function isPointerInDockReattachZone(
  clientY: number,
  viewportHeight: number
): boolean {
  return clientY >= viewportHeight - DOCK_REATTACH_BOTTOM_ZONE_PX;
}

/**
 * Opens or focuses a detached floating Liquid Glass window for a tab.
 */
export function openOrFocusDetachedWindow(
  windows: DetachedTabWindowState[],
  tab: NavTab,
  dropX: number,
  dropY: number,
  viewportWidth: number,
  viewportHeight: number
): DetachedTabWindowState[] {
  const maxZ = windows.reduce((acc, w) => Math.max(acc, w.zIndex), 60);
  const existing = windows.find((w) => w.id === tab);
  const defaultWidth = Math.min(920, Math.max(420, Math.round(viewportWidth * 0.64)));
  const defaultHeight = Math.min(620, Math.max(380, Math.round(viewportHeight * 0.64)));

  if (existing) {
    const pos = clampDetachedWindowPosition(
      dropX - existing.width / 2,
      dropY - 24,
      existing.width,
      existing.height,
      viewportWidth,
      viewportHeight
    );
    return windows.map((w) =>
      w.id === tab ? { ...w, x: pos.x, y: pos.y, zIndex: maxZ + 1 } : w
    );
  }

  const stagger = (windows.length % 4) * 24;
  const pos = clampDetachedWindowPosition(
    dropX - defaultWidth / 2 + stagger,
    dropY - 40 + stagger,
    defaultWidth,
    defaultHeight,
    viewportWidth,
    viewportHeight
  );

  return [
    ...windows,
    {
      id: tab,
      x: pos.x,
      y: pos.y,
      width: defaultWidth,
      height: defaultHeight,
      zIndex: maxZ + 1,
    },
  ];
}

export function focusDetachedWindow(
  windows: DetachedTabWindowState[],
  tab: NavTab
): DetachedTabWindowState[] {
  const maxZ = windows.reduce((acc, w) => Math.max(acc, w.zIndex), 60);
  return windows.map((w) => (w.id === tab ? { ...w, zIndex: maxZ + 1 } : w));
}

export function moveDetachedWindow(
  windows: DetachedTabWindowState[],
  tab: NavTab,
  x: number,
  y: number,
  viewportWidth: number,
  viewportHeight: number
): DetachedTabWindowState[] {
  return windows.map((w) => {
    if (w.id !== tab) return w;
    const clamped = clampDetachedWindowPosition(
      x,
      y,
      w.width,
      w.height,
      viewportWidth,
      viewportHeight
    );
    return { ...w, x: clamped.x, y: clamped.y };
  });
}

export function reattachDetachedWindow(
  windows: DetachedTabWindowState[],
  tab: NavTab
): DetachedTabWindowState[] {
  return windows.filter((w) => w.id !== tab);
}
