import React, { useEffect, useRef } from 'react';

interface VolumetricGlowLayerProps {
  accentHex?: string;
}

function hexToRgbTuple(hex?: string): string {
  if (!hex) return '14, 165, 233';
  const cleaned = hex.replace('#', '').trim();
  if (cleaned.length !== 6) return '14, 165, 233';
  const num = parseInt(cleaned, 16);
  if (Number.isNaN(num)) return '14, 165, 233';
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `${r}, ${g}, ${b}`;
}

/**
 * Mouse-Following Volumetric Glow Backdrop & Closest Liquid-Glass Element Highlighter
 * - Runs outside React render cycle via rAF + CSS custom properties for buttery 60fps
 * - Illuminates a soft volumetric radial glow behind the main content area
 * - Dynamically finds the closest interactive liquid-glass element and projects a
 *   luminous refractive edge highlight directly onto it
 */
export const VolumetricGlowLayer: React.FC<VolumetricGlowLayerProps> = ({ accentHex }) => {
  const glowRef = useRef<HTMLDivElement | null>(null);
  const accentRgb = hexToRgbTuple(accentHex);

  useEffect(() => {
    const el = glowRef.current;
    if (!el || typeof window === 'undefined') return;

    let targetX = window.innerWidth * 0.5;
    let targetY = window.innerHeight * 0.35;
    let currentX = targetX;
    let currentY = targetY;
    let isPointerInside = false;
    let rafId = 0;
    let activeClosestEl: HTMLElement | null = null;
    let lastProximityCheck = 0;

    const clearClosest = () => {
      if (activeClosestEl) {
        activeClosestEl.classList.remove('liquid-proximity-active');
        activeClosestEl.style.removeProperty('--prox-x');
        activeClosestEl.style.removeProperty('--prox-y');
        activeClosestEl.style.removeProperty('--prox-strength');
        activeClosestEl = null;
      }
    };

    const updateClosestInteractive = (px: number, py: number) => {
      const candidates = document.querySelectorAll<HTMLElement>(
        '[data-liquid-interactive="true"], .liquid-glass, .liquid-glass-strong, .liquid-btn-primary, .liquid-btn-ghost'
      );
      let bestEl: HTMLElement | null = null;
      let bestDist = 240; // proximity activation threshold in px
      let bestRect: DOMRect | null = null;

      for (let i = 0; i < candidates.length; i += 1) {
        const node = candidates[i];
        // Skip hidden, full-screen backdrop, or A4 print paper containers
        if (node.id === 'quotation-a4-preview') continue;
        const rect = node.getBoundingClientRect();
        if (rect.width < 24 || rect.height < 20 || rect.width > window.innerWidth * 0.94) continue;
        if (rect.bottom < -40 || rect.top > window.innerHeight + 40) continue;

        // Shortest distance from pointer to element bounding box
        const dx = Math.max(rect.left - px, 0, px - rect.right);
        const dy = Math.max(rect.top - py, 0, py - rect.bottom);
        const edgeDist = Math.hypot(dx, dy);

        // Prefer the tightest interactive element when pointer is directly inside nested glass containers
        const areaPenalty = edgeDist === 0 ? Math.min(rect.width * rect.height, 900000) / 900000 : 0;
        const score = edgeDist + areaPenalty * 14;

        if (score < bestDist) {
          bestDist = score;
          bestEl = node;
          bestRect = rect;
        }
      }

      if (bestEl !== activeClosestEl) {
        clearClosest();
        activeClosestEl = bestEl;
      }

      if (activeClosestEl && bestRect) {
        const localX = Math.max(0, Math.min(bestRect.width, px - bestRect.left));
        const localY = Math.max(0, Math.min(bestRect.height, py - bestRect.top));
        const strength = Math.max(0.28, 1 - bestDist / 240);
        activeClosestEl.classList.add('liquid-proximity-active');
        activeClosestEl.style.setProperty('--prox-x', `${localX.toFixed(1)}px`);
        activeClosestEl.style.setProperty('--prox-y', `${localY.toFixed(1)}px`);
        activeClosestEl.style.setProperty('--prox-strength', strength.toFixed(2));
      }
    };

    const tick = (now: number) => {
      currentX += (targetX - currentX) * 0.14;
      currentY += (targetY - currentY) * 0.14;

      el.style.setProperty('--vol-x', `${currentX.toFixed(1)}px`);
      el.style.setProperty('--vol-y', `${currentY.toFixed(1)}px`);
      el.style.setProperty('--vol-opacity', isPointerInside ? '1' : '0.45');

      if (isPointerInside && now - lastProximityCheck > 32) {
        lastProximityCheck = now;
        updateClosestInteractive(targetX, targetY);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const handlePointerMove = (e: PointerEvent) => {
      targetX = e.clientX;
      targetY = e.clientY;
      isPointerInside = true;
    };

    const handlePointerLeave = () => {
      isPointerInside = false;
      clearClosest();
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('pointerleave', handlePointerLeave);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerleave', handlePointerLeave);
      clearClosest();
    };
  }, []);

  return (
    <div
      ref={glowRef}
      aria-hidden="true"
      data-testid="volumetric-glow-layer"
      className="volumetric-mouse-glow pointer-events-none fixed inset-0 z-[1] overflow-hidden print:hidden"
      style={{ '--vol-accent-rgb': accentRgb } as React.CSSProperties}
    />
  );
};
