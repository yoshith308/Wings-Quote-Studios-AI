import React, { useEffect, useRef } from 'react';
import type { LiveVoicePhase } from './LiveVoiceStage';
import {
  getSiriOrbStateProfile,
  IOS27_SIRI_STATE_PROFILES,
  normalizeSiriOrbState,
  stepSiriOrbPhysics,
  type SiriOrbCanonicalState,
  type SiriOrbFrameState,
  type SiriOrbStateProfile,
} from '../utils/siriOrbPhysics';

export { IOS27_SIRI_STATE_PROFILES, getSiriOrbStateProfile };
export type { SiriOrbCanonicalState, SiriOrbStateProfile };
export type LiquidGlassOrbPhase = LiveVoicePhase | 'idle';

export interface LiquidGlassVoiceOrbProps {
  phase?: LiquidGlassOrbPhase;
  /** Mutable ref carrying real-time normalized audio energy [0..1] for 60fps reactivity without React re-renders. */
  audioLevelRef?: React.MutableRefObject<number>;
  /** Optional static fallback energy [0..1] when audioLevelRef is not supplied. */
  audioLevel?: number;
  /** Visual scale preset: 'xs', 'sm', 'ios27-island' (114x86 top-center three-zone refracting orb), 'md', or 'lg'. */
  size?: 'xs' | 'sm' | 'ios27-island' | 'md' | 'lg';
  /** 'classic' (full dark obsidian dome) or 'ios27-belly' (three-zone obsidian + midline Siri light horizon + 100% clear refracting lower glass belly). */
  variant?: 'classic' | 'ios27-belly';
  className?: string;
}

const SIZE_DIMENSIONS: Record<
  NonNullable<LiquidGlassVoiceOrbProps['size']>,
  { width: number; height: number; radius: string }
> = {
  xs: { width: 22, height: 19, radius: '46% / 48%' },
  sm: { width: 34, height: 29, radius: '46% / 48%' },
  'ios27-island': { width: 114, height: 86, radius: '44% 44% 46% 46% / 48% 48% 50% 50%' },
  md: { width: 92, height: 78, radius: '45% / 48%' },
  lg: { width: 164, height: 138, radius: '45% / 48%' },
};

/**
 * Apple iOS 27 Liquid Glass Siri Orb (WebGL-free 60fps Canvas + CSS SVG refraction).
 * Powered by the exact 6-state `IOS27_SIRI_STATE_PROFILES` physics engine
 * (`idle`, `on_hold`, `connecting`, `listening`, `thinking`, `speaking`).
 *
 * In `variant="ios27-belly"`, renders the authentic three-zone iOS 27 optical Glass Drop:
 * 1. Top 0%–47%: Pure deep jet-black glossy obsidian (#000000 -> #05070e) descending from the top bezel
 * 2. Middle 42%–55%: Razor-vivid bowed Siri prism light horizon reacting to all 6 states + audio amplitude
 *    (warm coral-orange upper lip -> blazing pearl-white core -> electric cyan-sapphire lower glow)
 * 3. Bottom 55%–100%: 100% transparent interior canvas (alpha = 0) backed by `.ios27-siri-belly-layer`
 *    (`#ios27-siri-belly`, 0px blur) with a razor-thin bottom perimeter specular glass crescent.
 */
