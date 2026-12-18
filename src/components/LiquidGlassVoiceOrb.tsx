import React, { useEffect, useRef } from 'react';
import type { LiveVoicePhase } from './LiveVoiceStage';

export type LiquidGlassOrbPhase = LiveVoicePhase | 'idle';

export interface LiquidGlassVoiceOrbProps {
  phase?: LiquidGlassOrbPhase;
  /** Mutable ref carrying real-time normalized audio energy [0..1] for 60fps reactivity without React re-renders. */
  audioLevelRef?: React.MutableRefObject<number>;
  /** Optional static fallback energy [0..1] when audioLevelRef is not supplied. */
  audioLevel?: number;
  /** Visual scale preset: 'xs' (header/button trigger), 'sm' (drawer badge), 'md', or 'lg' (LiveVoiceStage centerpiece). */
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_DIMENSIONS: Record<
  NonNullable<LiquidGlassVoiceOrbProps['size']>,
  { width: number; height: number; radius: string }
> = {
  xs: { width: 22, height: 19, radius: '46% / 48%' },
  sm: { width: 34, height: 29, radius: '46% / 48%' },
  md: { width: 92, height: 78, radius: '45% / 48%' },
  lg: { width: 164, height: 138, radius: '45% / 48%' },
};

/**
 * Apple Liquid Glass Siri Internal-Wave Orb (WebGL-free 60fps Canvas + CSS).
 * Recreates the glossy obsidian-tinted translucent glass pebble/squircle dome
 * with a crisp top specular rim highlight, soft ambient under-glow, and silky
 * multi-layered sapphire / sky-cyan / pearl-white / coral-amber / rose-violet
 * internal optical light waves reacting smoothly to live voice energy.
 */
export const LiquidGlassVoiceOrb: React.FC<LiquidGlassVoiceOrbProps> = ({
  phase = 'idle',
  audioLevelRef,
  audioLevel = 0.2,
  size = 'lg',
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef<LiquidGlassOrbPhase>(phase);
  const staticLevelRef = useRef<number>(audioLevel);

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
    let time = size === 'xs' ? 0.6 : size === 'sm' ? 1.2 : 0;
    let smoothedAmp = 0.22;
    let running = true;

    const render = () => {
      if (!running) return;
      const curPhase = phaseRef.current;
      const rawLevel = audioLevelRef ? audioLevelRef.current : staticLevelRef.current;

      // Speed and target amplitude per voice phase
      let speed = 0.024;
      let targetAmp = 0.22;
      let swirlFactor = 0;

      if (curPhase === 'listening') {
        speed = 0.032;
        targetAmp = Math.min(1, Math.max(0.24, rawLevel * 1.15));
      } else if (curPhase === 'speaking') {
        speed = 0.042;
        targetAmp = Math.min(1, Math.max(0.32, rawLevel * 1.28));
      } else if (curPhase === 'thinking' || curPhase === 'connecting') {
        speed = 0.038;
        targetAmp = 0.34 + 0.1 * Math.sin(time * 1.8);
        swirlFactor = 1;
      } else if (curPhase === 'on_hold') {
        speed = 0.011;
        targetAmp = 0.07;
      } else if (curPhase === 'fallback_idle') {
        speed = 0.018;
        targetAmp = 0.16;
      } else {
        // idle (compact badge / trigger)
        speed = 0.02;
        targetAmp = 0.2 + 0.06 * Math.sin(time * 1.4);
      }

      time += speed;
      smoothedAmp += (targetAmp - smoothedAmp) * 0.14;
      const amp = smoothedAmp;

      const w = cw;
      const h = ch;
      ctx.clearRect(0, 0, w, h);

      // 1. Deep obsidian / dark-indigo Liquid Glass upper dome base
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#02040a');
      bg.addColorStop(0.42, '#040814');
      bg.addColorStop(0.72, curPhase === 'on_hold' ? '#0f172a' : '#0b1836');
      bg.addColorStop(1, curPhase === 'on_hold' ? '#1e293b' : '#162044');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Helper to evaluate a silky horizon wave curve across the pebble interior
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

      // 2. Lower basin ambient chromatic refraction (deep sapphire left, rose-violet/amber right)
      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      const leftSapphire = ctx.createRadialGradient(
        w * (0.24 + Math.sin(time * 0.7) * 0.05),
        h * 0.78,
        w * 0.02,
        w * 0.28,
        h * 0.78,
        w * 0.56
      );
      if (curPhase === 'on_hold') {
        leftSapphire.addColorStop(0, 'rgba(148, 163, 184, 0.28)');
        leftSapphire.addColorStop(1, 'rgba(148, 163, 184, 0)');
      } else {
        leftSapphire.addColorStop(0, `rgba(2, 132, 199, ${0.62 + amp * 0.28})`);
        leftSapphire.addColorStop(0.5, `rgba(29, 78, 216, ${0.38 + amp * 0.2})`);
        leftSapphire.addColorStop(1, 'rgba(29, 78, 216, 0)');
      }
      ctx.fillStyle = leftSapphire;
      ctx.fillRect(0, 0, w, h);

      const rightCoralViolet = ctx.createRadialGradient(
        w * (0.76 + Math.cos(time * 0.65) * 0.05),
        h * 0.76,
        w * 0.02,
        w * 0.74,
        h * 0.78,
        w * 0.54
      );
      if (curPhase === 'on_hold') {
        rightCoralViolet.addColorStop(0, 'rgba(148, 163, 184, 0.22)');
        rightCoralViolet.addColorStop(1, 'rgba(148, 163, 184, 0)');
      } else {
        rightCoralViolet.addColorStop(0, `rgba(251, 146, 60, ${0.46 + amp * 0.26})`);
        rightCoralViolet.addColorStop(0.42, `rgba(244, 114, 182, ${0.34 + amp * 0.2})`);
        rightCoralViolet.addColorStop(0.75, `rgba(168, 85, 247, ${0.28 + amp * 0.14})`);
        rightCoralViolet.addColorStop(1, 'rgba(168, 85, 247, 0)');
      }
      ctx.fillStyle = rightCoralViolet;
      ctx.fillRect(0, 0, w, h);

      // 3. Multi-layered silky internal glowing light wave ribbons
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
        drawFilledWave(1.5, 0, 0.04, 0.04, [
          [0, 'rgba(148, 163, 184, 0.18)'],
          [0.5, 'rgba(226, 232, 240, 0.24)'],
          [1, 'rgba(148, 163, 184, 0.14)'],
        ]);
      } else {
        // Back luminous sapphire-cyan wave veil
        drawFilledWave(1.65, 0.3, 0.09, -0.02, [
          [0, `rgba(2, 132, 199, ${0.58 + amp * 0.22})`],
          [0.42, `rgba(56, 189, 248, ${0.66 + amp * 0.22})`],
          [0.74, `rgba(168, 85, 247, ${0.46 + amp * 0.2})`],
          [1, `rgba(244, 114, 182, ${0.38 + amp * 0.2})`],
        ]);

        // Mid warm coral-amber / rose-violet refractive wave
        drawFilledWave(2.05, 2.2, 0.075, 0.03, [
          [0, `rgba(29, 78, 216, ${0.42 + amp * 0.18})`],
          [0.35, `rgba(125, 211, 252, ${0.52 + amp * 0.2})`],
          [0.64, `rgba(251, 146, 60, ${0.64 + amp * 0.24})`],
          [0.86, `rgba(244, 114, 182, ${0.48 + amp * 0.2})`],
          [1, `rgba(168, 85, 247, ${0.34 + amp * 0.16})`],
        ]);

        // Incandescent pearl-white / sky-cyan optical ribbon crest sweeping across the horizon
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
          strokeGrad.addColorStop(0, `rgba(56, 189, 248, ${0.15 * alphaBoost})`);
          strokeGrad.addColorStop(0.24, `rgba(125, 211, 252, ${0.85 * alphaBoost})`);
          strokeGrad.addColorStop(0.48, `rgba(255, 255, 255, ${0.98 * alphaBoost})`);
          strokeGrad.addColorStop(0.68, `rgba(255, 237, 213, ${0.92 * alphaBoost})`);
          strokeGrad.addColorStop(0.84, `rgba(251, 146, 60, ${0.72 * alphaBoost})`);
          strokeGrad.addColorStop(1, `rgba(168, 85, 247, ${0.22 * alphaBoost})`);

          ctx.strokeStyle = strokeGrad;
          ctx.lineWidth = Math.max(1.2, h * lineWidthScale * (0.85 + amp * 0.45));
          ctx.lineCap = 'round';
          ctx.shadowColor = 'rgba(186, 230, 253, 0.85)';
          ctx.shadowBlur = h * 0.09;
          ctx.stroke();
          ctx.shadowBlur = 0;
        };

        // Soft halo crest
        drawGlowRibbon(1.75, 0.55, 0.085, 0.0, 0.085, 0.55 + amp * 0.25);
        // Razor-silky pearl-white core filament
        drawGlowRibbon(1.75, 0.55, 0.085, 0.0, 0.03, 0.92);
        // Secondary subtle counter-harmonic filament
        drawGlowRibbon(2.35, -1.3, 0.06, 0.035, 0.022, 0.62);
      }

      // 4. Lower curved glass rim optical caustic bounce (cyan left -> pearl bottom -> warm coral right)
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
        rimGlow.addColorStop(1, `rgba(244, 114, 182, ${0.52 + amp * 0.2})`);
      }
      ctx.strokeStyle = rimGlow;
      ctx.lineWidth = Math.max(1.5, h * 0.048);
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.52, w * 0.46, h * 0.45, 0, Math.PI * 0.14, Math.PI * 0.86);
      ctx.stroke();

      ctx.restore();

      // 5. Crisp obsidian upper-dome depth vignette & optical glass specular reflection arc
      const domeVignette = ctx.createRadialGradient(
        w * 0.5,
        h * 0.26,
        w * 0.05,
        w * 0.5,
        h * 0.42,
        w * 0.62
      );
      domeVignette.addColorStop(0, 'rgba(2, 4, 10, 0.55)');
      domeVignette.addColorStop(0.68, 'rgba(2, 4, 10, 0.12)');
      domeVignette.addColorStop(1, 'rgba(2, 4, 10, 0)');
      ctx.fillStyle = domeVignette;
      ctx.fillRect(0, 0, w, h * 0.56);

      // Luminous curved top-edge specular highlight
      const topSpecular = ctx.createLinearGradient(0, 0, 0, h * 0.26);
      topSpecular.addColorStop(0, 'rgba(255, 255, 255, 0.44)');
      topSpecular.addColorStop(0.35, 'rgba(224, 242, 254, 0.12)');
      topSpecular.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = topSpecular;
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.13, w * 0.38, h * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      running = false;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [audioLevelRef, size]);

  const dims = SIZE_DIMENSIONS[size];
  const isLarge = size === 'lg' || size === 'md';
  const isHeld = phase === 'on_hold';

  return (
    <div
      data-testid={`liquid-glass-voice-orb-${size}`}
      data-phase={phase}
      className={`relative inline-flex items-center justify-center select-none shrink-0 ${className}`}
      style={{ width: dims.width, height: dims.height }}
      aria-hidden="true"
    >
      {/* Soft ambient optical under-glow shadow beneath the pebble (zero harsh neon) */}
      {isLarge && (
        <div
          className="pointer-events-none absolute -inset-x-3 -bottom-4 h-12 rounded-full blur-2xl transition-opacity duration-500"
          style={{
            opacity: isHeld ? 0.22 : phase === 'speaking' ? 0.85 : 0.65,
            background: isHeld
              ? 'radial-gradient(ellipse at center, rgba(148,163,184,0.45), transparent 72%)'
              : 'radial-gradient(ellipse at 32% 50%, rgba(14,165,233,0.48), transparent 62%), radial-gradient(ellipse at 70% 50%, rgba(251,146,60,0.38), rgba(168,85,247,0.22) 48%, transparent 72%)',
          }}
        />
      )}

      {/* Smooth glossy obsidian-tinted Liquid Glass pebble / squircle shell */}
      <div
        className="relative w-full h-full overflow-hidden transition-transform duration-300"
        style={{
          borderRadius: dims.radius,
          boxShadow: isLarge
            ? isHeld
              ? '0 16px 36px -12px rgba(15, 23, 42, 0.45), inset 0 1.5px 2px rgba(255,255,255,0.45), inset 0 -2px 6px rgba(148,163,184,0.25)'
              : '0 22px 44px -14px rgba(15, 23, 42, 0.58), 0 10px 26px -10px rgba(14, 165, 233, 0.34), inset 0 1.5px 2.5px rgba(255,255,255,0.62), inset 0 -2px 8px rgba(186,230,253,0.38)'
            : '0 4px 12px -3px rgba(15, 23, 42, 0.42), inset 0 1px 1.2px rgba(255,255,255,0.65), inset 0 -1px 2px rgba(125,211,252,0.45)',
          border: isLarge
            ? '1px solid rgba(255, 255, 255, 0.34)'
            : '1px solid rgba(255, 255, 255, 0.42)',
          transform:
            phase === 'speaking'
              ? 'scale(1.03)'
              : phase === 'on_hold'
                ? 'scale(0.96)'
                : 'scale(1)',
        }}
      >
        <canvas ref={canvasRef} className="w-full h-full block" />

        {/* Subtle crisp specular glass rim overlay */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            borderRadius: dims.radius,
            background:
              'linear-gradient(180deg, rgba(255,255,255,0.26) 0%, rgba(255,255,255,0.03) 26%, rgba(255,255,255,0) 62%, rgba(255,255,255,0.16) 100%)',
          }}
        />
      </div>
    </div>
  );
};
