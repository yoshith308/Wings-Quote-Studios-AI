import React, { useCallback, useRef } from 'react';

export type LiquidGlassVariant = 'card' | 'control' | 'sheet' | 'capsule' | 'tinted';

export interface LiquidGlassProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: LiquidGlassVariant;
  interactive?: boolean;
  refract?: boolean;
  viewTransitionName?: string;
  children?: React.ReactNode;
}

const VARIANT_CLASS: Record<LiquidGlassVariant, string> = {
  card: 'liquid-glass lg-squircle-card',
  control: 'liquid-glass lg-squircle-control',
  sheet: 'liquid-glass-strong lg-squircle-sheet',
  capsule: 'liquid-glass lg-capsule',
  tinted: 'liquid-btn-primary lg-capsule',
};

/**
 * Reusable Apple iOS 27 Liquid Glass surface component implementing:
 * - Continuous squircle corners (corner-shape: squircle + radius fallback)
 * - 5-layer optical glass (backdrop blur+saturate+brightness, SVG refraction,
 *   tint fill, specular gradient rim + darkened outer edge, floating shadow)
 * - Live pointer-tracking soft specular glow (--px, --py)
 * - Instant <100ms touch press scale, specular boost & +20% refraction shift
 */
export const LiquidGlass: React.FC<LiquidGlassProps> = ({
  variant = 'card',
  interactive = false,
  refract = true,
  viewTransitionName,
  className = '',
  style,
  onPointerMove,
  onPointerDown,
  onPointerUp,
  onPointerLeave,
  children,
  ...rest
}) => {
  const elRef = useRef<HTMLDivElement | null>(null);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (interactive && elRef.current) {
        const rect = elRef.current.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const px = ((e.clientX - rect.left) / rect.width) * 100;
          const py = ((e.clientY - rect.top) / rect.height) * 100;
          elRef.current.style.setProperty('--px', `${px.toFixed(1)}%`);
          elRef.current.style.setProperty('--py', `${py.toFixed(1)}%`);
        }
      }
      onPointerMove?.(e);
    },
    [interactive, onPointerMove]
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (interactive && elRef.current) {
        elRef.current.dataset.lgPressed = 'true';
      }
      onPointerDown?.(e);
    },
    [interactive, onPointerDown]
  );

  const clearPress = useCallback(
    (
      e: React.PointerEvent<HTMLDivElement>,
      cb?: React.PointerEventHandler<HTMLDivElement>
    ) => {
      if (elRef.current) {
        delete elRef.current.dataset.lgPressed;
      }
      cb?.(e);
    },
    []
  );

  return (
    <div
      ref={elRef}
      data-lg-surface={variant}
      className={`${VARIANT_CLASS[variant]} ${refract ? 'lg-refract-edge' : ''} ${
        interactive ? 'lg-pressable' : ''
      } ${className}`.trim()}
      style={{
        ...(viewTransitionName ? { viewTransitionName } : {}),
        ...style,
      }}
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
      onPointerUp={(e) => clearPress(e, onPointerUp)}
      onPointerLeave={(e) => clearPress(e, onPointerLeave)}
      {...rest}
    >
      {children}
    </div>
  );
};

interface LiquidGlassGroupProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Shapes rendered inside the gooey filter layer (NEVER put text or icons here). */
  shapeLayer?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Two-layer liquid merging group (PDF Section 10.4):
 * - Background shape layer receives SVG `filter: url(#lg-goo)` so neighbouring
 *   glass pills fuse into a single body with a smooth liquid neck.
 * - Foreground layer holds crisp icons and labels with NO filter applied.
 */
export const LiquidGlassGroup: React.FC<LiquidGlassGroupProps> = ({
  shapeLayer,
  className = '',
  children,
  ...rest
}) => (
  <div className={`lg-group relative ${className}`.trim()} {...rest}>
    {shapeLayer && (
      <div aria-hidden="true" className="lg-goo-layer pointer-events-none absolute inset-0">
        {shapeLayer}
      </div>
    )}
    <div className="relative z-10 flex items-center">{children}</div>
  </div>
);