export const LiquidGlassVoiceOrb: React.FC<LiquidGlassVoiceOrbProps> = ({
  phase = 'idle',
  audioLevelRef,
  audioLevel = 0.2,
  size = 'lg',
  variant = 'classic',
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef<LiquidGlassOrbPhase>(phase);
  const staticLevelRef = useRef<number>(audioLevel);
  const isBellyVariant = variant === 'ios27-belly';

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    staticLevelRef.current = audioLevel;
  }, [audioLevel]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dims = SIZE_DIMENSIONS[size];
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
    const cw = Math.round(dims.width * dpr);
    const ch = Math.round(dims.height * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    let rafId: number | null = null;
    const initialProfile = getSiriOrbStateProfile(phaseRef.current);
    let phys: SiriOrbFrameState = {
      amp: initialProfile.baseAmp,
      swirlSpeed: initialProfile.swirlSpeed,
      bloom: initialProfile.bloomIntensity,
      phaseTime: size === 'xs' ? 0.6 : size === 'sm' ? 1.2 : 0,
    };
    let lastTs = typeof performance !== 'undefined' ? performance.now() : 0;
    let running = true;

    const render = (nowTs: number) => {
      if (!running) return;
      const dtMs = lastTs > 0 ? Math.min(48, Math.max(4, nowTs - lastTs)) : 16.67;
      lastTs = nowTs;
      const dtScale = dtMs / 16.67;

      const curPhase = phaseRef.current;
      const canonical = normalizeSiriOrbState(curPhase);
      const rawLevel = audioLevelRef ? audioLevelRef.current : staticLevelRef.current;

      // Exact 6-state spring-damped physics step (idle, on_hold, connecting, listening, thinking, speaking)
      phys = stepSiriOrbPhysics(phys, curPhase, rawLevel, dtScale);
      const amp = phys.amp;
      const bloom = phys.bloom;
      const swirl = phys.swirlSpeed;
      const time = phys.phaseTime;
      const swirlFactor =
        canonical === 'thinking' ? 1.0 : canonical === 'connecting' ? 0.65 : canonical === 'speaking' ? 0.35 : 0;

      const w = cw;
      const h = ch;
      ctx.clearRect(0, 0, w, h);

      if (isBellyVariant) {
        // =====================================================================
        // THREE-ZONE iOS 27 REFRACTING SIRI GLASS DROP (ZERO fog in lower belly)
        // =====================================================================

        // ZONE 1 (Top 0%–47%): Pure jet-black glossy obsidian descending from top bezel
        const obsidian = ctx.createLinearGradient(0, 0, 0, h * 0.545);
        obsidian.addColorStop(0, 'rgba(0, 0, 0, 1)');
        obsidian.addColorStop(0.62, 'rgba(2, 3, 8, 0.985)');
        obsidian.addColorStop(0.84, 'rgba(4, 6, 14, 0.95)');
        obsidian.addColorStop(0.95, 'rgba(4, 7, 16, 0.34)');
        obsidian.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = obsidian;
        ctx.fillRect(0, 0, w, h * 0.55);

        // ZONE 2 (Middle 42%–55%): Bowed silky Siri prism light horizon reacting to all 6 states
        const horizonY = h * (0.478 - amp * 0.022);
        const evalBellyWaveY = (
          ratio: number,
          freq: number,
          phaseShift: number,
          heightPct: number,
          yOffsetPct: number
        ): number => {
          const edgePinch = Math.pow(Math.sin(ratio * Math.PI), 0.78);
          // Subtle upward center bow matching Apple's curved meniscus horizon
          const centerArch = -Math.pow(Math.sin(ratio * Math.PI), 1.6) * h * (0.022 + amp * 0.016);
          const orbitalBias =
            swirlFactor > 0
              ? Math.sin(ratio * Math.PI * 2.2 - time * (1.8 + swirl * 0.45)) *
                h *
                0.024 *
                swirlFactor
              : 0;
          const primary =
            Math.sin(ratio * Math.PI * freq + time * 1.45 + phaseShift) *
            h *
            heightPct *
            (0.32 + amp * 1.15);
          const harmonic =
            Math.cos(ratio * Math.PI * (freq * 1.8) - time * 1.15 + phaseShift) *
            h *
            (heightPct * 0.36) *
            (0.28 + amp * 0.95);
          return horizonY + centerArch + h * yOffsetPct + (primary + harmonic) * edgePinch + orbitalBias;
        };

        const strokeHorizonRibbon = (
          freq: number,
          phaseShift: number,
          heightPct: number,
          yOffsetPct: number,
          lineWidthScale: number,
          stops: Array<[number, string]>,
          shadowColor: string,
          shadowBlurScale: number
        ) => {
          ctx.beginPath();
          const steps = 60;
          for (let i = 0; i <= steps; i += 1) {
            const ratio = i / steps;
            const x = ratio * w;
            const y = evalBellyWaveY(ratio, freq, phaseShift, heightPct, yOffsetPct);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          const grad = ctx.createLinearGradient(0, horizonY, w, horizonY);
          for (const [offset, color] of stops) {
            grad.addColorStop(offset, color);
          }
          ctx.strokeStyle = grad;
          ctx.lineWidth = Math.max(
            1.1,
            h * lineWidthScale * (0.68 + bloom * 0.32 + amp * 0.48)
          );
          ctx.lineCap = 'round';
          ctx.shadowColor = shadowColor;
          ctx.shadowBlur = h * shadowBlurScale * (0.55 + bloom * 0.65);
          ctx.stroke();
          ctx.shadowBlur = 0;
        };

        ctx.save();
        ctx.globalCompositeOperation = 'screen';

        if (canonical === 'on_hold') {
          strokeHorizonRibbon(
            1.5,
            0,
            0.012,
            0,
            0.028,
            [
              [0, 'rgba(148, 163, 184, 0)'],
              [0.24, 'rgba(203, 213, 225, 0.42)'],
              [0.5, 'rgba(255, 255, 255, 0.70)'],
              [0.76, 'rgba(203, 213, 225, 0.42)'],
              [1, 'rgba(148, 163, 184, 0)'],
            ],
            'rgba(203, 213, 225, 0.35)',
            0.04
          );
        } else {
          // Lateral orbital drift when thinking/connecting so chromatic caustic visibly travels across the prism
          const drift =
            canonical === 'thinking' || canonical === 'connecting'
              ? Math.sin(time * 1.4) * 0.14
              : Math.sin(time * 0.7) * 0.04;
          const clampStop = (v: number) => Math.min(0.92, Math.max(0.08, v));
          const bAlpha = (base: number) => Math.min(1, base * (0.48 + bloom * 0.56)).toFixed(3);

          // Upper lip: warm coral-orange (#ff6b4a) + rose-magenta (#f472b6) strictly in 40%–48%
          strokeHorizonRibbon(
            1.75,
            0.35,
            0.024,
            -0.026,
            0.058,
            [
              [0, 'rgba(255, 107, 74, 0)'],
              [clampStop(0.18 + drift * 0.5), `rgba(255, 107, 74, ${bAlpha(0.72 + amp * 0.24)})`],
              [clampStop(0.46 + drift), `rgba(255, 118, 84, ${bAlpha(0.96)})`],
              [clampStop(0.74 + drift * 0.6), `rgba(244, 114, 182, ${bAlpha(0.84 + amp * 0.14)})`],
              [1, 'rgba(244, 114, 182, 0)'],
            ],
            `rgba(255, 107, 74, ${bAlpha(0.86)})`,
            0.062
          );

          // Lower lip: electric cyan-sapphire (#22d3ee / #3b82f6 / #6366f1) strictly in 48%–54%
          strokeHorizonRibbon(
            1.95,
            -0.65,
            0.022,
            0.022,
            0.058,
            [
              [0, 'rgba(34, 211, 238, 0)'],
              [clampStop(0.18 - drift * 0.5), `rgba(34, 211, 238, ${bAlpha(0.76 + amp * 0.2)})`],
              [clampStop(0.5 - drift), `rgba(56, 189, 248, ${bAlpha(0.96)})`],
              [clampStop(0.78 - drift * 0.5), `rgba(99, 102, 241, ${bAlpha(0.84 + amp * 0.14)})`],
              [1, 'rgba(99, 102, 241, 0)'],
            ],
            `rgba(34, 211, 238, ${bAlpha(0.9)})`,
            0.064
          );

          // Center midline: blazing pearl-white incandescent core (#ffffff) right across ~48%
          strokeHorizonRibbon(
            1.8,
            0.15,
            0.019,
            0.0,
            0.035,
            [
              [0, 'rgba(255, 255, 255, 0)'],
              [0.16, `rgba(255, 247, 237, ${bAlpha(0.86)})`],
              [clampStop(0.5 + drift * 0.5), `rgba(255, 255, 255, ${Math.min(1, 0.72 + bloom * 0.28).toFixed(3)})`],
              [0.84, `rgba(224, 242, 254, ${bAlpha(0.88)})`],
              [1, 'rgba(255, 255, 255, 0)'],
            ],
            `rgba(255, 255, 255, ${bAlpha(0.98)})`,
            0.048
          );

          // Fine crisp secondary pearl harmonic (heightened during listening/thinking/speaking)
          if (bloom > 0.45) {
            strokeHorizonRibbon(
              canonical === 'thinking' ? 3.2 : 2.55,
              -1.4,
              0.015,
              0.004,
              0.017,
              [
                [0, 'rgba(255, 255, 255, 0)'],
                [0.28, `rgba(255, 255, 255, ${bAlpha(0.72)})`],
                [clampStop(0.54 - drift * 0.7), `rgba(255, 255, 255, ${bAlpha(0.95)})`],
                [0.78, `rgba(186, 230, 253, ${bAlpha(0.76)})`],
                [1, 'rgba(255, 255, 255, 0)'],
              ],
              'rgba(255, 255, 255, 0.82)',
              0.028
            );
          }
        }

        ctx.restore();

        // ZONE 3 ENFORCEMENT (Bottom 54%–100%): Hard optical alpha mask guaranteeing
        // 100% transparent interior canvas (alpha = 0) across the lower clear refracting belly!
        ctx.save();
        ctx.globalCompositeOperation = 'destination-in';
        const bellyCut = ctx.createLinearGradient(0, 0, 0, h);
        bellyCut.addColorStop(0, 'rgba(255, 255, 255, 1)');
        bellyCut.addColorStop(0.505, 'rgba(255, 255, 255, 1)');
        bellyCut.addColorStop(0.57, 'rgba(255, 255, 255, 0)');
        bellyCut.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = bellyCut;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();

        // Subtle crisp obsidian top crown sheen (strictly top 0%–18%)
        const topSpecular = ctx.createLinearGradient(0, 0, 0, h * 0.18);
        topSpecular.addColorStop(0, 'rgba(255, 255, 255, 0.32)');
        topSpecular.addColorStop(0.45, 'rgba(255, 255, 255, 0.06)');
        topSpecular.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = topSpecular;
        ctx.beginPath();
        ctx.ellipse(w * 0.5, h * 0.085, w * 0.30, h * 0.075, 0, 0, Math.PI * 2);
        ctx.fill();

        // Razor-crisp curved lower perimeter specular glass crescent (ZERO interior fog — perimeter hairline only!)
        ctx.save();
        const bottomArcGrad = ctx.createLinearGradient(w * 0.14, h * 0.92, w * 0.86, h * 0.92);
        bottomArcGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
        bottomArcGrad.addColorStop(0.24, `rgba(224, 242, 254, ${(0.42 + bloom * 0.28).toFixed(3)})`);
        bottomArcGrad.addColorStop(0.5, `rgba(255, 255, 255, ${(0.76 + bloom * 0.22).toFixed(3)})`);
        bottomArcGrad.addColorStop(0.76, `rgba(224, 242, 254, ${(0.42 + bloom * 0.28).toFixed(3)})`);
        bottomArcGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.strokeStyle = bottomArcGrad;
        ctx.lineWidth = Math.max(1.25, dpr * 1.15);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.ellipse(
          w * 0.5,
          h * 0.5,
          w * 0.478,
          h * 0.476,
          0,
          Math.PI * 0.18,
          Math.PI * 0.82
        );
        ctx.stroke();
        ctx.restore();

        rafId = window.requestAnimationFrame(render);
        return;
      }

      // =====================================================================
      // CLASSIC FULL OBSIDIAN ORB (for compact buttons / expanded voice modal)
      // =====================================================================
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#02040a');
      bg.addColorStop(0.42, '#040814');
      bg.addColorStop(0.72, curPhase === 'on_hold' ? '#0f172a' : '#0b1836');
      bg.addColorStop(1, curPhase === 'on_hold' ? '#1e293b' : '#162044');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const horizonY = h * (0.56 - amp * 0.03);
      const evalWaveY = (
        ratio: number,
        freq: number,
        phaseShift: number,
        heightPct: number,
        yOffsetPct: number
      ): number => {
        const edgePinch = Math.pow(Math.sin(ratio * Math.PI), 0.72);
        const orbitalBias =
          swirlFactor > 0
            ? Math.sin(ratio * Math.PI * 2 - time * 2.1) * h * 0.055 * swirlFactor
            : 0;
        const primary =
          Math.sin(ratio * Math.PI * freq + time * 1.55 + phaseShift) *
          h *
          heightPct *
          (0.42 + amp * 0.95);
        const harmonic =
          Math.cos(ratio * Math.PI * (freq * 1.65) - time * 1.15 + phaseShift) *
          h *
          (heightPct * 0.36) *
          (0.35 + amp * 0.85);
        return horizonY + h * yOffsetPct + (primary + harmonic) * edgePinch + orbitalBias;
      };

      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      const basinY = h * 0.78;
      const leftSapphire = ctx.createRadialGradient(
        w * (0.26 + Math.sin(time * 0.7) * 0.05),
        basinY,
        w * 0.02,
        w * 0.28,
        basinY,
        w * 0.46
      );
      if (curPhase === 'on_hold') {
        leftSapphire.addColorStop(0, 'rgba(148, 163, 184, 0.26)');
        leftSapphire.addColorStop(1, 'rgba(148, 163, 184, 0)');
      } else {
        leftSapphire.addColorStop(0, `rgba(14, 165, 233, ${0.64 + amp * 0.24})`);
        leftSapphire.addColorStop(0.5, `rgba(37, 99, 235, ${0.38 + amp * 0.18})`);
        leftSapphire.addColorStop(1, 'rgba(37, 99, 235, 0)');
      }
      ctx.fillStyle = leftSapphire;
      ctx.fillRect(0, 0, w, h);

      const rightVioletAmber = ctx.createRadialGradient(
        w * (0.74 + Math.cos(time * 0.65) * 0.05),
        basinY,
        w * 0.02,
        w * 0.72,
        basinY,
        w * 0.44
      );
      if (curPhase === 'on_hold') {
        rightVioletAmber.addColorStop(0, 'rgba(148, 163, 184, 0.22)');
        rightVioletAmber.addColorStop(1, 'rgba(148, 163, 184, 0)');
      } else {
        rightVioletAmber.addColorStop(0, `rgba(251, 146, 60, ${0.44 + amp * 0.22})`);
        rightVioletAmber.addColorStop(0.45, `rgba(192, 132, 252, ${0.34 + amp * 0.18})`);
        rightVioletAmber.addColorStop(1, 'rgba(139, 92, 246, 0)');
      }
      ctx.fillStyle = rightVioletAmber;
      ctx.fillRect(0, 0, w, h);

      const drawFilledWave = (
        freq: number,
        phaseShift: number,
        heightPct: number,
        yOffsetPct: number,
        stops: Array<[number, string]>
      ) => {
        ctx.beginPath();
        const steps = 44;
        for (let i = 0; i <= steps; i += 1) {
          const ratio = i / steps;
          const x = ratio * w;
          const y = evalWaveY(ratio, freq, phaseShift, heightPct, yOffsetPct);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.closePath();

        const grad = ctx.createLinearGradient(0, horizonY - h * 0.16, w, h);
        for (const [offset, color] of stops) {
          grad.addColorStop(offset, color);
        }
        ctx.fillStyle = grad;
        ctx.fill();
      };

      if (curPhase === 'on_hold') {
        drawFilledWave(1.5, 0, 0.04, 0.02, [
          [0, 'rgba(148, 163, 184, 0.18)'],
          [0.5, 'rgba(226, 232, 240, 0.24)'],
          [1, 'rgba(148, 163, 184, 0.06)'],
        ]);
      } else {
        drawFilledWave(1.65, 0.3, 0.09, -0.02, [
          [0, `rgba(2, 132, 199, ${0.56 + amp * 0.22})`],
          [0.45, `rgba(56, 189, 248, ${0.64 + amp * 0.22})`],
          [0.78, `rgba(139, 92, 246, ${0.42 + amp * 0.2})`],
          [1, 'rgba(139, 92, 246, 0)'],
        ]);

        drawFilledWave(2.05, 2.2, 0.075, 0.03, [
          [0, `rgba(29, 78, 216, ${0.42 + amp * 0.18})`],
          [0.35, `rgba(125, 211, 252, ${0.52 + amp * 0.2})`],
          [0.64, `rgba(251, 146, 60, ${0.64 + amp * 0.24})`],
          [0.86, `rgba(192, 132, 252, ${0.44 + amp * 0.18})`],
          [1, `rgba(139, 92, 246, ${0.32 + amp * 0.16})`],
        ]);

        const drawGlowRibbon = (
          freq: number,
          phaseShift: number,
          heightPct: number,
          yOffsetPct: number,
          lineWidthScale: number,
          alphaBoost: number
        ) => {
          ctx.beginPath();
          const steps = 48;
          for (let i = 0; i <= steps; i += 1) {
            const ratio = i / steps;
            const x = ratio * w;
            const y = evalWaveY(ratio, freq, phaseShift, heightPct, yOffsetPct);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          const strokeGrad = ctx.createLinearGradient(0, horizonY, w, horizonY);
          strokeGrad.addColorStop(0, `rgba(56, 189, 248, ${0.18 * alphaBoost})`);
          strokeGrad.addColorStop(0.24, `rgba(125, 211, 252, ${0.86 * alphaBoost})`);
          strokeGrad.addColorStop(0.5, `rgba(255, 255, 255, ${0.98 * alphaBoost})`);
          strokeGrad.addColorStop(0.74, `rgba(224, 242, 254, ${0.88 * alphaBoost})`);
          strokeGrad.addColorStop(0.88, `rgba(192, 132, 252, ${0.64 * alphaBoost})`);
          strokeGrad.addColorStop(1, `rgba(139, 92, 246, ${0.18 * alphaBoost})`);

          ctx.strokeStyle = strokeGrad;
          ctx.lineWidth = Math.max(1.2, h * lineWidthScale * (0.85 + amp * 0.45));
          ctx.lineCap = 'round';
          ctx.shadowColor = 'rgba(186, 230, 253, 0.85)';
          ctx.shadowBlur = h * 0.08;
          ctx.stroke();
          ctx.shadowBlur = 0;
        };

        drawGlowRibbon(1.75, 0.55, 0.085, 0.0, 0.08, 0.58 + amp * 0.25);
        drawGlowRibbon(1.75, 0.55, 0.085, 0.0, 0.032, 0.96);
        drawGlowRibbon(2.35, -1.3, 0.055, 0.03, 0.022, 0.64);
      }

      const rimGlow = ctx.createLinearGradient(w * 0.1, h * 0.95, w * 0.9, h * 0.95);
      if (curPhase === 'on_hold') {
        rimGlow.addColorStop(0, 'rgba(148, 163, 184, 0.12)');
        rimGlow.addColorStop(0.5, 'rgba(226, 232, 240, 0.25)');
        rimGlow.addColorStop(1, 'rgba(148, 163, 184, 0.12)');
      } else {
        rimGlow.addColorStop(0, `rgba(56, 189, 248, ${0.6 + amp * 0.25})`);
        rimGlow.addColorStop(0.32, `rgba(186, 230, 253, ${0.75 + amp * 0.2})`);
        rimGlow.addColorStop(0.52, `rgba(255, 255, 255, ${0.88 + amp * 0.12})`);
        rimGlow.addColorStop(0.75, `rgba(253, 186, 116, ${0.72 + amp * 0.2})`);
        rimGlow.addColorStop(1, `rgba(192, 132, 252, ${0.48 + amp * 0.2})`);
      }
      ctx.strokeStyle = rimGlow;
      ctx.lineWidth = Math.max(1.4, h * 0.048);
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.52, w * 0.46, h * 0.45, 0, Math.PI * 0.14, Math.PI * 0.86);
      ctx.stroke();

      ctx.restore();

      const domeVignette = ctx.createRadialGradient(
        w * 0.5,
        h * 0.24,
        w * 0.05,
        w * 0.5,
        h * 0.4,
        w * 0.62
      );
      domeVignette.addColorStop(0, 'rgba(2, 4, 10, 0.52)');
      domeVignette.addColorStop(0.65, 'rgba(2, 4, 10, 0.10)');
      domeVignette.addColorStop(1, 'rgba(2, 4, 10, 0)');
      ctx.fillStyle = domeVignette;
      ctx.fillRect(0, 0, w, h * 0.52);

      const topSpecular = ctx.createLinearGradient(0, 0, 0, h * 0.24);
      topSpecular.addColorStop(0, 'rgba(255, 255, 255, 0.52)');
      topSpecular.addColorStop(0.38, 'rgba(255, 255, 255, 0.14)');
      topSpecular.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = topSpecular;
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.12, w * 0.36, h * 0.11, 0, 0, Math.PI * 2);
      ctx.fill();

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      running = false;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [audioLevelRef, size, isBellyVariant]);

  const dims = SIZE_DIMENSIONS[size];
  const isLarge = size === 'lg' || size === 'md';
  const isHeld = phase === 'on_hold';

  return (
    <div
      data-testid={`liquid-glass-voice-orb-${size}`}
      data-phase={phase}
      data-variant={variant}
      className={`relative inline-flex items-center justify-center select-none shrink-0 ${
        size === 'ios27-island' ? 'max-w-[96px] max-h-[72px] sm:max-w-none sm:max-h-none' : ''
      } ${className}`}
      style={{ width: dims.width, height: dims.height }}
      aria-hidden="true"
    >
      {/* Soft ambient optical shadow beneath larger orb (zero harsh neon) */}
      {isLarge && (
        <div
          className="pointer-events-none absolute -inset-x-3 -bottom-4 h-12 rounded-full blur-2xl transition-opacity duration-500"
          style={{
            opacity: isHeld ? 0.22 : phase === 'speaking' ? 0.85 : 0.65,
            background: isHeld
              ? 'radial-gradient(ellipse at center, rgba(148,163,184,0.45), transparent 72%)'
              : 'radial-gradient(ellipse at 32% 50%, rgba(14,165,233,0.46), transparent 62%), radial-gradient(ellipse at 70% 50%, rgba(168,85,247,0.28), transparent 72%)',
          }}
        />
      )}

      {/* Smooth glossy optical Liquid Glass pebble / squircle shell */}
      <div
        className={`relative w-full h-full overflow-hidden transition-transform duration-300 ${
          isBellyVariant ? 'ios27-siri-belly-layer' : ''
        }`}
        style={{
          borderRadius: dims.radius,
          boxShadow: isBellyVariant
            ? '0 14px 32px -8px rgba(0, 0, 0, 0.34), inset 0 -2.5px 4px rgba(255, 255, 255, 0.96), inset 0 1px 1.5px rgba(255, 255, 255, 0.32), 0 0 0 0.75px rgba(255, 255, 255, 0.34)'
            : isLarge
              ? isHeld
                ? '0 16px 36px -12px rgba(15, 23, 42, 0.45), inset 0 1.5px 2px rgba(255,255,255,0.45), inset 0 -2px 6px rgba(148,163,184,0.25)'
                : '0 22px 44px -14px rgba(15, 23, 42, 0.58), 0 10px 26px -10px rgba(14, 165, 233, 0.34), inset 0 1.5px 2.5px rgba(255,255,255,0.62), inset 0 -2px 8px rgba(186,230,253,0.38)'
              : '0 4px 12px -3px rgba(15, 23, 42, 0.42), inset 0 1px 1.2px rgba(255,255,255,0.65), inset 0 -1px 2px rgba(125,211,252,0.45)',
          border: isBellyVariant
            ? '1px solid rgba(15, 23, 42, 0.26)'
            : isLarge
              ? '1px solid rgba(255, 255, 255, 0.34)'
              : '1px solid rgba(255, 255, 255, 0.42)',
          transform:
            phase === 'speaking'
              ? 'scale(1.04)'
              : phase === 'on_hold'
                ? 'scale(0.95)'
                : 'scale(1)',
        }}
      >
        <canvas ref={canvasRef} className="relative z-10 w-full h-full block" />

        {/* Subtle crisp specular glass rim overlay (ZERO lower-belly fog in ios27-belly mode) */}
        {!isBellyVariant && (
          <div
            className="pointer-events-none absolute inset-0 z-20"
            style={{
              borderRadius: dims.radius,
              background:
                'linear-gradient(180deg, rgba(255,255,255,0.26) 0%, rgba(255,255,255,0.03) 26%, rgba(255,255,255,0) 62%, rgba(255,255,255,0.16) 100%)',
            }}
          />
        )}
      </div>
    </div>
  );
};
