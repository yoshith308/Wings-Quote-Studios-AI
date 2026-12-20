import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, FileText } from 'lucide-react';
import {
  clampExportProgress,
  computeLiquidRingGeometry,
  resolvePdfExportPipeline,
  stepLiquidSpring,
} from '../utils/pdfExportSpring';
import {
  createLiquidParticles,
  parseMultiPageProgressMeta,
  resolveParticleColors,
  stepLiquidParticles,
  type LiquidParticle,
} from '../utils/pdfLiquidParticles';

export interface PdfExportProgressState {
  visible: boolean;
  percent: number;
  stage: string;
  formatLabel?: string;
  documentName?: string;
  resolutionLabel?: string;
  currentPage?: number;
  totalPages?: number;
}

interface PdfExportProgressOverlayProps {
  state: PdfExportProgressState;
  isDark?: boolean;
}

const RING_SIZE = 164;
const RING_CENTER = RING_SIZE / 2;
const RING_RADIUS = 62;

export const PdfExportProgressOverlay: React.FC<PdfExportProgressOverlayProps> = ({
  state,
  isDark = false,
}) => {
  const uid = useId().replace(/:/g, '');
  const prefersReducedMotion = useReducedMotion();

  const [displayPercent, setDisplayPercent] = useState<number>(() =>
    clampExportProgress(state.percent)
  );
  const springRef = useRef<{ value: number; velocity: number }>({
    value: clampExportProgress(state.percent),
    velocity: 0,
  });
  const targetRef = useRef<number>(clampExportProgress(state.percent));
  const trickleCeilingRef = useRef<number>(clampExportProgress(state.percent));
  const wasVisibleRef = useRef<boolean>(state.visible);

  // Sync incoming progress targets and reset cleanly on each new export session
  useEffect(() => {
    const nextTarget = clampExportProgress(state.percent);
    if (state.visible && !wasVisibleRef.current) {
      const startVal = Math.max(0, Math.min(nextTarget, 6));
      springRef.current = { value: startVal, velocity: 0 };
      setDisplayPercent(startVal);
    }
    wasVisibleRef.current = state.visible;
    targetRef.current = nextTarget;
    // Allow subtle organic liquid trickle (+7% max, capped at 94%) while heavy canvas rasterization runs
    trickleCeilingRef.current =
      nextTarget >= 96 ? 100 : Math.min(94, nextTarget + (nextTarget >= 20 ? 7 : 3));
  }, [state.visible, state.percent]);

  // Continuous second-order liquid spring integrator locked to display refresh
  useEffect(() => {
    if (!state.visible) return;
    if (prefersReducedMotion) {
      const snapped = clampExportProgress(state.percent);
      springRef.current = { value: snapped, velocity: 0 };
      setDisplayPercent(snapped);
      return;
    }

    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.08, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      let effectiveTarget = targetRef.current;
      // Gentle forward drift toward trickleCeiling while waiting on heavy raster work
      if (
        effectiveTarget > 0 &&
        effectiveTarget < 96 &&
        springRef.current.value >= effectiveTarget - 0.6 &&
        springRef.current.value < trickleCeilingRef.current
      ) {
        effectiveTarget = Math.min(
          trickleCeilingRef.current,
          springRef.current.value + 3.2 * dt * 10
        );
      }

      const isFinishing = targetRef.current >= 100;
      if (isFinishing && springRef.current.value < 92 && springRef.current.velocity < 95) {
        springRef.current.velocity = 130;
      }

      const next = stepLiquidSpring(springRef.current, effectiveTarget, dt, {
        stiffness: isFinishing ? 285 : 155,
        damping: isFinishing ? 24 : 21,
        precision: isFinishing ? 0.65 : 0.08,
      });

      const finalValue = isFinishing && next.value >= 99.2 ? 100 : next.value;
      const finalSettled = next.settled || (isFinishing && finalValue === 100);
      springRef.current = { value: finalValue, velocity: finalSettled ? 0 : next.velocity };
      setDisplayPercent(finalValue);

      if (!finalSettled || targetRef.current < 100) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [state.visible, state.percent, prefersReducedMotion]);

  const particleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<LiquidParticle[]>(createLiquidParticles(30));
  const latestPercentRef = useRef<number>(displayPercent);
  latestPercentRef.current = displayPercent;

  const multiPageMeta = parseMultiPageProgressMeta({
    currentPage: state.currentPage,
    totalPages: state.totalPages,
    stage: state.stage,
    formatLabel: state.formatLabel,
  });

  // Smooth 60fps Apple Clear Liquid Glass droplet particle field for multi-page document generation
  useEffect(() => {
    if (!state.visible || !multiPageMeta.isMultiPage) return;
    const canvas = particleCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const width = canvas.clientWidth || 368;
    const height = canvas.clientHeight || 420;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const drawParticles = (list: ReadonlyArray<LiquidParticle>, pct: number) => {
      const complete = pct >= 99.5;
      ctx.clearRect(0, 0, width, height);

      // Subtle rising caustic mist near the lower glass rim
      const mistGrad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.92,
        12,
        width * 0.5,
        height * 0.65,
        width * 0.68
      );
      if (complete) {
        mistGrad.addColorStop(0, isDark ? 'rgba(16, 185, 129, 0.14)' : 'rgba(16, 185, 129, 0.11)');
        mistGrad.addColorStop(1, 'rgba(16, 185, 129, 0)');
      } else {
        mistGrad.addColorStop(0, isDark ? 'rgba(56, 189, 248, 0.14)' : 'rgba(14, 165, 233, 0.10)');
        mistGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      }
      ctx.fillStyle = mistGrad;
      ctx.fillRect(0, 0, width, height);

      for (const p of list) {
        const px = p.x * width;
        const py = p.y * height;
        // Soft edge fade near top & bottom borders
        const edgeFade = Math.min(1, Math.max(0, Math.min(p.y * 5, (1 - p.y) * 5)));
        const colors = resolveParticleColors(p.tintIndex, isDark, complete, p.opacity * edgeFade);

        // Translucent liquid glass droplet body
        const bodyGrad = ctx.createRadialGradient(
          px - p.radius * 0.32,
          py - p.radius * 0.32,
          p.radius * 0.12,
          px,
          py,
          p.radius
        );
        bodyGrad.addColorStop(0, colors.rim);
        bodyGrad.addColorStop(0.65, colors.fill);
        bodyGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');

        ctx.beginPath();
        ctx.arc(px, py, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = bodyGrad;
        ctx.fill();

        // Crisp upper-left specular glass refraction rim
        ctx.beginPath();
        ctx.arc(px, py, Math.max(0.8, p.radius - 0.5), Math.PI * 1.05, Math.PI * 1.75);
        ctx.strokeStyle = colors.rim;
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }
    };

    // Render initial buoyant droplets immediately so frame 0 is visibly populated before first rAF
    drawParticles(particlesRef.current, latestPercentRef.current);

    if (prefersReducedMotion) {
      return;
    }

    let rafId = 0;
    let lastTs = performance.now();
    const startTs = lastTs;

    const frame = (now: number) => {
      const dt = Math.min(0.06, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      const elapsed = (now - startTs) / 1000;
      const pct = latestPercentRef.current;

      particlesRef.current = stepLiquidParticles(particlesRef.current, dt, elapsed, {
        progressPercent: pct,
        isComplete: pct >= 99.5,
      });
      drawParticles(particlesRef.current, pct);
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [state.visible, multiPageMeta.isMultiPage, isDark, prefersReducedMotion]);

  if (typeof document === 'undefined') return null;

  const geometry = computeLiquidRingGeometry(displayPercent, RING_RADIUS, RING_CENTER);
  const roundedPercent = Math.round(geometry.clampedPercent);
  const pipeline = resolvePdfExportPipeline(geometry.clampedPercent);
  const isComplete = pipeline.isComplete;

  const metadataParts = [
    state.formatLabel || 'A4 PDF',
    multiPageMeta.isMultiPage
      ? `Sheet ${multiPageMeta.currentPage} of ${multiPageMeta.totalPages}`
      : null,
    state.resolutionLabel,
    state.documentName,
  ].filter(Boolean);

  return createPortal(
    <AnimatePresence>
      {state.visible && (
        <motion.div
          key="pdf-export-liquid-spring-backdrop"
          data-testid="pdf-export-progress-overlay"
          data-phase={pipeline.activePhase.id}
          data-multipage={multiPageMeta.isMultiPage ? 'true' : 'false'}
          data-total-pages={multiPageMeta.totalPages}
          data-spring-percent={roundedPercent}
          data-target-percent={Math.round(clampExportProgress(state.percent))}
          role="dialog"
          aria-modal="true"
          aria-label="Exporting high-resolution A4 PDF"
          aria-live="polite"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0.05 : 0.22, ease: [0.16, 1, 0.3, 1] }}
          className={`fixed inset-0 z-[10050] flex items-center justify-center p-4 ${
            isDark ? 'pdf-export-backdrop-dark' : 'pdf-export-backdrop-light'
          }`}
        >
          <motion.div
            key="pdf-export-liquid-spring-card"
            data-testid="pdf-export-progress-card"
            data-multipage={multiPageMeta.isMultiPage ? 'true' : 'false'}
            data-total-pages={multiPageMeta.totalPages}
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.88, y: 22 }
            }
            animate={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 1, scale: 1, y: 0 }
            }
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.93, y: -14 }
            }
            transition={
              prefersReducedMotion
                ? { duration: 0.1 }
                : { type: 'spring', stiffness: 360, damping: 26, mass: 0.88 }
            }
            className={`relative w-full max-w-[368px] rounded-[34px] px-7 py-7 text-center overflow-hidden ${
              isDark
                ? 'pdf-export-vessel-dark text-white'
                : 'pdf-export-vessel-light text-slate-900'
            }`}
          >
            {/* Multi-Page Buoyant Liquid Particle Layer (active automatically for 2+ page documents) */}
            {multiPageMeta.isMultiPage && (
              <canvas
                ref={particleCanvasRef}
                data-testid="pdf-multipage-liquid-particles"
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 w-full h-full z-0"
              />
            )}

            {/* Top specular glass refraction hairline */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-7 top-0 h-[1.5px] rounded-full bg-gradient-to-r from-transparent via-white/95 to-transparent z-10"
            />

            {/* Liquid Spring Vessel: Outer Ring + Rising Liquid Wave Chamber + Center Sheet Morph */}
            <div className="relative z-10 mx-auto w-[164px] h-[164px] flex items-center justify-center">
              {/* Inner Circular Liquid Glass Chamber with Rising Dual-Sine Wave */}
              <div
                aria-hidden="true"
                className={`absolute inset-[22px] rounded-full overflow-hidden border ${
                  isDark
                    ? 'bg-slate-900/60 border-white/15 shadow-inner'
                    : 'bg-sky-50/75 border-white/95 shadow-inner'
                }`}
              >
                {/* Rising liquid mass (compositor-only translateY) */}
                <div
                  className="absolute inset-0 will-change-transform"
                  style={{
                    transform: `translate3d(0, ${geometry.waveTranslateYPct}%, 0)`,
                  }}
                >
                  {/* Back translucent wave */}
                  <svg
                    viewBox="0 0 240 120"
                    preserveAspectRatio="none"
                    className="pdf-liquid-wave-b absolute -top-[18px] left-0 w-[200%] h-[36px] opacity-65"
                  >
                    <path
                      d="M0 16 Q 30 4, 60 16 T 120 16 T 180 16 T 240 16 L 240 120 L 0 120 Z"
                      fill={isComplete ? '#34d399' : '#7dd3fc'}
                    />
                  </svg>
                  {/* Front primary liquid wave */}
                  <svg
                    viewBox="0 0 240 120"
                    preserveAspectRatio="none"
                    className="pdf-liquid-wave-a absolute -top-[14px] left-0 w-[200%] h-[34px] opacity-85"
                  >
                    <path
                      d="M0 14 Q 30 24, 60 14 T 120 14 T 180 14 T 240 14 L 240 120 L 0 120 Z"
                      fill={isComplete ? '#10b981' : '#38bdf8'}
                    />
                  </svg>
                  {/* Solid liquid body below wave crests */}
                  <div
                    className={`absolute inset-x-0 top-[10px] bottom-[-40px] ${
                      isComplete
                        ? 'bg-gradient-to-b from-emerald-400/85 to-emerald-600/90'
                        : 'bg-gradient-to-b from-sky-400/75 via-sky-500/80 to-cyan-700/88'
                    }`}
                  />
                </div>

                {/* Inner curved glass specular reflection */}
                <div className="pointer-events-none absolute inset-0 rounded-full bg-gradient-to-br from-white/45 via-transparent to-transparent" />
              </div>

              {/* Outer Synchronized Spring Ring SVG */}
              <svg
                width={RING_SIZE}
                height={RING_SIZE}
                viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
                className="relative z-10 overflow-visible"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id={`liqRing-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor={isComplete ? '#a7f3d0' : '#bae6fd'} />
                    <stop offset="45%" stopColor={isComplete ? '#10b981' : '#38bdf8'} />
                    <stop offset="100%" stopColor={isComplete ? '#059669' : '#0284c7'} />
                  </linearGradient>
                  <linearGradient id={`liqTrack-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop
                      offset="0%"
                      stopColor={isDark ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.92)'}
                    />
                    <stop
                      offset="100%"
                      stopColor={isDark ? 'rgba(148,163,184,0.14)' : 'rgba(148,163,184,0.32)'}
                    />
                  </linearGradient>
                  <filter id={`liqGlow-${uid}`} x="-25%" y="-25%" width="150%" height="150%">
                    <feGaussianBlur stdDeviation="2.4" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>

                {/* Frosted glass circular track */}
                <circle
                  cx={RING_CENTER}
                  cy={RING_CENTER}
                  r={RING_RADIUS}
                  fill="none"
                  stroke={`url(#liqTrack-${uid})`}
                  strokeWidth="10"
                />

                {/* Spring-driven liquid progress arc */}
                <circle
                  cx={RING_CENTER}
                  cy={RING_CENTER}
                  r={RING_RADIUS}
                  fill="none"
                  stroke={`url(#liqRing-${uid})`}
                  strokeWidth="9.5"
                  strokeLinecap="round"
                  strokeDasharray={geometry.circumference}
                  strokeDashoffset={geometry.dashOffset}
                  transform={`rotate(-90 ${RING_CENTER} ${RING_CENTER})`}
                  filter={`url(#liqGlow-${uid})`}
                />

                {/* Phase-locked leading liquid droplet riding the exact tip of the spring arc */}
                {geometry.showOrb && (
                  <g>
                    <circle
                      cx={geometry.orbX}
                      cy={geometry.orbY}
                      r="7"
                      fill="rgba(56, 189, 248, 0.35)"
                    />
                    <circle
                      cx={geometry.orbX}
                      cy={geometry.orbY}
                      r="4.2"
                      fill="#ffffff"
                    />
                  </g>
                )}
              </svg>

              {/* Center Floating A4 Document Capsule with Elastic Completion Morph */}
              <motion.div
                animate={
                  prefersReducedMotion
                    ? undefined
                    : isComplete
                      ? { scale: [0.88, 1.08, 1], y: 0 }
                      : { scale: 1, y: [0, -2.5, 0] }
                }
                transition={
                  isComplete
                    ? {
                        scale: {
                          type: 'tween',
                          duration: 0.44,
                          times: [0, 0.45, 1],
                          ease: [0.22, 1, 0.36, 1],
                        },
                        y: { type: 'spring', stiffness: 420, damping: 22 },
                      }
                    : {
                        scale: { duration: 0.2 },
                        y: { duration: 2.2, repeat: Infinity, ease: 'easeInOut' },
                      }
                }
                className={`absolute z-20 flex flex-col items-center justify-center w-[72px] h-[72px] rounded-[22px] ${
                  isDark ? 'pdf-export-core-dark' : 'pdf-export-core-light'
                }`}
              >
                <AnimatePresence mode="wait">
                  {isComplete ? (
                    <motion.div
                      key="export-done-check"
                      initial={prefersReducedMotion ? { opacity: 0 } : { scale: 0.4, rotate: -18, opacity: 0 }}
                      animate={{ scale: 1, rotate: 0, opacity: 1 }}
                      transition={{ type: 'spring', stiffness: 460, damping: 20 }}
                      className="w-10 h-10 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-md shadow-emerald-500/35"
                    >
                      <Check className="w-5 h-5 stroke-[3]" />
                    </motion.div>
                  ) : (
                    <motion.div
                      key="export-a4-sheet"
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.75 }}
                      transition={{ duration: 0.16 }}
                      className="flex flex-col items-center justify-center"
                    >
                      <FileText
                        className={`w-6 h-6 ${isDark ? 'text-sky-300' : 'text-sky-600'}`}
                        strokeWidth={1.9}
                      />
                      <span
                        className={`mt-0.5 text-[9.5px] font-display font-extrabold tracking-[0.14em] ${
                          isDark ? 'text-sky-200' : 'text-sky-700'
                        }`}
                      >
                        A4
                      </span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            </div>

            {/* Live Tabular Percentage & Clean Unboxed Metadata */}
            <div className="relative z-10 mt-4 space-y-1.5">
              <div className="flex items-baseline justify-center gap-1">
                <span
                  data-testid="pdf-export-percent"
                  className={`text-[34px] leading-none font-display font-extrabold tracking-tight tabular-nums ${
                    isDark ? 'text-white' : 'text-slate-900'
                  }`}
                >
                  {roundedPercent}
                </span>
                <span
                  className={`text-base font-display font-bold tabular-nums ${
                    isComplete
                      ? isDark
                        ? 'text-emerald-300'
                        : 'text-emerald-600'
                      : isDark
                        ? 'text-sky-300'
                        : 'text-sky-600'
                  }`}
                >
                  %
                </span>
              </div>

              <p
                className={`text-[13px] font-display font-bold ${
                  isDark ? 'text-slate-100' : 'text-slate-900'
                }`}
              >
                {isComplete
                  ? multiPageMeta.isMultiPage
                    ? `${multiPageMeta.totalPages}-Page A4 Export Ready`
                    : 'High-Res A4 Export Ready'
                  : multiPageMeta.isMultiPage
                    ? `Generating Multi-Page A4 Document`
                    : 'Generating High-Res A4 Document'}
              </p>

              <p
                data-testid="pdf-export-stage"
                className={`text-xs font-medium min-h-[18px] ${
                  isDark ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                {state.stage || 'Rendering crisp A4 document…'}
              </p>

              {metadataParts.length > 0 && (
                <div
                  className={`flex items-center justify-center flex-wrap gap-x-1.5 text-[11px] font-medium ${
                    isDark ? 'text-slate-400' : 'text-slate-500'
                  }`}
                >
                  {metadataParts.map((part, idx) => (
                    <React.Fragment key={`${part}-${idx}`}>
                      {idx > 0 && <span aria-hidden="true">·</span>}
                      <span
                        data-testid={
                          typeof part === 'string' && part.startsWith('Sheet ')
                            ? 'pdf-export-page-counter'
                            : undefined
                        }
                        className="truncate max-w-[150px] tabular-nums"
                      >
                        {part}
                      </span>
                    </React.Fragment>
                  ))}
                </div>
              )}
            </div>

            {/* Smooth Liquid Spring Linear Rail + 4-Phase Pipeline */}
            <div className="relative z-10 mt-5 pt-4 border-t border-slate-900/8 dark:border-white/10 space-y-2.5">
              <div
                role="progressbar"
                aria-label="A4 PDF export progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={roundedPercent}
                className={`relative h-2 w-full rounded-full overflow-hidden ${
                  isDark ? 'bg-white/10' : 'bg-slate-900/8'
                }`}
              >
                <div
                  className={`relative h-full w-full origin-left rounded-full overflow-hidden will-change-transform ${
                    isComplete
                      ? 'bg-gradient-to-r from-emerald-400 to-emerald-500'
                      : 'bg-gradient-to-r from-sky-400 via-sky-500 to-cyan-600'
                  }`}
                  style={{
                    transform: `scaleX(${Math.max(0.02, geometry.clampedPercent / 100)})`,
                  }}
                >
                  {!isComplete && (
                    <div
                      aria-hidden="true"
                      className="pdf-liquid-sheen absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/55 to-transparent"
                    />
                  )}
                </div>
              </div>

              <div
                data-testid="pdf-export-phases"
                className="grid grid-cols-4 gap-1 text-[10.5px] font-semibold"
              >
                {pipeline.phases.map((phase) => {
                  const toneClass =
                    phase.status === 'completed'
                      ? isDark
                        ? 'text-emerald-300'
                        : 'text-emerald-700'
                      : phase.status === 'active'
                        ? isDark
                          ? 'text-sky-300'
                          : 'text-sky-700'
                        : isDark
                          ? 'text-slate-500'
                          : 'text-slate-400';

                  return (
                    <div
                      key={phase.id}
                      data-phase-id={phase.id}
                      data-phase-status={phase.status}
                      className={`flex items-center justify-center gap-1 whitespace-nowrap ${toneClass}`}
                    >
                      {phase.status === 'completed' && (
                        <Check className="w-3 h-3 shrink-0 stroke-[2.8]" aria-hidden="true" />
                      )}
                      <span>{phase.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
