import React, { useState } from 'react';
import { motion } from 'framer-motion';

interface LiquidToggleSwitchProps {
  checked: boolean;
  onChange: (nextChecked: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  tone?: 'emerald' | 'sky';
  id?: string;
  className?: string;
  ariaLabel?: string;
}

/**
 * Fluid Apple iOS 26/27 Liquid Glass Toggle Switch
 * - Translucent vivid emerald/cyan pill track when active; frosted neutral track when off
 * - Oversized crystal-clear refractive glass droplet capsule thumb with chromatic rim dispersion
 * - Interactive spring bounce + size scaling on hover, press, and toggle
 */
export const LiquidToggleSwitch: React.FC<LiquidToggleSwitchProps> = ({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  size = 'md',
  tone = 'emerald',
  id,
  className = '',
  ariaLabel,
}) => {
  const [isPressed, setIsPressed] = useState(false);
  const [dragDeltaX, setDragDeltaX] = useState(0);
  const dragStartRef = React.useRef<{ x: number; moved: boolean } | null>(null);

  const dims =
    size === 'sm'
      ? {
          trackW: 46,
          trackH: 20,
          thumbW: 32,
          thumbH: 27,
          travelX: 16,
          offX: -2,
        }
      : {
          trackW: 54,
          trackH: 24,
          thumbW: 38,
          thumbH: 32,
          travelX: 19,
          offX: -3,
        };

  const trackActiveClass =
    tone === 'sky' ? 'liquid-toggle-track-sky' : 'liquid-toggle-track-emerald';

  const baseThumbX = checked ? dims.travelX : dims.offX;
  const clampedThumbX = Math.max(
    dims.offX - 2,
    Math.min(dims.travelX + 2, baseThumbX + dragDeltaX)
  );
  const dragStretch = Math.min(0.14, Math.abs(dragDeltaX) * 0.012);

  const switchButton = (
    <motion.button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel || label || 'Toggle setting'}
      disabled={disabled}
      whileHover={disabled ? undefined : { scale: 1.06 }}
      transition={{ type: 'spring', stiffness: 420, damping: 20, mass: 0.68 }}
      onClick={(e) => {
        e.stopPropagation();
        if (dragStartRef.current?.moved) {
          dragStartRef.current = null;
          return;
        }
        if (!disabled) onChange(!checked);
      }}
      onPointerDown={(e) => {
        if (disabled) return;
        e.stopPropagation();
        setIsPressed(true);
        dragStartRef.current = { x: e.clientX, moved: false };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }}
      onPointerMove={(e) => {
        if (!isPressed || disabled || !dragStartRef.current) return;
        const dx = e.clientX - dragStartRef.current.x;
        if (Math.abs(dx) > 4) {
          dragStartRef.current.moved = true;
        }
        setDragDeltaX(Math.max(-dims.travelX, Math.min(dims.travelX, dx)));
      }}
      onPointerUp={(e) => {
        if (!isPressed) return;
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // ignore
        }
        const drag = dragStartRef.current;
        if (drag?.moved && !disabled) {
          const mid = (dims.offX + dims.travelX) / 2;
          const nextChecked = clampedThumbX >= mid;
          if (nextChecked !== checked) {
            onChange(nextChecked);
          }
        }
        setIsPressed(false);
        setDragDeltaX(0);
      }}
      onPointerCancel={() => {
        setIsPressed(false);
        setDragDeltaX(0);
        dragStartRef.current = null;
      }}
      style={{ width: dims.trackW, height: dims.trackH }}
      className={`liquid-toggle-track relative inline-flex items-center shrink-0 rounded-full cursor-pointer select-none touch-none focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/80 ${
        checked ? trackActiveClass : 'liquid-toggle-track-off'
      } ${disabled ? 'opacity-45 cursor-not-allowed' : ''}`}
    >
      {/* Inner translucent specular sheen along the track */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-[1px] rounded-full overflow-hidden"
      >
        <span
          className={`block w-full h-1/2 rounded-t-full transition-opacity duration-300 ${
            checked
              ? 'bg-gradient-to-b from-white/50 to-transparent opacity-90'
              : 'bg-gradient-to-b from-white/60 to-transparent opacity-65 dark:opacity-25'
          }`}
        />
      </span>

      {/* Oversized iOS 27 Crystal-Clear Droplet Thumb (scale 1.28 on press/hold/drag) */}
      <motion.span
        aria-hidden="true"
        data-ios27-droplet={isPressed ? 'true' : 'false'}
        initial={false}
        animate={{
          x: clampedThumbX,
          scaleX: isPressed ? 1.28 + dragStretch : 1,
          scaleY: isPressed ? 1.18 - dragStretch * 0.45 : 1,
        }}
        transition={{
          type: 'spring',
          stiffness: 420,
          damping: 18,
          mass: 0.68,
        }}
        style={{
          width: dims.thumbW,
          height: dims.thumbH,
          top: (dims.trackH - dims.thumbH) / 2,
          left: 0,
        }}
        className={`liquid-toggle-thumb absolute rounded-full pointer-events-none ${
          checked
            ? tone === 'sky'
              ? 'liquid-toggle-thumb-sky'
              : 'liquid-toggle-thumb-emerald'
            : 'liquid-toggle-thumb-off'
        }`}
      >
        {/* Top bright crystal specular highlight */}
        <span className="liquid-toggle-thumb-spec" />
        {/* Bottom inner caustic refraction rim */}
        <span className="liquid-toggle-thumb-caustic" />
      </motion.span>
    </motion.button>
  );

  if (!label && !description) {
    return <span className={`inline-flex items-center ${className}`}>{switchButton}</span>;
  }

  return (
    <div
      onClick={() => !disabled && onChange(!checked)}
      className={`flex items-center justify-between gap-3 cursor-pointer select-none ${
        disabled ? 'opacity-50 cursor-not-allowed' : ''
      } ${className}`}
    >
      <div className="min-w-0 flex-1">
        {label && (
          <span className="block text-xs font-medium text-slate-800 dark:text-slate-100 leading-snug">
            {label}
          </span>
        )}
        {description && (
          <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
            {description}
          </span>
        )}
      </div>
      {switchButton}
    </div>
  );
};
