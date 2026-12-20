/**
 * Pure physics & multi-page detection engine for the Liquid Particle Animation
 * inside the PDF Export modal when generating multi-page A4/Letter documents.
 *
 * Designed for authentic Apple Clear Liquid Glass aesthetics (crystalline sky,
 * frosted mist, sea-glass cyan, and emerald on completion — zero neon colors).
 */

export interface LiquidParticle {
  id: number;
  /** Normalized horizontal coordinate [0..1] within the canvas stage */
  x: number;
  /** Normalized vertical coordinate [0..1] within the canvas stage */
  y: number;
  /** Radius in CSS pixels */
  radius: number;
  /** Upward buoyancy speed in normalized units/sec */
  speedY: number;
  /** Lateral harmonic drift amplitude in normalized units */
  driftAmp: number;
  /** Lateral harmonic angular frequency in rad/sec */
  driftFreq: number;
  /** Phase offset in radians */
  phase: number;
  /** Base opacity [0.18..0.68] */
  opacity: number;
  /** Refractive glass tint index (0 = frost white, 1 = sky droplet, 2 = sea-glass cyan) */
  tintIndex: 0 | 1 | 2;
}

export interface MultiPageProgressMeta {
  isMultiPage: boolean;
  currentPage: number;
  totalPages: number;
}

/**
 * Deterministic PRNG (Mulberry32) so particle fields look organic and reproducible in tests.
 */
function createSeededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Resolves multi-page document state from explicit numeric fields or progress stage strings
 * such as "Capturing 4 A4 sheets at 2× HD…" or "Rendered A4 sheet 2 of 4…".
 */
export function parseMultiPageProgressMeta(input: {
  currentPage?: number;
  totalPages?: number;
  stage?: string;
  formatLabel?: string;
}): MultiPageProgressMeta {
  const explicitTotal =
    typeof input.totalPages === 'number' && Number.isFinite(input.totalPages)
      ? Math.max(0, Math.floor(input.totalPages))
      : 0;
  const explicitCurrent =
    typeof input.currentPage === 'number' && Number.isFinite(input.currentPage)
      ? Math.max(0, Math.floor(input.currentPage))
      : 0;

  if (explicitTotal > 1) {
    return {
      isMultiPage: true,
      currentPage: Math.min(explicitTotal, Math.max(1, explicitCurrent || 1)),
      totalPages: explicitTotal,
    };
  }

  const stage = String(input.stage || '');

  // Pattern 1: "Rendered A4 sheet 2 of 5…" or "Page 2 of 5"
  const ofMatch = stage.match(/(?:sheet|page)\s+(\d+)\s+of\s+(\d+)/i);
  if (ofMatch) {
    const cur = Math.max(1, Number.parseInt(ofMatch[1], 10));
    const total = Math.max(1, Number.parseInt(ofMatch[2], 10));
    if (total > 1) {
      return { isMultiPage: true, currentPage: Math.min(total, cur), totalPages: total };
    }
  }

  // Pattern 2: "Capturing 4 A4 sheets" / "Downloaded 4 A4 sheets" / "Staging 3 Documents"
  const countMatch = stage.match(/(?:capturing|downloaded|staging)\s+(\d+)\s+(?:a4\s+sheets|sheets|pages|documents)/i);
  if (countMatch) {
    const total = Math.max(1, Number.parseInt(countMatch[1], 10));
    if (total > 1) {
      const done = /downloaded/i.test(stage);
      return { isMultiPage: true, currentPage: done ? total : 1, totalPages: total };
    }
  }

  // Pattern 3: Bulk PDF format label with explicit multi-sheet hint
  if (/bulk/i.test(String(input.formatLabel || '')) && explicitTotal !== 1) {
    return { isMultiPage: true, currentPage: Math.max(1, explicitCurrent || 1), totalPages: Math.max(2, explicitTotal || 2) };
  }

  return {
    isMultiPage: false,
    currentPage: explicitTotal === 1 ? 1 : 0,
    totalPages: explicitTotal === 1 ? 1 : 1,
  };
}

/**
 * Creates a balanced field of buoyant glass droplets for the multi-page PDF export vessel.
 */
