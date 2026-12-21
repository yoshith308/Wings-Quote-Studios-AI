import React, { useCallback, useRef, useState } from 'react';
import { motion } from 'framer-motion';

interface LiquidSliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (nextValue: number) => void;
  label?: string;
  valueLabel?: string;
  variant?: 'sky' | 'spectrum';
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Apple iOS 26/27 Blending Liquid Glass Slider
 * - Vivid blue or spectrum filled track that shines visibly straight through the
 *   protruding ultra-clear refractive glass pill thumb
 * - Interactive viscous stretch + bounce on drag and hover
 * - Full pointer drag + keyboard ArrowLeft/ArrowRight accessibility
 */
export const LiquidSlider: React.FC<LiquidSliderProps> = ({
  value,
  min,
  max,
  step = 0.01,
  onChange,
  label,
  valueLabel,
  variant = 'sky',
  ariaLabel,
  disabled = false,
  className = '',
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const lastClientXRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [velocityStretch, setVelocityStretch] = useState(0);

  const clamped = Math.min(max, Math.max(min, value));
  const percent = max > min ? ((clamped - min) / (max - min)) * 100 : 0;

  const snapValue = useCallback(
    (raw: number) => {
      const clampedRaw = Math.min(max, Math.max(min, raw));
      const stepped = Math.round((clampedRaw - min) / step) * step + min;
      const decimals = step.toString().includes('.') ? step.toString().split('.')[1].length : 0;
      return Number(Math.min(max, Math.max(min, stepped)).toFixed(decimals));
    },
    [max, min, step]
  );

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      onChange(snapValue(min + ratio * (max - min)));
    },
    [max, min, onChange, snapValue]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    lastClientXRef.current = e.clientX;
    setVelocityStretch(0);
    setDragging(true);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || disabled) return;
    if (lastClientXRef.current !== null) {
      const vx = Math.abs(e.clientX - lastClientXRef.current);
      setVelocityStretch(Math.min(0.14, vx * 0.009));
    }
    lastClientXRef.current = e.clientX;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = () => {
    setDragging(false);
    setVelocityStretch(0);
    lastClientXRef.current = null;
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onChange(snapValue(clamped + step));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onChange(snapValue(clamped - step));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(min);
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(max);
    }
  };

  const fillBackground =
    variant === 'spectrum'
      ? 'linear-gradient(90deg, #0ea5e9 0%, #6366f1 28%, #ec4899 56%, #f59e0b 80%, #22c55e 100%)'
      : 'linear-gradient(90deg, #0284c7 0%, #0ea5e9 55%, #38bdf8 100%)';

  return (
    <div className={`space-y-1.5 select-none ${disabled ? 'opacity-50' : ''} ${className}`}>
      {(label || valueLabel) && (
        <div className="flex items-center justify-between gap-2 text-xs">
          {label && (
            <span className="font-medium text-slate-700 dark:text-slate-200">{label}</span>
          )}
          {valueLabel && (
            <span className="font-mono-num text-[11px] font-semibold px-2 py-0.5 rounded-full bg-sky-500/12 text-sky-800 dark:text-sky-200 border border-sky-500/20">
              {valueLabel}
            </span>
          )}
        </div>
      )}

      <div
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={ariaLabel || label || 'Liquid Glass Slider'}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={clamped}
        aria-valuetext={valueLabel || String(clamped)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
        className="relative h-9 flex items-center cursor-pointer touch-none focus:outline-none group"
      >
        {/* Unfilled Frosted Glass Channel */}
        <div className="relative w-full h-2.5 rounded-full bg-slate-900/10 dark:bg-white/12 border border-white/75 dark:border-white/15 shadow-inner overflow-hidden">
          {/* Active Filled Spectrum / Blue Track (shines visibly through the clear lens thumb) */}
          <div
            className="h-full rounded-full transition-[width] duration-75"
            style={{
              width: `${variant === 'spectrum' ? 100 : Math.max(4, percent)}%`,
              background: fillBackground,
              opacity: variant === 'spectrum' ? 0.92 : 1,
            }}
          />
        </div>

        {/* Protruding iOS 27 Crystal-Clear Droplet Pill Thumb (scale 1.28 + directional jelly stretch) */}
        <motion.div
          aria-hidden="true"
          data-ios27-droplet={dragging ? 'true' : 'false'}
          animate={{
            scaleX: dragging ? 1.28 + velocityStretch : 1,
            scaleY: dragging ? 1.2 - velocityStretch * 0.45 : 1,
          }}
          whileHover={disabled ? undefined : { scale: 1.1 }}
          transition={{ type: 'spring', stiffness: 420, damping: 18, mass: 0.68 }}
          style={{
            left: `calc(${percent}% - 22px)`,
          }}
          className="liquid-slider-thumb absolute top-1/2 -translate-y-1/2 w-[44px] h-[28px] rounded-full pointer-events-none overflow-hidden"
        >
          <span className="liquid-toggle-thumb-spec" />
          <span className="liquid-toggle-thumb-caustic" />
        </motion.div>
      </div>
    </div>
  );
};
