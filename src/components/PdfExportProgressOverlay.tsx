import React from 'react';
import { createPortal } from 'react-dom';
import { Check, FileText } from 'lucide-react';

export interface PdfExportProgressState {
  visible: boolean;
  percent: number;
  stage: string;
  formatLabel?: string;
}

interface PdfExportProgressOverlayProps {
  state: PdfExportProgressState;
  isDark?: boolean;
}

export const PdfExportProgressOverlay: React.FC<PdfExportProgressOverlayProps> = ({
  state,
  isDark = false,
}) => {
  if (!state.visible || typeof document === 'undefined') return null;

  const clamped = Math.max(0, Math.min(100, Math.round(state.percent)));
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);
  const angleRad = ((clamped / 100) * 360 - 90) * (Math.PI / 180);
  const orbX = 72 + radius * Math.cos(angleRad);
  const orbY = 72 + radius * Math.sin(angleRad);
  const isComplete = clamped >= 100;

  return createPortal(
    <div
      data-testid="pdf-export-progress-overlay"
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[10050] flex items-center justify-center p-4"
      style={{
        background: isDark ? 'rgba(6, 12, 24, 0.56)' : 'rgba(15, 23, 42, 0.28)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
      }}
    >
      <div
        className={`relative w-full max-w-[330px] rounded-[34px] px-7 py-7 text-center overflow-hidden transition-all duration-300 ${
          isDark ? 'text-white' : 'text-slate-900'
        }`}
        style={{
          background: isDark
            ? 'linear-gradient(155deg, rgba(28, 44, 68, 0.78) 0%, rgba(14, 24, 42, 0.86) 100%)'
            : 'linear-gradient(155deg, rgba(255, 255, 255, 0.84) 0%, rgba(235, 245, 255, 0.76) 100%)',
          backdropFilter: 'blur(32px) saturate(190%)',
          WebkitBackdropFilter: 'blur(32px) saturate(190%)',
          border: isDark
            ? '1.5px solid rgba(255, 255, 255, 0.24)'
            : '1.5px solid rgba(255, 255, 255, 0.92)',
          boxShadow: isDark
            ? '0 28px 70px rgba(0, 0, 0, 0.52), inset 0 1.5px 0 rgba(255,255,255,0.28), inset 0 -1px 0 rgba(125,211,252,0.16)'
            : '0 28px 68px rgba(15, 35, 68, 0.2), inset 0 2px 0 rgba(255,255,255,0.95), inset 0 -1.5px 0 rgba(14,165,233,0.22)',
        }}
      >
        {/* Top specular refraction highlight */}
        <div
          className="pointer-events-none absolute inset-x-6 top-0 h-[1.5px] rounded-full"
          style={{
            background:
              'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.95) 50%, transparent 100%)',
          }}
        />

        {/* Animated Liquid-Glass Ring Wrapping A4 Document Icon */}
        <div className="relative mx-auto w-[144px] h-[144px] flex items-center justify-center">
          {/* Frosted glass ring halo */}
          <div
            className="absolute inset-[10px] rounded-full"
            style={{
              background: isDark
                ? 'radial-gradient(circle at 30% 25%, rgba(255,255,255,0.16), rgba(56,189,248,0.08) 65%, transparent 100%)'
                : 'radial-gradient(circle at 30% 25%, rgba(255,255,255,0.92), rgba(224,242,254,0.45) 65%, rgba(186,230,253,0.15) 100%)',
              boxShadow: isDark
                ? 'inset 0 1px 6px rgba(255,255,255,0.22), 0 8px 24px rgba(14,165,233,0.18)'
                : 'inset 0 2px 8px rgba(255,255,255,0.95), 0 10px 26px rgba(14,165,233,0.16)',
            }}
          />

          <svg
            width="144"
            height="144"
            viewBox="0 0 144 144"
            className="relative z-10 overflow-visible"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="liquidRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#e0f2fe" />
                <stop offset="40%" stopColor="#38bdf8" />
                <stop offset="78%" stopColor="#0284c7" />
                <stop offset="100%" stopColor="#ffffff" />
              </linearGradient>
              <linearGradient id="liquidRingTrack" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop
                  offset="0%"
                  stopColor={isDark ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.9)'}
                />
                <stop
                  offset="100%"
                  stopColor={isDark ? 'rgba(148,163,184,0.14)' : 'rgba(148,163,184,0.28)'}
                />
              </linearGradient>
              <filter id="liquidRingGlow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="2.8" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Outer frosted glass track */}
            <circle
              cx="72"
              cy="72"
              r={radius}
              fill="none"
              stroke="url(#liquidRingTrack)"
              strokeWidth="10"
            />

            {/* Inner crisp glass rim */}
            <circle
              cx="72"
              cy="72"
              r={radius - 6}
              fill="none"
              stroke={isDark ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.85)'}
              strokeWidth="1.2"
            />

            {/* Animated Liquid Glass progress arc */}
            <circle
              cx="72"
              cy="72"
              r={radius}
              fill="none"
              stroke="url(#liquidRingGrad)"
              strokeWidth="9.5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              transform="rotate(-90 72 72)"
              filter="url(#liquidRingGlow)"
              style={{
                transition: 'stroke-dashoffset 280ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            />

            {/* Specular liquid droplet tip riding the progress arc */}
            {clamped > 2 && clamped < 100 && (
              <circle
                cx={orbX}
                cy={orbY}
                r="4.2"
                fill="#ffffff"
                style={{
                  filter: 'drop-shadow(0 0 6px rgba(56, 189, 248, 0.9))',
                }}
              />
            )}
          </svg>

          {/* Center A4 Document Icon Capsule */}
          <div
            className="absolute z-20 flex flex-col items-center justify-center w-[74px] h-[74px] rounded-[22px]"
            style={{
              background: isDark
                ? 'linear-gradient(155deg, rgba(255,255,255,0.16), rgba(255,255,255,0.06))'
                : 'linear-gradient(155deg, rgba(255,255,255,0.95), rgba(241,245,249,0.75))',
              border: isDark
                ? '1px solid rgba(255,255,255,0.24)'
                : '1px solid rgba(255,255,255,0.98)',
              boxShadow: isDark
                ? '0 8px 22px rgba(0,0,0,0.34), inset 0 1px 0 rgba(255,255,255,0.32)'
                : '0 8px 20px rgba(15,23,42,0.1), inset 0 1px 0 rgba(255,255,255,1)',
            }}
          >
            {isComplete ? (
              <div className="w-9 h-9 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-lg">
                <Check className="w-5 h-5 stroke-[2.8]" />
              </div>
            ) : (
              <>
                <FileText
                  className={`w-7 h-7 ${isDark ? 'text-sky-300' : 'text-sky-600'}`}
                  strokeWidth={1.85}
                />
                <span
                  className={`mt-0.5 text-[9px] font-black tracking-[0.14em] uppercase ${
                    isDark ? 'text-sky-200' : 'text-sky-700'
                  }`}
                >
                  A4
                </span>
              </>
            )}
          </div>
        </div>

        {/* Live Percentage & Phase */}
        <div className="mt-4 space-y-1">
          <div className="flex items-center justify-center gap-2">
            <span
              data-testid="pdf-export-percent"
              className={`text-3xl font-black tracking-tight tabular-nums ${
                isDark ? 'text-white' : 'text-slate-900'
              }`}
            >
              {clamped}%
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${
                isDark
                  ? 'bg-white/12 text-sky-200 border border-white/20'
                  : 'bg-white/80 text-sky-700 border border-sky-200/80'
              }`}
            >
              {state.formatLabel || 'A4 PDF'}
            </span>
          </div>
          <p className={`text-xs font-bold ${isDark ? 'text-slate-100' : 'text-slate-800'}`}>
            {isComplete ? 'Export Complete' : 'Preparing A4 Export'}
          </p>
          <p className={`text-[11px] font-medium ${isDark ? 'text-slate-300' : 'text-slate-500'}`}>
            {state.stage || 'Rendering crisp A4 document…'}
          </p>
        </div>
      </div>
    </div>,
    document.body
  );
};