export function createLiquidParticles(count = 28, seed = 20261220): LiquidParticle[] {
  const safeCount = Math.max(8, Math.min(64, Math.floor(count)));
  const rand = createSeededRandom(seed);
  const particles: LiquidParticle[] = [];

  for (let i = 0; i < safeCount; i += 1) {
    const tier = i % 3;
    particles.push({
      id: i,
      x: 0.06 + rand() * 0.88,
      y: rand(),
      radius: tier === 0 ? 1.8 + rand() * 2.2 : tier === 1 ? 2.6 + rand() * 3.0 : 3.8 + rand() * 3.6,
      speedY: 0.055 + rand() * 0.115,
      driftAmp: 0.012 + rand() * 0.032,
      driftFreq: 0.9 + rand() * 1.45,
      phase: rand() * Math.PI * 2,
      opacity: 0.22 + rand() * 0.44,
      tintIndex: tier as 0 | 1 | 2,
    });
  }

  return particles;
}

/**
 * Advances all liquid droplets smoothly with gentle buoyancy and subtle orbital shimmer.
 * Speed increases subtly with progress energy and settles gently when complete.
 */
export function stepLiquidParticles(
  particles: ReadonlyArray<LiquidParticle>,
  dtSeconds: number,
  elapsedSeconds: number,
  options?: { progressPercent?: number; isComplete?: boolean }
): LiquidParticle[] {
  const safeDt = Math.max(0, Math.min(0.08, Number.isFinite(dtSeconds) ? dtSeconds : 0));
  if (safeDt === 0) return particles.map((p) => ({ ...p }));

  const pct = Math.max(0, Math.min(100, Number(options?.progressPercent ?? 0)));
  const isComplete = Boolean(options?.isComplete || pct >= 99.5);
  // Energetic buoyancy while rasterizing multiple sheets; calm floating settle upon completion
  const velocityScale = isComplete ? 0.42 : 0.82 + (pct / 100) * 0.55;

  return particles.map((p) => {
    let nextY = p.y - p.speedY * velocityScale * safeDt;
    let nextX = p.x + Math.sin(elapsedSeconds * p.driftFreq + p.phase) * p.driftAmp * safeDt * 1.4;

    if (nextY < -0.08) {
      nextY = 1.06 + (Math.abs(nextY) % 0.12);
      // Slight deterministic horizontal re-entry offset
      nextX = 0.08 + ((p.x + 0.19 + (p.id % 5) * 0.07) % 0.84);
    }

    if (nextX < 0.03) nextX = 0.03;
    if (nextX > 0.97) nextX = 0.97;

    return {
      ...p,
      x: nextX,
      y: nextY,
    };
  });
}

/**
 * Returns crisp, non-neon Apple Clear Liquid Glass RGBA fill & specular rim colors for a droplet.
 */
export function resolveParticleColors(
  tintIndex: 0 | 1 | 2,
  isDark: boolean,
  isComplete: boolean,
  alphaScale = 1
): { fill: string; rim: string } {
  const a = Math.max(0.05, Math.min(0.85, alphaScale));
  if (isComplete) {
    if (tintIndex === 0) {
      return {
        fill: `rgba(255, 255, 255, ${(a * (isDark ? 0.55 : 0.78)).toFixed(3)})`,
        rim: `rgba(209, 250, 229, ${(a * 0.85).toFixed(3)})`,
      };
    }
    return {
      fill: `rgba(16, 185, 129, ${(a * (isDark ? 0.48 : 0.34)).toFixed(3)})`,
      rim: `rgba(167, 243, 208, ${(a * 0.78).toFixed(3)})`,
    };
  }

  if (tintIndex === 0) {
    return {
      fill: `rgba(255, 255, 255, ${(a * (isDark ? 0.42 : 0.76)).toFixed(3)})`,
      rim: `rgba(255, 255, 255, ${(a * (isDark ? 0.65 : 0.92)).toFixed(3)})`,
    };
  }
  if (tintIndex === 1) {
    return {
      fill: `rgba(56, 189, 248, ${(a * (isDark ? 0.42 : 0.34)).toFixed(3)})`,
      rim: `rgba(186, 230, 253, ${(a * 0.82).toFixed(3)})`,
    };
  }
  return {
    fill: `rgba(14, 165, 233, ${(a * (isDark ? 0.36 : 0.28)).toFixed(3)})`,
    rim: `rgba(224, 242, 254, ${(a * 0.78).toFixed(3)})`,
  };
}
