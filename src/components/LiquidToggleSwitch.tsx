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

  const dims =
    size === 'sm'
      ? {
          trackW: 44,
          trackH: 22,
          thumbW: 30,
          thumbH: 25,
          travelX: 16,
          offX: -2,
        }
      : {
          trackW: 52,
          trackH: 26,
          thumbW: 35,
          thumbH: 30,
          travelX: 19,
          offX: -2,
        };

  const trackActiveClass =
    tone === 'sky' ? 'liquid-toggle-track-sky' : 'liquid-toggle-track-emerald';

  const switchButton = (
    <motion.button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel || label || 'Toggle setting'}
      disabled={disabled}
      whileHover={disabled ? undefined : { scale: 1.07 }}
      whileTap={disabled ? undefined : { scale: 0.93 }}
      transition={{ type: 'spring', stiffness: 480, damping: 20, mass: 0.55 }}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange(!checked);
      }}
      onPointerDown={() => !disabled && setIsPressed(true)}
      onPointerUp={() => setIsPressed(false)}
      onPointerLeave={() => setIsPressed(false)}
      onPointerCancel={() => setIsPressed(false)}
      style={{ width: dims.trackW, height: dims.trackH }}
      className={`liquid-toggle-track relative inline-flex items-center shrink-0 rounded-full cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/80 ${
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

      {/* Oversized refractive Liquid Glass droplet thumb */}
      <motion.span
        aria-hidden="true"
        initial={false}
        animate={{
          x: checked ? dims.travelX : dims.offX,
          scaleX: isPressed ? 1.18 : 1,
          scaleY: isPressed ? 0.9 : 1,
        }}
        transition={{
          type: 'spring',
          stiffness: 460,
          damping: 20,
          mass: 0.58,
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
