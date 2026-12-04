import React, { useRef, useState } from 'react';
import { motion } from 'motion/react';

interface MagneticGlassCardProps {
  children: React.ReactNode;
  className?: string;
  strength?: number;
  dataTestId?: string;
}

/**
 * Interactive 'Magnetic' Liquid Glass Card for Catalog items and CRM cards.
 * Subtly pulls the element toward the cursor with spring physics, 3D refractive tilt,
 * and a dynamic cursor-tracking caustic glare highlight.
 */
export const MagneticGlassCard: React.FC<MagneticGlassCardProps> = ({
  children,
  className = '',
  strength = 11,
  dataTestId,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0, rotateX: 0, rotateY: 0 });
  const [spot, setSpot] = useState({ x: 50, y: 20, active: false });

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
    const centeredX = (relX - 0.5) * 2; // -1 to 1
    const centeredY = (relY - 0.5) * 2; // -1 to 1

    setOffset({
      x: centeredX * strength,
      y: centeredY * (strength * 0.78),
      rotateX: -centeredY * 3.8,
      rotateY: centeredX * 4.2,
    });
    setSpot({
      x: Math.round(relX * 100),
      y: Math.round(relY * 100),
      active: true,
    });
  };

  const handlePointerLeave = () => {
    setOffset({ x: 0, y: 0, rotateX: 0, rotateY: 0 });
    setSpot((s) => ({ ...s, active: false }));
  };

  return (
    <motion.div
      ref={ref}
      data-testid={dataTestId}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      animate={{
        x: offset.x,
        y: offset.y,
        rotateX: offset.rotateX,
        rotateY: offset.rotateY,
        scale: spot.active ? 1.015 : 1,
      }}
      transition={{
        type: 'spring',
        stiffness: 290,
        damping: 20,
        mass: 0.65,
      }}
      style={{ transformPerspective: 920 }}
      className={`liquid-glass relative overflow-hidden ${className}`}
    >
      {/* Cursor-tracking refractive specular highlight */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-300 z-0"
        style={{
          opacity: spot.active ? 1 : 0,
          background: `radial-gradient(240px circle at ${spot.x}% ${spot.y}%, rgba(255,255,255,0.45), rgba(56,189,248,0.16) 42%, transparent 74%)`,
        }}
      />
      <div className="relative z-10 h-full flex flex-col justify-between gap-4">{children}</div>
    </motion.div>
  );
};

interface LiquidGlassSkeletonProps {
  variant: 'quotations' | 'crm';
  rows?: number;
}

/**
 * Animated 'Liquid Glass' Skeleton Loader for Saved Quotations and CRM List Views.
 * Provides immediate refractive visual feedback while Firestore data is fetching or syncing.
 */
export const LiquidGlassSkeleton: React.FC<LiquidGlassSkeletonProps> = ({
  variant,
  rows = 5,
}) => {
  if (variant === 'crm') {
    return (
      <div
        data-testid="liquid-glass-skeleton-crm"
        aria-busy="true"
        aria-label="Loading CRM client profiles from Firestore"
        className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5"
      >
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={idx}
            className="liquid-glass rounded-[26px] p-5 space-y-4 overflow-hidden"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-2 flex-1">
                <div className="liquid-skeleton-bar h-5 w-3/4 rounded-[22px]" />
                <div className="liquid-skeleton-bar h-3.5 w-1/2 rounded-[22px]" />
              </div>
              <div className="liquid-skeleton-bar h-8 w-16 rounded-[22px] shrink-0" />
            </div>

            <div className="space-y-2 pt-2">
              <div className="liquid-skeleton-bar h-3.5 w-5/6 rounded-[22px]" />
              <div className="liquid-skeleton-bar h-3.5 w-2/3 rounded-[22px]" />
              <div className="liquid-skeleton-bar h-3.5 w-4/5 rounded-[22px]" />
            </div>

            <div className="pt-3 border-t border-slate-900/10 dark:border-sky-200/15 flex items-center justify-between">
              <div className="liquid-skeleton-bar h-3.5 w-24 rounded-[22px]" />
              <div className="liquid-skeleton-bar h-4 w-28 rounded-[22px]" />
            </div>

            <div className="pt-2 border-t border-slate-900/10 dark:border-sky-200/15 flex items-center gap-2">
              <div className="liquid-skeleton-bar h-9 flex-1 rounded-[22px]" />
              <div className="liquid-skeleton-bar h-9 w-9 rounded-[22px]" />
              <div className="liquid-skeleton-bar h-9 w-9 rounded-[22px]" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      data-testid="liquid-glass-skeleton-quotations"
      aria-busy="true"
      aria-label="Loading Saved Quotations from Firestore"
      className="liquid-glass rounded-[28px] overflow-hidden p-5 space-y-3.5"
    >
      {/* Table Header Skeleton */}
      <div className="grid grid-cols-12 gap-3 pb-3 border-b border-slate-900/10 dark:border-sky-200/15">
        <div className="col-span-2 liquid-skeleton-bar h-3.5 rounded-[22px]" />
        <div className="col-span-3 liquid-skeleton-bar h-3.5 rounded-[22px]" />
        <div className="col-span-2 liquid-skeleton-bar h-3.5 rounded-[22px]" />
        <div className="col-span-2 liquid-skeleton-bar h-3.5 rounded-[22px]" />
        <div className="col-span-1 liquid-skeleton-bar h-3.5 rounded-[22px]" />
        <div className="col-span-2 liquid-skeleton-bar h-3.5 rounded-[22px]" />
      </div>

      {/* Table Rows Skeleton */}
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="grid grid-cols-12 gap-3 items-center py-3 border-b border-slate-900/5 dark:border-sky-200/10 last:border-b-0"
        >
          <div className="col-span-2 space-y-1.5">
            <div className="liquid-skeleton-bar h-4 w-24 rounded-[22px]" />
            <div className="liquid-skeleton-bar h-3 w-16 rounded-[22px]" />
          </div>
          <div className="col-span-3 space-y-1.5">
            <div className="liquid-skeleton-bar h-4 w-40 rounded-[22px]" />
            <div className="liquid-skeleton-bar h-3 w-28 rounded-[22px]" />
          </div>
          <div className="col-span-2 space-y-1.5">
            <div className="liquid-skeleton-bar h-3.5 w-24 rounded-[22px]" />
            <div className="liquid-skeleton-bar h-3 w-20 rounded-[22px]" />
          </div>
          <div className="col-span-2">
            <div className="liquid-skeleton-bar h-7 w-24 rounded-[22px]" />
          </div>
          <div className="col-span-1">
            <div className="liquid-skeleton-bar h-4 w-full rounded-[22px]" />
          </div>
          <div className="col-span-2 flex justify-end gap-1.5">
            <div className="liquid-skeleton-bar h-8 w-8 rounded-[22px]" />
            <div className="liquid-skeleton-bar h-8 w-8 rounded-[22px]" />
            <div className="liquid-skeleton-bar h-8 w-8 rounded-[22px]" />
          </div>
        </div>
      ))}
    </div>
  );
};
