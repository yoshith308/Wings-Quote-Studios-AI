export type PdfExportPhaseId = 'prepare' | 'rasterize' | 'compose' | 'save';

export interface PdfExportPhaseDef {
  id: PdfExportPhaseId;
  label: string;
  threshold: number;
}

export interface PdfExportPhaseStatus extends PdfExportPhaseDef {
  status: 'completed' | 'active' | 'pending';
}

export interface LiquidSpringConfig {
  stiffness: number;
  damping: number;
  mass: number;
  precision: number;
}

export interface LiquidSpringState {
  value: number;
  velocity: number;
  settled: boolean;
}

export interface LiquidRingGeometry {
  clampedPercent: number;
  circumference: number;
  dashOffset: number;
  orbX: number;
  orbY: number;
  showOrb: boolean;
  /** Normalized 0..1 fill height inside the circular liquid chamber. */
  liquidFillRatio: number;
  /** Vertical translateY percentage (100% = empty bottom, 0% = full top) for compositor-only wave rise. */
  waveTranslateYPct: number;
}

export const DEFAULT_LIQUID_SPRING_CONFIG: Readonly<LiquidSpringConfig> = {
  stiffness: 165,
  damping: 22,
  mass: 1,
  precision: 0.08,
};

export const PDF_EXPORT_PHASES: ReadonlyArray<PdfExportPhaseDef> = [
  { id: 'prepare', label: 'Prepare', threshold: 0 },
  { id: 'rasterize', label: 'Rasterize', threshold: 24 },
  { id: 'compose', label: 'Compose', threshold: 76 },
  { id: 'save', label: 'Save', threshold: 96 },
];

export function clampExportProgress(percent: number): number {
  if (!Number.isFinite(percent)) return 0;
  return Math.max(0, Math.min(100, percent));
}

/**
 * Pure second-order damped harmonic spring integrator for smooth liquid progress motion.
 * Sub-steps large frame deltas (> 1/60s) so spring stability is preserved even when
 * synchronous canvas rasterization temporarily pauses requestAnimationFrame.
 */
export function stepLiquidSpring(
  current: { value: number; velocity: number },
  target: number,
  dtSeconds: number,
  config?: Partial<LiquidSpringConfig>
): LiquidSpringState {
  const cfg: LiquidSpringConfig = { ...DEFAULT_LIQUID_SPRING_CONFIG, ...config };
  const clampedTarget = clampExportProgress(target);
  const safeDt = Math.max(0, Math.min(0.12, Number.isFinite(dtSeconds) ? dtSeconds : 0));

  if (safeDt === 0) {
    const settled =
      Math.abs(clampedTarget - current.value) <= cfg.precision &&
      Math.abs(current.velocity) <= cfg.precision;
    return {
      value: settled ? clampedTarget : clampExportProgress(current.value),
      velocity: settled ? 0 : current.velocity,
      settled,
    };
  }

  const maxStep = 1 / 120;
  const steps = Math.max(1, Math.ceil(safeDt / maxStep));
  const stepDt = safeDt / steps;

  let value = clampExportProgress(current.value);
  let velocity = Number.isFinite(current.velocity) ? current.velocity : 0;

  for (let i = 0; i < steps; i += 1) {
    const displacement = value - clampedTarget;
    const springForce = -cfg.stiffness * displacement;
    const dampingForce = -cfg.damping * velocity;
    const acceleration = (springForce + dampingForce) / cfg.mass;
    velocity += acceleration * stepDt;
    value += velocity * stepDt;

    if (value < 0) {
      value = 0;
      if (velocity < 0) velocity = 0;
    } else if (value > 100) {
      value = 100;
      if (velocity > 0) velocity = 0;
    }
  }

  const settled =
    Math.abs(clampedTarget - value) <= cfg.precision && Math.abs(velocity) <= cfg.precision;

  if (settled) {
    return { value: clampedTarget, velocity: 0, settled: true };
  }

  return {
    value: clampExportProgress(value),
    velocity,
    settled: false,
  };
}

/**
 * Computes synchronized SVG ring geometry, leading specular droplet position,
 * and rising liquid wave offset from a single continuous progress scalar (0..100).
 */
export function computeLiquidRingGeometry(
  percent: number,
  radius = 60,
  center = 82
): LiquidRingGeometry {
  const clampedPercent = clampExportProgress(percent);
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clampedPercent / 100);
  const angleRad = ((clampedPercent / 100) * 360 - 90) * (Math.PI / 180);
  const orbX = center + radius * Math.cos(angleRad);
  const orbY = center + radius * Math.sin(angleRad);
  const liquidFillRatio = clampedPercent / 100;
  // Map 0% -> 94% translateY (subtle liquid floor) and 100% -> 4% translateY (brimming vessel)
  const waveTranslateYPct = Number((94 - liquidFillRatio * 90).toFixed(2));

  return {
    clampedPercent,
    circumference,
    dashOffset,
    orbX,
    orbY,
    showOrb: clampedPercent > 1.5 && clampedPercent < 99.6,
    liquidFillRatio,
    waveTranslateYPct,
  };
}

/**
 * Resolves the 4-step high-res A4 PDF export pipeline from any continuous progress percentage.
 */
export function resolvePdfExportPipeline(percent: number): {
  phases: PdfExportPhaseStatus[];
  activePhase: PdfExportPhaseDef;
  isComplete: boolean;
} {
  const clamped = clampExportProgress(percent);
  const isComplete = clamped >= 99.5;

  let activeIndex = 0;
  for (let i = 0; i < PDF_EXPORT_PHASES.length; i += 1) {
    if (clamped >= PDF_EXPORT_PHASES[i].threshold) {
      activeIndex = i;
    }
  }

  const phases: PdfExportPhaseStatus[] = PDF_EXPORT_PHASES.map((phase, idx) => {
    if (isComplete || idx < activeIndex) {
      return { ...phase, status: 'completed' };
    }
    if (idx === activeIndex) {
      return { ...phase, status: 'active' };
    }
    return { ...phase, status: 'pending' };
  });

  return {
    phases,
    activePhase: PDF_EXPORT_PHASES[activeIndex],
    isComplete,
  };
}

/**
 * Computes deterministic progress percentage (16..88%) during multi-document bulk A4 PDF export.
 */
export function computeBulkPdfExportProgress(completedSheets: number, totalSheets: number): number {
  if (totalSheets <= 0) return 16;
  const ratio = Math.max(0, Math.min(1, completedSheets / totalSheets));
  return Math.round(16 + ratio * 72);
}

/**
 * Formats an optional high-res scale factor into a crisp display label.
 */
export function formatExportResolutionLabel(scale?: number): string {
  if (!scale || scale <= 1) return '1× Standard';
  if (scale >= 3) return '3× Ultra Print';
  return `${scale}× HD`;
}
