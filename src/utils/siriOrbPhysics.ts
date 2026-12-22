export type SiriOrbCanonicalState =
  | 'idle'
  | 'on_hold'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking';

export type SiriOrbInputPhase = SiriOrbCanonicalState | 'fallback_idle';

export interface SiriOrbStateProfile {
  baseAmp: number;
  audioGain: number;
  swirlSpeed: number;
  bloomIntensity: number;
  damping: number;
}

/**
 * Exact Apple iOS 27 6-state Siri Glass Drop animation physics profiles.
 * Governs baseline horizon amplitude, real-time audio reactivity gain,
 * chromatic orbital swirl velocity, optical bloom intensity, and per-frame damping.
 */
export const IOS27_SIRI_STATE_PROFILES: Record<SiriOrbCanonicalState, SiriOrbStateProfile> = {
  idle:       { baseAmp: 0.06, audioGain: 0.15, swirlSpeed: 0.25, bloomIntensity: 0.35, damping: 0.08 },
  on_hold:    { baseAmp: 0.04, audioGain: 0.00, swirlSpeed: 0.15, bloomIntensity: 0.22, damping: 0.08 },
  connecting: { baseAmp: 0.20, audioGain: 0.25, swirlSpeed: 1.35, bloomIntensity: 0.62, damping: 0.12 },
  listening:  { baseAmp: 0.12, audioGain: 1.15, swirlSpeed: 0.85, bloomIntensity: 0.88, damping: 0.16 },
  thinking:   { baseAmp: 0.26, audioGain: 0.20, swirlSpeed: 2.85, bloomIntensity: 0.92, damping: 0.12 },
  speaking:   { baseAmp: 0.22, audioGain: 1.05, swirlSpeed: 1.45, bloomIntensity: 1.00, damping: 0.14 },
};

/**
 * Exact Apple iOS 27 Top-Bezel Liquid Glass Drop pour & elastic retract spring variants.
 * Anchored at `top-0 left-1/2 -translate-x-1/2` so the droplet physically stretches and
 * pours downward out of the top screen bezel, then elastically snaps back on exit.
 */
export const IOS27_SIRI_DROP_VARIANTS = {
  initial: {
    y: -58,
    scaleX: 0.52,
    scaleY: 1.48,
    opacity: 0.88,
    borderRadius: '26% 26% 50% 50% / 16% 16% 68% 68%',
  },
  animate: {
    y: 8,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    borderRadius: '44% 44% 46% 46% / 48% 48% 50% 50%',
    transition: {
      type: 'spring' as const,
      stiffness: 340,
      damping: 18,
      mass: 0.82,
    },
  },
  exit: {
    y: -56,
    scaleX: 0.56,
    scaleY: 1.42,
    opacity: 0,
    borderRadius: '28% 28% 50% 50% / 18% 18% 66% 66%',
    transition: {
      duration: 0.28,
      ease: [0.32, 0, 0.67, 0] as const,
    },
  },
};

/**
 * Top-bezel obsidian meniscus bridge spring variants synchronized with the
 * droplet pour/retract lifecycle. Stretches down from the bezel during pour,
 * settles into a subtle recessed meniscus neck while active, and retracts cleanly.
 */
export const IOS27_SIRI_MENISCUS_VARIANTS = {
  initial: {
    scaleX: 0.86,
    scaleY: 1.55,
    opacity: 0.95,
  },
  animate: {
    scaleX: 1,
    scaleY: 0.55,
    opacity: 0.48,
    transition: {
      type: 'spring' as const,
      stiffness: 320,
      damping: 22,
      mass: 0.78,
    },
  },
  exit: {
    scaleX: 0.72,
    scaleY: 1.38,
    opacity: 0,
    transition: {
      duration: 0.24,
      ease: [0.32, 0, 0.67, 0] as const,
    },
  },
};

export function normalizeSiriOrbState(phase: SiriOrbInputPhase): SiriOrbCanonicalState {
  if (phase === 'fallback_idle') return 'idle';
  return phase;
}

export function getSiriOrbStateProfile(phase: SiriOrbInputPhase): SiriOrbStateProfile {
  return IOS27_SIRI_STATE_PROFILES[normalizeSiriOrbState(phase)];
}

export interface SiriOrbFrameState {
  amp: number;
  swirlSpeed: number;
  bloom: number;
  phaseTime: number;
}

/**
 * Pure per-frame spring-damped integrator for the 6-state iOS 27 Siri Glass Drop.
 * Deterministic and decoupled from Canvas/DOM for fast unit verification.
 */
export function stepSiriOrbPhysics(
  prev: SiriOrbFrameState,
  phase: SiriOrbInputPhase,
  rawAudioLevel: number,
  dtScale: number = 1
): SiriOrbFrameState {
  const profile = getSiriOrbStateProfile(phase);
  const clampedAudio = Number.isFinite(rawAudioLevel)
    ? Math.min(1, Math.max(0, rawAudioLevel))
    : 0;
  const canonical = normalizeSiriOrbState(phase);

  // Subtle organic breathing modulation so connecting/thinking/idle stay alive even at 0 mic energy
  const breathWave =
    canonical === 'thinking'
      ? 0.07 * Math.sin(prev.phaseTime * 2.4)
      : canonical === 'connecting'
        ? 0.055 * Math.sin(prev.phaseTime * 1.9)
        : canonical === 'on_hold'
          ? 0.008 * Math.sin(prev.phaseTime * 0.9)
          : 0.025 * Math.sin(prev.phaseTime * 1.35);

  const targetAmp = Math.min(
    1,
    Math.max(0.02, profile.baseAmp + clampedAudio * profile.audioGain + breathWave)
  );
  const factor = Math.min(1, Math.max(0.02, profile.damping * dtScale));

  const nextAmp = prev.amp + (targetAmp - prev.amp) * factor;
  const nextSwirl = prev.swirlSpeed + (profile.swirlSpeed - prev.swirlSpeed) * factor;
  const nextBloom = prev.bloom + (profile.bloomIntensity - prev.bloom) * factor;
  const nextPhaseTime = prev.phaseTime + (0.014 + nextSwirl * 0.024) * dtScale;

  return {
    amp: nextAmp,
    swirlSpeed: nextSwirl,
    bloom: nextBloom,
    phaseTime: nextPhaseTime,
  };
}
