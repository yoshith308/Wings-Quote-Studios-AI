import React, { useRef, useState } from 'react';
import { motion, useMotionTemplate, useMotionValue, useSpring } from 'framer-motion';

interface MagneticGlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  strength?: number;
  maxTilt?: number;
  testId?: string;
  className?: string;
}

/**
 * Fluid Liquid-Glass Magnetic Card with Spring Physics
 * - Pulls smoothly toward the mouse cursor using Framer Motion useMotionValue + useSpring
 *   (zero React re-renders per mouse pixel move!)
 * - Adds subtle 3D optical tilt and pointer-tracking liquid specular refraction
 * - Exposes data-liquid-interactive="true" for the VolumetricGlowLayer proximity engine
 */
export const MagneticGlassCard: React.FC<MagneticGlassCardProps> = ({
  children,
  strength = 11,
  maxTilt = 4.5,
  testId,
  className = '',
  onPointerMove,
  onPointerLeave,
  ...rest
}) => {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [hovered, setHovered] = useState(false);

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const rawRotateX = useMotionValue(0);
  const rawRotateY = useMotionValue(0);
  const glareX = useMotionValue(50);
  const glareY = useMotionValue(20);

  const springConfig = { stiffness: 250, damping: 18, mass: 0.55 };
  const x = useSpring(rawX, springConfig);
  const y = useSpring(rawY, springConfig);
  const rotateX = useSpring(rawRotateX, { stiffness: 230, damping: 20, mass: 0.6 });
  const rotateY = useSpring(rawRotateY, { stiffness: 230, damping: 20, mass: 0.6 });
  const smoothGlareX = useSpring(glareX, { stiffness: 220, damping: 24 });
  const smoothGlareY = useSpring(glareY, { stiffness: 220, damping: 24 });

  const glareBackground = useMotionTemplate`radial-gradient(280px circle at ${smoothGlareX}% ${smoothGlareY}%, rgba(255, 255, 255, 0.52), rgba(56, 189, 248, 0.16) 44%, transparent 74%)`;

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / Math.max(rect.width, 1);
      const relY = (e.clientY - rect.top) / Math.max(rect.height, 1);
      const normX = relX - 0.5; // -0.5 .. +0.5
      const normY = relY - 0.5;

      rawX.set(normX * strength * 2);
      rawY.set(normY * strength * 2);
      rawRotateX.set(-normY * maxTilt * 2);
      rawRotateY.set(normX * maxTilt * 2);
      glareX.set(relX * 100);
      glareY.set(relY * 100);
      if (!hovered) setHovered(true);
    }
    onPointerMove?.(e);
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    rawX.set(0);
    rawY.set(0);
    rawRotateX.set(0);
    rawRotateY.set(0);
    glareX.set(50);
    glareY.set(20);
    setHovered(false);
    onPointerLeave?.(e);
  };

  return (
    <motion.div
      ref={cardRef}
      data-testid={testId}
      data-liquid-interactive="true"
      data-magnetic-card="true"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={{
        x,
        y,
        rotateX,
        rotateY,
        transformPerspective: 920,
        willChange: 'transform',
      }}
      whileHover={{ scale: 1.016 }}
      transition={{ type: 'spring', stiffness: 320, damping: 22 }}
      className={`magnetic-glass-card relative overflow-hidden ${className}`}
      {...(rest as Record<string, unknown>)}
    >
      {/* Dynamic liquid specular glare tracking pointer */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-300 z-[2]"
        style={{
          background: glareBackground,
          opacity: hovered ? 0.9 : 0,
        }}
      />
      <div className="relative z-[3] h-full flex flex-col">{children}</div>
    </motion.div>
  );
};
