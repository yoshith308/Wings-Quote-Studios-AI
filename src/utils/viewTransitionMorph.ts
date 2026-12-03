/**
 * Runs a state update with a silky iOS 27 spring blur-morph animation on the
 * active workspace surface (<main>), avoiding Chromium View-Transition blank-frame
 * glitches when combined with SVG backdrop-filter refraction (#lg-refract), while
 * working identically across Chrome, Safari, and Firefox and respecting
 * prefers-reduced-motion.
 */
let morphTimer: number | null = null;

export function runLiquidMorph(updateState: () => void): void {
  updateState();

  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return;
  }

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  if (reducedMotion) return;

  const stage = document.querySelector('main');
  if (!stage) return;

  stage.classList.remove('lg-morph-enter');
  // Force reflow so rapid consecutive switches cleanly restart the spring morph
  void (stage as HTMLElement).offsetWidth;
  stage.classList.add('lg-morph-enter');

  if (morphTimer !== null) {
    window.clearTimeout(morphTimer);
  }
  morphTimer = window.setTimeout(() => {
    stage.classList.remove('lg-morph-enter');
    morphTimer = null;
  }, 340);
}

/**
 * Computes concentric inner border radius = max(4, outerRadius - padding).
 */
export function concentricRadius(outerRadiusPx: number, paddingPx: number): number {
  return Math.max(4, Math.round(outerRadiusPx - paddingPx));
}
